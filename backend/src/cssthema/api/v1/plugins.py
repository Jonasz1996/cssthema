"""Beheer > Plugins: optionele onderdelen aan- of uitzetten (cssthema.plugins)."""

from typing import Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from cssthema import locales, plugins
from cssthema.api.deps import DbSession, client_ip
from cssthema.api.errors import Problem, ProblemError
from cssthema.api.v1.sso_settings import AdminSession
from cssthema.api.v1.users import Admin
from cssthema.config import Settings

router = APIRouter(prefix="/plugins", tags=["settings"])


class PluginState(BaseModel):
    key: str
    title: str
    description: str
    enabled: bool
    experimental: bool = Field(default=False, description="Nog niet stabiel (label).")
    source: Literal["standaard", "dashboard", "omgeving"] = Field(
        description="omgeving: vast uit via PLUGINS_UIT (hier niet te wijzigen); dashboard: "
        "door een admin uitgezet; standaard: aan."
    )


class PluginUpdate(BaseModel):
    enabled: bool


async def _list(request: Request, session: DbSession) -> list[PluginState]:
    settings: Settings = request.app.state.settings
    forced = plugins.forced_off(settings)
    off = await plugins.disabled(session, settings)
    return [
        PluginState(
            key=plugin.key,
            title=locales.translate_current(plugin.title),
            description=locales.translate_current(plugin.description),
            enabled=plugin.key not in off,
            experimental=plugin.experimental,
            source="omgeving"
            if plugin.key in forced
            else ("dashboard" if plugin.key in off else "standaard"),
        )
        for plugin in plugins.PLUGINS
    ]


@router.get("", response_model=list[PluginState], operation_id="plugins_list")
async def list_plugins(request: Request, session: DbSession, _: Admin) -> list[PluginState]:
    """Alle plugins en of ze aan staan."""
    return await _list(request, session)


@router.get("/uit", response_model=list[str], operation_id="plugins_disabled")
async def disabled_plugins(request: Request, session: DbSession) -> list[str]:
    """Welke plugins uit staan, voor elke aangemelde gebruiker (het dashboard verbergt ze)."""
    return sorted(await plugins.disabled(session, request.app.state.settings))


@router.put(
    "/{key}",
    response_model=list[PluginState],
    operation_id="plugins_update",
    responses={
        404: {"model": Problem, "description": "Onbekende plugin"},
        409: {"model": Problem, "description": "Vast uit via PLUGINS_UIT"},
    },
)
async def update_plugin(
    key: str, body: PluginUpdate, request: Request, session: DbSession, user: AdminSession
) -> list[PluginState]:
    """Een plugin aan- of uitzetten. Geldt op alle nodes binnen 5 seconden."""
    settings: Settings = request.app.state.settings
    if key not in plugins.BY_KEY:
        raise ProblemError(404, "not_found", "Onbekende plugin", detail=key)
    if key in plugins.forced_off(settings):
        raise ProblemError(
            409,
            "plugin_uit_omgeving",
            "Vast uit via de omgeving",
            detail="PLUGINS_UIT in de env (ClusterForge of cssthema.env) zet deze plugin uit; "
            "haal hem daar weg om hem hier aan te zetten.",
        )
    await plugins.set_enabled(
        session, settings, key, body.enabled, actor=user.id, ip=client_ip(request)
    )
    return await _list(request, session)
