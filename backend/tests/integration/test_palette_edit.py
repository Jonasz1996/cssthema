"""Eigen paletten maken, dupliceren, bewerken en verwijderen (D8)."""

import uuid

from tests.integration.api_helpers import Api


def name() -> str:
    return f"Test palet {uuid.uuid4().hex[:8]}"


async def builtin(api: Api) -> dict[str, object]:
    palettes = (await api.client.get("/api/v1/palettes")).json()
    return next(p for p in palettes if p["is_builtin"])


async def test_duplicate_edit_and_delete(api: Api) -> None:
    source = await builtin(api)
    response = await api.client.post(
        "/api/v1/palettes", json={"name": name(), "from_palette_id": source["id"]}
    )
    assert response.status_code == 201, response.text
    copy = response.json()
    assert copy["is_builtin"] is False and copy["tokens"] == source["tokens"]
    assert copy["slug"].startswith("test-palet-")

    tokens = {**copy["tokens"], "bg": "#101010", "extra-accent": "rgb(1, 2, 3)"}
    changed = await api.client.patch(
        f"/api/v1/palettes/{copy['id']}", json={"name": "Mijn donker", "tokens": tokens}
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["name"] == "Mijn donker"
    assert changed.json()["tokens"]["bg"] == "#101010"
    assert list(changed.json()["tokens"])[-1] == "extra-accent"  # eigen tokens achteraan

    # In gebruik: niet verwijderen.
    theme = await api.create_theme(palette_id=copy["id"])
    refused = await api.client.delete(f"/api/v1/palettes/{copy['id']}")
    assert refused.status_code == 409 and refused.json()["code"] == "state_conflict"
    unlinked = await api.client.patch(
        f"/api/v1/themes/{theme['id']}",
        json={"palette_id": None},
        headers={"If-Match": f'"lv-{theme["lock_version"]}"'},
    )
    assert unlinked.status_code == 200, unlinked.text
    assert (await api.client.delete(f"/api/v1/palettes/{copy['id']}")).status_code == 204
    assert (await api.client.get(f"/api/v1/palettes/{copy['id']}")).status_code == 404


async def test_builtin_stays_fixed_and_tokens_are_checked(api: Api) -> None:
    source = await builtin(api)
    edit = await api.client.patch(f"/api/v1/palettes/{source['id']}", json={"name": "Anders"})
    assert edit.status_code == 409
    assert (await api.client.delete(f"/api/v1/palettes/{source['id']}")).status_code == 409

    for bad in ({"bg": "red; } body { display:none"}, {"Bad Name": "red"}, {"bg": " "}):
        response = await api.client.post("/api/v1/palettes", json={"name": name(), "tokens": bad})
        assert response.status_code == 422, (bad, response.text)

    first = (
        await api.client.post("/api/v1/palettes", json={"name": "Dubbel", "tokens": {}})
    ).json()
    second = (
        await api.client.post("/api/v1/palettes", json={"name": "Dubbel", "tokens": {}})
    ).json()
    assert first["slug"] != second["slug"]
    taken = await api.client.post(
        "/api/v1/palettes", json={"name": "x", "slug": first["slug"], "tokens": {}}
    )
    assert taken.status_code == 409
    for palette in (first, second):
        await api.client.delete(f"/api/v1/palettes/{palette['id']}")
