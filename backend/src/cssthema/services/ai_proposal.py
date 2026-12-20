"""AI-voorstel voor een thema (stappenplan D6): Claude schrijft CSS voor de app op de snapshot.

Invoer: de analyse van de snapshot (herkende app met valkuilen, componenten, structuur, meest
gebruikte classes en id's, CSS-variabelen van de app), de schermafbeelding uit de capture als
die er is, het palet van het thema (`--ct-*`) en de huidige draft. Niet de volledige HTML: die
is tot 1,6 MB en de analyse bevat wat een thema nodig heeft.

Uitvoer: CSS en een korte uitleg, als voorstel. Er wordt niets opgeslagen of gepubliceerd; de
editor zet de CSS in de draft (vervangen of eronder) en de gebruiker kijkt hem na in de
preview, met de waarschuwing "selector matcht niets" erbij.

Zonder `ANTHROPIC_API_KEY` geeft het endpoint 503 `ai_unavailable` en staat de knop uit.
"""

import base64
import json
import uuid
from typing import Any

import anthropic
from starlette.concurrency import run_in_threadpool

from cssthema import locales
from cssthema.db.models import Asset, DomSnapshot, Palette, Theme
from cssthema.domain import dom_analysis, fingerprints
from cssthema.logging import get_logger
from cssthema.schemas import captures as capture_schemas
from cssthema.services import service_catalog, storage
from cssthema.services.context import ServiceContext
from cssthema.services.errors import AiUnavailableError, NotFoundError

log = get_logger(__name__)

MAX_DRAFT_CHARS = 60_000
MAX_SCREENSHOT_BYTES = 4 * 1024 * 1024

STYLES = {
    "huisstijl": "de huisstijl van de gebruiker: donkergrijs (radiale gradient #3a3a3a naar #000 "
    "op de achtergrond), panelen rgba(20,20,20,.85), grijze knoppen, tekst #e5e5e5, rustig en "
    "zonder felle accenten",
    "nord": "Nord (poolnacht #2e3440-#4c566a, sneeuwstorm #d8dee9-#eceff4, accent #88c0d0)",
    "dracula": "Dracula (#282a36 achtergrond, #f8f8f2 tekst, accenten #bd93f9 en #ff79c6)",
    "catppuccin": "Catppuccin Mocha (#1e1e2e basis, #cdd6f4 tekst, accent #cba6f7)",
    "gruvbox": "Gruvbox dark (#282828 achtergrond, #ebdbb2 tekst, accenten #fabd2f en #fe8019)",
    "solarized": "Solarized dark (#002b36 basis, #839496 tekst, accent #268bd2)",
    "glassmorphism": "glassmorphism: donkere doorschijnende panelen met backdrop-filter blur, "
    "zachte randen en schaduwen",
}

SYSTEM = """Je schrijft CSS-thema's voor zelfgehoste webapps. Het thema wordt via een reverse \
proxy als extra stylesheet in de bestaande app geladen, ná de eigen CSS van de app. Je kunt de \
HTML niet wijzigen en er draait geen eigen JavaScript.

Regels:
- Gebruik alleen selectors die in de analyse van de pagina voorkomen (classes, id's, \
elementen, componenten), of algemene elementen zoals body, a, input, button, table.
- Verander kleuren, achtergronden, randen, schaduwen, afronding en lettertypes. Laat \
afmetingen, posities en layout met rust, tenzij de valkuilen iets anders zeggen.
- Heeft het thema een palet, gebruik dan de `--ct-*`-variabelen met een vaste waarde als \
terugval, bv. `var(--ct-bg, #1b1b1b)`. Zet anders zelf variabelen op :root.
- Overschrijf waar mogelijk de CSS-variabelen van de app zelf; dat is robuuster dan selectors.
- Gebruik `!important` alleen waar de app inline stijlen of zeer specifieke selectors heeft.
- Geen @import, geen url() naar externe adressen, geen expression() of behavior.
- Schrijf compacte, leesbare CSS met korte commentaren per blok.
- Bouw je verder op een bestaande draft, behoud dan wat werkt en vul aan.
"""

# De taal van de commentaren in de CSS en van de uitleg: die van de gebruiker (Accept-Language).
LANGUAGE_NAMES = {"nl": "het Nederlands", "en": "het Engels"}


def system_prompt(language: str) -> str:
    """De systeemprompt, met de taal waarin het model commentaren en uitleg schrijft."""
    name = LANGUAGE_NAMES.get(language, f"de taal met code '{language}'")
    return SYSTEM + f"- Schrijf de commentaren in de CSS en de uitleg in {name}.\n"


SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "css": {"type": "string", "description": "De volledige CSS van het voorstel."},
        "uitleg": {
            "type": "string",
            "description": "Twee tot vijf zinnen: wat het thema doet en waar je op moet letten.",
        },
    },
    "required": ["css", "uitleg"],
    "additionalProperties": False,
}


def _client(api_key: str) -> anthropic.AsyncAnthropic:
    return anthropic.AsyncAnthropic(api_key=api_key, max_retries=2, timeout=300)


async def _screenshot(ctx: ServiceContext, snapshot: DomSnapshot) -> tuple[bytes, str] | None:
    shots = (snapshot.capture_info or {}).get("screenshots") or {}
    asset_id = shots.get("origineel") or shots.get("met_thema")
    if not asset_id:
        return None
    try:
        asset = await ctx.session.get(Asset, uuid.UUID(str(asset_id)))
    except ValueError:
        return None
    if asset is None or asset.content_type not in ("image/jpeg", "image/png", "image/webp"):
        return None
    data = await run_in_threadpool(storage.read, ctx.settings.storage_dir, asset)
    if data is None or len(data) > MAX_SCREENSHOT_BYTES:
        return None
    return data, asset.content_type


