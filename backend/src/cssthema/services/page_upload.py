"""Een opgeslagen webpagina (HTML, of een zip met de HTML en zijn bestanden) als snapshot.

Naast de capture-zips van vastleggen.py (capture_import.py): wie een pagina in de browser
bewaart ("Webpagina, volledig" in Chrome/Edge/Firefox, of een SingleFile-HTML) kan die hier
uploaden en het thema in de editor-preview op precies die pagina zien, met dezelfde layout.

- Losse `.html`: alleen wat in het bestand zelf staat (inline `<style>`, `data:`-afbeeldingen).
  Gelinkte CSS van een server komt in `ontbrekende_css`: de preview laadt niets van het netwerk.
- `.zip` met de HTML en de map `<naam>_files/`: de gelinkte stylesheets worden snapshot-CSS
  (zoals `_css/<sha16>.css` in een capture), en afbeeldingen en fonts uit de zip worden
  `data:`-URL's in de HTML en de CSS, zodat ze ook in de preview (CSP `img-src data:`) staan.

- `.cssthema.json`: een pagina die de browser zelf vastlegde ("Kloon met je browser": de
  bladwijzer of de console-snippet van het dashboard, `frontend/public/kloon/pagina.js`). Daar
  staat de DOM na JavaScript in, met de CSS zoals de app ze schreef en de afbeeldingen en fonts
  al als `data:`-URL's. Het venster `/kloon/ontvang.html` stuurt dat bestand hierheen, en wie
  het downloadde uploadt het bij "Webpagina uploaden".

Het resultaat is een gewone snapshot van een dienst (hostnaam), met als pagina de naam van
het bestand; dezelfde pagina opnieuw uploaden werkt die snapshot bij (zelfde id).
"""

import base64
import hashlib
import io
import json
import mimetypes
import posixpath
import re
import zipfile
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from typing import Any
from urllib.parse import unquote, urlsplit

from sqlalchemy import delete, func, insert, literal, select

from cssthema import plugins
from cssthema.db.models import Asset, DomSnapshot, Service, SnapshotSelector
from cssthema.db.models.enums import PageKind, SnapshotOrigin
from cssthema.domain.hosts import HOSTNAME_RE
from cssthema.logging import get_logger
from cssthema.schemas import captures as schemas
from cssthema.services import audit, snapshot_analysis, storage
from cssthema.services.capture_import import (
    MAX_ENTRIES,
    MAX_FILE_BYTES,
    MAX_TOTAL_BYTES,
    _clean,
    _empty_document,
    _previous_snapshot,
    _safe_name,
    _text,
    _upsert_service,
)
from cssthema.services.context import ServiceContext
from cssthema.services.errors import InvalidInputError, StateConflictError

log = get_logger(__name__)

# Samen onder de 16 MB van het preview-document (service_catalog.MAX_DOCUMENT_BYTES).
MAX_INLINE_FILE_BYTES = 3 * 1024 * 1024
MAX_INLINE_TOTAL_BYTES = 12 * 1024 * 1024
MAX_IMPORT_DEPTH = 4

INLINE_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".bmp": "image/bmp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".eot": "application/vnd.ms-fontobject",
}
HTML_SUFFIXES = (".html", ".htm", ".xhtml")

