"""Drafts in bulk publiceren of opruimen (`POST /api/v1/themes/bulk-drafts`)."""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncEngine

from tests.integration.api_helpers import Api, audit_actions

BULK = "/api/v1/themes/bulk-drafts"
THEMES = "/api/v1/themes"
BAD_CSS = "a {\n  background: url(https://evil.example/x.png);\n}"


async def _bulk(api: Api, **payload: Any) -> dict[str, Any]:
    response = await api.client.post(BULK, json=payload)
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


def _by_id(result: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {item["theme_id"]: item for item in result["items"]}


async def _dirty_theme(api: Api, css: str = "a { color: blue; }") -> dict[str, Any]:
    theme = await api.published_theme()
    await api.save_draft(theme, css)
    return theme


async def test_dry_run_changes_nothing(api: Api) -> None:
    dirty = await _dirty_theme(api)
    clean = await api.published_theme()
    never = await api.create_theme(css="b { color: red; }")
    broken = await api.create_theme(css=BAD_CSS)
    targets = [{"id": t["id"]} for t in (dirty, clean, never, broken)]

    result = await _bulk(api, action="publish", themes=targets)
    assert result["dry_run"] is True
    items = _by_id(result)
    assert items[dirty["id"]]["outcome"] == "ready"
    assert items[never["id"]]["outcome"] == "ready"
    assert items[clean["id"]]["outcome"] == "skipped"
    assert items[broken["id"]]["outcome"] == "failed"
    assert "lint-fout" in items[broken["id"]]["reason"]
    assert (result["ready"], result["skipped"], result["failed"]) == (2, 1, 1)

    detail = (await api.client.get(f"{THEMES}/{dirty['id']}")).json()
    assert detail["draft_dirty"] is True
    assert detail["latest_version_number"] == 1


async def test_publish_in_bulk(api: Api, engine: AsyncEngine) -> None:
    first = await _dirty_theme(api)
    second = await api.create_theme(css="b { color: red; }")
    broken = await api.create_theme(css=BAD_CSS)
    targets = [{"id": t["id"], "lock_version": t["lock_version"]} for t in (first, second, broken)]

    result = await _bulk(api, action="publish", themes=targets, dry_run=False, message="Opruim")
    items = _by_id(result)
    assert items[first["id"]]["outcome"] == "published"
    assert items[first["id"]]["version_number"] == 2
    assert items[second["id"]]["outcome"] == "published"
    assert items[broken["id"]]["outcome"] == "failed"
    assert result["done"] == 2

    for theme in (first, second):
        detail = (await api.client.get(f"{THEMES}/{theme['id']}")).json()
        assert detail["draft_dirty"] is False
        assert detail["status"] == "published"
        assert detail["published_version"]["message"] == "Opruim"
    assert ("theme.publish", {"version": 2}) in await audit_actions(engine, first["id"])


async def test_discard_in_bulk(api: Api, engine: AsyncEngine) -> None:
    dirty = await _dirty_theme(api, css="a { color: green; }")
    never = await api.create_theme(css="b { color: red; }")

    result = await _bulk(
        api, action="discard", themes=[{"id": dirty["id"]}, {"id": never["id"]}], dry_run=False
    )
    items = _by_id(result)
    assert items[dirty["id"]]["outcome"] == "discarded"
    assert items[never["id"]]["outcome"] == "skipped"
    assert "Nog nooit gepubliceerd" in items[never["id"]]["reason"]

    detail = (await api.client.get(f"{THEMES}/{dirty['id']}")).json()
    assert detail["draft_dirty"] is False
    assert detail["latest_version_number"] == 1
    draft = (await api.client.get(f"{THEMES}/{dirty['id']}/draft")).json()
    assert draft["css"] == "body { color: red; }"
    assert items[dirty["id"]]["lock_version"] == detail["lock_version"]
    actions = [action for action, _ in await audit_actions(engine, dirty["id"])]
    assert actions[-1] == "theme.draft_discard"


async def test_changed_since_confirmation_is_skipped(api: Api) -> None:
    theme = await _dirty_theme(api)
    seen = theme["lock_version"]
    await api.save_draft(theme, "a { color: purple; }")

    result = await _bulk(
        api, action="publish", themes=[{"id": theme["id"], "lock_version": seen}], dry_run=False
    )
    item = result["items"][0]
    assert item["outcome"] == "skipped"
    assert "Intussen gewijzigd" in item["reason"]
    detail = (await api.client.get(f"{THEMES}/{theme['id']}")).json()
    assert detail["latest_version_number"] == 1


async def test_all_dirty_themes_without_list(api: Api) -> None:
    dirty = await _dirty_theme(api)
    clean = await api.published_theme()
    deleted = await _dirty_theme(api)
    response = await api.client.delete(f"{THEMES}/{deleted['id']}")
    assert response.status_code == 204

    items = _by_id(await _bulk(api, action="discard"))
    assert items[dirty["id"]]["outcome"] == "ready"
    assert clean["id"] not in items
    assert deleted["id"] not in items


async def test_unknown_theme_is_reported(api: Api) -> None:
    missing = "00000000-0000-4000-8000-000000000000"
    result = await _bulk(api, action="publish", themes=[{"id": missing}])
    assert result["items"] == [
        {
            "theme_id": missing,
            "slug": "",
            "name": "",
            "outcome": "skipped",
            "reason": "Thema niet gevonden.",
            "lock_version": None,
            "version_number": None,
        }
    ]


async def test_invalid_action(api: Api) -> None:
    response = await api.client.post(BULK, json={"action": "delete"})
    assert response.status_code == 422
