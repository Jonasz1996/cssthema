"""Huisstijl op alle hosts (knop op de pagina Hosts): droge run, daarna toepassen.

De planning staat in `cssthema.domain.huisstijl`. Hier: welke hosts meedoen (eigen koppelingen,
de hosts uit themes/hosts-modules.conf en diensten met een huisstijl-app), welke thema's nog
ontbreken (die publiceren we bij toepassen uit themes/), en het toepassen zelf.
"""

from pathlib import Path

from starlette.concurrency import run_in_threadpool

from cssthema.db.models import HostBinding
from cssthema.domain import hosts as host_domain
from cssthema.domain import huisstijl as domain
from cssthema.logging import get_logger
from cssthema.repositories import hosts as host_repo
from cssthema.repositories import themes as theme_repo
from cssthema.schemas import hosts as schemas
from cssthema.services import audit, import_export, script_files
from cssthema.services.context import ServiceContext
from cssthema.services.host_service import _is_file, _style_exists

log = get_logger(__name__)

# Waar een thema-naam in de repo staat, in deze volgorde. De eigen thema's (eigen-<app>) en hun
# kleurvarianten (eigen-var-*) staan er ook bij, zodat ze bij een update en bij een kleurkeuze op
# Hosts net zo vanzelf meekomen als de alg-var-*.
_STYLE_DIRS = ("huisstijl", "modules", "apps", "varianten", "eigen", "eigen/varianten")
# En de scripts: algemeen.js bovenaan, eigen-gloed.js en de effecten (eff-*.js) in hun map.
_SCRIPT_DIRS = ("", "eigen", "effecten")
_BASELINE = "hosts-modules.conf"
_MAX_FILE = 4 * 1024 * 1024


def _read(path: Path) -> bytes | None:
    try:
        if path.is_file() and path.stat().st_size <= _MAX_FILE:
            return path.read_bytes()
    except OSError:
        return None
    return None


def _repo_style(themes_dir: Path, name: str) -> Path | None:
    for sub in _STYLE_DIRS:
        path = themes_dir / sub / f"{name}.css"
        if path.is_file():
            return path
    return None


def _repo_script(themes_dir: Path, name: str) -> Path | None:
    for sub in _SCRIPT_DIRS:
        path = themes_dir / sub / f"{name}.js"
        if path.is_file():
            return path
    return None


def _baseline(themes_dir: Path) -> dict[str, domain.Stack]:
    raw = _read(themes_dir / _BASELINE)
    if raw is None:
        return {}
    hosts, _ = host_domain.parse_npm_config(raw.decode("utf-8", "replace"))
    return {h.hostname: domain.Stack(list(h.styles), list(h.scripts)) for h in hosts}


def _stack(binding: HostBinding) -> domain.Stack:
    return domain.Stack([str(n) for n in binding.styles], [str(n) for n in binding.scripts])


def _view(plan: domain.HostPlan) -> schemas.HuisstijlHost:
    def stack(value: domain.Stack | None) -> schemas.HuisstijlStack | None:
        if value is None:
            return None
        return schemas.HuisstijlStack(styles=list(value.styles), scripts=list(value.scripts))

    return schemas.HuisstijlHost(
        hostname=plan.hostname,
        action=plan.action,
        app=plan.app,
        before=stack(plan.before),
        after=stack(plan.after),
        reason=plan.reason,
    )


async def _plans(
    ctx: ServiceContext, extra: list[str] | None = None, light: str | None = None
) -> tuple[list[domain.HostPlan], dict[str, HostBinding]]:
    themes_dir = ctx.settings.themes_dir
    bindings = {b.hostname: b for b in await host_repo.list_bindings(ctx.session)}
    baseline = await run_in_threadpool(_baseline, themes_dir)
    services = await host_repo.service_hostnames(ctx.session)
    excluded = ctx.settings.never_inject_hosts

    default_binding = bindings.get(host_domain.DEFAULT_HOST)
    default = (
        _stack(default_binding)
        if default_binding is not None
        else baseline.get(host_domain.DEFAULT_HOST)
    )
    wanted = {s for s in [*services, *(extra or [])] if domain.wants_binding(s)}
    names = set(bindings) | set(baseline) | wanted
    if host_domain.DEFAULT_HOST in names:
        names.discard(host_domain.DEFAULT_HOST)
        ordered = [host_domain.DEFAULT_HOST, *sorted(names)]
    else:
        ordered = sorted(names)

    plans = []
    for hostname in ordered:
        binding = bindings.get(hostname)
        plans.append(
            domain.plan_host(
                hostname,
                current=_stack(binding) if binding is not None else None,
                enabled=binding.enabled if binding is not None else True,
                baseline=baseline.get(hostname),
                default=default,
                excluded=hostname in excluded,
                light=light,
            )
        )
    return plans, bindings