_SCRIPT_RE = re.compile(r"<script\b[^>]*>.*?</script\s*>", re.I | re.S)
_LINK_TAG_RE = re.compile(r"<link\b[^>]*>", re.I)
# Wat de preview naar een andere pagina of het netwerk kan sturen: doorsturen, een andere basis
# voor relatieve links, en ingebedde pagina's of plugins.
_REFRESH_RE = re.compile(r"""<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh[^>]*>""", re.I)
_BASE_TAG_RE = re.compile(r"<base\b[^>]*>", re.I)
_EMBED_BLOCK_RE = re.compile(r"<(iframe|object|frameset)\b.*?</\1\s*>", re.I | re.S)
_EMBED_TAG_RE = re.compile(r"</?(?:iframe|object|embed|frame|frameset)\b[^>]*>", re.I)
# Een starttag; `on*`-handlers en `javascript:`-links gaan eruit, zodat de bewaarde HTML ook
# buiten de preview (met zijn CSP) geen code meer draagt.
_OPEN_TAG_RE = re.compile(r"<[A-Za-z][^<>]*>")
_HANDLER_ATTR_RE = re.compile(r"""\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+)""", re.I)
_JS_URL_ATTR_RE = re.compile(
    r"""(\s(?:href|src|action|formaction|xlink:href)\s*=\s*)(["']?)\s*javascript:[^"'>]*\2""",
    re.I,
)
_STYLE_BLOCK_RE = re.compile(r"(<style\b[^>]*>)(.*?)(</style\s*>)", re.I | re.S)
_ATTR_RE = re.compile(r"""([^\s"'<>/=]+)\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)""")
# Attributen buiten `<style>`; `href` alleen als het naar een afbeelding wijst (SVG `<image>`,
# `<use>`), niet naar een andere pagina.
_URL_ATTR_RE = re.compile(
    r"""(\s(?:src|poster|data-src|href|xlink:href|srcset|style)\s*=\s*)("[^"]*"|'[^']*')""",
    re.I,
)
_CSS_URL_RE = re.compile(r"""url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)""", re.I)
_CSS_IMPORT_RE = re.compile(
    r"""@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);""", re.I
)
_CSS_VAR_RE = re.compile(r"(--[A-Za-z0-9_-]{1,200})\s*:\s*([^;{}]{1,500})")
_TITLE_RE = re.compile(r"<title\b[^>]*>(.*?)</title\s*>", re.I | re.S)
_CHARSET_RE = re.compile(rb"""<meta\b[^>]*charset\s*=\s*["']?([A-Za-z0-9_-]+)""", re.I)
_SAVED_FROM_RE = re.compile(r"<!--\s*saved from url=\(\d+\)(\S+?)\s*-->", re.I)
_SINGLEFILE_RE = re.compile(r"<!--.{0,400}?\burl:\s*(https?://\S+)", re.I | re.S)
_CANONICAL_RE = re.compile(
    r"""<link\b(?=[^>]*\brel=["']?canonical)[^>]*\bhref=["']([^"']+)["']""", re.I
)
_OG_URL_RE = re.compile(
    r"""<meta\b(?=[^>]*\bproperty=["']og:url["'])[^>]*\bcontent=["']([^"']+)["']""", re.I
)
_BASE_RE = re.compile(r"""<base\b[^>]*\bhref=["']([^"']+)["']""", re.I)
_CLASS_ATTR_RE = re.compile(r"""\sclass=["']([^"']*)["']""")
_ID_ATTR_RE = re.compile(r"""\sid=["']([^"']+)["']""")
_PAGE_CLEAN_RE = re.compile(r"[^a-z0-9-]+")


AGENT_SOURCE = "clusterforge"
# Zoveel pagina's mag een agent per dienst aanleveren (start, extra paden, paden per host).
MAX_AGENT_PAGES = 20
AGENT_FIELDS = ("app", "app_versie", "node", "cluster", "pad")


VERSION_CHANGE_KEY = "versiewissel"


def version_change(
    previous_info: dict[str, Any], agent: dict[str, str], moment: datetime
) -> tuple[dict[str, Any] | None, bool]:
    """De versiewissel (V1) die bij de nieuwe agent-snapshot van een pagina hoort, of None.

    Meldt de agent een andere `app_versie` dan de vorige snapshot van die pagina, dan is dat een
    nieuwe wissel (`van`, `naar`, `op`; tweede waarde True). Blijft de versie gelijk, dan loopt
    een eerdere wissel naar die versie gewoon door (zichtbaar tot een volgende wissel).
    """
    old_agent = previous_info.get("agent")
    old = str(old_agent.get("app_versie") or "") if isinstance(old_agent, dict) else ""
    new = _text(agent.get("app_versie") or "")[:120]
    if old and new and old != new:
        return {"van": old, "naar": new, "op": moment.isoformat(timespec="seconds")}, True
    earlier = previous_info.get(VERSION_CHANGE_KEY)
    if isinstance(earlier, dict) and new and earlier.get("naar") == new:
        return dict(earlier), False
    return None, False


def _agent_info(agent: dict[str, str]) -> dict[str, str]:
    return {k: _text(agent[k])[:120] for k in AGENT_FIELDS if agent.get(k)}


async def _check_agent_page_limit(ctx: ServiceContext, service: Service, host: str) -> None:
    """Een nieuwe agent-pagina weigeren als de dienst er al `MAX_AGENT_PAGES` heeft."""
    page = DomSnapshot.capture_info["pagina"].astext
    count = await ctx.session.scalar(
        select(func.count(func.distinct(page))).where(
            DomSnapshot.service_id == service.id,
            DomSnapshot.capture_info["bron"].astext == AGENT_SOURCE,
            ~page.endswith(PREVIOUS_SUFFIX),
        )
    )
    if (count or 0) >= MAX_AGENT_PAGES:
        raise StateConflictError(
            "Te veel pagina's voor deze host",
            detail=f"{host} heeft al {MAX_AGENT_PAGES} pagina's van ClusterForge. Haal paden "
            "weg in ClusterForge (Publicatie → cssthema) of ruim oude pagina's op in Services.",
        )


def _invalid(message: str) -> InvalidInputError:
    return InvalidInputError("Geen bruikbare webpagina", detail=message)


def _decode(raw: bytes) -> str:
    if raw.startswith(b"\xef\xbb\xbf"):
        return raw[3:].decode("utf-8", errors="replace")
    match = _CHARSET_RE.search(raw[:4096])
    encoding = match.group(1).decode("ascii").lower() if match else "utf-8"
    try:
        return raw.decode(encoding, errors="replace")
    except LookupError:
        return raw.decode("utf-8", errors="replace")


