"""Pagina Themaset (plugin `themaset`): de gedeelde ct-themaset instellen.

Iedereen met een login ziet de thema's (met tokens, voor de WCAG-check) en de hosts; een Editor
of Admin stelt een host in, alleen een Admin het cookie-domein en het bronadres.
"""

from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Path, Request
from pydantic import BaseModel, Field

from cssthema import ctset
from cssthema.api.deps import CurrentUser, DbSession, client_ip
from cssthema.api.errors import Problem, ProblemError
from cssthema.api.v1.users import Admin
from cssthema.config import Settings
from cssthema.domain.hosts import HOSTNAME_RE
from cssthema.services import ctset_service

router = APIRouter(prefix="/themaset", tags=["themaset"])

Hostname = Annotated[str, Path(max_length=253)]


class CtThemeView(BaseModel):
    slug: str
    label: str
    description: str
    scheme: str = Field(description="dark of light")
    source: str = Field(description="ingebouwd of palet")
    tokens: dict[str, str] = Field(description="--ct-*-waarden zonder voorvoegsel")
    tokens_light: dict[str, str] | None = Field(
        default=None, description="Alleen auto: de waarden bij een licht systeem."
    )


class CtHost(BaseModel):
    hostname: str = Field(max_length=253)
    standaard: str = Field(default="", max_length=64, description="Leeg = standaard van de app.")
    vast: bool = Field(default=False, description="Gebruiker kan niet wisselen (data-vast).")
    adapter: str = Field(default="", max_length=64)
    extra_css: list[str] = Field(default_factory=list, max_length=ctset.MAX_EXTRA)
    extra_js: list[str] = Field(default_factory=list, max_length=ctset.MAX_EXTRA)
    alg: bool = Field(default=False, description="Ook de alg-*-stapel van de pagina Hosts.")


class CtHostInput(BaseModel):
    standaard: str = Field(default="", max_length=64)
    vast: bool = False
    adapter: str = Field(default="", max_length=64)
    extra_css: list[str] = Field(default_factory=list, max_length=ctset.MAX_EXTRA)
    extra_js: list[str] = Field(default_factory=list, max_length=ctset.MAX_EXTRA)
    alg: bool = False


class Themaset(BaseModel):
    domein: str = Field(description="Cookie-domein voor ct_thema (bv. .example.org); leeg = host.")
    bron: str = Field(description="Adres waar NPM /ct/ ophaalt; leeg = PUBLIC_BASE_URL.")
    bron_standaard: str = Field(description="PUBLIC_BASE_URL van deze installatie.")
    themes: list[CtThemeView]
    adapters: list[str]
    hosts: list[CtHost]


class ThemasetSettings(BaseModel):
    domein: str = Field(default="", max_length=253)
    bron: str = Field(default="", max_length=300)


class NpmFragment(BaseModel):
    hostname: str
    fragment: str


def _bad(detail: str) -> ProblemError:
    return ProblemError(422, "invalid_themaset", "Ongeldige instelling", detail=detail)


def _host_view(host: ctset.HostSetting) -> CtHost:
    return CtHost(**host.__dict__)


async def _view(request: Request, session: DbSession) -> Themaset:
    settings: Settings = request.app.state.settings
    config = await ctset_service.load_config(session)
    themes = await ctset_service.themes(session)
    return Themaset(
        domein=config.domein,
        bron=config.bron,
        bron_standaard=settings.public_base,
        themes=[
            CtThemeView(
                slug=t.slug,
                label=t.label,
                description=t.description,
                scheme=t.scheme,
                source=t.source,
                tokens=dict(t.tokens),
                tokens_light=dict(t.tokens_light) if t.tokens_light else None,
            )
            for t in themes
        ],
        adapters=await ctset_service.adapters(session),
        hosts=[_host_view(h) for _, h in sorted(config.hosts.items())],
    )


@router.get("", response_model=Themaset, operation_id="themaset_get")
async def get_themaset(request: Request, session: DbSession) -> Themaset:
    """Thema's (ingebouwd + paletten), adapters, instellingen en de hosts."""
    return await _view(request, session)


