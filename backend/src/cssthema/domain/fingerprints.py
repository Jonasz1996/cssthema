"""Welke app staat op een pagina (fase 2.8): herkenning en bekende valkuilen per app.

Puur: werkt op de HTML (zonder scripts), de URL en de DOM-analyse. Elke app is een kleine
regel met tekens die alleen die app heeft (titel, classes, ids, meta, paden in links); de
eerste app met genoeg punten wint. Bij elke app staan de valkuilen voor wie er een thema voor
schrijft, zodat de editor ze kan tonen.

De sleutel (`proxmox`, `pbs`, `opnsense`, …) is vrij; `service_type` zet hem om naar het
`ServiceType` van de database als die bestaat (de tien doel-apps uit het ontwerp), anders
`generic`.
"""

import re
from dataclasses import dataclass, field

from cssthema.domain.dom_analysis import DomAnalysis


@dataclass(frozen=True)
class Fingerprint:
    key: str
    name: str
    # (regex op de kop van de HTML + URL, punten)
    patterns: tuple[tuple[str, int], ...]
    # classes of id's (exact) die punten geven
    classes: tuple[str, ...] = ()
    ids: tuple[str, ...] = ()
    pitfalls: tuple[str, ...] = ()
    root_selectors: tuple[str, ...] = ()


@dataclass
class Detection:
    key: str
    name: str
    score: int
    pitfalls: list[str] = field(default_factory=list)
    root_selectors: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, object]:
        return {
            "key": self.key,
            "name": self.name,
            "score": self.score,
            "pitfalls": self.pitfalls,
            "root_selectors": self.root_selectors,
        }


MIN_SCORE = 3