def _unquote(value: str) -> str:
    return value.replace("&amp;", "&").replace("&quot;", '"').replace("&#39;", "'")


def _hostname_from(url: str | None) -> str | None:
    if not url:
        return None
    try:
        host = (urlsplit(_unquote(url).strip()).hostname or "").rstrip(".").lower()
    except ValueError:
        return None
    return host if HOSTNAME_RE.fullmatch(host) else None


def _page_url(html: str) -> str | None:
    """Waar de pagina vandaan kwam: Chrome/Edge, SingleFile, canonical, og:url of `<base>`."""
    head = html[:200_000]
    for pattern in (_SAVED_FROM_RE, _SINGLEFILE_RE, _CANONICAL_RE, _OG_URL_RE, _BASE_RE):
        match = pattern.search(head)
        if match and _hostname_from(match.group(1)):
            return _unquote(match.group(1)).strip()
    return None


def normalise_hostname(value: str) -> str | None:
    """`https://portainer.example.com/#/home` of `Portainer.example.com` → hostnaam."""
    value = value.strip()
    if not value:
        return None
    return _hostname_from(value if "://" in value else f"https://{value}")


PREVIOUS_SUFFIX = "-vorige"
_SNAPSHOT_COPY = tuple(
    column.key for column in DomSnapshot.__table__.columns if column.key not in {"id", "service_id"}
)


async def _keep_previous(
    ctx: ServiceContext, service: Service, name: str, current: DomSnapshot
) -> None:
    """Bewaart de huidige agent-snapshot als `<pagina>-vorige` voor hij overschreven wordt.

    Zo vergelijk je in de editor de pagina van voor en na een app-update. Er is hoogstens één
    vorige versie per pagina; de snapshot zelf houdt zijn id (de editor en ClusterForge verwijzen
    ernaar).
    """
    previous_name = f"{name[: 60 - len(PREVIOUS_SUFFIX)]}{PREVIOUS_SUFFIX}"
    previous = await _previous_snapshot(ctx, service, previous_name)
    if previous is None:
        previous = DomSnapshot(service_id=service.id)
        ctx.session.add(previous)
    for key in _SNAPSHOT_COPY:
        setattr(previous, key, getattr(current, key))
    previous.page_kind = PageKind.CUSTOM
    previous.capture_info = {
        **(current.capture_info or {}),
        "pagina": previous_name,
        "vorige_van": name,
    }
    await ctx.session.flush()
    await ctx.session.execute(
        delete(SnapshotSelector).where(SnapshotSelector.snapshot_id == previous.id)
    )
    table = SnapshotSelector.__table__
    columns = [c for c in table.columns if c.key != "snapshot_id"]
    snapshot_id = literal(previous.id, table.c.snapshot_id.type)
    await ctx.session.execute(
        insert(SnapshotSelector).from_select(
            ["snapshot_id", *(c.key for c in columns)],
            select(snapshot_id, *columns).where(SnapshotSelector.snapshot_id == current.id),
        )
    )


def page_name(value: str) -> str:
    """Paginanaam (map in een capture): kleine letters, cijfers en streepjes."""
    stem = PurePosixPath(value.replace("\\", "/")).name
    for suffix in (*HTML_SUFFIXES, ".zip"):
        if stem.lower().endswith(suffix):
            stem = stem[: -len(suffix)]
            break
    cleaned = _PAGE_CLEAN_RE.sub("-", stem.lower()).strip("-")[:60].rstrip("-")
    return cleaned or "pagina"


BROWSER_SOURCE = "browser"
# Sleutel in het bestand van de bladwijzer (`bladwijzer.js`): de versie van `pagina.js`.
BROWSER_CAPTURE_KEY = "cssthema_kloon"
MAX_BROWSER_SHEETS = 400
# Het document moet in de preview passen (service_catalog.MAX_DOCUMENT_BYTES).
MAX_BROWSER_HTML_BYTES = 16 * 1024 * 1024
_SHEET_TOKEN_RE = re.compile(r"@@CSS:(\d{1,4})@@")
_HASH_ROUTE_RE = re.compile(r"^!?/")


@dataclass(frozen=True, slots=True)
class BrowserCapture:
    """Een pagina die de browser zelf vastlegde (`frontend/public/kloon/pagina.js`)."""

    html: str
    # De stylesheets als bestanden naast de pagina (`_kloon/<n>.css`), zoals in een zip.
    files: dict[str, bytes]
    url: str | None
    page: str | None
    version: int
    captured_at: datetime | None = None
    login_page: bool = False
    frameworks: list[str] = field(default_factory=list)
    variables: dict[str, str] = field(default_factory=dict)
    colors: dict[str, Any] = field(default_factory=dict)
    # Afbeeldingen en fonts die de browser al als `data:`-URL in de pagina zette.
    inlined: int = 0
    unreadable: int = 0