@router.put(
    "/instellingen",
    response_model=Themaset,
    operation_id="themaset_settings_update",
    responses={422: {"model": Problem, "description": "Ongeldig domein of adres"}},
)
async def update_settings(
    body: ThemasetSettings, request: Request, session: DbSession, user: Admin
) -> Themaset:
    """Cookie-domein en bronadres (alleen Admin)."""
    try:
        domein = ctset.check_domain(body.domein)
    except ctset.InvalidSettingError as exc:
        raise _bad(str(exc)) from exc
    bron = body.bron.strip().rstrip("/")
    if bron:
        parts = urlsplit(bron)
        if (
            parts.scheme not in ("http", "https")
            or not parts.hostname
            or parts.username
            or parts.password
            or parts.path
            or parts.query
            or parts.fragment
            or any(ch in bron for ch in "'\"; {}\\")
        ):
            raise _bad("Het bronadres is een http(s)-adres zonder pad, zoals http://198.51.100.10.")
    config = await ctset_service.load_config(session)
    config.domein, config.bron = domein, bron
    await ctset_service.save_config(
        session,
        config,
        actor=user.id,
        ip=client_ip(request),
        action="settings.themaset_updated",
        changes={"domein": domein, "bron": bron},
    )
    return await _view(request, session)


@router.put(
    "/hosts/{hostname}",
    response_model=Themaset,
    operation_id="themaset_host_put",
    responses={422: {"model": Problem, "description": "Onbekend thema, adapter of naam"}},
)
async def put_host(
    hostname: Hostname,
    body: CtHostInput,
    request: Request,
    session: DbSession,
    user: CurrentUser,
) -> Themaset:
    """Een host instellen (nieuw of wijzigen)."""
    themes = [t.slug for t in await ctset_service.themes(session)]
    adapters = await ctset_service.adapters(session)
    try:
        host = ctset.check_host(
            ctset.HostSetting(hostname=hostname, **body.model_dump()),
            themes=themes,
            adapters=adapters,
        )
    except ctset.InvalidSettingError as exc:
        raise _bad(str(exc)) from exc
    config = await ctset_service.load_config(session)
    config.hosts[host.hostname] = host
    await ctset_service.save_config(
        session,
        config,
        actor=user.id,
        ip=client_ip(request),
        action="themaset.host_updated",
        changes={"host": host.hostname, **body.model_dump()},
    )
    return await _view(request, session)


@router.delete("/hosts/{hostname}", response_model=Themaset, operation_id="themaset_host_delete")
async def delete_host(
    hostname: Hostname, request: Request, session: DbSession, user: CurrentUser
) -> Themaset:
    """Een host uit de themaset halen (het blok in NPM haal je zelf weg)."""
    config = await ctset_service.load_config(session)
    if config.hosts.pop(hostname.strip().lower(), None) is not None:
        await ctset_service.save_config(
            session,
            config,
            actor=user.id,
            ip=client_ip(request),
            action="themaset.host_deleted",
            changes={"host": hostname},
        )
    return await _view(request, session)


@router.get(
    "/hosts/{hostname}/npm",
    response_model=NpmFragment,
    operation_id="themaset_host_npm",
    responses={404: {"model": Problem, "description": "Host staat niet in de themaset"}},
)
async def host_npm(hostname: Hostname, request: Request, session: DbSession) -> NpmFragment:
    """Het blok voor NPM > Proxy Host > Advanced van deze host."""
    settings: Settings = request.app.state.settings
    name = hostname.strip().lower()
    config = await ctset_service.load_config(session)
    host = config.hosts.get(name) if HOSTNAME_RE.fullmatch(name) else None
    if host is None:
        raise ProblemError(
            404, "not_found", "Niet gevonden", detail=f"{hostname} staat niet in de themaset."
        )
    fragment = ctset.npm_fragment(
        host, domein=config.domein, bron=config.bron, public_base_url=settings.public_base
    )
    return NpmFragment(hostname=name, fragment=fragment)
