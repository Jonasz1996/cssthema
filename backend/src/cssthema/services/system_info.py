"""Systeeminfo voor Beheer (R4-10): versies, databasegrootte, Redis en vrije schijfruimte.

Elke bron mag falen zonder dat de rest verdwijnt: wat niet lukt, komt als `null` terug.
"""

import asyncio
import platform
import shutil
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
from pydantic import BaseModel, Field
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from cssthema import __version__
from cssthema.config import Settings
from cssthema.db.models import Theme, ThemeVersion, User
from cssthema.logging import get_logger
from cssthema.services import oidc_login, over

log = get_logger(__name__)

TIMEOUT_S = 2.0


class DiskInfo(BaseModel):
    name: str = Field(description="Waarvoor de map dient, bv. `css-files`.")
    path: str
    exists: bool
    total_bytes: int | None = None
    free_bytes: int | None = None


class SystemInfo(BaseModel):
    version: str
    commit: str | None = Field(
        default=None, description="Commit van de draaiende code (BUILD_COMMIT of de checkout)."
    )
    commit_short: str | None = Field(default=None, description="De eerste 7 tekens van commit.")
    environment: str
    python: str
    auth_mode: str
    postgres_version: str | None = None
    database_bytes: int | None = None
    migration: str | None = Field(default=None, description="Huidige Alembic-revisie.")
    redis_version: str | None = None
    redis_memory_bytes: int | None = None
    themes: int | None = None
    versions: int | None = None
    disks: list[DiskInfo]
    backup_expected: bool = Field(
        default=False, description="cssthema-backup hoort te draaien (installatie zonder Docker)."
    )
    backup_at: datetime | None = Field(default=None, description="Laatste geslaagde back-up.")
    installed_at: datetime | None = Field(
        default=None,
        description="Wanneer de installatie begon (oudste gebruiker). Zonder back-up waarschuwt"
        " het dashboard pas als de eerste nachtelijke back-up had moeten lopen.",
    )
    backup_check_at: datetime | None = Field(
        default=None,
        description="Laatste geslaagde proefterugzetting (cssthema-backup controleren).",
    )
    backup_clusterforge: bool = Field(
        default=False,
        description="ClusterForge maakt de back-up (cssthema-ctl.sh backup): die controleert de"
        " dump, maar doet geen proefterugzetting.",
    )
    sso_enabled: bool = Field(default=False, description="Authentik staat aan als aanmeldweg.")
    sso_reachable: bool | None = Field(
        default=None, description="Authentik-discovery bereikbaar (null als Authentik uit staat)."
    )
    sso_ms: int | None = Field(default=None, description="Duur van die controle in ms.")
    sso_error: str | None = None


def disk_info(name: str, path: Path) -> DiskInfo:
    if not path.exists():
        return DiskInfo(name=name, path=str(path), exists=False)
    usage = shutil.disk_usage(path)
    return DiskInfo(
        name=name, path=str(path), exists=True, total_bytes=usage.total, free_bytes=usage.free
    )


def read_marker(path: Path) -> datetime | None:
    """Tijdstip uit een bestand van cssthema-backup (`date -Iseconds`), of None."""
    try:
        text_value = path.read_text(encoding="utf-8").strip()
    except OSError:
        return None
    try:
        return datetime.fromisoformat(text_value) if text_value else None
    except ValueError:
        return None


async def _database(session: AsyncSession) -> dict[str, Any]:
    async with asyncio.timeout(TIMEOUT_S):
        version = await session.scalar(text("SHOW server_version"))
        size = await session.scalar(text("SELECT pg_database_size(current_database())"))
        migration = await session.scalar(text("SELECT version_num FROM alembic_version LIMIT 1"))
        themes = await session.scalar(
            select(func.count()).select_from(Theme).where(Theme.deleted_at.is_(None))
        )
        versions = await session.scalar(select(func.count()).select_from(ThemeVersion))
        installed_at = await session.scalar(select(func.min(User.created_at)))
    return {
        "postgres_version": str(version).split(" ")[0] if version else None,
        "database_bytes": int(size) if size is not None else None,
        "migration": migration,
        "themes": themes,
        "versions": versions,
        "installed_at": installed_at,
    }


async def _redis(redis: Any) -> dict[str, Any]:
    async with asyncio.timeout(TIMEOUT_S):
        server = await redis.info("server")
        memory = await redis.info("memory")
    return {
        "redis_version": server.get("redis_version"),
        "redis_memory_bytes": memory.get("used_memory"),
    }


async def collect(
    session: AsyncSession,
    redis: Any,
    settings: Settings,
    sso_transport: httpx.AsyncBaseTransport | None = None,
) -> SystemInfo:
    values: dict[str, Any] = {}
    if settings.sso_enabled:
        async with oidc_login.client(sso_transport) as http:
            found = await oidc_login.probe(settings, http)
        values.update(sso_reachable=found.reachable, sso_ms=found.ms, sso_error=found.error)
    try:
        values.update(await _database(session))
    except Exception as exc:
        log.warning("system_info_database_failed", error=str(exc))
    try:
        values.update(await _redis(redis))
    except Exception as exc:
        log.warning("system_info_redis_failed", error=str(exc))
    disks = [
        disk_info("css-files", settings.css_files_dir),
        disk_info("storage", settings.storage_dir),
    ]
    build = over.build_info(settings)
    return SystemInfo(
        version=__version__,
        commit=build.commit,
        commit_short=build.commit_short,
        environment=settings.environment,
        python=platform.python_version(),
        auth_mode=settings.auth_mode,
        sso_enabled=settings.sso_enabled,
        disks=disks,
        backup_expected=settings.state_dir.is_dir(),
        backup_at=read_marker(settings.state_dir / "laatste-backup"),
        backup_check_at=read_marker(settings.state_dir / "laatste-controle"),
        backup_clusterforge=over.detect_install(settings).mode == "clusterforge",
        **values,
    )
