"""Huisstijl op alle hosts: per host de stapel thema's en scripts met de huisstijl erin.

Zuivere logica, zonder database: `plan_host` krijgt wat een host nu heeft (of niets) en geeft
wat hij met de huisstijl krijgt. De service (`services/huisstijl_service.py`) haalt de hosts op,
toont dat plan eerst (droge run) en past het pas toe na bevestiging.

Regels:
- `huisstijl` komt direct na `alg-kern` (of na `algemeen`); zonder een van beide komen
  `alg-kern` en `huisstijl` vooraan. Nooit `algemeen` erbij: de volledige stylesheet is traag.
- Herkent de host een app (eerste deel van de hostnaam), dan komt haar `hs-<app>` achteraan,
  met het framework dat ze nodig heeft (Proxmox: `alg-fw-extjs`).
- Wachtwoordkluizen (Vaultwarden, Vault-X) krijgen geen script.
- Authentik, de beheerpagina van NPM en pagina's met een eigen netwerk (allow, aiverslag, het
  dashboard en het CSS-domein) slaan we over, met de reden erbij.
- Opnieuw uitvoeren verandert niets meer (huisstijl en hs-* worden eerst weggehaald).
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass, field

from cssthema.domain.hosts import DEFAULT_HOST, MAX_STYLES

BASE = "huisstijl"
KERN = "alg-kern"
FULL = "algemeen"
# Licht/donker (B1): de lichte variant komt als laatste in de stapel.
LIGHT_STYLES = {"auto": "alg-var-auto", "licht": "alg-var-licht"}
APP_PREFIX = "hs-"


@dataclass(frozen=True)
class App:
    key: str
    label: str
    styles: tuple[str, ...] = ()
    frameworks: tuple[str, ...] = ()
    script: bool = True
    skip: str | None = None


# Volgorde telt: de eerste die past, wint (proxmoxbackup vóór proxmox).
_APPS: tuple[tuple[re.Pattern[str], App], ...] = tuple(
    (re.compile(pattern), app)
    for pattern, app in (
        (
            r"(authentik|auth|sso)",
            App(
                "authentik",
                "Authentik",
                skip="Authentik krijgt nooit de NPM-regel: plak hs-authentik.css in Authentik bij "
                "Brands > Custom CSS.",
            ),
        ),
        (
            r"(nginx|npm)\d*",
            App(
                "nginx-proxy-manager",
                "Nginx Proxy Manager",
                skip="Beheerpagina van NPM: nooit de regel. De huisstijl kan via Stylus in je "
                "browser (uitleg in hs-nginx-proxy-manager.css).",
            ),
        ),
        (
            r"(allow|aiverslag|cssthema|css)",
            App("eigen", "Eigen pagina", skip="Heeft een eigen stijl en netwerk."),
        ),
        (
            r"(pi)?(proxmoxbackup|pbs)\d*",
            App(
                "proxmox-backup",
                "Proxmox Backup Server",
                styles=("hs-proxmox", "hs-proxmox-backup"),
                frameworks=("alg-fw-extjs",),
            ),
        ),
        (
            r"(proxmox|pve)\d*",
            App("proxmox", "Proxmox VE", styles=("hs-proxmox",), frameworks=("alg-fw-extjs",)),
        ),
        (r"(firewall|opnsense)\d*", App("opnsense", "OPNsense", styles=("hs-opnsense",))),
        (
            r"(uptimekuma|uptime-kuma|uptime|status)",
            App("uptime-kuma", "Uptime Kuma", styles=("hs-uptime-kuma",)),
        ),
        (r"vault-?x", App("vaultx", "Vault-X", styles=("hs-vaultx",), script=False)),
        (r"(vaultwarden|bitwarden|vault)", App("vaultwarden", "Vaultwarden", script=False)),
        (
            r"(plex|jellyfin|emby|tautulli|jellyseerr|overseerr|sonarr|radarr|lidarr|readarr|prowlarr|bazarr|"
            r"photoprism|immich|navidrome|audiobookshelf|metube|threadfin)\d*",
            App("media", "Media-platform", styles=("hs-media",)),
        ),
        (r"clusterforge", App("clusterforge", "ClusterForge", styles=("hs-clusterforge",))),
        (r"(www|homepage)", App("www", "Homepage", styles=("hs-www",))),
    )
)


def app_for(hostname: str) -> App | None:
    """De app van een host, aan het eerste deel van de naam (`proxmox100.x.be` -> Proxmox)."""
    if hostname == DEFAULT_HOST:
        return None
    first = hostname.split(".", 1)[0].lower()
    for pattern, app in _APPS:
        if pattern.fullmatch(first):
            return app
    return None


def theme_files() -> set[str]:
    """Alle namen die de huisstijl zelf meebrengt (themes/huisstijl/)."""
    names = {BASE}
    for _, app in _APPS:
        names.update(app.styles)
    return names


@dataclass
class Stack:
    styles: list[str] = field(default_factory=list)
    scripts: list[str] = field(default_factory=list)


@dataclass
class HostPlan:
    hostname: str
    action: str  # create | update | unchanged | skip
    app: str | None
    before: Stack | None
    after: Stack | None
    reason: str | None = None


def _without_huisstijl(styles: Sequence[str]) -> list[str]:
    return [name for name in styles if name != BASE and not name.startswith(APP_PREFIX)]


def apply_to(stack: Stack, app: App | None, light: str | None = None) -> Stack:
    """De stapel met de huisstijl erin (ook goed als hij er al in zat).

    `light`: None laat een lichte variant staan zoals hij is; "auto" (volgens het toestel) of
    "licht" (altijd) zet die variant als laatste; "uit" haalt hem weg.
    """
    styles = _without_huisstijl(stack.styles)
    variant = next((n for n in styles if n in LIGHT_STYLES.values()), None)
    if light is not None:
        variant = LIGHT_STYLES.get(light)
    styles = [n for n in styles if n not in LIGHT_STYLES.values()]
    if KERN in styles:
        anchor = styles.index(KERN) + 1
    elif FULL in styles:
        anchor = styles.index(FULL) + 1
    else:
        styles.insert(0, KERN)
        anchor = 1
    styles.insert(anchor, BASE)
    if app is not None:
        if FULL not in styles:
            missing = [fw for fw in app.frameworks if fw not in styles]
            styles[anchor + 1 : anchor + 1] = missing
        styles.extend(name for name in app.styles if name not in styles)
    if variant is not None:
        styles.append(variant)
    scripts = list(stack.scripts)
    if app is not None and not app.script:
        scripts = []
    return Stack(styles=styles, scripts=scripts)


def plan_host(
    hostname: str,
    *,
    current: Stack | None,
    enabled: bool = True,
    baseline: Stack | None = None,
    default: Stack | None = None,
    excluded: bool = False,
    light: str | None = None,
) -> HostPlan:
    """Plan voor één host.

    `current`: de koppeling nu (None: geen eigen koppeling). `baseline`: de stapel uit
    themes/hosts-modules.conf voor deze host. `default`: de stapel van `*`, voor een host zonder
    beide. `excluded`: DASHBOARD_HOST, CSS-domein of EXCLUDED_HOSTS.
    """
    app = app_for(hostname)
    label = app.label if app else None

    def skip(reason: str) -> HostPlan:
        return HostPlan(hostname, "skip", label, current, None, reason)

    if excluded:
        return skip("Krijgt nooit iets (dashboard, CSS-domein of EXCLUDED_HOSTS).")
    if app is not None and app.skip:
        return skip(app.skip)
    if current is not None and not enabled:
        return skip("Koppeling staat uit.")
    if current is not None and not current.styles:
        return skip("Koppeling zonder thema's (bewust leeg); pas hem zelf aan.")
    start = current or baseline or default or Stack()
    after = apply_to(start, app, light)
    if len(after.styles) > MAX_STYLES:
        return skip(f"Meer dan {MAX_STYLES} thema's met de huisstijl erbij.")
    if current is None:
        return HostPlan(hostname, "create", label, None, after)
    if after.styles == current.styles and after.scripts == current.scripts:
        return HostPlan(hostname, "unchanged", label, current, after)
    return HostPlan(hostname, "update", label, current, after)


def wants_binding(hostname: str) -> bool:
    """Een dienst zonder koppeling krijgt er alleen een als de huisstijl een app-thema heeft."""
    app = app_for(hostname)
    return app is not None and app.skip is None and bool(app.styles or not app.script)


def plan_removal(hostname: str, *, current: Stack, enabled: bool = True) -> HostPlan:
    """De huisstijl weer weghalen: `huisstijl` en elke `hs-*` uit de stapel; de rest (ook een
    framework dat de huisstijl erbij zette, en scripts) blijft zoals hij is."""
    app = app_for(hostname)
    label = app.label if app else None
    styles = _without_huisstijl(current.styles)
    if styles == list(current.styles):
        return HostPlan(hostname, "unchanged", label, current, current)
    if not enabled:
        return HostPlan(hostname, "skip", label, current, None, "Koppeling staat uit.")
    return HostPlan(hostname, "update", label, current, Stack(styles, list(current.scripts)))