def url_page_name(url: str | None) -> str:
    """Paginanaam uit een adres: `start` voor `/`, anders het pad; een hash-route telt mee.

    `https://app/#/nodes` en `https://app/#/settings` zijn in een single-page app twee
    pagina's, dus twee snapshots (`nodes`, `settings`).
    """
    try:
        parts = urlsplit(url or "")
    except ValueError:
        return "start"
    path = unquote(parts.path).strip("/")
    if _HASH_ROUTE_RE.match(parts.fragment):
        route = _HASH_ROUTE_RE.sub("", parts.fragment).split("?", 1)[0].strip("/")
        path = f"{path}/{route}".strip("/")
    if not path:
        return "start"
    name = page_name(path.replace("/", "-"))
    return "start" if name == "pagina" else name


def read_browser_capture(data: bytes) -> BrowserCapture | None:
    """Het bestand van de bladwijzer, of None als `data` iets anders is.

    Gooit `InvalidInputError` als het wel zo'n bestand is maar niet bruikbaar.
    """
    if data.lstrip(b"\xef\xbb\xbf \t\r\n")[:1] != b"{":
        return None
    try:
        # utf-8-sig: een BOM vooraan (een teksteditor) is voor json geen geldig begin.
        payload = json.loads(
            data.decode("utf-8-sig", errors="replace"), parse_constant=lambda _: None
        )
    except (ValueError, RecursionError):
        return None
    if not isinstance(payload, dict) or BROWSER_CAPTURE_KEY not in payload:
        return None
    version = payload.get(BROWSER_CAPTURE_KEY)
    snapshot = payload.get("snapshot")
    sheets = payload.get("sheets")
    if (
        not isinstance(version, int)
        or isinstance(version, bool)
        or not isinstance(snapshot, str)
        or "<" not in snapshot
        or not isinstance(sheets, list)
        or not all(isinstance(sheet, str) for sheet in sheets)
    ):
        raise _invalid("Dit bestand van de cssthema-bladwijzer is onvolledig of beschadigd.")
    if len(sheets) > MAX_BROWSER_SHEETS:
        raise _invalid(
            f"De pagina heeft {len(sheets)} stylesheets; de limiet is {MAX_BROWSER_SHEETS}."
        )
    files = {
        f"_kloon/{index}.css": sheet.encode("utf-8", errors="replace")
        for index, sheet in enumerate(sheets)
    }

    def link(match: re.Match[str]) -> str:
        name = f"_kloon/{int(match.group(1))}.css"
        return name if name in files else match.group(0)

    html = _SHEET_TOKEN_RE.sub(link, snapshot)
    if len(html.encode("utf-8", errors="replace")) > MAX_BROWSER_HTML_BYTES:
        raise _invalid(
            "De pagina is met haar afbeeldingen groter dan 16 MB en past niet in de preview. "
            "Leg ze opnieuw vast op een pagina met minder of kleinere afbeeldingen."
        )
    raw_info = payload.get("info")
    info: dict[str, Any] = raw_info if isinstance(raw_info, dict) else {}
    raw_stats = payload.get("stats")
    stats: dict[str, Any] = raw_stats if isinstance(raw_stats, dict) else {}
    raw_files = stats.get("bestanden")
    counted: dict[str, Any] = raw_files if isinstance(raw_files, dict) else {}
    raw_variables = info.get("variabelen")
    variables: dict[str, Any] = raw_variables if isinstance(raw_variables, dict) else {}
    raw_colors = payload.get("kleuren")
    url = payload.get("url") if isinstance(payload.get("url"), str) else info.get("url")
    page = payload.get("pagina")
    moment: datetime | None = None
    if isinstance(payload.get("vastgelegd"), str):
        try:
            moment = datetime.fromisoformat(payload["vastgelegd"].replace("Z", "+00:00"))
            moment = moment.astimezone(UTC) if moment.tzinfo else None
        except (ValueError, OverflowError):
            moment = None
    return BrowserCapture(
        html=html,
        files=files,
        url=_text(url)[:2048] if isinstance(url, str) and _hostname_from(url) else None,
        page=_text(page)[:100] if isinstance(page, str) and page.strip() else None,
        version=version,
        captured_at=moment,
        login_page=info.get("inlogpagina") is True,
        frameworks=[
            _text(name)[:40] for name in _list(info.get("frameworks")) if isinstance(name, str)
        ][:20],
        variables={
            _text(str(name))[:200]: _text(str(value))[:500]
            for name, value in list(variables.items())[:2000]
            if str(name).startswith("--")
        },
        colors=_clean(raw_colors) if isinstance(raw_colors, dict) else {},
        inlined=_count(counted.get("ingesloten")),
        unreadable=len(_list(stats.get("onleesbareCss"))),
    )


def _list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _count(value: Any) -> int:
    ok = isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 100_000
    return value if ok else 0


