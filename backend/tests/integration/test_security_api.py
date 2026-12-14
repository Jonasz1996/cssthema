"""API-keys (Bearer ct_…) en de audit-log."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient

from cssthema.config import Settings
from cssthema.main import create_app
from tests.integration.api_helpers import Api


async def _new_key(api: Api, scopes: list[str], **extra: object) -> dict[str, object]:
    response = await api.client.post(
        "/api/v1/api-keys", json={"name": "it-monitoring", "scopes": scopes, **extra}
    )
    assert response.status_code == 201, response.text
    body: dict[str, object] = response.json()
    assert str(body["secret"]).startswith(f"ct_{body['prefix']}_")
    return body


def _bearer(key: dict[str, object]) -> dict[str, str]:
    return {"Authorization": f"Bearer {key['secret']}"}


async def test_read_key_reads_but_cannot_write(api: Api) -> None:
    key = await _new_key(api, ["themes:read"])
    assert (await api.client.get("/api/v1/themes", headers=_bearer(key))).status_code == 200
    write = await api.client.post(
        "/api/v1/themes", json={"name": "x", "slug": "it-key-ro"}, headers=_bearer(key)
    )
    assert write.status_code == 403
    assert write.json()["code"] == "forbidden_role"


async def test_write_key_writes_and_is_in_audit(api: Api) -> None:
    key = await _new_key(api, ["themes:read", "themes:write"])
    created = await api.client.post(
        "/api/v1/themes", json={"name": "Key", "slug": "it-key-rw"}, headers=_bearer(key)
    )
    assert created.status_code == 201, created.text
    audit = (await api.client.get("/api/v1/audit", params={"entity_type": "theme"})).json()
    entry = next(e for e in audit["items"] if e["entity_id"] == created.json()["id"])
    assert entry["actor_api_key_id"] == key["id"]


async def test_bad_revoked_and_expired_keys_get_401(api: Api) -> None:
    bad = await api.client.get(
        "/api/v1/themes", headers={"Authorization": "Bearer ct_00000000_" + "x" * 40}
    )
    assert bad.status_code == 401
    assert bad.json()["code"] == "invalid_api_key"
    assert bad.headers["www-authenticate"] == "Bearer"

    key = await _new_key(api, ["themes:read"])
    assert (await api.client.delete(f"/api/v1/api-keys/{key['id']}")).status_code == 204
    assert (await api.client.get("/api/v1/themes", headers=_bearer(key))).status_code == 401

    past = (datetime.now(UTC) - timedelta(days=1)).isoformat()
    refused = await api.client.post(
        "/api/v1/api-keys", json={"name": "oud", "scopes": ["themes:read"], "expires_at": past}
    )
    assert refused.status_code == 422


async def test_key_cannot_manage_keys_and_secret_is_never_listed(api: Api) -> None:
    key = await _new_key(api, ["themes:read", "themes:write", "audit:read"])
    assert (await api.client.get("/api/v1/api-keys", headers=_bearer(key))).status_code == 403
    listed = (await api.client.get("/api/v1/api-keys")).json()
    mine = next(k for k in listed if k["id"] == key["id"])
    assert "secret" not in mine
    assert (await api.client.get("/api/v1/audit", headers=_bearer(key))).status_code == 200


async def test_audit_needs_audit_scope_with_a_key(api: Api) -> None:
    key = await _new_key(api, ["themes:read"])
    assert (await api.client.get("/api/v1/audit", headers=_bearer(key))).status_code == 403


async def test_audit_paginates(api: Api) -> None:
    for _ in range(3):
        await _new_key(api, ["themes:read"])
    first = (await api.client.get("/api/v1/audit", params={"limit": 2})).json()
    assert len(first["items"]) == 2 and first["next_before_id"]
    second = (
        await api.client.get(
            "/api/v1/audit", params={"limit": 2, "before_id": first["next_before_id"]}
        )
    ).json()
    assert second["items"][0]["id"] < first["items"][-1]["id"]


async def test_audit_export_csv_with_filters(api: Api) -> None:
    """R3-10: de audit-log als CSV, gefilterd op actie en periode."""
    import csv
    import io

    await _new_key(api, ["themes:read"])
    created = await api.client.post("/api/v1/themes", json={"name": "=1+1", "slug": "it-csv"})
    assert created.status_code == 201, created.text
    today = datetime.now(UTC).date().isoformat()
    response = await api.client.get(
        "/api/v1/audit/export.csv", params={"action": "theme.", "since": today, "until": today}
    )
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/csv")
    assert "cssthema-audit-" in response.headers["content-disposition"]
    rows = list(csv.reader(io.StringIO(response.text.lstrip("\ufeff"))))
    assert rows[0][:5] == ["id", "tijd", "wie", "via_api_key", "actie"]
    assert rows[1:] and all(row[4].startswith("theme.") for row in rows[1:])
    ids = [int(row[0]) for row in rows[1:]]
    assert ids == sorted(ids)  # oudste eerst
    mine = next(row for row in rows[1:] if row[6] == created.json()["id"])
    assert not mine[9].startswith("=")  # geen formule in een rekenblad

    yesterday = (datetime.now(UTC) - timedelta(days=1)).date().isoformat()
    old = await api.client.get("/api/v1/audit/export.csv", params={"until": yesterday})
    assert all(not row[1].startswith(today) for row in csv.reader(io.StringIO(old.text)))


async def test_audit_export_needs_audit_scope_with_a_key(api: Api) -> None:
    key = await _new_key(api, ["themes:read"])
    denied = await api.client.get("/api/v1/audit/export.csv", headers=_bearer(key))
    assert denied.status_code == 403


@pytest.fixture
async def viewer_client(settings: Settings) -> AsyncIterator[AsyncClient]:
    app = create_app(settings.model_copy(update={"auth_mode": "lokaal"}))
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client,
    ):
        yield client


async def test_login_mode_still_closed_without_key(viewer_client: AsyncClient) -> None:
    assert (await viewer_client.get("/api/v1/api-keys")).status_code == 401
    assert (await viewer_client.get("/api/v1/audit")).status_code == 401


async def test_system_info_for_admin(api: Api) -> None:
    """R4-10: versies, database, Redis en schijven; met een key alleen met `audit:read`."""
    response = await api.client.get("/api/v1/system")
    assert response.status_code == 200, response.text
    info = response.json()
    assert info["version"]
    # Webcheck 13/12: de commit van de draaiende code (uit de git-checkout in de test).
    assert info["commit"] is None or len(info["commit"]) == 40
    assert info["postgres_version"]
    assert info["database_bytes"] > 0
    assert info["migration"]
    assert info["sso_enabled"] is False and info["sso_reachable"] is None  # R15-3
    assert info["redis_version"]
    assert info["themes"] >= 0
    # Testinstallatie 14/12: zonder back-up waarschuwt het dashboard pas 36 uur na de installatie.
    assert info["installed_at"]
    assert {disk["name"] for disk in info["disks"]} == {"css-files", "storage"}
    for disk in info["disks"]:
        if disk["exists"]:
            assert 0 <= disk["free_bytes"] <= disk["total_bytes"]

    key = await _new_key(api, ["themes:read"])
    assert (await api.client.get("/api/v1/system", headers=_bearer(key))).status_code == 403
    audit_key = await _new_key(api, ["audit:read"])
    assert (await api.client.get("/api/v1/system", headers=_bearer(audit_key))).status_code == 200


async def test_audit_filters_on_actor(api: Api) -> None:
    """R9-7: alleen wat één API-key (of gebruiker) deed, ook in de CSV."""
    key = await _new_key(api, ["themes:read", "themes:write"])
    created = await api.client.post(
        "/api/v1/themes", json={"name": "Wie", "slug": "it-audit-wie"}, headers=_bearer(key)
    )
    assert created.status_code == 201, created.text
    page = (await api.client.get("/api/v1/audit", params={"actor": key["id"]})).json()
    assert page["items"], page
    assert {e["actor_api_key_id"] for e in page["items"]} == {key["id"]}
    assert any(e["entity_id"] == created.json()["id"] for e in page["items"])

    csv_text = (await api.client.get("/api/v1/audit/export.csv", params={"actor": key["id"]})).text
    lines = csv_text.strip().splitlines()
    assert len(lines) >= 2 and all(str(key["id"]) in line for line in lines[1:])

    nobody = "00000000-0000-7000-8000-00000000dead"
    assert (await api.client.get("/api/v1/audit", params={"actor": nobody})).json()["items"] == []
    assert (await api.client.get("/api/v1/audit", params={"actor": "x"})).status_code == 422


async def test_rename_key_keeps_the_secret_and_is_audited(api: Api) -> None:
    """R10-6: andere naam, zelfde geheim en scopes."""
    key = await _new_key(api, ["themes:read"])
    renamed = await api.client.patch(f"/api/v1/api-keys/{key['id']}", json={"name": "zabbix"})
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "zabbix" and renamed.json()["scopes"] == ["themes:read"]
    assert (await api.client.get("/api/v1/themes", headers=_bearer(key))).status_code == 200
    audit = (await api.client.get("/api/v1/audit", params={"action": "api_key.rename"})).json()
    assert any(e["entity_id"] == key["id"] for e in audit["items"])

    empty = await api.client.patch(f"/api/v1/api-keys/{key['id']}", json={"name": " "})
    assert empty.status_code == 422
    missing = await api.client.patch(
        "/api/v1/api-keys/00000000-0000-7000-8000-00000000dead", json={"name": "x"}
    )
    assert missing.status_code == 404
    with_key = await api.client.patch(
        f"/api/v1/api-keys/{key['id']}", json={"name": "y"}, headers=_bearer(key)
    )
    assert with_key.status_code in (401, 403)


async def test_audit_list_filters_on_period(api: Api) -> None:
    """R10-7: de lijst kent ook vanaf/tot, zoals de CSV."""
    today = datetime.now(UTC).date()
    tomorrow = (today + timedelta(days=1)).isoformat()
    await _new_key(api, ["themes:read"])
    now = (await api.client.get("/api/v1/audit", params={"since": today.isoformat()})).json()
    assert now["items"]
    later = (await api.client.get("/api/v1/audit", params={"since": tomorrow})).json()
    assert later["items"] == []
    before = (await api.client.get("/api/v1/audit", params={"until": "2000-01-01"})).json()
    assert before["items"] == []
