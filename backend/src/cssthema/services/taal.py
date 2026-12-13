"""Taal van het dashboard: per account (users.language) en een standaard per installatie.

De talen zelf zijn de vertaalbestanden van het dashboard (`frontend/src/locales/<taal>/`): een
taal toevoegen = die map toevoegen. De backend bewaart alleen een taalcode en kent de lijst niet.

Standaardtaal, in deze volgorde: `DEFAULT_LANGUAGE` in de omgeving, wat een admin in Beheer >
Systeem bewaarde (tabel `settings`, sleutel `taal`), anders Engels. Migratie 0008 bewaart
Nederlands voor installaties die al accounts hadden, zodat een update de taal niet wisselt.
"""

import re
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from cssthema.config import Settings
from cssthema.db.models import Setting

KEY = "taal"
FALLBACK = "en"
CODE_RE = re.compile(r"^[a-z]{2,3}(?:-[A-Z]{2})?$")


def valid(code: str) -> bool:
    return bool(CODE_RE.match(code))


async def _row(session: AsyncSession) -> Setting | None:
    stmt = select(Setting).where(Setting.key == KEY).execution_options(populate_existing=True)
    return (await session.execute(stmt)).scalar_one_or_none()


async def default_language(
    session: AsyncSession, settings: Settings
) -> tuple[str, Literal["omgeving", "dashboard", "standaard"]]:
    env = settings.default_language.strip()
    if env and valid(env):
        return env, "omgeving"
    try:
        row = await _row(session)
    except Exception:  # de meta-route mag nooit falen op de taal
        return FALLBACK, "standaard"
    stored = str((row.value or {}).get("standaard") or "") if row else ""
    if stored and valid(stored):
        return stored, "dashboard"
    return FALLBACK, "standaard"


async def save_default(session: AsyncSession, code: str, *, actor: Any) -> None:
    row = await _row(session)
    if row is None:
        session.add(Setting(key=KEY, value={"standaard": code}, updated_by=actor))
    else:
        row.value = {"standaard": code}
        row.updated_by = actor
    await session.commit()
