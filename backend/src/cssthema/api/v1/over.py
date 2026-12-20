"""Beheer > Over & updates (plugin `updates`): versie, releases, links, zelfupdate en het
crashlog om een bug te melden (alleen Admin).

Zie cssthema.services.over en docs/ops/over-en-updates.md.
"""

import json
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field

from cssthema.api.deps import DbSession, client_ip
from cssthema.api.errors import Problem, ProblemError
from cssthema.api.v1.sso_settings import AdminSession
from cssthema.config import Settings
from cssthema.db.models import AuditLog
from cssthema.services import accounts, crashlog, over

router = APIRouter(prefix="/over", tags=["settings"])


class OverInfo(BaseModel):
    build: over.BuildInfo
    install: over.InstallInfo
    repo: str
    repo_source: over.Source
    api_url: str
    api_url_source: over.Source
    docs_url: str
    docs_url_source: over.Source
    coffee_url: str = Field(description="Buy me a coffee-link.")
    coffee_url_source: over.Source
    sponsor_url: str = Field(default="", description="GitHub Sponsors-link.")
    sponsor_url_source: over.Source = "standaard"
    prerelease: bool = Field(description="Ook prereleases tonen.")
    updated_at: datetime | None = None


class OverSettingsUpdate(BaseModel):
    repo: str = Field(default="", max_length=201, description="owner/naam; leeg = standaard.")
    api_url: str = Field(default="", max_length=300)
    docs_url: str = Field(default="", max_length=500)
    coffee_url: str = Field(default="", max_length=500, description="Leeg = standaardlink.")
    sponsor_url: str = Field(default="", max_length=500, description="Leeg = standaardlink.")
    prerelease: bool = False


class UpdateStart(BaseModel):
    tag: str = Field(max_length=60, description="De release-tag, bv. v1.2.0.")
    dry_run: bool = Field(
        default=False, description="Alleen controleren wat er zou gebeuren; verandert niets."
    )
    password: str = Field(max_length=200, description="Je wachtwoord, ter bevestiging.")
    code: str | None = Field(default=None, max_length=12, description="MFA-code, als ingesteld.")


def _root(request: Request) -> Path:
    """Wortel voor de herkenning van de installatie (tests zetten een tijdelijke map)."""
    return getattr(request.app.state, "install_root", Path("/"))


async def _info(request: Request, session: DbSession) -> OverInfo:
    settings: Settings = request.app.state.settings
    config = await over.load_config(session, settings)
    return OverInfo(
        build=over.build_info(settings),
        install=over.detect_install(settings, _root(request)),
        repo=config.repo,
        repo_source=config.repo_source,
        api_url=config.api_url,
        api_url_source=config.api_url_source,
        docs_url=config.docs_url,
        docs_url_source=config.docs_url_source,
        coffee_url=config.coffee_url,
        coffee_url_source=config.coffee_url_source,
        sponsor_url=config.sponsor_url,
        sponsor_url_source=config.sponsor_url_source,
        prerelease=config.prerelease,
    )


@router.get("", response_model=OverInfo, operation_id="over_get")
async def get_over(request: Request, session: DbSession, _: AdminSession) -> OverInfo:
    """Versie, commit en builddatum, wie de installatie beheert en de links."""
    return await _info(request, session)


@router.get("/releases", response_model=over.ReleaseCheck, operation_id="over_releases")
async def get_releases(
    request: Request, session: DbSession, _: AdminSession, vernieuwen: bool = False
) -> over.ReleaseCheck:
    """De releases op GitHub (één vraag per uur; `vernieuwen=true` vraagt opnieuw)."""
    settings: Settings = request.app.state.settings
    config = await over.load_config(session, settings)
    transport = getattr(request.app.state, "over_transport", None)
    return await over.check_releases(config, refresh=vernieuwen, transport=transport)


def _check_url(value: str, code: str) -> None:
    if value and not over.valid_url(value):
        raise ProblemError(
            422,
            "invalid_url",
            "Ongeldig adres",
            detail=f"{code}: http(s)://…",
        )


@router.put(
    "/instellingen",
    response_model=OverInfo,
    operation_id="over_settings_update",
    responses={422: {"model": Problem, "description": "Ongeldige repo of ongeldig adres"}},
)
async def update_settings(
    body: OverSettingsUpdate, request: Request, session: DbSession, user: AdminSession
) -> OverInfo:
    """Repo, API-basis, docs-, sponsor- en coffee-link bewaren. Wat in de omgeving staat, wint."""
    repo = body.repo.strip()
    if repo and not over.REPO_RE.match(repo):
        raise ProblemError(422, "invalid_repo", "Ongeldige repository", detail="owner/name")
    _check_url(body.api_url.strip(), "api_url")
    _check_url(body.docs_url.strip(), "docs_url")
    _check_url(body.coffee_url.strip(), "coffee_url")
    _check_url(body.sponsor_url.strip(), "sponsor_url")
    await over.save_config(
        session,
        repo=repo,
        api_url=body.api_url,
        docs_url=body.docs_url,
        coffee_url=body.coffee_url,
        sponsor_url=body.sponsor_url,
        prerelease=body.prerelease,
        actor=user.id,
    )
    session.add(
        AuditLog(
            actor_user_id=user.id,
            action="settings.over_updated",
            entity_type="setting",
            ip=client_ip(request),
            changes=body.model_dump(),
        )
    )
    await session.commit()
    return await _info(request, session)


@router.get("/update", response_model=over.UpdateStatus, operation_id="over_update_status")
async def get_update(request: Request, _: AdminSession) -> over.UpdateStatus:
    """Voortgang van de laatste zelfupdate (of `geen`)."""
    return over.update_status(request.app.state.settings)


