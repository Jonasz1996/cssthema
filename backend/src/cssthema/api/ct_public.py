"""Publieke gedeelde themaset onder `/ct/` (plugin `themaset`).

NPM haalt dit per proxy host op als `/_ct/` (zelfde origin als de app). Staat de plugin uit,
dan antwoordt alles 404 en vallen de apps terug op hun ingebouwde kopie van de set.
"""

from fastapi import APIRouter, Request, Response
from starlette.concurrency import run_in_threadpool

from cssthema import ctset
from cssthema import plugins as plugin_state
from cssthema.config import Settings
from cssthema.domain.hosts import SCRIPT_NAME_RE, STYLE_NAME_RE
from cssthema.services import ctset_service, host_service
from cssthema.services.css_delivery import CssDelivery

router = APIRouter(tags=["public"])

CSS = "text/css; charset=utf-8"
JS = "text/javascript; charset=utf-8"
JSON = "application/json; charset=utf-8"
HTML = "text/html; charset=utf-8"
# De demopagina laadt alleen bestanden van /ct/ zelf: geen inline script of stijl.
DEMO_CSP = (
    "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self' data:; "
    "font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
)
CACHE = "public, max-age=300, stale-while-revalidate=600, stale-if-error=86400"
NOT_FOUND_CACHE = "public, max-age=10"
_HEADERS = {"Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff"}


def _media_type(path: str) -> str:
    if path.endswith(".js"):
        return JS
    if path.endswith(".html"):
        return HTML
    return CSS


def _response(request: Request, text: str, media_type: str) -> Response:
    tag = ctset.etag(text)
    headers = {**_HEADERS, "ETag": tag, "Cache-Control": CACHE}
    if media_type == HTML:
        headers["Content-Security-Policy"] = DEMO_CSP
    if tag in {t.strip() for t in request.headers.get("if-none-match", "").split(",")}:
        return Response(status_code=304, headers=headers)
    return Response(text, media_type=media_type, headers=headers)


def _not_found(path: str) -> Response:
    media = JS if path.endswith(".js") else CSS
    return Response(
        "/* cssthema: not found */\n",
        status_code=404,
        media_type=media,
        headers={**_HEADERS, "Cache-Control": NOT_FOUND_CACHE},
    )


async def _render(request: Request, path: str) -> tuple[str, str] | None:
    """(tekst, media-type) voor een pad onder /ct/, of None."""
    static = ctset.static_file(path)
    if static is not None:
        return static, _media_type(path)
    sessionmaker = request.app.state.sessionmaker
    if path in ("ct-themas.css", "ct-thema.js", "themas/index.json") or (
        path.startswith("themas/") and path.endswith(".css")
    ):
        async with sessionmaker() as session:
            themes = await ctset_service.themes(session)
        if path == "ct-themas.css":
            return ctset.themes_css(themes), CSS
        if path == "ct-thema.js":
            return ctset.thema_js([theme.slug for theme in themes]), JS
        if path == "themas/index.json":
            return ctset.index_json(themes), JSON
        slug = path.removeprefix("themas/").removesuffix(".css")
        theme = next((t for t in themes if t.slug == slug), None)
        return (ctset.theme_css(theme), CSS) if theme else None
    delivery: CssDelivery = request.app.state.css_delivery
    settings: Settings = request.app.state.settings
    if path.startswith("adapters/") and path.endswith(".css"):
        name = path.removeprefix("adapters/").removesuffix(".css")
        builtin = ctset.builtin_adapter(name)
        if builtin is not None:
            return builtin, CSS
        if ctset.NAME_RE.fullmatch(name):
            item = await delivery.latest(f"{ctset.ADAPTER_PREFIX}{name}")
            if item is not None:
                return item.css, CSS
        return None
    if path.startswith("eigen/"):
        name = path.removeprefix("eigen/")
        if name.endswith(".css") and STYLE_NAME_RE.fullmatch(name[:-4]):
            part = await host_service.style_part(delivery, settings.css_files_dir, name[:-4])
            return (part.content, CSS) if part.content is not None else None
        if name.endswith(".js") and SCRIPT_NAME_RE.fullmatch(name[:-3]):
            content = await run_in_threadpool(host_service.read_file, settings.css_files_dir / name)
            return (content, JS) if content is not None else None
    return None


@router.get(
    "/ct/{path:path}",
    operation_id="public_ct",
    summary="Gedeelde themaset (ct-tokens, ct-thema's, ct-thema.js, adapters, extra's)",
    response_class=Response,
)
@router.head("/ct/{path:path}", include_in_schema=False)
async def ct_file(path: str, request: Request) -> Response:
    settings: Settings = request.app.state.settings
    async with request.app.state.sessionmaker() as session:
        if not await plugin_state.enabled(session, settings, "themaset"):
            return _not_found(path)
    if ".." in path or "//" in path or len(path) > 200:
        return _not_found(path)
    rendered = await _render(request, path)
    if rendered is None:
        return _not_found(path)
    return _response(request, *rendered)
