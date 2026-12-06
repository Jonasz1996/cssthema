"""Een agent (ClusterForge) levert de pagina van zijn app aan (/api/v1/agent-snapshots)."""

import asyncio
import io
import uuid
import zipfile
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from cssthema.services import host_health
from tests.integration.api_helpers import Api


@pytest.fixture(autouse=True)
async def no_real_host_check(api: Api) -> Any:
    """Een veranderde pagina start de thema-controle; in de tests nooit echt (geen netwerk)."""
    redis = api.app.state.redis
    await redis.set(host_health.CHECK_LOCK_KEY, "1")
    yield
    await redis.delete(host_health.CHECK_LOCK_KEY)


def host() -> str:
    return f"cf-{uuid.uuid4().hex[:8]}.example.be"


def agent_zip(css: str = ".kaart{color:red}", body: str = '<div class="kaart">x</div>') -> bytes:
    """Zoals cf-agent hem maakt: index.html + index_files/ met de gelinkte CSS."""
    html = (
        '<!DOCTYPE html><html><head><title>NPM</title><link rel="stylesheet" '
        'href="index_files/a.css"><script src="index_files/app.js"></script></head>'
        f"<body>{body}</body></html>"
    )
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("index.html", html)
        archive.writestr("index_files/a.css", css)
    return buffer.getvalue()


async def push(api: Api, hostname: str, data: bytes, **extra: str) -> Any:
    form = {"hostname": hostname, "app": "npm", "app_version": "2.12.3", "node": "npm1"}
    form |= {"cluster": "npm", "path": "/login", **extra}
    response = await api.client.post(
        "/api/v1/agent-snapshots",
        files={"file": ("index.zip", data, "application/zip")},
        data=form,
    )
    assert response.status_code == 200, response.text
    return response.json()


async def snapshot_of(api: Api, hostname: str) -> dict[str, Any]:
    services = (await api.client.get("/api/v1/services")).json()
    service = next(s for s in services if s["hostname"] == hostname)
    snapshot: dict[str, Any] = service["snapshots"][0]
    return snapshot


async def test_agent_snapshot_shows_on_services_with_its_source(api: Api) -> None:
    name = host()
    first = await push(api, name, agent_zip())
    assert first["unchanged"] is False and first["service_created"] is True
    assert first["page"] == "start" and first["stylesheets"] == 1

    snapshot = await snapshot_of(api, name)
    assert snapshot["agent"]["system"] == "clusterforge"
    assert snapshot["agent"]["app"] == "npm"
    assert snapshot["agent"]["app_version"] == "2.12.3"
    assert snapshot["agent"]["node"] == "npm1"
    assert snapshot["agent"]["path"] == "/login"
    document = (await api.client.get(f"/api/v1/snapshots/{first['snapshot_id']}/document")).json()
    assert "<script" not in document["html"]
    assert document["stylesheets"] == [".kaart{color:red}"]


async def test_same_page_again_is_unchanged_and_keeps_the_snapshot(api: Api) -> None:
    name = host()
    first = await push(api, name, agent_zip())
    before = await snapshot_of(api, name)
    again = await push(api, name, agent_zip(), node="npm2")
    assert again["unchanged"] is True
    assert again["snapshot_id"] == first["snapshot_id"]
    after = await snapshot_of(api, name)
    assert after["imported_at"] == before["imported_at"]
    assert after["agent"]["changed_at"] == before["agent"]["changed_at"]
    assert after["agent"]["node"] == "npm2"

    changed = await push(api, name, agent_zip(".kaart{color:blue}"), app_version="2.13.0")
    assert changed["unchanged"] is False
    assert changed["snapshot_id"] == first["snapshot_id"]
    latest = await snapshot_of(api, name)
    assert latest["agent"]["app_version"] == "2.13.0"


async def test_agent_snapshot_needs_a_hostname(api: Api) -> None:
    response = await api.client.post(
        "/api/v1/agent-snapshots",
        files={"file": ("index.zip", agent_zip(), "application/zip")},
        data={"hostname": "geen host"},
    )
    assert response.status_code == 422


