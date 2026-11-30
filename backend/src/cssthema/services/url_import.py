"""Een pagina via haar URL importeren als snapshot (fase 2: "URL invoeren").

De server haalt de HTML op, met de gelinkte stylesheets (`@import` erbij) en de afbeeldingen
en fonts die de pagina en de CSS gebruiken. Scripts worden nooit opgehaald of bewaard: wat in
de snapshot komt is wat de server zelf ziet, dus van apps die de pagina pas met JavaScript
opbouwen alleen het lege begin. Daarvoor blijven `vastleggen.py` en "Pagina uploaden" de weg.

Daarna gaat alles door dezelfde stappen als een geüploade pagina (`page_upload.store_page`):
CSS als snapshot-CSS, afbeeldingen en fonts als `data:`-URL's, DOM-analyse, één snapshot per
host en paginanaam. In de preview wordt dus niets van het netwerk geladen.

Veiligheid (fase 2.4): alleen http(s); elk adres (ook na een redirect) wordt opgezocht en
geweigerd als het naar de machine zelf, link-local (o.a. 169.254.169.254) of multicast wijst.
LAN-adressen mogen wel: daar staan de apps. Limieten op grootte, aantal en tijd.
"""

import asyncio
import base64
import ipaddress
import re
import socket
import uuid
from dataclasses import dataclass, field
from urllib.parse import urljoin, urlsplit

import httpx

from cssthema.db.models import DomSnapshot, Service
from cssthema.db.models.enums import SnapshotOrigin
from cssthema.logging import get_logger
from cssthema.schemas import captures as schemas
from cssthema.services import page_upload
from cssthema.services.capture_import import _text
from cssthema.services.context import ServiceContext
from cssthema.services.errors import InvalidInputError, NotFoundError

log = get_logger(__name__)

MAX_HTML_BYTES = 5 * 1024 * 1024
MAX_CSS_BYTES = 3 * 1024 * 1024
MAX_STYLESHEETS = 40
MAX_RESOURCES = 250
MAX_REDIRECTS = 5
REQUEST_TIMEOUT = 15.0
TOTAL_TIMEOUT = 90.0
CONCURRENCY = 8
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) cssthema-url-import"

_SRCSET_ATTR_RE = re.compile(r"""\ssrcset\s*=\s*("[^"]*"|'[^']*')""", re.I)
_SRC_ATTR_RE = re.compile(r"""\s(?:src|poster|data-src)\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)""", re.I)
_STYLE_ATTR_RE = re.compile(r"""\sstyle\s*=\s*("[^"]*"|'[^']*')""", re.I)
_LOGIN_HINT_RE = re.compile(r"""type=["']?password|/flows/|authentik|/login|/signin""", re.I)


def _invalid(message: str) -> InvalidInputError:
    return InvalidInputError("URL niet te importeren", detail=message)


def _blocked(address: str) -> bool:
    ip = ipaddress.ip_address(address.split("%", 1)[0])
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return bool(ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_unspecified)