FINGERPRINTS: tuple[Fingerprint, ...] = (
    Fingerprint(
        "proxmox",
        "Proxmox VE",
        (
            (r"<title>[^<]*Proxmox Virtual Environment", 4),
            (r"pve2/(?:css|js)/", 4),
            (r":8006\b", 1),
        ),
        classes=("x-viewport", "x-panel", "x-grid"),
        pitfalls=(
            "ExtJS: bijna alles is .x-* en krijgt inline width/height; overschrijf kleuren, "
            "geen afmetingen.",
            "Veel panelen laden pas na het inloggen; de loginpagina toont alleen het venster.",
        ),
        root_selectors=(".x-body", ".x-viewport", ".x-panel-body", ".x-grid-item"),
    ),
    Fingerprint(
        "pbs",
        "Proxmox Backup Server",
        ((r"<title>[^<]*Proxmox Backup Server", 5), (r"proxmox-backup", 3), (r":8007\b", 1)),
        classes=("x-viewport", "x-panel"),
        pitfalls=("ExtJS zoals Proxmox VE: kleuren overschrijven, geen afmetingen.",),
        root_selectors=(".x-body", ".x-panel-body"),
    ),
    Fingerprint(
        "pdm",
        "Proxmox Datacenter Manager",
        ((r"<title>[^<]*Proxmox Datacenter Manager", 5),),
        pitfalls=("Rust/Yew-frontend (pwt-*): de pagina wordt met WebAssembly opgebouwd.",),
        root_selectors=(".pwt-viewport",),
    ),
    Fingerprint(
        "opnsense",
        "OPNsense",
        ((r"<title>[^<]*OPNsense", 4), (r"/ui/themes/opnsense/", 4)),
        classes=("page-head", "page-content-main"),
        pitfalls=(
            "Bootstrap 3 met een eigen thema; de webGUI zet een strikte CSP, test of het "
            "cross-origin bestand geladen wordt.",
        ),
        root_selectors=("body", ".page-content-main", ".navbar"),
    ),
    Fingerprint(
        "authentik",
        "authentik",
        ((r"<ak-(?:flow-executor|interface|stage)", 5), (r"/static/dist/", 1), (r"authentik", 2)),
        pitfalls=(
            "Bijna alles zit in Shadow DOM (web components ak-*): gewone selectors bereiken "
            "het niet. Gebruik de Custom CSS van het merk (Brand) of CSS-variabelen op :root.",
            "Staat in EXCLUDED_HOSTS: geen injectie via de regel.",
        ),
        root_selectors=(":root", "ak-flow-executor"),
    ),
    Fingerprint(
        "nginx-proxy-manager",
        "Nginx Proxy Manager",
        ((r"<title>[^<]*Nginx Proxy Manager", 5), (r":81\b", 1)),
        classes=("page", "page-main"),
        pitfalls=("Tabler/React; de beheerpagina zelf wordt niet geïnjecteerd (poort 81).",),
        root_selectors=(".page", ".card", ".navbar"),
    ),
    Fingerprint(
        "uptime-kuma",
        "Uptime Kuma",
        ((r"<title>[^<]*Uptime Kuma", 5), (r"uptime-kuma", 2)),
        classes=("shadow-box", "monitor-list"),
        pitfalls=(
            "Vue + Bootstrap, met een eigen dark mode (body.dark): zet je kleuren ook onder .dark.",
        ),
        root_selectors=("body", ".shadow-box", ".monitor-list"),
    ),
    Fingerprint(
        "nextcloud",
        "Nextcloud",
        ((r"<title>[^<]*Nextcloud", 4), (r"data-requesttoken", 3), (r"/core/css/", 2)),
        ids=("body-user", "body-login", "content"),
        pitfalls=(
            "Thema's werken via CSS-variabelen (--color-main-background, --color-primary-element"
            "); die overschrijven is robuuster dan selectors.",
            "Strikte CSP: het cross-origin bestand moet in style-src mogen.",
        ),
        root_selectors=(":root", "#body-user", "#content"),
    ),
    Fingerprint(
        "immich",
        "Immich",
        ((r"<title>[^<]*Immich", 5), (r"_app/immutable/", 2)),
        pitfalls=(
            "SvelteKit: classes als svelte-abc123 veranderen bij elke update; gebruik "
            "Tailwind-classes, ids en data-attributen.",
        ),
        root_selectors=("body", "#immich-app"),
    ),
    Fingerprint(
        "home-assistant",
        "Home Assistant",
        ((r"<home-assistant", 5), (r"<title>[^<]*Home Assistant", 4)),
        pitfalls=(
            "Vrijwel alles in Shadow DOM: CSS van buitenaf raakt alleen :root-variabelen. "
            "Gebruik een thema in YAML (frontend: themes) op dezelfde tokens.",
        ),
        root_selectors=(":root", "home-assistant"),
    ),
    Fingerprint(
        "grafana",
        "Grafana",
        ((r"<title>[^<]*Grafana", 4), (r"grafana_boot|window\.grafanaBootData", 4)),
        classes=("grafana-app",),
        pitfalls=(
            "React met emotion: classes als css-1abc2de veranderen bij updates; gebruik "
            "data-testid, aria-labels en vaste classes (.panel-container, .page-toolbar).",
        ),
        root_selectors=("body", ".grafana-app", ".panel-container"),
    ),
    Fingerprint(
        "unifi",
        "UniFi Network",
        ((r"<title>[^<]*UniFi", 5), (r"unifi", 2)),
        pitfalls=("React met gegenereerde classnamen; de app bouwt alles met JavaScript op.",),
        root_selectors=("body", "#root"),
    ),
    Fingerprint(
        "jellyfin",
        "Jellyfin",
        ((r"<title>[^<]*Jellyfin", 5), (r"jellyfin", 2)),
        classes=("skinHeader", "mainDrawer", "emby-button"),
        pitfalls=(
            "Jellyfin heeft eigen Custom CSS (Dashboard > Algemeen > Branding): betrouwbaarder "
            "dan injectie.",
        ),
        root_selectors=(".skinHeader", ".mainDrawer", ".backgroundContainer"),
    ),
    Fingerprint(
        "portainer",
        "Portainer",
        ((r"<title>[^<]*Portainer", 5), (r"ng-app=\"portainer\"", 4)),
        pitfalls=("AngularJS + React door elkaar; veel Tailwind-classes (th-*).",),
        root_selectors=("body", "#page-wrapper", ".widget"),
    ),
    Fingerprint(
        "vaultwarden",
        "Vaultwarden",
        ((r"<title>[^<]*(?:Vaultwarden|Bitwarden)", 5), (r"<app-root", 1)),
        pitfalls=(
            "Gevoelige app: alleen CSS, nooit het script (algemeen.js) laden.",
            "Angular; de CSP laat geen cross-origin bestanden toe: gebruik de same-origin "
            "/alg-thema/-route.",
        ),
        root_selectors=("body", "app-root"),
    ),
    Fingerprint(
        "pihole",
        "Pi-hole",
        ((r"<title>[^<]*Pi-hole", 5), (r"/admin/", 1)),
        classes=("main-sidebar", "content-wrapper"),
        pitfalls=("AdminLTE; weigert cross-origin bestanden: gebruik /alg-thema/.",),
        root_selectors=(".content-wrapper", ".main-sidebar", ".box"),
    ),
    Fingerprint(
        "qbittorrent",
        "qBittorrent",
        ((r"<title>[^<]*qBittorrent", 5),),
        pitfalls=("MooTools-WebUI met eigen CSP: cross-origin geweigerd, gebruik /alg-thema/.",),
        root_selectors=("#desktop", "#mochaToolbar"),
    ),
)

_SERVICE_TYPES = {
    "proxmox": "proxmox",
    "nextcloud": "nextcloud",
    "immich": "immich",
    "home-assistant": "home_assistant",
    "grafana": "grafana",
    "unifi": "unifi",
    "jellyfin": "jellyfin",
    "authentik": "authentik",
    "uptime-kuma": "uptime_kuma",
    "portainer": "portainer",
}


def service_type(key: str | None) -> str:
    """De waarde van `ServiceType` voor een herkende app (`generic` als er geen is)."""
    return _SERVICE_TYPES.get(key or "", "generic")


def detect(html: str, url: str = "", analysis: DomAnalysis | None = None) -> Detection | None:
    """De app met de meeste punten (minstens `MIN_SCORE`), of `None`."""
    head = (url + "\n" + html[:300_000]).lower()
    best: Detection | None = None
    for fp in FINGERPRINTS:
        score = sum(points for pattern, points in fp.patterns if re.search(pattern.lower(), head))
        if analysis is not None:
            score += sum(1 for c in fp.classes if analysis.classes.get(c))
            score += sum(1 for i in fp.ids if analysis.ids.get(i))
        if score >= MIN_SCORE and (best is None or score > best.score):
            best = Detection(fp.key, fp.name, score, list(fp.pitfalls), list(fp.root_selectors))
    return best
