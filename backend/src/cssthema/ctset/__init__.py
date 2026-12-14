"""Gedeelde themaset (plugin `themaset`, 14/12): ct-tokens en ct-thema's voor alle eigen apps.

cssthema is de bron. Onder `/ct/` staan:

- `ct-tokens.css`: het schema (9 cssthema-kleuren + info, afgeleide tokens, achtergrond,
  glas, lettertypes, vorm en beweging), met de waarden van "donker";
- `ct-themas.css`: de 6 ingebouwde thema's (auto, donker, licht, hoog-contrast, wolk,
  terminal) en daarna elk palet van cssthema als extra thema;
- `themas/<slug>.css` en `themas/index.json`: hetzelfde per thema, plus de lijst;
- `ct-base.css`: optionele `.ct-*`-klassen voor nieuwe schermen;
- `demo.html` (+ `demo.css`, `demo.js`): een voorbeeldapp met themakiezer, om de set te proberen;
- `ct-thema.js`: kiest en onthoudt het thema (cookie `ct_thema`), met de voorrang
  vast > gebruiker > NPM > app;
- `adapters/<app>.css`: koppelt de eigen variabelen van een app aan de ct-tokens (de
  ingebouwde, plus elk gepubliceerd thema `ct-adapter-<app>`);
- `eigen/<naam>.css|.js`: een gepubliceerd thema of een script als extra.

NPM haalt dat per host op als `/_ct/` (zelfde origin, dus geen CSP-wijziging) en voegt de tags
in met één `sub_filter` vóór `</head>`; `npm_fragment()` maakt dat blok per host.

Puur: geen I/O behalve het lezen van de meegeleverde bestanden.
"""

import hashlib
import json
import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from functools import cache
from pathlib import Path
from typing import Any

import tinycss2
from tinycss2.ast import AtRule, Declaration, QualifiedRule

from cssthema import locales
from cssthema.domain.hosts import HOSTNAME_RE, SCRIPT_NAME_RE, STYLE_NAME_RE
from cssthema.domain.palettes.builtin import validate_tokens

FILES_DIR = Path(__file__).parent / "files"

BUILTIN_THEMES = ("auto", "donker", "licht", "hoog-contrast", "wolk", "terminal")
THEME_INFO: dict[str, tuple[str, str]] = {
    "auto": ("Auto", "Volgt het systeem: licht overdag, donker 's avonds."),
    "donker": ("Donker", "Neutraal donker, standaard voor alle apps."),
    "licht": ("Licht", "Licht thema voor overdag."),
    "hoog-contrast": ("Hoog contrast", "Maximaal leesbaar, dikke randen, geen effecten."),
    "wolk": ("Nachtwolk", "Diep nachtblauw met gloeiende wolk en glazen panelen."),
    "terminal": ("Terminal", "Zwart en grijs met monospace, zoals een terminal."),
}

# De 9 tokens van een cssthema-palet blijven; info is nieuw en valt terug op accent.
BASE_TOKENS = (
    "bg",
    "surface",
    "fg",
    "muted",
    "accent",
    "accent-fg",
    "success",
    "warning",
    "danger",
)
NEW_TOKENS = (
    "info",
    "bg-image",
    "panel-alpha",
    "blur",
    "font",
    "font-mono",
    "radius",
    "radius-sm",
    "shadow",
    "motion",
)
# Paletten van vóór de themaset noemen het lettertype `font-sans`.
PALETTE_ALIASES = {"font-sans": "font"}

STATIC_FILES = ("ct-tokens.css", "ct-base.css", "demo.html", "demo.css", "demo.js")
ADAPTER_PREFIX = "ct-adapter-"
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,62}$")
DOMAIN_RE = re.compile(
    r"^\.?(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$"
)
_LIST_MARK = re.compile(r"var LIJST = \[[^\]]*\]; /\*ct-lijst\*/")
_SELECTOR_SLUG = re.compile(r'data-ct-thema="([a-z0-9-]+)"')

