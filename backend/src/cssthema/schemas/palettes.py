"""Schema's voor paletten."""

import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class Palette(BaseModel):
    id: uuid.UUID
    slug: str
    name: str
    tokens: dict[str, str] = Field(
        description="Design tokens; in gecompileerde CSS als `--ct-<naam>`.",
        examples=[{"bg": "#2e3440", "fg": "#eceff4", "radius": "6px"}],
    )
    is_builtin: bool
    theme_count: int = Field(description="Aantal (niet-verwijderde) thema's met dit palet.")
    created_at: datetime


MAX_TOKENS = 100


class PaletteCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    slug: str | None = Field(default=None, max_length=64, description="Leeg: uit de naam.")
    tokens: dict[str, str] | None = Field(
        default=None, description="Leeg met `from_palette_id`: de tokens van dat palet."
    )
    from_palette_id: uuid.UUID | None = Field(default=None, description="Dupliceren.")


class PaletteUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    tokens: dict[str, str] | None = None