class _Files:
    """De bestanden van de pagina (uit de zip), met het budget voor `data:`-URL's."""

    def __init__(self, files: dict[str, bytes]) -> None:
        self.files = files
        self.inlined: set[str] = set()
        self.missing: list[str] = []
        self.budget = MAX_INLINE_TOTAL_BYTES
        self._cache: dict[str, str] = {}

    def resolve(self, base_dir: str, ref: str) -> str | None:
        """Pad in de zip van een relatieve URL, of None (extern, `data:`, buiten de zip)."""
        ref = _unquote(ref).strip()
        if not ref or ref.startswith(("#", "data:", "blob:", "about:", "javascript:")):
            return None
        parts = urlsplit(ref)
        if parts.scheme or parts.netloc or ref.startswith("//"):
            return None
        path = unquote(parts.path)
        if not path:
            return None
        joined = posixpath.normpath(posixpath.join(base_dir, path.lstrip("/")))
        if joined.startswith("../") or joined == "..":
            return None
        return joined if joined in self.files else None

    def data_url(self, base_dir: str, ref: str) -> str | None:
        """`data:`-URL voor een afbeelding of font uit de zip (binnen het budget)."""
        path = self.resolve(base_dir, ref)
        if path is None:
            return None
        if path in self._cache:
            return self._cache[path]
        suffix = PurePosixPath(path).suffix.lower()
        content_type = INLINE_TYPES.get(suffix) or mimetypes.guess_type(path)[0] or ""
        if not content_type.startswith(("image/", "font/", "application/vnd.ms-font")):
            return None
        data = self.files[path]
        if len(data) > MAX_INLINE_FILE_BYTES or len(data) > self.budget:
            return None
        self.budget -= len(data)
        url = f"data:{content_type};base64,{base64.b64encode(data).decode('ascii')}"
        self._cache[path] = url
        self.inlined.add(path)
        return url

    def css(self, path: str) -> str:
        return _decode(self.files[path])

    def dirname(self, path: str) -> str:
        """Map van een bestand: basis voor de relatieve URL's erin."""
        return posixpath.dirname(path)


def _css_urls(css: str, base_dir: str, files: _Files) -> str:
    def replace(match: re.Match[str]) -> str:
        ref = match.group(1) or match.group(2) or match.group(3) or ""
        url = files.data_url(base_dir, ref)
        return f'url("{url}")' if url else match.group(0)

    return _CSS_URL_RE.sub(replace, css)


def _expand_css(css: str, base_dir: str, files: _Files, depth: int = 0) -> str:
    """`@import` uit de zip invoegen en `url(…)` naar `data:` omzetten (paden t.o.v. `base_dir`)."""

    def replace_import(match: re.Match[str]) -> str:
        path = files.resolve(base_dir, match.group(1))
        if path is None or depth >= MAX_IMPORT_DEPTH:
            return match.group(0)
        inner = _expand_css(files.css(path), files.dirname(path), files, depth + 1)
        media = match.group(2).strip()
        return f"@media {media} {{\n{inner}\n}}" if media else inner

    return _css_urls(_CSS_IMPORT_RE.sub(replace_import, css), base_dir, files)