MAX_EXTRA = 10
FRAGMENT_START = "# cssthema-ct"
FRAGMENT_END = "# /cssthema-ct"
PROXY_PREFIX = "/_ct"


# --- meegeleverde bestanden -----------------------------------------------------------------


@cache
def _read(name: str) -> str:
    return (FILES_DIR / name).read_text(encoding="utf-8")


def static_file(name: str) -> str | None:
    """`ct-tokens.css`, `ct-base.css` of de demopagina (`demo.html|.css|.js`); anders None."""
    return _read(name) if name in STATIC_FILES else None


@cache
def builtin_adapters() -> tuple[str, ...]:
    """De meegeleverde adapters (zonder `.css`, zonder het sjabloon)."""
    return tuple(
        sorted(
            path.stem
            for path in (FILES_DIR / "adapters").glob("*.css")
            if NAME_RE.fullmatch(path.stem)
        )
    )


def builtin_adapter(name: str) -> str | None:
    if name == "_sjabloon":
        return _read("adapters/_sjabloon.css")
    return _read(f"adapters/{name}.css") if name in builtin_adapters() else None


# --- thema's --------------------------------------------------------------------------------


@dataclass(frozen=True)
class CtTheme:
    slug: str
    label: str
    description: str
    scheme: str  # "dark" of "light"
    source: str  # "ingebouwd" of "palet"
    tokens: Mapping[str, str]
    # Alleen "auto": de waarden bij een licht systeem.
    tokens_light: Mapping[str, str] | None = None


def _declarations(content: Sequence[Any]) -> dict[str, str]:
    out: dict[str, str] = {}
    for item in tinycss2.parse_blocks_contents(content, skip_whitespace=True, skip_comments=True):
        if isinstance(item, Declaration) and item.name.startswith("--ct-"):
            out[item.name.removeprefix("--ct-")] = tinycss2.serialize(item.value).strip()
    return out


@cache
def _builtin_blocks() -> tuple[dict[str, dict[str, str]], dict[str, str]]:
    """Uit ct-themas.css: tokens per ingebouwd thema, en "auto" bij een licht systeem."""
    themes: dict[str, dict[str, str]] = {}
    auto_light: dict[str, str] = {}

    def visit(rules: Iterable[Any], *, light: bool) -> None:
        for rule in rules:
            if isinstance(rule, QualifiedRule):
                tokens = _declarations(rule.content)
                for slug in _SELECTOR_SLUG.findall(tinycss2.serialize(rule.prelude)):
                    if light:
                        auto_light.update(tokens)
                    else:
                        themes.setdefault(slug, {}).update(tokens)
            elif isinstance(rule, AtRule) and rule.lower_at_keyword == "media" and rule.content:
                prelude = tinycss2.serialize(rule.prelude)
                inner = tinycss2.parse_rule_list(
                    rule.content, skip_whitespace=True, skip_comments=True
                )
                visit(inner, light="light" in prelude)

    visit(
        tinycss2.parse_stylesheet(_read("ct-themas.css"), skip_whitespace=True, skip_comments=True),
        light=False,
    )
    return themes, auto_light


def builtin_themes() -> list[CtTheme]:
    themes, auto_light = _builtin_blocks()
    out = []
    for slug in BUILTIN_THEMES:
        tokens = themes[slug]
        label, description = THEME_INFO[slug]
        out.append(
            CtTheme(
                slug=slug,
                label=label,
                description=description,
                scheme="light" if slug == "licht" else "dark",
                source="ingebouwd",
                tokens=dict(tokens),
                tokens_light=dict(auto_light) if slug == "auto" else None,
            )
        )
    return out