def _brief(
    document: capture_schemas.SnapshotDocument,
    analysis: dom_analysis.DomAnalysis,
    app: fingerprints.Detection | None,
    palette: Palette | None,
    draft: str,
    style: str,
    note: str | None,
) -> str:
    facts: dict[str, Any] = {
        "host": document.hostname,
        "titel": document.title,
        "url": document.url,
        "app": app.as_dict() if app else None,
        "frameworks": analysis.frameworks,
        "componenten": analysis.components,
        "structuur": analysis.structure,
        "classes": [f"{n} ({c}x)" for n, c in analysis.classes.most_common(150)],
        "ids": [n for n, _ in analysis.ids.most_common(60)],
        "elementen": [f"{n} ({c}x)" for n, c in analysis.elements.most_common(40)],
        "variabelen_van_de_app": dict(list(analysis.variables.items())[:150]),
        "palet": {"naam": palette.name, "tokens": palette.tokens} if palette else None,
    }
    parts = [
        f"Schrijf een thema in deze stijl: {STYLES.get(style, style)}.",
        "Analyse van de pagina (JSON):",
        json.dumps(facts, ensure_ascii=False, indent=1),
    ]
    if draft.strip():
        parts += ["Huidige draft van het thema (bouw hierop verder):", draft[:MAX_DRAFT_CHARS]]
    if note:
        parts += ["Extra wens van de gebruiker:", note]
    return "\n\n".join(parts)


async def propose(
    ctx: ServiceContext,
    theme_id: uuid.UUID,
    snapshot_id: uuid.UUID,
    style: str,
    note: str | None,
) -> dict[str, str]:
    key = ctx.settings.anthropic_api_key
    if key is None or not key.get_secret_value().strip():
        raise AiUnavailableError(
            "AI-voorstellen staan uit",
            detail="Zet ANTHROPIC_API_KEY in /etc/cssthema/cssthema.env en draai de installer "
            "opnieuw.",
        )
    theme = await ctx.session.get(Theme, theme_id)
    if theme is None or theme.deleted_at is not None:
        raise NotFoundError("Thema niet gevonden")
    palette = await ctx.session.get(Palette, theme.palette_id) if theme.palette_id else None
    document = await service_catalog.snapshot_document(ctx, snapshot_id)
    snapshot = await ctx.session.get(DomSnapshot, snapshot_id)
    analysis = await run_in_threadpool(dom_analysis.analyse, document.html, document.stylesheets)
    app = fingerprints.detect(document.html, document.url, analysis)
    content: list[dict[str, Any]] = []
    shot = await _screenshot(ctx, snapshot) if snapshot else None
    if shot:
        data, media_type = shot
        content.append(
            {
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": media_type,
                    "data": base64.standard_b64encode(data).decode("ascii"),
                },
            }
        )
        content.append({"type": "text", "text": "Hierboven: de app zonder thema."})
    content.append(
        {
            "type": "text",
            "text": _brief(document, analysis, app, palette, theme.draft_css, style, note),
        }
    )

    messages: Any = [{"role": "user", "content": content}]
    try:
        async with _client(key.get_secret_value()).beta.messages.stream(
            model=ctx.settings.ai_model,
            max_tokens=64000,
            system=system_prompt(locales.current()),
            messages=messages,
            output_config={
                "effort": "medium",
                "format": {"type": "json_schema", "schema": SCHEMA},
            },
            # Weigert het model, dan neemt de API zelf een ander model (opt-in, zie docs).
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        ) as stream:
            message = await stream.get_final_message()
    except anthropic.AuthenticationError as exc:
        raise AiUnavailableError(
            "AI-sleutel geweigerd", detail="Controleer ANTHROPIC_API_KEY."
        ) from exc
    except anthropic.RateLimitError as exc:
        raise AiUnavailableError(
            "AI even te druk", detail="Probeer het over een minuut opnieuw."
        ) from exc
    except anthropic.APIStatusError as exc:
        raise AiUnavailableError(
            "AI gaf een fout", detail=f"HTTP {exc.status_code}: {exc.message}"
        ) from exc
    except anthropic.APIConnectionError as exc:
        raise AiUnavailableError(
            "AI niet bereikbaar", detail="De server kan api.anthropic.com niet bereiken."
        ) from exc

    if message.stop_reason == "refusal":
        raise AiUnavailableError(
            "AI weigerde dit voorstel", detail="Probeer een andere stijl of wens."
        )
    if message.stop_reason == "max_tokens":
        raise AiUnavailableError(
            "Voorstel te lang", detail="Probeer het opnieuw met een kortere wens."
        )
    text = next((b.text for b in message.content if b.type == "text"), "")
    try:
        data = json.loads(text)
        css, uitleg = str(data["css"]), str(data["uitleg"])
    except (ValueError, KeyError, TypeError) as exc:
        raise AiUnavailableError("Onbruikbaar antwoord van de AI") from exc
    log.info(
        "ai_proposal",
        theme=theme.slug,
        snapshot=str(snapshot_id),
        style=style,
        model=message.model,
        input_tokens=message.usage.input_tokens,
        output_tokens=message.usage.output_tokens,
    )
    return {"css": css, "uitleg": uitleg, "model": message.model}
