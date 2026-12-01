"""Dashboard en paletten (alleen lezen)."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import update

from cssthema.db.models import Theme
from tests.integration.api_helpers import Api

BUILTIN = {
    "terminal",
    "nord",
    "dracula",
    "catppuccin-mocha",
    "gruvbox-dark",
    "solarized-dark",
    "tokyo-night",
}


async def test_palettes(api: Api) -> None:
    palettes = (await api.client.get("/api/v1/palettes")).json()
    builtin = [p for p in palettes if p["is_builtin"]]
    assert {p["slug"] for p in builtin} == BUILTIN
    assert palettes[: len(builtin)] == builtin  # ingebouwde eerst
    terminal = next(p for p in palettes if p["slug"] == "terminal")
    assert terminal["tokens"]["bg"] == "#141414"
    assert list(terminal["tokens"])[:3] == ["bg", "surface", "fg"]

    before = terminal["theme_count"]
    await api.create_theme(palette_id=terminal["id"])
    response = await api.client.get(f"/api/v1/palettes/{terminal['id']}")
    assert response.status_code == 200
    assert response.json()["theme_count"] == before + 1

    response = await api.client.get(f"/api/v1/palettes/{uuid.uuid4()}")
    assert response.status_code == 404


async def test_dashboard(api: Api) -> None:
    before = (await api.client.get("/api/v1/dashboard")).json()
    published = await api.published_theme()
    dirty = await api.published_theme()
    await api.save_draft(dirty, "a { color: blue }")
    deleted = await api.create_theme()
    await api.client.delete(f"/api/v1/themes/{deleted['id']}")
    draft_only = await api.create_theme(css="a{}")

    after = (await api.client.get("/api/v1/dashboard")).json()
    assert after["themes_total"] == before["themes_total"] + 3
    assert after["themes_published"] == before["themes_published"] + 2
    assert after["themes_draft_dirty"] == before["themes_draft_dirty"] + 2  # dirty + draft_only
    assert after["themes_deleted"] == before["themes_deleted"] + 1
    assert after["palettes_total"] >= len(BUILTIN)
    assert [t["id"] for t in after["recent"][:3]] == [
        draft_only["id"],
        dirty["id"],
        published["id"],
    ]
    assert len(after["recent"]) <= 5


async def test_dashboard_stale_drafts(api: Api) -> None:
    """R14-4: drafts die 7 dagen of langer niet gepubliceerd zijn, telt het dashboard apart."""
    before = (await api.client.get("/api/v1/dashboard")).json()["themes_draft_stale"]
    old_dirty = await api.published_theme()
    await api.save_draft(old_dirty, "a { color: blue }")
    old_clean = await api.published_theme()
    fresh = await api.create_theme(css="a{}")
    week_ago = datetime.now(UTC) - timedelta(days=8)
    async with api.app.state.sessionmaker() as session:
        await session.execute(
            update(Theme)
            .where(Theme.id.in_([uuid.UUID(old_dirty["id"]), uuid.UUID(old_clean["id"])]))
            .values(draft_updated_at=week_ago)
        )
        await session.commit()

    after = (await api.client.get("/api/v1/dashboard")).json()
    assert after["themes_draft_stale"] == before + 1  # alleen old_dirty
    assert fresh["draft_dirty"]