def _luminance(value: str) -> float | None:
    match = re.fullmatch(r"#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?", value.strip())
    if not match:
        return None
    raw = match.group(1)
    if len(raw) == 3:
        raw = "".join(ch * 2 for ch in raw)
    channels = [int(raw[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def palette_slug(slug: str) -> str:
    """Een palet met de naam van een ingebouwd thema (bv. terminal) heet `palet-<slug>`."""
    return f"palet-{slug}" if slug in BUILTIN_THEMES else slug


def palette_theme(slug: str, name: str, tokens: Mapping[str, Any]) -> CtTheme | None:
    """Een cssthema-palet als ct-thema; None als het niet veilig in CSS past."""
    clean = {str(k): str(v) for k, v in tokens.items()}
    try:
        validate_tokens(clean)
    except ValueError:
        return None
    if not NAME_RE.fullmatch(slug):
        return None
    out: dict[str, str] = {}
    for key, value in clean.items():
        target = PALETTE_ALIASES.get(key, key)
        if target in out and key != target:
            continue  # `font` gaat voor `font-sans`
        out[target] = value.strip()
    if "accent" in out:
        out.setdefault("info", out["accent"])
    lum = _luminance(out.get("bg", ""))
    scheme = "light" if lum is not None and lum > 0.4 else "dark"
    return CtTheme(
        slug=palette_slug(slug),
        label=name,
        description="Palet uit cssthema.",
        scheme=scheme,
        source="palet",
        tokens=out,
    )


def all_themes(palettes: Iterable[tuple[str, str, Mapping[str, Any]]]) -> list[CtTheme]:
    """Ingebouwd eerst, dan de paletten (slug, naam, tokens) in de gegeven volgorde."""
    out = builtin_themes()
    seen = {theme.slug for theme in out}
    for slug, name, tokens in palettes:
        theme = palette_theme(slug, name, tokens)
        if theme is not None and theme.slug not in seen:
            seen.add(theme.slug)
            out.append(theme)
    return out


def _block(selector: str, theme: CtTheme, tokens: Mapping[str, str]) -> str:
    light = theme.scheme == "light"
    lines = [
        f"{selector} {{",
        f"  color-scheme: {theme.scheme};",
        f"  --ct-scheme-max: {'#000' if light else '#fff'};",
        f"  --ct-scheme-min: {'#fff' if light else '#000'};",
    ]
    lines += [
        f"  --ct-{name}: {value};"
        for name, value in tokens.items()
        if name not in ("scheme-max", "scheme-min")
    ]
    lines.append("}")
    return "\n".join(lines) + "\n"


def themes_css(themes: Sequence[CtTheme]) -> str:
    """ct-themas.css: de ingebouwde set (zoals meegeleverd) en daarna de paletten."""
    parts = [_read("ct-themas.css")]
    extra = [theme for theme in themes if theme.source == "palet"]
    if extra:
        parts.append("\n/* Paletten uit cssthema, als extra ct-thema */\n")
        for theme in extra:
            parts.append(_block(f':root[data-ct-thema="{theme.slug}"]', theme, theme.tokens))
    return "".join(parts)


def theme_css(theme: CtTheme) -> str:
    """themas/<slug>.css: één thema op `:root`, zonder attribuut (laden na ct-tokens.css)."""
    head = f"/* ct-thema {theme.slug} ({theme.label}): {theme.description} */\n"
    css = head + _block(":root", theme, theme.tokens)
    if theme.tokens_light:
        light = CtTheme(**{**theme.__dict__, "scheme": "light"})
        css += (
            "@media (prefers-color-scheme: light) {\n"
            + _block(":root", light, theme.tokens_light)
            + "}\n"
        )
    return css


def index_json(themes: Sequence[CtTheme]) -> str:
    data = {
        theme.slug: {
            "label": theme.label,
            "scheme": theme.scheme,
            "desc": theme.description,
            "bron": theme.source,
        }
        for theme in themes
    }
    return json.dumps(data, ensure_ascii=False, indent=1) + "\n"


def thema_js(slugs: Sequence[str]) -> str:
    """ct-thema.js met de lijst van alle thema's van deze installatie."""
    safe = [slug for slug in slugs if NAME_RE.fullmatch(slug)]
    return _LIST_MARK.sub(
        lambda _m: f"var LIJST = {json.dumps(safe)}; /*ct-lijst*/", _read("ct-thema.js"), count=1
    )


def etag(text: str) -> str:
    return '"' + hashlib.sha256(text.encode()).hexdigest()[:32] + '"'


# --- instellingen per host en het NPM-blok -------------------------------------------------


@dataclass
class HostSetting:
    hostname: str
    standaard: str = ""  # leeg = de standaard van de app zelf
    vast: bool = False
    adapter: str = ""
    extra_css: list[str] = field(default_factory=list)
    extra_js: list[str] = field(default_factory=list)
    # Ook de alg-*-stapel van de pagina Hosts laden (/host/$host.css en .js).
    alg: bool = False


@dataclass
class Config:
    domein: str = ""  # cookie-domein, bv. .example.org; leeg = alleen de host zelf
    bron: str = ""  # adres waar NPM /ct/ ophaalt; leeg = PUBLIC_BASE_URL
    hosts: dict[str, HostSetting] = field(default_factory=dict)

    def to_json(self) -> dict[str, Any]:
        return {
            "domein": self.domein,
            "bron": self.bron,
            "hosts": {name: host.__dict__ for name, host in sorted(self.hosts.items())},
        }

    @classmethod
    def from_json(cls, raw: Mapping[str, Any] | None) -> "Config":
        raw = raw or {}
        hosts: dict[str, HostSetting] = {}
        for name, value in (raw.get("hosts") or {}).items():
            if not isinstance(value, Mapping) or not HOSTNAME_RE.fullmatch(str(name)):
                continue
            hosts[str(name)] = HostSetting(
                hostname=str(name),
                standaard=str(value.get("standaard", "")),
                vast=bool(value.get("vast", False)),
                adapter=str(value.get("adapter", "")),
                extra_css=[str(x) for x in value.get("extra_css") or []],
                extra_js=[str(x) for x in value.get("extra_js") or []],
                alg=bool(value.get("alg", False)),
            )
        return cls(domein=str(raw.get("domein", "")), bron=str(raw.get("bron", "")), hosts=hosts)


class InvalidSettingError(ValueError):
    pass


def check_domain(value: str) -> str:
    value = value.strip().lower()
    if value and not DOMAIN_RE.fullmatch(value):
        raise InvalidSettingError(f"Ongeldig cookie-domein: {value}")
    return value


def check_host(host: HostSetting, *, themes: Iterable[str], adapters: Iterable[str]) -> HostSetting:
    """Gooit InvalidSettingError; geeft een opgeschoonde kopie terug."""
    hostname = host.hostname.strip().lower()
    if not HOSTNAME_RE.fullmatch(hostname):
        raise InvalidSettingError(f"Ongeldige hostnaam: {host.hostname}")
    if host.standaard and host.standaard not in set(themes):
        raise InvalidSettingError(f"Onbekend thema: {host.standaard}")
    if host.vast and not host.standaard:
        raise InvalidSettingError("Een vast thema vraagt een standaardthema.")
    if host.adapter and host.adapter not in set(adapters):
        raise InvalidSettingError(f"Onbekende adapter: {host.adapter}")
    css = [name.strip() for name in host.extra_css if name.strip()]
    js = [name.strip() for name in host.extra_js if name.strip()]
    if len(css) > MAX_EXTRA or len(js) > MAX_EXTRA:
        raise InvalidSettingError(f"Hoogstens {MAX_EXTRA} extra CSS- en JS-bestanden.")
    for name in css:
        if not STYLE_NAME_RE.fullmatch(name):
            raise InvalidSettingError(f"Ongeldige CSS-naam: {name}")
    for name in js:
        if not SCRIPT_NAME_RE.fullmatch(name):
            raise InvalidSettingError(f"Ongeldige scriptnaam: {name}")
    return HostSetting(
        hostname=hostname,
        standaard=host.standaard,
        vast=host.vast,
        adapter=host.adapter,
        extra_css=list(dict.fromkeys(css)),
        extra_js=list(dict.fromkeys(js)),
        alg=host.alg,
    )


# Zelfde regels als het vaste blok van de pagina Hosts (domain/hosts.py): Accept-Encoding leeg
# voor HTML, via headers-more (werkt in NPM ook naast zijn eigen `location /`).
_ACCEPT_ENCODING_LINES = (
    "set $ct_ae $http_accept_encoding;\n"
    'if ($http_accept ~* "text/html") { set $ct_ae ""; }\n'
    'more_set_input_headers "Accept-Encoding: $ct_ae";\n'
)


def tags(host: HostSetting, *, domein: str, public_base_url: str) -> str:
    """De HTML die NPM vóór `</head>` zet (zonder `</head>`)."""
    p = PROXY_PREFIX
    out = [
        f'<link rel="stylesheet" href="{p}/ct-tokens.css">',
        f'<link rel="stylesheet" href="{p}/ct-themas.css">',
    ]
    if host.adapter:
        out.append(f'<link rel="stylesheet" href="{p}/adapters/{host.adapter}.css">')
    out += [f'<link rel="stylesheet" href="{p}/eigen/{name}.css">' for name in host.extra_css]
    attrs = ' data-bron="npm"'
    if domein:
        attrs += f' data-domein="{domein}"'
    if host.standaard:
        attrs += f' data-standaard="{host.standaard}"'
    if host.vast:
        attrs += ' data-vast="1"'
    out.append(f'<script src="{p}/ct-thema.js"{attrs}></script>')
    out += [f'<script src="{p}/eigen/{name}.js" defer></script>' for name in host.extra_js]
    if host.alg:
        base = public_base_url.rstrip("/")
        out.append(f'<link rel="stylesheet" href="{base}/host/$host.css">')
        out.append(f'<script src="{base}/host/$host.js" defer></script>')
    return "".join(out)


def _t(text: str) -> str:
    """Commentaar in het NPM-blok in de taal van het request."""
    return locales.translate_current(text)


def npm_fragment(host: HostSetting, *, domein: str, bron: str, public_base_url: str) -> str:
    """Het Advanced-blok (server-niveau) voor één proxy host in NPM.

    Vervangt een `# cssthema`-blok van de pagina Hosts op die host: nginx aanvaardt maar één
    `sub_filter_once` en één Accept-Encoding-regel per server. Wie op die host ook de
    alg-*-thema's wil, zet `alg` aan; die tags komen dan in dezelfde regel.
    """
    source = (bron or public_base_url).rstrip("/")
    html = tags(host, domein=domein, public_base_url=public_base_url)
    title = _t("gedeelde themaset")
    replaces = _t(
        "Vervangt een bestaand '# cssthema'-blok op deze host (maar één sub_filter op </head>)."
    )
    again = _t("Na een wijziging op de pagina Themaset dit blok opnieuw kopiëren.")
    return (
        f"{FRAGMENT_START}: {host.hostname} ({title})\n"
        f"# {replaces}\n"
        f"# {again}\n"
        f"location ^~ {PROXY_PREFIX}/ {{\n"
        "    limit_except GET HEAD { deny all; }\n"
        '    proxy_set_header Cookie "";\n'
        '    proxy_set_header Authorization "";\n'
        "    proxy_hide_header Set-Cookie;\n"
        "    proxy_connect_timeout 2s;\n"
        "    proxy_read_timeout 5s;\n"
        "    proxy_ssl_server_name on;\n"
        f"    proxy_pass {source}/ct/;\n"
        "}\n"
        f"sub_filter '</head>' '{html}</head>';\n"
        "sub_filter_once on;\n"
        f"{_ACCEPT_ENCODING_LINES}"
        f"{FRAGMENT_END}\n"
    )