@router.post(
    "/update",
    response_model=over.UpdateStatus,
    status_code=202,
    operation_id="over_update_start",
    responses={
        409: {"model": Problem, "description": "Hier geen zelfupdate, of er loopt er al een"},
        422: {"model": Problem, "description": "Ongeldige tag, wachtwoord of code"},
    },
)
async def start_update(
    body: UpdateStart, request: Request, session: DbSession, user: AdminSession
) -> over.UpdateStatus:
    """De zelfupdate starten (alleen installatie met install.sh, nooit onder ClusterForge).

    Vraagt je wachtwoord (en MFA-code) opnieuw. cssthema-update.service maakt eerst een
    back-up, werkt dan bij, controleert de gezondheid en zet bij een fout alles terug.
    """
    settings: Settings = request.app.state.settings
    install = over.detect_install(settings, _root(request))
    if not install.self_update:
        raise ProblemError(
            409,
            "self_update_unavailable",
            "Hier geen zelfupdate",
            detail=f"mode={install.mode}",
        )
    tag = body.tag.strip()
    if not over.TAG_RE.match(tag):
        raise ProblemError(422, "invalid_tag", "Ongeldige tag", detail="v1.2.3")
    await accounts.confirm_identity(session, user, body.password, body.code, ip=client_ip(request))
    try:
        status = await over.request_update_async(
            settings, tag=tag, dry_run=body.dry_run, by=user.email or ""
        )
    except over.UpdateBusyError as exc:
        raise ProblemError(409, "update_busy", "Er loopt al een update", detail=str(exc)) from exc
    except OSError as exc:
        raise ProblemError(
            409,
            "update_dir_unwritable",
            "Updateverzoek kan niet geschreven worden",
            detail=str(exc),
        ) from exc
    session.add(
        AuditLog(
            actor_user_id=user.id,
            action="system.update_requested",
            entity_type="system",
            ip=client_ip(request),
            changes={"tag": tag, "dry_run": body.dry_run, "from": over.build_info(settings).commit},
        )
    )
    await session.commit()
    return status


# --- crashlog ---------------------------------------------------------------------------------

# Zoveel fouten toont het dashboard; de export heeft ze allemaal.
CRASHLOG_SHOWN = 100


class CrashLog(BaseModel):
    enabled: bool = Field(description="Fouten van api en worker worden bijgehouden.")
    total: int = Field(description="Aantal bewaarde fouten (hoogstens 500 per proces).")
    entries: list[crashlog.CrashEntry] = Field(description="De nieuwste fouten (hoogstens 100).")


class CrashLogUpdate(BaseModel):
    enabled: bool


def _crashlog(settings: Settings) -> CrashLog:
    entries = crashlog.read_entries(settings.storage_dir)
    return CrashLog(
        enabled=crashlog.enabled(settings.storage_dir),
        total=len(entries),
        entries=entries[:CRASHLOG_SHOWN],
    )


@router.get("/crashlog", response_model=CrashLog, operation_id="over_crashlog")
async def get_crashlog(request: Request, _: AdminSession) -> CrashLog:
    """De fouten die api en worker logden (geheimen gemaskeerd), nieuwste eerst."""
    return _crashlog(request.app.state.settings)


@router.put("/crashlog", response_model=CrashLog, operation_id="over_crashlog_update")
async def update_crashlog(
    body: CrashLogUpdate, request: Request, session: DbSession, user: AdminSession
) -> CrashLog:
    """Het crashlog aan of uit zetten (voor api en worker samen)."""
    settings: Settings = request.app.state.settings
    try:
        crashlog.set_enabled(settings.storage_dir, body.enabled)
    except OSError as exc:
        raise ProblemError(
            409, "crashlog_unwritable", "Crashlog niet te wijzigen", detail=str(exc)
        ) from exc
    session.add(
        AuditLog(
            actor_user_id=user.id,
            action="settings.crashlog_updated",
            entity_type="setting",
            ip=client_ip(request),
            changes={"enabled": body.enabled},
        )
    )
    await session.commit()
    return _crashlog(settings)


@router.delete("/crashlog", response_model=CrashLog, operation_id="over_crashlog_clear")
async def clear_crashlog(request: Request, session: DbSession, user: AdminSession) -> CrashLog:
    """Alle bewaarde fouten weggooien (bv. na een bugmelding)."""
    settings: Settings = request.app.state.settings
    removed = crashlog.clear(settings.storage_dir)
    session.add(
        AuditLog(
            actor_user_id=user.id,
            action="settings.crashlog_cleared",
            entity_type="setting",
            ip=client_ip(request),
            changes={"files": removed},
        )
    )
    await session.commit()
    return _crashlog(settings)


@router.get(
    "/crashlog/export",
    response_class=Response,
    operation_id="over_crashlog_export",
    responses={200: {"content": {"application/json": {}}, "description": "Het crashlog"}},
)
async def export_crashlog(request: Request, _: AdminSession) -> Response:
    """Het crashlog als bestand voor een bugmelding: versie, installatie en alle fouten."""
    settings: Settings = request.app.state.settings
    build = over.build_info(settings)
    install = over.detect_install(settings, _root(request))
    now = datetime.now(UTC)
    body = {
        "cssthema_crashlog": 1,
        "exported_at": now.isoformat(timespec="seconds"),
        "build": build.model_dump(mode="json"),
        "install": {"mode": install.mode},
        "entries": [e.model_dump(mode="json") for e in crashlog.read_entries(settings.storage_dir)],
    }
    name = f"cssthema-crashlog-{now:%Y%m%d-%H%M}.json"
    return Response(
        json.dumps(body, ensure_ascii=False, indent=1),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="{name}"',
            "Cache-Control": "no-store",
        },
    )