async def _availability(
    ctx: ServiceContext, plans: list[domain.HostPlan]
) -> tuple[list[str], list[str], dict[str, Path]]:
    """(te publiceren, ontbrekend, bronbestand per te publiceren naam). Scripts als `x.js`."""
    themes_dir = ctx.settings.themes_dir
    css_dir = ctx.settings.css_files_dir
    styles: set[str] = set()
    scripts: set[str] = set()
    for plan in plans:
        if plan.action in ("create", "update") and plan.after is not None:
            styles.update(plan.after.styles)
            scripts.update(plan.after.scripts)
    publish: list[str] = []
    missing: list[str] = []
    sources: dict[str, Path] = {}
    for name in sorted(styles):
        if await _style_exists(ctx.delivery, css_dir, name):
            continue
        source = await run_in_threadpool(_repo_style, themes_dir, name)
        if source is None:
            missing.append(name)
        else:
            publish.append(name)
            sources[name] = source
    for name in sorted(scripts):
        if await run_in_threadpool(_is_file, css_dir / f"{name}.js"):
            continue
        script = await run_in_threadpool(_repo_script, themes_dir, name)
        label = f"{name}.js"
        if script is not None:
            publish.append(label)
            sources[label] = script
        else:
            missing.append(label)
    return publish, missing, sources


async def _publish(ctx: ServiceContext, sources: dict[str, Path]) -> None:
    for label, path in sources.items():
        data = await run_in_threadpool(_read, path)
        if data is None:
            continue
        if label.endswith(".js"):
            await script_files.upload_script(
                ctx, filename=label, data=data, name=label[: -len(".js")], replace=False
            )
        else:
            await import_export.import_upload(
                ctx,
                filename=f"{label}.css",
                data=data,
                on_conflict="new_version",
                publish=True,
                name=label,
            )


async def run(ctx: ServiceContext, data: schemas.HuisstijlRequest) -> schemas.HuisstijlPlan:
    if data.remove:
        bindings = {b.hostname: b for b in await host_repo.list_bindings(ctx.session)}
        plans = [
            domain.plan_removal(name, current=_stack(b), enabled=b.enabled)
            for name, b in sorted(bindings.items(), key=lambda kv: (kv[0] != "*", kv[0]))
        ]
    else:
        plans, bindings = await _plans(ctx, data.extra_hostnames, data.light)
    if data.apply and data.hostnames is not None:
        chosen = set(data.hostnames)
        plans = [p for p in plans if p.hostname in chosen]
    publish: list[str] = []
    missing: list[str] = []
    sources: dict[str, Path] = {}
    if not data.remove:
        publish, missing, sources = await _availability(ctx, plans)
    if not data.apply:
        return schemas.HuisstijlPlan(
            applied=False, hosts=[_view(p) for p in plans], publish=publish, missing=missing
        )

    # Eerst de thema's, zodat geen host even naar een ontbrekend thema wijst.
    await _publish(ctx, sources)
    changed: list[str] = []
    for plan in plans:
        if plan.after is None or plan.action not in ("create", "update"):
            continue
        binding = bindings.get(plan.hostname)
        if binding is None:
            ctx.session.add(
                HostBinding(
                    hostname=plan.hostname,
                    styles=plan.after.styles,
                    scripts=plan.after.scripts,
                    note="Huisstijl",
                )
            )
        else:
            binding.styles = plan.after.styles
            binding.scripts = plan.after.scripts
        changed.append(plan.hostname)
    if changed or publish:
        audit.record(
            ctx,
            "host.huisstijl",
            entity_type="host",
            entity_id=None,
            changes={
                "hosts": len(changed),
                "published": publish,
                "remove": data.remove,
                "light": data.light,
            },
        )
    await ctx.session.commit()
    ctx.delivery.refresh_hosts_later(changed)
    log.info("huisstijl_applied", hosts=len(changed), published=len(publish))
    return schemas.HuisstijlPlan(
        applied=True, hosts=[_view(p) for p in plans], publish=publish, missing=missing
    )