async def test_agent_key_with_services_write_may_push(api: Api) -> None:
    created = await api.client.post(
        "/api/v1/api-keys",
        json={"name": "clusterforge", "scopes": ["services:read", "services:write"]},
    )
    assert created.status_code == 201, created.text
    headers = {"Authorization": f"Bearer {created.json()['secret']}"}
    response = await api.client.post(
        "/api/v1/agent-snapshots",
        files={"file": ("index.zip", agent_zip(), "application/zip")},
        data={"hostname": host()},
        headers=headers,
    )
    assert response.status_code == 200, response.text

    read_only = await api.client.post(
        "/api/v1/api-keys", json={"name": "alleen-lezen", "scopes": ["services:read"]}
    )
    denied = await api.client.post(
        "/api/v1/agent-snapshots",
        files={"file": ("index.zip", agent_zip(), "application/zip")},
        data={"hostname": host()},
        headers={"Authorization": f"Bearer {read_only.json()['secret']}"},
    )
    assert denied.status_code == 403


async def test_push_only_key_can_only_push(api: Api) -> None:
    created = await api.client.post(
        "/api/v1/api-keys", json={"name": "cf-push", "scopes": ["snapshots:push"]}
    )
    assert created.status_code == 201, created.text
    headers = {"Authorization": f"Bearer {created.json()['secret']}"}
    pushed = await api.client.post(
        "/api/v1/agent-snapshots",
        files={"file": ("index.zip", agent_zip(), "application/zip")},
        data={"hostname": host()},
        headers=headers,
    )
    assert pushed.status_code == 200, pushed.text
    snapshot = pushed.json()["snapshot_id"]
    service = pushed.json()["service_id"]
    for method, path in (
        ("GET", "/api/v1/services"),
        ("GET", "/api/v1/themes"),
        ("GET", f"/api/v1/snapshots/{snapshot}/document"),
        ("GET", f"/api/v1/snapshots/{snapshot}/changes"),
        ("POST", "/api/v1/services/agent-cleanup"),
        ("DELETE", f"/api/v1/services/{service}"),
    ):
        denied = await api.client.request(method, path, headers=headers, json={"days": 30})
        assert denied.status_code == 403, path
        assert denied.json()["code"] == "forbidden_scope"
    upload = await api.client.post(
        "/api/v1/pages",
        files={"file": ("index.zip", agent_zip(), "application/zip")},
        data={"hostname": host()},
        headers=headers,
    )
    assert upload.status_code == 403


async def test_read_only_key_cannot_clean_up(api: Api) -> None:
    created = await api.client.post(
        "/api/v1/api-keys", json={"name": "lezer", "scopes": ["services:read"]}
    )
    headers = {"Authorization": f"Bearer {created.json()['secret']}"}
    assert (await api.client.get("/api/v1/services", headers=headers)).status_code == 200
    denied = await api.client.post(
        "/api/v1/services/agent-cleanup", json={"days": 30}, headers=headers
    )
    assert denied.status_code == 403
    assert denied.json()["code"] == "forbidden_role"


async def test_theme_key_cannot_push_and_big_zip_is_refused(api: Api) -> None:
    created = await api.client.post(
        "/api/v1/api-keys", json={"name": "thema", "scopes": ["themes:read", "themes:write"]}
    )
    headers = {"Authorization": f"Bearer {created.json()['secret']}"}
    denied = await api.client.post(
        "/api/v1/agent-snapshots",
        files={"file": ("index.zip", agent_zip(), "application/zip")},
        data={"hostname": host()},
        headers=headers,
    )
    assert denied.status_code == 403
    assert denied.json()["code"] == "forbidden_scope"

    big = await api.client.post(
        "/api/v1/agent-snapshots",
        files={
            "file": ("index.zip", b"PK\x03\x04" + b"0" * (4 * 1024 * 1024 + 10), "application/zip")
        },
        data={"hostname": host()},
    )
    assert big.status_code == 413


