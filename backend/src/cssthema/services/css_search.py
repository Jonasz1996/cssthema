"""Zoeken in de CSS van alle thema's (R4-9): welk thema gebruikt `.x-panel` of `--ct-bg`?

Zoekt in de draft (wat je in de editor ziet; zonder wijzigingen is dat de live CSS), zonder
hoofdlettergevoeligheid, en geeft per thema de eerste regels met de zoekterm terug.
"""

from sqlalchemy import select

from cssthema.db.models import Theme
from cssthema.repositories.themes import escape_like
from cssthema.schemas import themes as schemas
from cssthema.services.context import ServiceContext

MAX_LINES = 5
MAX_LINE_CHARS = 200


def matching_lines(css: str, query: str) -> tuple[int, list[schemas.CssSearchLine]]:
    """Aantal regels met `query` (hoofdletterongevoelig) en de eerste `MAX_LINES` ervan."""
    needle = query.casefold()
    count = 0
    lines: list[schemas.CssSearchLine] = []
    for number, text in enumerate(css.splitlines(), start=1):
        if needle not in text.casefold():
            continue
        count += 1
        if len(lines) < MAX_LINES:
            shown = text.strip()
            if len(shown) > MAX_LINE_CHARS:
                shown = shown[: MAX_LINE_CHARS - 1] + "…"
            lines.append(schemas.CssSearchLine(line=number, text=shown))
    return count, lines


async def search(ctx: ServiceContext, query: str, *, limit: int) -> schemas.CssSearchResult:
    pattern = "%" + escape_like(query) + "%"
    stmt = (
        select(Theme.id, Theme.slug, Theme.name, Theme.draft_css)
        .where(Theme.deleted_at.is_(None), Theme.draft_css.ilike(pattern, escape="\\"))
        .order_by(Theme.name.asc(), Theme.id.asc())
        .limit(limit + 1)
    )
    rows = (await ctx.session.execute(stmt)).all()
    items: list[schemas.CssSearchHit] = []
    for row in rows[:limit]:
        count, lines = matching_lines(row.draft_css, query)
        if count == 0:
            # ILIKE vond het over een regeleinde heen (zoekterm met een newline): geen regel.
            continue
        items.append(
            schemas.CssSearchHit(
                id=row.id, slug=row.slug, name=row.name, matches=count, lines=lines
            )
        )
    return schemas.CssSearchResult(query=query, items=items, truncated=len(rows) > limit)
