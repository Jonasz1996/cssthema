"""Beheer > Meldingen (ntfy): de plugin ntfy instellen en een testmelding sturen (alleen Admin).

Het token gaat er alleen in (versleuteld bewaard) en komt er nooit meer uit. Wat in de omgeving
staat (NTFY_URL, NTFY_TOKEN, NTFY_TOPIC van ClusterForge), wint en is hier alleen-lezen.
"""

from datetime import datetime
from typing import Literal
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from cssthema.api.deps import DbSession, client_ip
from cssthema.api.errors import Problem, ProblemError
from cssthema.api.v1.sso_settings import AdminSession
from cssthema.config import Settings
from cssthema.db.models import AuditLog
from cssthema.schemas.text import Translated
from cssthema.services import ntfy

router = APIRouter(prefix="/settings/ntfy", tags=["settings"])

Source = Literal["omgeving", "dashboard", "standaard", "geen"]


class OpenProblem(BaseModel):
    key: str
    title: str
    since: datetime | None = None


class NtfySettings(BaseModel):
    active: bool = Field(description="Gaan er meldingen weg (URL, topic en token ingevuld)?")
    url: str
    url_source: Source
    topic: str
    topic_source: Source
    token_set: bool = Field(description="Er is een token (nooit zelf getoond).")
    token_source: Source = Field(
        description="omgeving: NTFY_TOKEN van ClusterForge; dashboard: hier bewaard; geen."
    )
    token_ok: bool = Field(description="Het bewaarde token is leesbaar met de huidige sleutel.")
    min_priority: ntfy.Priority
    click_base: str = Field(description="Adres van het dashboard voor de link in een melding.")
    click_base_default: str = Field(description="Het adres waarop je het dashboard nu opent.")
    open_problems: list[OpenProblem] = Field(description="Gemeld en nog niet opgelost.")


class NtfySettingsUpdate(BaseModel):
    url: str = Field(default="", max_length=300)
    topic: str = Field(default="", max_length=64)
    min_priority: ntfy.Priority = "default"
    token: str | None = Field(
        default=None, max_length=500, description="Leeg of weggelaten: het token blijft staan."
    )
    clear_token: bool = Field(default=False, description="Het bewaarde token wissen.")
    click_base: str = Field(default="", max_length=300)


class NtfyTestResult(BaseModel):
    sent: bool
    error: Translated | None = None


def _origin(request: Request) -> str:
    return str(request.base_url).rstrip("/")


async def _view(request: Request, session: DbSession) -> NtfySettings:
    settings: Settings = request.app.state.settings
    config = await ntfy.load_config(session, settings)
    return NtfySettings(
        active=config.active,
        url=config.url,
        url_source=config.url_source,
        topic=config.topic,
        topic_source=config.topic_source,
        token_set=config.token_source != "geen",  # noqa: S105
        token_source=config.token_source,
        token_ok=config.token_ok,
        min_priority=config.min_priority,
        click_base=config.click_base,
        click_base_default=_origin(request),
        open_problems=[OpenProblem(**p) for p in await ntfy.open_problems(session)],
    )


def _check_url(value: str, field: str) -> None:
    if not value:
        return
    parts = urlsplit(value)
    if parts.scheme not in ("http", "https") or not parts.netloc or parts.query:
        raise ProblemError(
            422,
            "invalid_url",
            "Ongeldig adres",
            detail=f"{field} moet een http(s)-adres zijn, zoals http://198.51.100.10.",
        )


@router.get("", response_model=NtfySettings, operation_id="ntfy_settings_get")
async def get_ntfy(request: Request, session: DbSession, _: AdminSession) -> NtfySettings:
    """De instellingen van ntfy en de problemen die nog open staan (zonder het token)."""
    return await _view(request, session)


@router.put(
    "",
    response_model=NtfySettings,
    operation_id="ntfy_settings_update",
    responses={422: {"model": Problem, "description": "Ongeldig adres of topic"}},
)
async def update_ntfy(
    body: NtfySettingsUpdate, request: Request, session: DbSession, user: AdminSession
) -> NtfySettings:
    """Bewaren. Velden die uit de omgeving komen, gelden toch (de omgeving wint)."""
    settings: Settings = request.app.state.settings
    _check_url(body.url.strip(), "De URL")
    _check_url(body.click_base.strip(), "Het adres van het dashboard")
    if body.topic.strip() and not ntfy.valid_topic(body.topic.strip()):
        raise ProblemError(
            422,
            "invalid_topic",
            "Ongeldig topic",
            detail="Alleen letters, cijfers, - en _ (zoals cssthema).",
        )
    await ntfy.save_config(
        session,
        settings,
        url=body.url,
        topic=body.topic,
        min_priority=body.min_priority,
        token=body.token,
        clear_token=body.clear_token,
        click_base=body.click_base or _origin(request),
        actor=user.id,
    )
    changes: dict[str, object] = {
        "url": body.url.strip(),
        "topic": body.topic.strip(),
        "min_priority": body.min_priority,
    }
    if body.clear_token:
        changes["token"] = "gewist"  # noqa: S105
    elif body.token:
        changes["token"] = "gewijzigd"  # noqa: S105
    session.add(
        AuditLog(
            actor_user_id=user.id,
            action="settings.ntfy_updated",
            entity_type="setting",
            ip=client_ip(request),
            changes=changes,
        )
    )
    await session.commit()
    return await _view(request, session)


@router.post("/test", response_model=NtfyTestResult, operation_id="ntfy_test")
async def test_ntfy(request: Request, session: DbSession, _: AdminSession) -> NtfyTestResult:
    """Een testmelding sturen met de bewaarde instellingen (prioriteit 2 = info, geen ontdubbelen).

    Is er nog geen adres voor de link bewaard, dan onthoudt dit het adres van het dashboard.
    """
    settings: Settings = request.app.state.settings
    await ntfy.remember_click_base(session, _origin(request))
    config = await ntfy.load_config(session, settings)
    # Tests zetten een nep-ntfy op app.state.ntfy_transport.
    transport = getattr(request.app.state, "ntfy_transport", None)
    async with httpx.AsyncClient(transport=transport, timeout=ntfy.TIMEOUT_S) as http:
        sent, error = await ntfy.send(
            config,
            "cssthema: testmelding",
            "Meldingen van cssthema komen aan. Je krijgt alleen nog iets bij een probleem.",
            priority=ntfy.INFO,
            tags="white_check_mark,cssthema",
            path="/settings",
            http=http,
        )
    return NtfyTestResult(sent=sent, error=error)