async def test_changed_page_keeps_the_previous_version(api: Api) -> None:
    name = host()
    first = await push(api, name, agent_zip())
    await push(api, name, agent_zip(".kaart{color:blue}"), app_version="2.13.0")

    services = (await api.client.get("/api/v1/services")).json()
    service = next(s for s in services if s["hostname"] == name)
    pages = {s["page"]: s for s in service["snapshots"]}
    assert set(pages) == {"start", "start-vorige"}
    assert pages["start"]["id"] == first["snapshot_id"]
    assert service["snapshots"][0]["page"] == "start"
    previous = pages["start-vorige"]
    assert previous["agent"]["app_version"] == "2.12.3"
    old = (await api.client.get(f"/api/v1/snapshots/{previous['id']}/document")).json()
    new = (await api.client.get(f"/api/v1/snapshots/{first['snapshot_id']}/document")).json()
    assert old["stylesheets"] == [".kaart{color:red}"]
    assert new["stylesheets"] == [".kaart{color:blue}"]

    # Nog een update: er blijft één vorige versie, nu die van 2.13.0.
    await push(api, name, agent_zip(".kaart{color:green}"), app_version="2.14.0")
    services = (await api.client.get("/api/v1/services")).json()
    service = next(s for s in services if s["hostname"] == name)
    pages = {s["page"]: s for s in service["snapshots"]}
    assert len(service["snapshots"]) == 2
    assert pages["start-vorige"]["agent"]["app_version"] == "2.13.0"
    old = (await api.client.get(f"/api/v1/snapshots/{previous['id']}/document")).json()
    assert old["stylesheets"] == [".kaart{color:blue}"]


CONTRACT_ZIP = Path(__file__).parents[1] / "fixtures" / "clusterforge" / "contract.zip"


async def test_clusterforge_contract_zip_imports_completely(api: Api) -> None:
    """De zip die de ClusterForge-agent van een vaste testsite maakt.

    Dezelfde zip staat in ClusterForge (internal/agent/testdata/cssthema-contract.zip) en wordt
    daar door de agent zelf gecontroleerd. Verandert de vorm, dan breekt één van beide tests.
    """
    name = host()
    result = await push(api, name, CONTRACT_ZIP.read_bytes(), path="/login/")
    assert result["stylesheets"] == 2
    assert result["missing_stylesheets"] == []
    document = (await api.client.get(f"/api/v1/snapshots/{result['snapshot_id']}/document")).json()
    assert "<script" not in document["html"]
    assert 'class="kaart"' in document["html"]
    app, thema = document["stylesheets"]
    # @import van deel.css zit erin, logo en font als data-URL, niets meer van het netwerk.
    assert ".login-pagina{margin:0}" in app
    assert "--merk:#3366ff" in app
    assert "data:image/png;base64," in app
    assert "data:font/woff2;base64," in app or "data:application/font-woff2;base64," in app
    assert "url(../img" not in app and "/fonts/contract.woff2" not in app
    assert thema == "#inhoud{padding:1rem}"


async def test_push_key_is_rate_limited(api: Api, monkeypatch: pytest.MonkeyPatch) -> None:
    from cssthema.api.v1 import services as services_api

    monkeypatch.setattr(services_api, "AGENT_PUSH_LIMIT", 2)
    created = await api.client.post(
        "/api/v1/api-keys", json={"name": "cf-lus", "scopes": ["snapshots:push"]}
    )
    headers = {"Authorization": f"Bearer {created.json()['secret']}"}
    name = host()
    codes = []
    for _ in range(3):
        response = await api.client.post(
            "/api/v1/agent-snapshots",
            files={"file": ("index.zip", agent_zip(), "application/zip")},
            data={"hostname": name},
            headers=headers,
        )
        codes.append(response.status_code)
    assert codes == [200, 200, 429]
    assert response.json()["code"] == "rate_limited"
    assert 0 < int(response.headers["Retry-After"]) <= services_api.AGENT_PUSH_WINDOW