def _attributes(tag: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for name, value in _ATTR_RE.findall(tag):
        if value[:1] in "\"'":
            value = value[1:-1]
        out.setdefault(name.lower(), _unquote(value))
    return out


def _srcset(value: str, base_dir: str, files: _Files) -> str:
    candidates = []
    for candidate in value.split(","):
        bits = candidate.strip().split(None, 1)
        if not bits:
            continue
        url = files.data_url(base_dir, bits[0])
        candidates.append(" ".join([url or bits[0], *bits[1:]]))
    return ", ".join(candidates)


def _strip_code(html: str) -> str:
    """Scripts, `on*`-handlers, `javascript:`-links, doorsturen, `<base>` en ingebedde pagina's
    eruit; de opmaak blijft."""

    def clean(match: re.Match[str]) -> str:
        tag = _HANDLER_ATTR_RE.sub("", match.group(0))
        return _JS_URL_ATTR_RE.sub(lambda m: f'{m.group(1)}"#"', tag)

    html = _SCRIPT_RE.sub("", html)
    html = _EMBED_TAG_RE.sub("", _EMBED_BLOCK_RE.sub("", html))
    html = _BASE_TAG_RE.sub("", _REFRESH_RE.sub("", html))
    return _OPEN_TAG_RE.sub(clean, html)


def _rewrite_html(
    html: str, base_dir: str, files: _Files
) -> tuple[str, list[tuple[str, str]], list[str]]:
    """HTML zonder scripts, met de gelinkte CSS als `_css/<sha16>.css` en `data:`-afbeeldingen.

    Geeft de HTML, de stylesheets (naam, CSS) in paginavolgorde en de CSS-links die niet in de
    upload zaten.
    """
    html = _strip_code(html)
    sheets: dict[str, str] = {}
    missing: list[str] = []

    def replace_link(match: re.Match[str]) -> str:
        tag = match.group(0)
        attrs = _attributes(tag)
        if "stylesheet" not in attrs.get("rel", "").lower().split():
            return tag
        href = attrs.get("href", "")
        path = files.resolve(base_dir, href)
        if path is None:
            if href and not href.startswith("data:"):
                missing.append(href[:500])
            return ""
        css = _expand_css(files.css(path), files.dirname(path), files)
        name = f"{hashlib.sha256(css.encode('utf-8')).hexdigest()[:16]}.css"
        sheets.setdefault(name, css)
        media = attrs.get("media")
        media_attr = f' media="{media}"' if media and '"' not in media else ""
        return f'<link rel="stylesheet" href="_css/{name}"{media_attr}>'

    html = _LINK_TAG_RE.sub(replace_link, html)

    def replace_style(match: re.Match[str]) -> str:
        return match.group(1) + _expand_css(match.group(2), base_dir, files) + match.group(3)

    # Eerst de `<style>`-blokken apart, zodat de attribuut-regex er niet in zoekt.
    blocks: list[str] = []

    def stash(match: re.Match[str]) -> str:
        blocks.append(replace_style(match))
        return f"\x00ct-style-{len(blocks) - 1}\x00"

    html = _STYLE_BLOCK_RE.sub(stash, html)

    def replace_attr(match: re.Match[str]) -> str:
        prefix, quoted = match.group(1), match.group(2)
        quote, value = quoted[0], quoted[1:-1]
        name = prefix.strip().rstrip("=").strip().lower()
        if name == "srcset":
            new = _srcset(_unquote(value), base_dir, files)
        elif name == "style":
            new = _css_urls(_unquote(value), base_dir, files)
            if new == _unquote(value):
                return match.group(0)
        else:
            url = files.data_url(base_dir, value)
            if url is None:
                return match.group(0)
            new = url
        new = new.replace("&", "&amp;").replace(quote, "&quot;" if quote == '"' else "&#39;")
        return f"{prefix}{quote}{new}{quote}"

    html = _URL_ATTR_RE.sub(replace_attr, html)
    html = re.sub(r"\x00ct-style-(\d+)\x00", lambda m: blocks[int(m.group(1))], html)
    return html, list(sheets.items()), missing


def _read_zip(data: bytes) -> tuple[str, bytes, dict[str, bytes]]:
    """(pad van de HTML, HTML, alle bestanden) uit een zip met een opgeslagen pagina."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise _invalid("Dit is geen geldig zip-bestand.") from exc
    with archive:
        infos = [i for i in archive.infolist() if not i.is_dir()]
        if len(infos) > MAX_ENTRIES:
            raise _invalid(f"De zip heeft {len(infos)} bestanden; de limiet is {MAX_ENTRIES}.")
        if sum(i.file_size for i in infos) > MAX_TOTAL_BYTES:
            raise _invalid("De zip is uitgepakt groter dan 400 MB.")
        files: dict[str, bytes] = {}
        for info in infos:
            path = _safe_name(info.filename)
            if path is None or info.file_size > MAX_FILE_BYTES:
                continue
            if any(part.startswith("__MACOSX") for part in path.parts):
                continue
            try:
                with archive.open(info) as handle:
                    files[str(path)] = handle.read(MAX_FILE_BYTES + 1)
            except (NotImplementedError, RuntimeError, zipfile.BadZipFile, OSError, EOFError):
                continue
    pages = [p for p in files if p.lower().endswith(HTML_SUFFIXES)]
    if not pages:
        raise _invalid("Geen .html-bestand in de zip.")
    if any(p.endswith("info.json") for p in files):
        raise _invalid("Dit lijkt een zip van vastleggen.py; upload die bij 'Zips uploaden'.")
    # De pagina zelf staat het hoogst; `_files/` bevat soms nog frames (ook .html).
    page = min(pages, key=lambda p: (p.count("/"), "_files/" in p, -len(files[p])))
    return page, files[page], files


async def import_page(
    ctx: ServiceContext,
    filename: str,
    data: bytes,
    hostname: str | None,
    page: str | None,
    *,
    agent: dict[str, str] | None = None,
) -> schemas.AgentSnapshotResult:
    """De pagina als snapshot; `agent` = aangeleverd door een agent (services/agent_snapshots.py).

    Bij een agent en dezelfde HTML en CSS als de vorige keer blijft de snapshot zoals hij was
    (ook zijn tijd), alleen het moment van de controle verandert (`unchanged`).
    """
    if len(data) > ctx.settings.capture_max_bytes:
        raise _invalid("Het bestand is groter dan 25 MB.")
    filename = _text(filename)[:200] or "pagina.html"
    # Een agent levert altijd een zip; het bestand van de bladwijzer komt van een mens.
    browser = read_browser_capture(data) if agent is None else None
    if browser is not None:
        # De tekst is al Unicode: een `<meta charset>` van de app mag hem niet anders lezen.
        html_path, files, html = "index.html", browser.files, _text(browser.html)
    else:
        if data[:4] == b"PK\x03\x04":
            html_path, raw, files = _read_zip(data)
        elif filename.lower().endswith(HTML_SUFFIXES) or b"<" in data[:2048]:
            html_path, raw, files = PurePosixPath(filename).name, data, {}
        else:
            raise _invalid(
                "Kies een .html-bestand, een .zip met de pagina en zijn bestanden, of het "
                ".cssthema.json-bestand van de bladwijzer."
            )
        html = _text(_decode(raw))
    if "<" not in html:
        raise _invalid("Het bestand bevat geen HTML.")

    source_url = (browser.url if browser is not None else None) or _page_url(html)
    host = normalise_hostname(hostname or "") if hostname else None
    if hostname and host is None:
        raise _invalid(f"'{hostname[:100]}' is geen geldige hostnaam (bv. portainer.example.com).")
    host = host or _hostname_from(source_url)
    if host is None:
        raise _invalid(
            "Niet gevonden van welke app deze pagina is. Vul de hostnaam in "
            "(bv. portainer.example.com)."
        )
    if page and page.strip():
        name = page_name(page)
    elif browser is not None:
        name = page_name(browser.page) if browser.page else url_page_name(browser.url)
    else:
        name = page_name(html_path)
    return await store_page(
        ctx,
        html=html,
        base_dir=posixpath.dirname(html_path),
        found=_Files(files),
        host=host,
        name=name,
        filename=filename,
        source_url=source_url,
        origin=SnapshotOrigin.UPLOAD,
        bron=BROWSER_SOURCE if browser is not None else "html-upload",
        agent=agent,
        browser=browser,
    )


async def store_page(
    ctx: ServiceContext,
    *,
    html: str,
    base_dir: str,
    found: _Files,
    host: str,
    name: str,
    filename: str,
    source_url: str | None,
    origin: SnapshotOrigin,
    bron: str,
    extra_info: dict[str, object] | None = None,
    agent: dict[str, str] | None = None,
    browser: BrowserCapture | None = None,
) -> schemas.AgentSnapshotResult:
    """Herschrijft de pagina (CSS en afbeeldingen erin, scripts eruit) en slaat de snapshot op.

    `browser`: de pagina komt uit de browser zelf; die mat ook de frameworks, de waarden van de
    CSS-variabelen en de meest gebruikte kleuren.
    """
    html, sheets, missing = _rewrite_html(html, base_dir, found)
    html = _text(html)
    encoded = html.encode("utf-8")
    title_match = _TITLE_RE.search(html)
    title = _text(re.sub(r"\s+", " ", title_match.group(1))).strip()[:500] if title_match else None

    variables: dict[str, str] = {}
    for css in [css for _, css in sheets] + [m.group(2) for m in _STYLE_BLOCK_RE.finditer(html)]:
        for var, value in _CSS_VAR_RE.findall(css):
            if len(variables) >= 2000:
                break
            if not value.lstrip().startswith('url("data:'):
                variables.setdefault(var, _text(value.strip())[:500])
    if browser is not None and browser.variables:
        # De browser kent de berekende waarde op :root; de CSS alleen wat er geschreven staat.
        variables = dict(browser.variables)
    inlined = len(found.inlined) + (browser.inlined if browser is not None else 0)

    await storage.lock(ctx.session)
    created: list[Path] = []
    cache: dict[bytes, Asset] = {}
    storage_dir = ctx.settings.storage_dir
    imported_at = datetime.now(UTC)
    try:
        dummy = schemas.CaptureImportResult(
            services_created=[], services_updated=[], snapshots=0, without_snapshot=[], skipped=[]
        )
        service = await _upsert_service(ctx, host, {"titel": title}, dummy)
        document = await storage.put(
            ctx.session, storage_dir, encoded, "text/html; charset=utf-8", cache, created
        )
        stylesheets = []
        for sheet_name, css in sheets:
            asset = await storage.put(
                ctx.session,
                storage_dir,
                css.encode("utf-8"),
                "text/css; charset=utf-8",
                cache,
                created,
            )
            stylesheets.append({"name": sheet_name, "asset_id": str(asset.id)})

        snapshot = await _previous_snapshot(ctx, service, name)
        if agent is not None and snapshot is None:
            await _check_agent_page_limit(ctx, service, host)
        unchanged = (
            agent is not None
            and snapshot is not None
            and snapshot.html_sha256 == document.sha256
            and snapshot.stylesheets == stylesheets
            and (snapshot.capture_info or {}).get("bron") == AGENT_SOURCE
        )
        if agent is not None and snapshot is not None and unchanged:
            info = dict(snapshot.capture_info or {})
            info["agent"] = {
                **(info.get("agent") or {}),
                **_agent_info(agent),
                "gecontroleerd": imported_at.isoformat(timespec="seconds"),
            }
            snapshot.capture_info = info
            await ctx.session.flush()
            removed = await storage.delete_unreferenced(ctx.session)
            await ctx.session.commit()
            await storage.remove_files(ctx.session, storage_dir, removed)
            return schemas.AgentSnapshotResult(
                snapshot_id=snapshot.id,
                service_id=service.id,
                hostname=host,
                page=name,
                service_created=False,
                stylesheets=len(stylesheets),
                inlined_files=len(found.inlined),
                missing_stylesheets=missing[:50],
                detected_url=source_url,
                unchanged=True,
            )
        change: dict[str, Any] | None = None
        new_change = False
        if (
            agent is not None
            and snapshot is not None
            and snapshot.document_asset_id is not None
            and (snapshot.capture_info or {}).get("bron") == AGENT_SOURCE
        ):
            if await plugins.enabled(ctx.session, ctx.settings, "versiedetectie"):
                change, new_change = version_change(snapshot.capture_info or {}, agent, imported_at)
            await _keep_previous(ctx, service, name, snapshot)
        if snapshot is None:
            snapshot = DomSnapshot(service_id=service.id)
            ctx.session.add(snapshot)
        url = source_url if source_url and _hostname_from(source_url) == host else None
        snapshot.page_kind = (
            PageKind.LOGIN
            if browser is not None and browser.login_page
            else PageKind.HOME
            if name == "start"
            else PageKind.CUSTOM
        )
        snapshot.url = (url or f"https://{host}/")[:2048]
        snapshot.final_url = url[:2048] if url else None
        snapshot.http_status = None
        snapshot.origin = origin
        snapshot.document_asset_id = document.id
        snapshot.html_sha256 = document.sha256
        snapshot.title = title or None
        snapshot.css_variables = _clean(variables)
        snapshot.components = []
        snapshot.framework_hints = list(browser.frameworks) if browser is not None else []
        snapshot.stylesheets = stylesheets
        snapshot.colors = dict(browser.colors) if browser is not None else {}
        snapshot.class_count = len({c for m in _CLASS_ATTR_RE.findall(html) for c in m.split()})
        snapshot.id_count = len(set(_ID_ATTR_RE.findall(html)))
        snapshot.has_shadow_dom = "shadowrootmode" in html
        snapshot.capture_info = {
            "pagina": name,
            "status": "ok",
            "vastgelegd": imported_at.isoformat(timespec="seconds"),
            "screenshots": {},
            "thema_links": [],
            "csp_fouten": 0,
            "ontbrekende_css": _clean(missing[:50]),
            "bestand": filename,
            "bron": bron,
            **(extra_info or {}),
        }
        if browser is None and snapshot.capture_info["status"] == "ok" and _empty_document(encoded):
            # Zonder browser opgehaald en niets te zien: een app die haar pagina met JavaScript
            # opbouwt. De status zegt dat, en Services wijst naar "Kloon met je browser".
            snapshot.capture_info = {**snapshot.capture_info, "status": "leeg"}
        if browser is not None:
            captured = browser.captured_at or imported_at
            snapshot.capture_info = {
                **snapshot.capture_info,
                "status": "inlogpagina" if browser.login_page else "ok",
                "vastgelegd": min(captured, imported_at).isoformat(timespec="seconds"),
                "kloon": {
                    "versie": browser.version,
                    "bestanden": browser.inlined,
                    "onleesbare_css": browser.unreadable,
                },
            }
        if agent is not None:
            moment = imported_at.isoformat(timespec="seconds")
            snapshot.capture_info = {
                **snapshot.capture_info,
                "bron": AGENT_SOURCE,
                "agent": {**_agent_info(agent), "gecontroleerd": moment, "gewijzigd": moment},
            }
            if change is not None:
                snapshot.capture_info = {**snapshot.capture_info, VERSION_CHANGE_KEY: change}
            snapshot.origin = SnapshotOrigin.CRAWLER
        snapshot.created_at = imported_at
        service.last_crawled_at = imported_at
        await snapshot_analysis.analyse_and_store(
            ctx.session,
            snapshot,
            html,
            [css for _, css in sheets],
            keep_frameworks=browser is not None,
            service=service,
        )
        audit.record(
            ctx,
            "page.agent"
            if agent is not None
            else ("page.upload" if origin == SnapshotOrigin.UPLOAD else "page.url_import"),
            entity_type="service",
            entity_id=service.id,
            changes={"file": filename, "page": name, "stylesheets": len(stylesheets)},
        )
        if change is not None and new_change:
            # V1: de app kreeg een nieuwe versie (bv. Zabbix 7.4 → 8.0).
            audit.record(
                ctx,
                "service.version_changed",
                entity_type="service",
                entity_id=service.id,
                changes={"page": name, "from": change["van"], "to": change["naar"]},
            )
        removed = await storage.delete_unreferenced(ctx.session)
    except BaseException:
        storage.discard(created)
        raise
    await ctx.session.commit()
    log.info("page_uploaded", file=filename, host=host, page=name, sheets=len(stylesheets))
    await storage.remove_files(ctx.session, storage_dir, removed)
    return schemas.AgentSnapshotResult(
        unchanged=False,
        snapshot_id=snapshot.id,
        service_id=service.id,
        hostname=host,
        page=name,
        service_created=bool(dummy.services_created),
        stylesheets=len(stylesheets),
        inlined_files=inlined,
        missing_stylesheets=missing[:50],
        detected_url=source_url,
        version_changed=change is not None and new_change,
    )