async def check_url(url: str) -> None:
    """Weigert wat geen http(s) is of naar de machine zelf / link-local wijst (SSRF)."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError as exc:
        raise _invalid(f"'{url[:200]}' is geen geldige URL.") from exc
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise _invalid("Alleen http:// en https:// adressen.")
    if parts.username or parts.password:
        raise _invalid("Geen gebruikersnaam of wachtwoord in de URL.")
    host = parts.hostname
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(
            host, port or (443 if parts.scheme == "https" else 80), type=socket.SOCK_STREAM
        )
    except OSError as exc:
        raise _invalid(f"{host} is niet te vinden (DNS).") from exc
    addresses = {str(info[4][0]) for info in infos}
    if not addresses or any(_blocked(a) for a in addresses):
        raise _invalid(
            f"{host} wijst naar de cssthema-server zelf of een geblokkeerd adres; "
            "gebruik het adres van de app op het LAN."
        )


@dataclass
class Fetched:
    final_url: str
    html: bytes
    files: dict[str, bytes] = field(default_factory=dict)
    types: dict[str, str] = field(default_factory=dict)
    failed: list[str] = field(default_factory=list)


class _UrlFiles(page_upload._Files):
    """Zoals de bestanden uit een zip, maar op volledige URL (opgehaald door `fetch`)."""

    def __init__(self, fetched: Fetched) -> None:
        super().__init__(fetched.files)
        self.types = fetched.types

    def resolve(self, base_dir: str, ref: str) -> str | None:
        ref = page_upload._unquote(ref).strip()
        if not ref or ref.startswith(("#", "data:", "blob:", "about:", "javascript:")):
            return None
        try:
            url = urljoin(base_dir, ref).split("#", 1)[0]
        except ValueError:
            return None
        return url if url in self.files else None

    def dirname(self, path: str) -> str:
        return urljoin(path, ".")

    def data_url(self, base_dir: str, ref: str) -> str | None:
        path = self.resolve(base_dir, ref)
        if path is None:
            return None
        content_type = self.types.get(path, "")
        if not content_type.startswith(
            ("image/", "font/", "application/font", "application/x-font")
        ):
            return None
        if path in self._cache:
            return self._cache[path]
        data = self.files[path]
        if len(data) > page_upload.MAX_INLINE_FILE_BYTES or len(data) > self.budget:
            return None
        self.budget -= len(data)
        url = f"data:{content_type};base64,{base64.b64encode(data).decode('ascii')}"
        self._cache[path] = url
        self.inlined.add(path)
        return url


def _attr_value(raw: str) -> str:
    return page_upload._unquote(raw[1:-1] if raw[:1] in "\"'" else raw).strip()


def _absolute(base: str, ref: str) -> str | None:
    ref = page_upload._unquote(ref).strip()
    if not ref or ref.startswith(("#", "data:", "blob:", "about:", "javascript:", "mailto:")):
        return None
    try:
        url = urljoin(base, ref).split("#", 1)[0]
    except ValueError:
        return None
    return url if url.startswith(("http://", "https://")) else None


def _css_refs(css: str, base: str) -> tuple[list[str], list[str]]:
    """(@import-URL's, url()-verwijzingen) uit een stylesheet, absoluut gemaakt."""
    imports = [
        u for m in page_upload._CSS_IMPORT_RE.finditer(css) if (u := _absolute(base, m.group(1)))
    ]
    urls = [
        u
        for m in page_upload._CSS_URL_RE.finditer(css)
        if (u := _absolute(base, m.group(1) or m.group(2) or m.group(3) or ""))
    ]
    return imports, urls


class _Fetcher:
    def __init__(self, client: httpx.AsyncClient) -> None:
        self.client = client
        self.semaphore = asyncio.Semaphore(CONCURRENCY)

    async def get(self, url: str, limit: int) -> tuple[str, bytes, str]:
        """(uiteindelijke URL, inhoud, content-type), met de SSRF-check bij elke redirect."""
        current = url
        for _ in range(MAX_REDIRECTS + 1):
            await check_url(current)
            async with self.semaphore, self.client.stream("GET", current) as response:
                if response.is_redirect and "location" in response.headers:
                    current = urljoin(current, response.headers["location"])
                    continue
                if response.status_code >= 400:
                    raise _invalid(f"{current[:200]} gaf HTTP {response.status_code}.")
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > limit:
                        raise _invalid(f"{current[:200]} is groter dan {limit // 1024 // 1024} MB.")
                content_type = response.headers.get("content-type", "").split(";")[0].strip()
                return current, bytes(body), content_type.lower()
        raise _invalid(f"Te veel redirects vanaf {url[:200]}.")

    async def optional(self, url: str, limit: int) -> tuple[str, bytes, str] | None:
        try:
            return await self.get(url, limit)
        except (InvalidInputError, httpx.HTTPError):
            return None


async def fetch(url: str, *, verify_tls: bool = True) -> Fetched:
    """De pagina met haar CSS, afbeeldingen en fonts (geen scripts)."""
    async with httpx.AsyncClient(
        verify=verify_tls,
        follow_redirects=False,
        timeout=REQUEST_TIMEOUT,
        headers={"User-Agent": USER_AGENT, "Accept-Language": "nl,en;q=0.8"},
    ) as client:
        fetcher = _Fetcher(client)
        try:
            final_url, html_bytes, content_type = await fetcher.get(url, MAX_HTML_BYTES)
        except httpx.ConnectError as exc:
            raise _invalid(f"Geen verbinding met {url[:200]} ({exc}).") from exc
        except httpx.TimeoutException as exc:
            raise _invalid(f"{url[:200]} antwoordde niet binnen {REQUEST_TIMEOUT:.0f} s.") from exc
        except httpx.HTTPError as exc:
            raise _invalid(f"Ophalen van {url[:200]} mislukte: {exc}.") from exc
        if content_type and "html" not in content_type and "xml" not in content_type:
            raise _invalid(f"{final_url[:200]} is geen HTML-pagina ({content_type}).")
        fetched = Fetched(final_url=final_url, html=html_bytes)
        html = page_upload._SCRIPT_RE.sub("", page_upload._decode(html_bytes))
        base_match = page_upload._BASE_RE.search(html[:200_000])
        base = (
            urljoin(final_url, page_upload._unquote(base_match.group(1)))
            if base_match
            else final_url
        )

        # 1. Stylesheets (met @import, tot 4 diep), in volgorde.
        sheet_urls: list[str] = []
        for match in page_upload._LINK_TAG_RE.finditer(html):
            attrs = page_upload._attributes(match.group(0))
            href = _absolute(base, attrs.get("href", ""))
            if href and "stylesheet" in attrs.get("rel", "").lower().split():
                sheet_urls.append(href)
        resources: list[str] = []
        seen: set[str] = set()
        level = sheet_urls
        for _ in range(page_upload.MAX_IMPORT_DEPTH + 1):
            level = [u for u in dict.fromkeys(level) if u not in seen][
                : MAX_STYLESHEETS - len(seen)
            ]
            if not level:
                break
            seen.update(level)
            results = await asyncio.gather(*(fetcher.optional(u, MAX_CSS_BYTES) for u in level))
            next_level: list[str] = []
            for sheet_url, result in zip(level, results, strict=True):
                if result is None:
                    fetched.failed.append(sheet_url)
                    continue
                _, body, _ = result
                fetched.files[sheet_url] = body
                fetched.types[sheet_url] = "text/css"
                imports, urls = _css_refs(page_upload._decode(body), sheet_url)
                next_level += imports
                resources += urls
            level = next_level

        # 2. Afbeeldingen en fonts uit de HTML (src, srcset, style) en de CSS.
        for match in _SRC_ATTR_RE.finditer(html):
            if u := _absolute(base, _attr_value(match.group(1))):
                resources.append(u)
        for match in _SRCSET_ATTR_RE.finditer(html):
            for candidate in _attr_value(match.group(1)).split(","):
                bits = candidate.strip().split(None, 1)
                if bits and (u := _absolute(base, bits[0])):
                    resources.append(u)
        for match in _STYLE_ATTR_RE.finditer(html):
            resources += _css_refs(_attr_value(match.group(1)), base)[1]
        for block in page_upload._STYLE_BLOCK_RE.finditer(html):
            imports, urls = _css_refs(block.group(2), base)
            resources += urls
            for href in imports:
                if href not in fetched.files and (r := await fetcher.optional(href, MAX_CSS_BYTES)):
                    fetched.files[href] = r[1]
                    fetched.types[href] = "text/css"
        for match in page_upload._LINK_TAG_RE.finditer(html):
            attrs = page_upload._attributes(match.group(0))
            if "icon" in attrs.get("rel", "").lower() and (
                u := _absolute(base, attrs.get("href", ""))
            ):
                resources.append(u)

        wanted = [u for u in dict.fromkeys(resources) if u not in fetched.files][:MAX_RESOURCES]
        results = await asyncio.gather(
            *(fetcher.optional(u, page_upload.MAX_INLINE_FILE_BYTES) for u in wanted)
        )
        budget = page_upload.MAX_INLINE_TOTAL_BYTES
        for url_, result in zip(wanted, results, strict=True):
            if result is None:
                continue
            _, body, kind = result
            if not kind.startswith(("image/", "font/", "application/font", "application/x-font")):
                guessed = page_upload.INLINE_TYPES.get(
                    "." + urlsplit(url_).path.rsplit(".", 1)[-1].lower()
                )
                if not guessed or kind.startswith(("text/html", "application/json")):
                    continue
                kind = guessed
            if len(body) > budget:
                continue
            budget -= len(body)
            fetched.files[url_] = body
            fetched.types[url_] = kind
        return fetched


async def import_url(
    ctx: ServiceContext,
    url: str,
    hostname: str | None,
    page: str | None,
    *,
    verify_tls: bool = True,
) -> schemas.UrlImportResult:
    url = url.strip()
    if "://" not in url:
        url = f"https://{url}"
    host = page_upload.normalise_hostname(hostname) if hostname and hostname.strip() else None
    if hostname and hostname.strip() and host is None:
        raise _invalid(f"'{hostname[:100]}' is geen geldige hostnaam (bv. proxmox.jbogaert.be).")
    await check_url(url)
    try:
        fetched = await asyncio.wait_for(fetch(url, verify_tls=verify_tls), TOTAL_TIMEOUT)
    except TimeoutError as exc:
        raise _invalid(f"Ophalen duurde langer dan {TOTAL_TIMEOUT:.0f} s.") from exc
    html = _text(page_upload._decode(fetched.html))
    if "<" not in html:
        raise _invalid("De URL gaf geen HTML terug.")
    requested_host = (urlsplit(url).hostname or "").lower()
    final_host = (urlsplit(fetched.final_url).hostname or "").lower()
    host = host or page_upload.normalise_hostname(requested_host)
    if host is None:
        raise _invalid("Vul de hostnaam van de app in (bv. proxmox.jbogaert.be).")
    name = (
        page_upload.page_name(page)
        if page and page.strip()
        else (
            "start"
            if urlsplit(fetched.final_url).path in ("", "/")
            else page_upload.page_name(
                urlsplit(fetched.final_url).path.strip("/").replace("/", "-")
            )
        )
    )
    found = _UrlFiles(fetched)
    base_match = page_upload._BASE_RE.search(html[:200_000])
    base = (
        urljoin(fetched.final_url, page_upload._unquote(base_match.group(1)))
        if base_match
        else fetched.final_url
    )
    redirected = final_host != requested_host
    login = redirected and bool(_LOGIN_HINT_RE.search(fetched.final_url + html[:50_000]))
    result = await page_upload.store_page(
        ctx,
        html=html,
        base_dir=base,
        found=found,
        host=host,
        name=name,
        filename=fetched.final_url[:200],
        source_url=f"https://{host}{urlsplit(fetched.final_url).path or '/'}",
        origin=SnapshotOrigin.URL_IMPORT,
        bron="url-import",
        extra_info={
            "url": url[:2048],
            "eind_url": fetched.final_url[:2048],
            **({"onveilig": True} if not verify_tls else {}),
            **({"status": "inlogpagina"} if login else {}),
        },
    )
    log.info("url_imported", url=url, final=fetched.final_url, host=host, page=name)
    return schemas.UrlImportResult(
        **result.model_dump(exclude={"unchanged"}),
        final_url=fetched.final_url,
        redirected=redirected,
        login_page=login,
        failed_stylesheets=fetched.failed[:50],
    )


async def refetch_snapshot(ctx: ServiceContext, snapshot_id: uuid.UUID) -> schemas.UrlImportResult:
    """Haalt een via URL geïmporteerde pagina opnieuw op, met dezelfde URL, hostnaam en pagina."""
    snapshot = await ctx.session.get(DomSnapshot, snapshot_id)
    if snapshot is None:
        raise NotFoundError(
            "Snapshot niet gevonden", detail=f"Er is geen snapshot met id {snapshot_id}."
        )
    info = snapshot.capture_info or {}
    url = info.get("url")
    if snapshot.origin != SnapshotOrigin.URL_IMPORT or not isinstance(url, str) or not url:
        raise InvalidInputError(
            "Niet opnieuw op te halen",
            detail="Alleen een via haar URL geïmporteerde pagina kan opnieuw opgehaald worden.",
        )
    service = await ctx.session.get(Service, snapshot.service_id)
    page = info.get("pagina")
    return await import_url(
        ctx,
        url,
        urlsplit(service.base_url).hostname if service else None,
        page if isinstance(page, str) else None,
        verify_tls=not info.get("onveilig", False),
    )