async def test_changes_show_the_css_diff_with_the_previous_version(api: Api) -> None:
    name = host()
    first = await push(api, name, agent_zip(".kaart{color:red;margin:0}"))
    none = await api.client.get(f"/api/v1/snapshots/{first['snapshot_id']}/changes")
    assert none.status_code == 404

    await push(api, name, agent_zip(".kaart{color:blue;margin:0}"), app_version="2.13.0")
    response = await api.client.get(f"/api/v1/snapshots/{first['snapshot_id']}/changes")
    assert response.status_code == 200, response.text
    changes = response.json()
    assert changes["previous_version"] == "2.12.3" and changes["version"] == "2.13.0"
    assert changes["added"] == 1 and changes["removed"] == 1
    assert "-color:red;" in changes["unified"] and "+color:blue;" in changes["unified"]
    assert " margin:0" in changes["unified"]
    assert changes["truncated"] is False
    assert changes["classes_added"] == [] and changes["classes_removed"] == []

    # Zelfde paar: 304 zonder opnieuw te diffen; een nieuwe pagina geeft een nieuwe ETag.
    etag = response.headers["ETag"]
    url = f"/api/v1/snapshots/{first['snapshot_id']}/changes"
    cached = await api.client.get(url, headers={"If-None-Match": f"W/{etag}"})
    assert cached.status_code == 304 and cached.headers["ETag"] == etag
    await push(api, name, agent_zip(".kaart{color:green;margin:0}"), app_version="2.14.0")
    fresh = await api.client.get(url, headers={"If-None-Match": etag})
    assert fresh.status_code == 200 and fresh.headers["ETag"] != etag
    assert "+color:green;" in fresh.json()["unified"]


async def test_changes_list_classes_that_came_and_went_in_the_html(api: Api) -> None:
    name = host()
    first = await push(api, name, agent_zip(body='<div class="kaart oud">x</div>'))
    await push(
        api,
        name,
        agent_zip(body="<div class='kaart nieuw  ook-nieuw'>x</div>"),
        app_version="2.13.0",
    )
    changes = (await api.client.get(f"/api/v1/snapshots/{first['snapshot_id']}/changes")).json()
    assert changes["classes_added"] == ["nieuw", "ook-nieuw"]
    assert changes["classes_removed"] == ["oud"]
    assert changes["unified"] == ""


