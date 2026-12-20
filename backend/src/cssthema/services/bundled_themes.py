"""Meegeleverde thema's: alles uit themes/ staat meteen klaar om te kiezen.

Bij het starten van de api publiceert dit elk CSS-thema uit de map themes/ (algemeen, apps,
modules, varianten, eigen thema's en hun varianten, huisstijl) dat nog niet op de server staat,
en zet het de scripts (algemeen.js, eigen-gloed.js en de effecten) in de map met handgemaakte
bestanden. Zo zijn ze meteen te kiezen op de pagina Hosts.

Wat al bestaat, blijft ongemoeid (een nieuwere repo-versie komt via "Repo-thema's bijwerken").
Elke naam wordt maar één keer aangeboden: wie een meegeleverd thema verwijdert, krijgt het bij
de volgende start niet terug. Uit te zetten met BUNDLED_THEMES=false.
"""

import uuid
from pathlib import Path
from typing import Any

from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.concurrency import run_in_threadpool

from cssthema.config import Settings
from cssthema.db.models import Setting
from cssthema.logging import get_logger
from cssthema.repositories import users as user_repo
from cssthema.services import import_export, script_files
from cssthema.services.context import Actor, ServiceContext
from cssthema.services.css_delivery import CssDelivery
from cssthema.services.errors import ServiceError
from cssthema.services.host_service import _is_file, _style_exists
from cssthema.services.huisstijl_service import _SCRIPT_DIRS, _read, _repo_styles

log = get_logger(__name__)

KEY = "bundled_themes"
_LOCK = "cssthema:bundled-themes"
_ACTOR = Actor(user_id=user_repo.DEV_USER_ID, display_name="cssthema")


def repo_scripts(themes_dir: Path) -> dict[str, Path]:
    """Naam (met `.js`) → pad van de meegeleverde scripts, eerste map wint."""
    out: dict[str, Path] = {}
    for sub in _SCRIPT_DIRS:
        folder = themes_dir / sub if sub else themes_dir
        if not folder.is_dir():
            continue
        for path in sorted(folder.glob("*.js")):
            out.setdefault(path.name, path)
    return out


async def _seen(session: AsyncSession) -> set[str]:
    stmt = select(Setting).where(Setting.key == KEY).execution_options(populate_existing=True)
    row = (await session.execute(stmt)).scalar_one_or_none()
    if row is None:
        return set()
    names = row.value.get("aangeboden", [])
    return {str(name) for name in names} if isinstance(names, list) else set()


async def _remember(session: AsyncSession, names: set[str]) -> None:
    row = await session.get(Setting, KEY)
    value: dict[str, Any] = {"aangeboden": sorted(names)}
    if row is None:
        session.add(Setting(key=KEY, value=value))
    else:
        row.value = value
    await session.commit()


async def sync(
    sessionmaker: async_sessionmaker[AsyncSession], delivery: CssDelivery, settings: Settings
) -> list[str]:
    """Publiceert wat nog niet aangeboden werd en niet bestaat; geeft de nieuwe namen."""
    themes_dir = settings.themes_dir
    styles = await run_in_threadpool(_repo_styles, themes_dir)
    scripts = await run_in_threadpool(repo_scripts, themes_dir)
    async with sessionmaker() as session:
        seen = await _seen(session)
    added: list[str] = []
    offered = set(seen)
    for name, (source, css) in sorted(styles.items()):
        if name in seen:
            continue
        offered.add(name)
        if await _style_exists(delivery, settings.css_files_dir, name):
            continue
        async with sessionmaker() as session:
            ctx = ServiceContext(session, settings, _ACTOR, delivery)
            try:
                await import_export.import_upload(
                    ctx,
                    filename=f"{name}.css",
                    data=css.encode(),
                    on_conflict="new_version",
                    publish=True,
                    name=name,
                )
            except ServiceError as exc:
                log.warning("bundled_theme_failed", name=name, source=source, error=exc.title)
                continue
        added.append(name)
    if settings.css_files_dir.is_dir():
        for label, path in sorted(scripts.items()):
            if label in seen:
                continue
            offered.add(label)
            if await run_in_threadpool(_is_file, settings.css_files_dir / label):
                continue
            data = await run_in_threadpool(_read, path)
            if data is None:
                continue
            async with sessionmaker() as session:
                ctx = ServiceContext(session, settings, _ACTOR, delivery)
                try:
                    await script_files.upload_script(
                        ctx, filename=label, data=data, name=label[: -len(".js")], replace=False
                    )
                    await session.commit()
                except ServiceError as exc:
                    log.warning("bundled_script_failed", name=label, error=exc.title)
                    continue
            added.append(label)
    if offered != seen:
        async with sessionmaker() as session:
            await _remember(session, offered)
    return added


async def sync_at_startup(
    sessionmaker: async_sessionmaker[AsyncSession],
    redis: Redis,
    delivery: CssDelivery,
    settings: Settings,
) -> None:
    """Achtergrondtaak bij het starten van de api; één tegelijk (slot in Redis)."""
    token = uuid.uuid4().hex
    try:
        if not await redis.set(_LOCK, token, nx=True, ex=600):
            return
    except Exception as exc:  # Redis weg: dan bij de volgende start
        log.warning("bundled_themes_skipped", error=str(exc))
        return
    try:
        added = await sync(sessionmaker, delivery, settings)
        if added:
            log.info("bundled_themes_added", count=len(added), names=added)
    except Exception as exc:  # de api moet blijven draaien
        log.warning("bundled_themes_failed", error=str(exc))
    finally:
        try:
            if await redis.get(_LOCK) == token.encode():
                await redis.delete(_LOCK)
        except Exception:  # noqa: S110 - het slot verloopt vanzelf
            pass