# --- themapakket (B4) ----------------------------------------------------------------------

PACKAGE_FILENAME = "cssthema-themapakket.zip"
_PACKAGE_README = """cssthema-themapakket: de huisstijl voor plekken waar de NPM-regel niet komt
==========================================================================

authentik/custom.css
  Het inlogscherm en het beheer van Authentik. Authentik > Admin interface > System >
  Brands > (jouw brand) > Edit > Other global settings > Custom CSS: plak de inhoud.

authentik/cssthema-brand-blueprint.yaml
  Hetzelfde zonder plakken (Authentik 2025.4 of nieuwer): Customization > Blueprints >
  Create, of het bestand in de blueprints-map van Authentik. Zet custom.css in de brand
  "authentik-default"; een andere brand: pas brand_domain bovenaan aan.

authentik/email/*.html
  E-mails van Authentik (wachtwoord vergeten, account bevestigen, uitnodiging).
  1. Kopieer de .html-bestanden naar de map die in de Authentik-container op /templates
     gekoppeld is (docker compose: ./custom-templates:/templates, bij server en worker).
  2. Herstart de worker van Authentik.
  3. Flows and Stages > Stages > (je e-mailstage) > Edit > Template: kies de cssthema-template.
  4. Test met "Wachtwoord vergeten" op het inlogscherm.

nginx-proxy-manager/stylus.css
  Het beheer van NPM zelf (krijgt nooit de regel): in de browserextensie Stylus een nieuwe
  stijl voor je NPM-adres met deze inhoud.

Meer uitleg: themes/huisstijl/README.nl.md in de cssthema-repo. In het Engels: README.txt.
"""

_PACKAGE_README_EN = """cssthema theme package: the house style where the NPM rule does not reach
========================================================================

authentik/custom.css
  The login screen and the admin interface of Authentik. Authentik > Admin interface >
  System > Brands > (your brand) > Edit > Other global settings > Custom CSS: paste the
  contents.

authentik/cssthema-brand-blueprint.yaml
  The same without pasting (Authentik 2025.4 or newer): Customization > Blueprints > Create,
  or put the file in Authentik's blueprints folder. It sets custom.css on the brand
  "authentik-default"; for another brand, change brand_domain at the top.

authentik/email/*.html
  Emails from Authentik (password reset, account confirmation, invitation), in English and
  Dutch (cssthema-password-reset.html, cssthema-wachtwoord-vergeten.html, ...).
  1. Copy the .html files to the folder mounted on /templates in the Authentik container
     (docker compose: ./custom-templates:/templates, for server and worker).
  2. Restart the Authentik worker.
  3. Flows and Stages > Stages > (your email stage) > Edit > Template: choose the cssthema
     template.
  4. Test with "Forgot password" on the login screen.

nginx-proxy-manager/stylus.css
  The admin interface of NPM itself (never gets the rule): in the Stylus browser extension,
  a new style for your NPM address with these contents.

More: themes/huisstijl/README.md in the cssthema repository. In Dutch: LEESMIJ.txt.
"""


def build_package(themes_dir: Path) -> bytes:
    """Zip met CSS en e-mailtemplates voor Authentik en NPM (wat de NPM-regel niet bereikt)."""
    import io
    import zipfile

    files: dict[str, Path] = {
        "authentik/custom.css": themes_dir / "huisstijl" / "hs-authentik.css",
        "nginx-proxy-manager/stylus.css": themes_dir / "huisstijl" / "hs-nginx-proxy-manager.css",
    }
    email_dir = themes_dir / "pakket" / "authentik" / "email"
    if email_dir.is_dir():
        for path in sorted(email_dir.glob("*.html")):
            files[f"authentik/email/{path.name}"] = path
    blueprint = themes_dir / "pakket" / "authentik" / "cssthema-brand-blueprint.yaml"
    if blueprint.is_file():
        files["authentik/cssthema-brand-blueprint.yaml"] = blueprint
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("LEESMIJ.txt", _PACKAGE_README)
        archive.writestr("README.txt", _PACKAGE_README_EN)
        for name, path in files.items():
            data = _read(path)
            if data is not None:
                archive.writestr(name, data)
    return buffer.getvalue()