async def test_a_changed_page_starts_the_theme_check(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[str] = []

    async def fake_start(*args: Any) -> bool:
        calls.append("start")
        return True

    monkeypatch.setattr(host_health, "start_check", fake_start)
    name = host()
    first = await push(api, name, agent_zip())
    assert first["host_check_started"] is True
    same = await push(api, name, agent_zip())
    assert same["unchanged"] is True and same["host_check_started"] is False
    changed = await push(api, name, agent_zip(".kaart{color:blue}"))
    assert changed["host_check_started"] is True
    assert calls == ["start", "start"]


async def test_no_second_check_while_one_runs(api: Api) -> None:
    # De autouse-fixture houdt het slot vast: dan start er geen tweede controle.
    result = await push(api, host(), agent_zip())
    assert result["host_check_started"] is False


async def test_version_from_the_agent_goes_into_the_theme_check(api: Api) -> None:
    """R2-2: de versie die de agent meestuurt gaat voor op wat de pagina laat raden."""
    from cssthema.domain import theme_drift
    from cssthema.repositories import hosts as host_repo

    name = host()
    await push(api, name, agent_zip())
    await push(api, name, agent_zip(".kaart{color:blue}"), app_version="2.13.0")
    async with api.app.state.sessionmaker() as session:
        versions = await host_repo.agent_versions(session)
    assert versions[name] == "2.13.0"

    page = theme_drift.parse_page('<script src="/js/2.12.0/app.js"></script>')

    async def css(_: str) -> str:
        return ".kaart{color:red}"

    results = [(name, {host_health.PAGE_FIELD: page.to_json()})]
    out = await host_health.apply_drift(api.app.state.redis, results, css, None, versions)
    assert out[0][1]["drift"]["version"] == "2.13.0"


async def test_agent_snapshot_keeps_no_handlers_or_javascript_links(api: Api) -> None:
    html = (
        '<html><head><title>x</title></head><body onload="steel()">'
        '<a href="javascript:alert(1)" class="knop">a</a>'
        "<img src=x.png onerror='steel()' alt=\"onerror=bewaard\">"
        '<button ONCLICK=steel() class="kaart">b</button>'
        '<a href="/gewoon">c</a></body></html>'
    )
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("index.html", html)
    out = await push(api, host(), buffer.getvalue())
    document = (await api.client.get(f"/api/v1/snapshots/{out['snapshot_id']}/document")).json()
    body = document["html"]
    assert "steel()" not in body and "javascript:" not in body
    assert 'href="#" class="knop"' in body
    assert 'href="/gewoon"' in body and 'class="kaart"' in body
    assert 'alt="onerror=bewaard"' in body


async def test_agent_snapshot_keeps_no_redirects_base_or_embeds(api: Api) -> None:
    html = (
        '<html><head><title>x</title><meta http-equiv="Refresh" content="0; url=https://elders">'
        '<meta charset="utf-8"><base href="https://elders/"></head><body>'
        '<iframe src="https://elders/x"><p>binnen</p></iframe>'
        '<object data="x.swf"><embed src="x.swf"></object><embed src="y.swf">'
        '<div class="kaart">blijft</div></body></html>'
    )
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("index.html", html)
    out = await push(api, host(), buffer.getvalue())
    document = (await api.client.get(f"/api/v1/snapshots/{out['snapshot_id']}/document")).json()
    body = document["html"].lower()
    for gone in ("refresh", "<base", "<iframe", "binnen", "<object", "<embed", "swf"):
        assert gone not in body, gone
    assert '<div class="kaart">blijft</div>' in body and "charset" in body


async def _age(engine: AsyncEngine, hostname: str) -> None:
    """Laat ClusterForge deze host lang geleden voor het laatst gezien hebben."""
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "UPDATE dom_snapshots d SET capture_info = jsonb_set(d.capture_info, "
                "'{agent,gecontroleerd}', '\"2020-01-01T00:00:00+00:00\"') "
                "FROM services s WHERE s.id = d.service_id AND s.base_url LIKE :url"
            ),
            {"url": f"%{hostname}%"},
        )


async def test_cleanup_removes_agent_pages_not_seen_for_long(api: Api, engine: AsyncEngine) -> None:
    old, fresh = host(), host()
    await push(api, old, agent_zip())
    await push(api, old, agent_zip(".kaart{color:blue}"))  # met een -vorige
    await push(api, fresh, agent_zip())
    await _age(engine, old)

    response = await api.client.post("/api/v1/services/agent-cleanup", json={"days": 30})
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["snapshots"] >= 2 and result["services"] >= 1
    names = {s["hostname"] for s in (await api.client.get("/api/v1/services")).json()}
    assert old not in names and fresh in names

    again = await api.client.post("/api/v1/services/agent-cleanup", json={"days": 30})
    assert again.json() == {"snapshots": 0, "services": 0}
    too_short = await api.client.post("/api/v1/services/agent-cleanup", json={"days": 1})
    assert too_short.status_code == 422


async def test_agent_pages_per_host_are_limited(api: Api, monkeypatch: pytest.MonkeyPatch) -> None:
    from cssthema.services import page_upload

    monkeypatch.setattr(page_upload, "MAX_AGENT_PAGES", 3)
    name = host()
    for page in ("start", "login", "instellingen"):
        await push(api, name, agent_zip(), page=page)
    # Een bestaande pagina bijwerken (ook met een vorige versie) blijft mogen.
    await push(api, name, agent_zip(css=".kaart{color:blue}"), page="login")
    response = await api.client.post(
        "/api/v1/agent-snapshots",
        files={"file": ("index.zip", agent_zip(), "application/zip")},
        data={"hostname": name, "page": "vierde"},
    )
    assert response.status_code == 409, response.text
    assert "3 pagina's" in response.json()["detail"]
    # Een andere host heeft zijn eigen grens.
    await push(api, host(), agent_zip(), page="vierde")


