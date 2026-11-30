"""Paletten: lezen, maken en dupliceren, bewerken, verwijderen (D8)."""

import uuid

from fastapi import APIRouter, Response, status

from cssthema.api.deps import Ctx
from cssthema.api.errors import Problem
from cssthema.schemas.palettes import Palette, PaletteCreate, PaletteUpdate
from cssthema.services import palette_service

router = APIRouter(prefix="/palettes", tags=["palettes"])


@router.get("", response_model=list[Palette], operation_id="palettes_list")
async def list_palettes(ctx: Ctx) -> list[Palette]:
    """Alle paletten; de ingebouwde eerst, daarna op naam."""
    return await palette_service.list_palettes(ctx)


@router.get(
    "/{palette_id}",
    response_model=Palette,
    operation_id="palettes_get",
    responses={404: {"model": Problem, "description": "Palet niet gevonden"}},
)
async def get_palette(palette_id: uuid.UUID, ctx: Ctx) -> Palette:
    return await palette_service.get_palette(ctx, palette_id)


_ERRORS: dict[int | str, dict[str, object]] = {
    404: {"model": Problem, "description": "Palet niet gevonden"},
    409: {"model": Problem, "description": "Ingebouwd, in gebruik of slug bestaat al"},
    422: {"model": Problem, "description": "Ongeldige naam, slug of tokens"},
}


@router.post(
    "",
    response_model=Palette,
    status_code=status.HTTP_201_CREATED,
    operation_id="palettes_create",
    summary="Palet maken of dupliceren (`from_palette_id`)",
    responses=_ERRORS,
)
async def create_palette(data: PaletteCreate, ctx: Ctx) -> Palette:
    return await palette_service.create_palette(ctx, data)


@router.patch(
    "/{palette_id}",
    response_model=Palette,
    operation_id="palettes_update",
    summary="Naam of tokens van een eigen palet wijzigen",
    responses=_ERRORS,
)
async def update_palette(palette_id: uuid.UUID, data: PaletteUpdate, ctx: Ctx) -> Palette:
    return await palette_service.update_palette(ctx, palette_id, data)


@router.delete(
    "/{palette_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="palettes_delete",
    summary="Eigen palet verwijderen (niet als een thema het gebruikt)",
    responses=_ERRORS,
)
async def delete_palette(palette_id: uuid.UUID, ctx: Ctx) -> Response:
    await palette_service.delete_palette(ctx, palette_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
