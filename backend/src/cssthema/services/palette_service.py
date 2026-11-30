"""Paletten: lezen, en eigen paletten maken, dupliceren, bewerken en verwijderen (D8).

De ingebouwde paletten (migratie 0002) blijven vast: dupliceer er een om het aan te passen.
Een palet wordt bij het publiceren in de CSS van een thema gezet; een wijziging komt dus pas
live bij de volgende publicatie van de thema's die het gebruiken (de editor toont ze meteen).
"""

import uuid
from datetime import UTC, datetime

from cssthema.db.models import Palette as PaletteModel
from cssthema.domain.css.slugs import is_valid_slug, slugify
from cssthema.domain.palettes.builtin import ordered_tokens, validate_tokens
from cssthema.repositories import palettes as palette_repo
from cssthema.schemas.palettes import MAX_TOKENS, Palette, PaletteCreate, PaletteUpdate
from cssthema.services import audit
from cssthema.services.context import ServiceContext
from cssthema.services.errors import (
    InvalidInputError,
    InvalidSlugError,
    NotFoundError,
    SlugConflictError,
    StateConflictError,
)


def _view(palette: PaletteModel, theme_count: int) -> Palette:
    return Palette(
        id=palette.id,
        slug=palette.slug,
        name=palette.name,
        tokens=ordered_tokens(palette.tokens or {}),
        is_builtin=palette.is_builtin,
        theme_count=theme_count,
        created_at=palette.created_at,
    )


async def list_palettes(ctx: ServiceContext) -> list[Palette]:
    return [_view(p, count) for p, count in await palette_repo.list_palettes(ctx.session)]


async def get_palette(ctx: ServiceContext, palette_id: uuid.UUID) -> Palette:
    found = await palette_repo.get_palette_with_count(ctx.session, palette_id)
    if found is None:
        raise NotFoundError("Palet niet gevonden", detail=f"Er is geen palet met id {palette_id}.")
    return _view(*found)


def _clean_tokens(tokens: dict[str, str]) -> dict[str, str]:
    if len(tokens) > MAX_TOKENS:
        raise InvalidInputError(
            "Te veel tokens", detail=f"Een palet heeft hoogstens {MAX_TOKENS} tokens."
        )
    cleaned = {name.strip(): value.strip() for name, value in tokens.items()}
    try:
        validate_tokens(cleaned)
    except ValueError as exc:
        raise InvalidInputError("Ongeldig token", detail=str(exc)) from exc
    return ordered_tokens(cleaned)


async def _active(ctx: ServiceContext, palette_id: uuid.UUID) -> PaletteModel:
    palette = await palette_repo.get_active_palette(ctx.session, palette_id)
    if palette is None:
        raise NotFoundError("Palet niet gevonden", detail=f"Er is geen palet met id {palette_id}.")
    return palette


async def _free_slug(ctx: ServiceContext, base: str) -> str:
    slug = base[:64]
    number = 2
    while await palette_repo.get_palette_by_slug(ctx.session, slug) is not None:
        suffix = f"-{number}"
        slug = f"{base[: 64 - len(suffix)]}{suffix}"
        number += 1
    return slug


async def create_palette(ctx: ServiceContext, data: PaletteCreate) -> Palette:
    source = await _active(ctx, data.from_palette_id) if data.from_palette_id else None
    tokens = data.tokens if data.tokens is not None else dict(source.tokens or {}) if source else {}
    tokens = _clean_tokens(tokens)
    if data.slug:
        slug = data.slug.strip()
        if not is_valid_slug(slug):
            raise InvalidSlugError(
                "Ongeldige slug", detail="Kleine letters, cijfers en koppeltekens."
            )
        if await palette_repo.get_palette_by_slug(ctx.session, slug) is not None:
            raise SlugConflictError("Slug bestaat al", detail=f"Er is al een palet {slug}.")
    else:
        slug = await _free_slug(ctx, slugify(data.name) or "palet")
    palette = PaletteModel(
        slug=slug,
        name=data.name.strip(),
        tokens=tokens,
        is_builtin=False,
        created_by=ctx.actor.user_id,
    )
    ctx.session.add(palette)
    await ctx.session.flush()
    audit.record(
        ctx,
        "palette.create",
        entity_id=palette.id,
        entity_type="palette",
        changes={"slug": slug, "from": str(source.id) if source else None},
    )
    await ctx.session.commit()
    return _view(palette, 0)


async def update_palette(
    ctx: ServiceContext, palette_id: uuid.UUID, data: PaletteUpdate
) -> Palette:
    palette = await _active(ctx, palette_id)
    if palette.is_builtin:
        raise StateConflictError(
            "Ingebouwd palet", detail="Een ingebouwd palet blijft vast: dupliceer het eerst."
        )
    changes: dict[str, object] = {}
    if data.name is not None and data.name.strip() != palette.name:
        changes["name"] = data.name.strip()
        palette.name = data.name.strip()
    if data.tokens is not None:
        tokens = _clean_tokens(data.tokens)
        if tokens != ordered_tokens(palette.tokens or {}):
            changes["tokens"] = sorted(tokens)
            palette.tokens = tokens
    if changes:
        audit.record(
            ctx, "palette.update", entity_id=palette.id, entity_type="palette", changes=changes
        )
        await ctx.session.commit()
    return await get_palette(ctx, palette_id)


async def delete_palette(ctx: ServiceContext, palette_id: uuid.UUID) -> None:
    found = await palette_repo.get_palette_with_count(ctx.session, palette_id)
    if found is None:
        raise NotFoundError("Palet niet gevonden", detail=f"Er is geen palet met id {palette_id}.")
    palette, count = found
    if palette.is_builtin:
        raise StateConflictError("Ingebouwd palet", detail="Een ingebouwd palet blijft staan.")
    if count:
        raise StateConflictError(
            "Palet in gebruik",
            detail=f"{count} thema('s) gebruiken dit palet; kies daar eerst een ander palet.",
        )
    palette.deleted_at = datetime.now(UTC)
    audit.record(ctx, "palette.delete", entity_id=palette.id, entity_type="palette")
    await ctx.session.commit()