async def test_services_filter_on_source_and_changed_since(api: Api) -> None:
    name = host()
    await push(api, name, agent_zip())
    response = await api.client.get("/api/v1/services", params={"source": "clusterforge"})
    assert response.status_code == 200
    listed = response.json()
    assert name in [s["hostname"] for s in listed]
    assert all(any(p["agent"] for p in s["snapshots"]) for s in listed)

    later = "2999-01-01T00:00:00Z"
    response = await api.client.get("/api/v1/services", params={"changed_since": later})
    assert response.status_code == 200 and response.json() == []
    response = await api.client.get(
        "/api/v1/services",
        params={"source": "clusterforge", "changed_since": "2000-01-01T00:00:00"},
    )
    assert name in [s["hostname"] for s in response.json()]
    bad = await api.client.get("/api/v1/services", params={"source": "vastleggen"})
    assert bad.status_code == 422


async def test_services_filter_on_node(api: Api) -> None:
    on_pve = host()
    await push(api, on_pve, agent_zip(), node="PVE-Node-7")
    elsewhere = host()
    await push(api, elsewhere, agent_zip(), node="npm1")
    response = await api.client.get("/api/v1/services", params={"node": "pve-node-7"})
    assert response.status_code == 200
    names = [s["hostname"] for s in response.json()]
    assert on_pve in names and elsewhere not in names
    nobody = await api.client.get("/api/v1/services", params={"node": "bestaat-niet"})
    assert nobody.json() == []
    too_long = await api.client.get("/api/v1/services", params={"node": "x" * 121})
    assert too_long.status_code == 422


async def test_service_list_uses_a_fixed_number_of_queries(api: Api) -> None:
    """Meer diensten en snapshots mogen geen extra queries kosten (geen N+1)."""
    from sqlalchemy import event
    from sqlalchemy.engine import Engine

    statements: list[str] = []

    def count(*args: Any) -> None:
        statements.append(args[2])

    async def queries() -> int:
        # Een veranderde pagina start de drift-check op de achtergrond, met dezelfde engine:
        # die eerst laten aflopen, anders telt de luisteraar zijn queries mee.
        await asyncio.gather(*list(api.app.state.background_tasks), return_exceptions=True)
        statements.clear()
        event.listen(Engine, "before_cursor_execute", count)
        try:
            response = await api.client.get("/api/v1/services")
        finally:
            event.remove(Engine, "before_cursor_execute", count)
        assert response.status_code == 200
        return len(statements)

    await push(api, host(), agent_zip())
    await queries()  # de eerste vraag laadt nog instellingen in de cache
    few = await queries()
    for _ in range(8):
        name = host()
        await push(api, name, agent_zip(), page="start")
        await push(api, name, agent_zip(), page="login")
        await push(api, name, agent_zip(css=".kaart{color:blue}"), page="login")
    assert await queries() == few


async def test_a_new_app_version_is_recorded_as_a_version_change(api: Api) -> None:
    """V1: een andere `app_versie` dan de vorige snapshot is een versiewissel (met audit)."""
    name = host()
    await push(api, name, agent_zip(), app_version="7.4.2")
    assert (await snapshot_of(api, name))["version_change"] is None

    await push(api, name, agent_zip(".kaart{color:blue}"), app_version="8.0.0")
    change = (await snapshot_of(api, name))["version_change"]
    assert change["from_version"] == "7.4.2" and change["to_version"] == "8.0.0"
    assert change["changed_at"]
    audit = await api.client.get("/api/v1/audit", params={"action": "service.version_changed"})
    rows = [row for row in audit.json()["items"] if row["changes"].get("to") == "8.0.0"]
    assert rows and rows[0]["changes"]["from"] == "7.4.2"

    # Zelfde versie, andere inhoud: de wissel blijft zichtbaar, zonder tweede auditregel.
    await push(api, name, agent_zip(".kaart{color:green}"), app_version="8.0.0")
    assert (await snapshot_of(api, name))["version_change"]["to_version"] == "8.0.0"
    again = await api.client.get("/api/v1/audit", params={"action": "service.version_changed"})
    assert len([r for r in again.json()["items"] if r["entity_id"] == rows[0]["entity_id"]]) == 1