async def package(ctx: ServiceContext) -> bytes:
    return await run_in_threadpool(build_package, ctx.settings.themes_dir)


# Voorbeeldgegevens voor de e-mailvoorbeelden (R2-4): zo ziet de mail eruit bij een gebruiker.
_EMAIL_SAMPLE = {
    "{{ url }}": "https://authentik.voorbeeld.be/if/flow/herstel/?flow_token=voorbeeld",
    "{{ user.name|default:user.username }}": "Jonas",
    "{{ expires|date:'d/m/Y H:i' }}": "01/12/2026 18:30",
    "{{ expires|date:'Y-m-d H:i' }}": "2026-12-01 18:30",
}


def email_previews(themes_dir: Path) -> list[schemas.EmailPreview]:
    """De e-mailtemplates van het themapakket, ingevuld met voorbeeldgegevens."""
    email_dir = themes_dir / "pakket" / "authentik" / "email"
    previews: list[schemas.EmailPreview] = []
    if not email_dir.is_dir():
        return previews
    for path in sorted(email_dir.glob("*.html")):
        data = _read(path)
        if data is None:
            continue
        html = data.decode("utf-8", "replace")
        for tag, value in _EMAIL_SAMPLE.items():
            html = html.replace(tag, value)
        previews.append(schemas.EmailPreview(name=path.name, html=html))
    return previews


async def emails(ctx: ServiceContext) -> list[schemas.EmailPreview]:
    return await run_in_threadpool(email_previews, ctx.settings.themes_dir)


# --- Z4: repo-thema's die anders zijn dan live ------------------------------------------------


def _normalise(css: str) -> str:
    return "\n".join(line.rstrip() for line in css.lstrip("﻿").splitlines()).strip()


def _repo_styles(themes_dir: Path) -> dict[str, tuple[str, str]]:
    """Naam → (pad ten opzichte van themes/, inhoud) van de CSS-thema's in de repo."""
    out: dict[str, tuple[str, str]] = {}
    for sub in _STYLE_DIRS:
        folder = themes_dir / sub
        if not folder.is_dir():
            continue
        for path in sorted(folder.glob("*.css")):
            raw = _read(path)
            if raw is not None and path.stem not in out:
                out[path.stem] = (f"{sub}/{path.name}", raw.decode("utf-8", "replace"))
    return out


async def repo_updates(ctx: ServiceContext) -> list[schemas.RepoThemeUpdate]:
    """Thema's uit de repo die op de server bestaan en een andere live versie hebben.

    Een repo-thema dat nog niet op de server staat, komt via Huisstijl op alle hosts; dit gaat
    alleen over thema's die al bestaan en daardoor bij een update van cssthema bleven staan.
    """
    repo = await run_in_threadpool(_repo_styles, ctx.settings.themes_dir)
    live = await theme_repo.live_sources(ctx.session, list(repo))
    out: list[schemas.RepoThemeUpdate] = []
    for slug, (source, css) in sorted(repo.items()):
        item = live.get(slug)
        if item is None or _normalise(item.css_source) == _normalise(css):
            continue
        out.append(
            schemas.RepoThemeUpdate(
                slug=slug,
                theme_id=item.theme_id,
                live_version=item.version_number,
                source=source,
                draft_dirty=item.draft_dirty,
            )
        )
    return out


async def apply_repo_updates(
    ctx: ServiceContext, slugs: list[str]
) -> list[schemas.RepoThemeUpdate]:
    """Publiceert de repo-versie van deze thema's als nieuwe versie (terug te draaien via
    Versies). Namen die niet (meer) anders zijn, worden overgeslagen."""
    wanted = set(slugs)
    todo = [item for item in await repo_updates(ctx) if item.slug in wanted]
    repo = await run_in_threadpool(_repo_styles, ctx.settings.themes_dir)
    for item in todo:
        source, css = repo[item.slug]
        await import_export.import_upload(
            ctx,
            filename=f"{item.slug}.css",
            data=css.encode(),
            on_conflict="new_version",
            publish=True,
            name=item.slug,
        )
        log.info("repo_theme_updated", slug=item.slug, source=source)
    return todo