async def test_same_version_with_other_content_is_no_version_change(api: Api) -> None:
    name = host()
    await push(api, name, agent_zip())
    await push(api, name, agent_zip(".kaart{color:blue}"))
    assert (await snapshot_of(api, name))["version_change"] is None


async def test_changes_analyse_the_theme_of_the_service(api: Api) -> None:
    """V2: klassen van het thema die weg zijn, en nieuwe lichte regels die het niet kent."""
    name = host()
    first = await push(
        api,
        name,
        agent_zip(".tabel{background:#222}", body='<div class="tabel oud-menu">x</div>'),
        app_version="7.4.2",
    )
    created = await api.client.post(
        "/api/v1/themes",
        json={
            "name": f"V2 {name[:8]}",
            "slug": f"v2-{name[3:11]}",
            "css": ".tabel{background:#111} .oud-menu{color:#eee}",
            "service_id": first["service_id"],
        },
    )
    assert created.status_code == 201, created.text
    pushed = await push(
        api,
        name,
        agent_zip(
            ".tabel{background:#222} .list-table{background-color:#fff;color:#1f2c33}",
            body='<div class="tabel list-table">x</div>',
        ),
        app_version="8.0.0",
    )
    # V4: de push zelf schreef het voorstel al in de draft.
    assert pushed["version_changed"] is True
    assert pushed["version_proposal"]["themes"][0]["changed"] is True
    changes = (await api.client.get(f"/api/v1/snapshots/{first['snapshot_id']}/changes")).json()
    assert changes["themes"] == [created.json()["slug"]]
    assert changes["theme_missing"] == [".oud-menu"]
    kinds = {(r["selector"], r["kind"]) for r in changes["uncovered"]}
    assert kinds == {(".list-table", "lichte_achtergrond"), (".list-table", "donkere_tekst")}
    # V3: het voorstel komt als automatisch blok in de draft, opnieuw draaien verdubbelt niets.
    url = f"/api/v1/snapshots/{first['snapshot_id']}/version-proposal"
    proposal = await api.client.post(url)
    assert proposal.status_code == 200, proposal.text
    assert proposal.json()["version"] == "8.0.0"
    assert proposal.json()["themes"][0]["rules"] == 2
    assert proposal.json()["themes"][0]["changed"] is False  # stond er na de push al
    theme_id = created.json()["id"]
    draft = (await api.client.get(f"/api/v1/themes/{theme_id}/draft")).json()["css"]
    assert draft.startswith(".tabel{background:#111} .oud-menu{color:#eee}")
    assert "/* cssthema: automatisch na npm 8.0.0 */" in draft
    assert ".list-table { background-color: var(--alg-vlak" in draft


async def test_version_detection_off_records_and_analyses_nothing(api: Api) -> None:
    """Plugin versiedetectie uit: geen wissel, geen audit, geen voorstel, geen analyse."""
    from tests.integration.api_helpers import plugin_off

    name = host()
    async with plugin_off(api, "versiedetectie"):
        first = await push(api, name, agent_zip(), app_version="7.4.2")
        await api.client.post(
            "/api/v1/themes",
            json={
                "name": f"Uit {name[:8]}",
                "slug": f"uit-{name[3:11]}",
                "css": ".tabel{background:#111}",
                "service_id": first["service_id"],
            },
        )
        pushed = await push(api, name, agent_zip(".x{background-color:#fff}"), app_version="8.0.0")
        assert pushed["version_changed"] is False and pushed["version_proposal"] is None
        assert (await snapshot_of(api, name))["version_change"] is None
        changes = await api.client.get(f"/api/v1/snapshots/{first['snapshot_id']}/changes")
        assert changes.status_code == 200, changes.text
        assert changes.json()["themes"] == [] and changes.json()["uncovered"] == []
        gone = await api.client.post(f"/api/v1/snapshots/{first['snapshot_id']}/version-proposal")
        assert gone.status_code == 404 and gone.json()["code"] == "plugin_uit"
