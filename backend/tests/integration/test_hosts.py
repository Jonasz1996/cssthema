"""Host-koppelingen (/api/v1/hosts) en de publieke bundels /host/<hostname>.css|.js."""

import json
import time
import uuid
from typing import Any

import httpx
import pytest

from cssthema.db.models import Service
from cssthema.domain import host_health as host_health_domain
from cssthema.services import css_delivery, host_health
from tests.integration.api_helpers import Api

HOSTS = "/api/v1/hosts"


def hostname() -> str:
    return f"it-{uuid.uuid4().hex[:10]}.example.be"


async def create(api: Api, **payload: Any) -> dict[str, Any]:
    payload.setdefault("hostname", hostname())
    response = await api.client.post(HOSTS, json=payload)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def test_bundle_combines_files_and_published_themes(api: Api) -> None:
    (api.css_dir / "algemeen.css").write_text("body{color:gray}\n")
    (api.css_dir / "algemeen.js").write_text("window.netwerk=1\n")
    theme = await api.published_theme(css="a { color: red; }")
    host = await create(
        api, styles=["algemeen.css", theme["slug"], "ontbreekt"], scripts=["algemeen"]
    )
    assert host["css_url"] == f"https://css.example.be/host/{host['hostname']}.css"

    response = await api.client.get(f"/host/{host['hostname']}.css")
    assert response.status_code == 200
    assert response.headers["Content-Type"] == "text/css; charset=utf-8"
    assert response.headers["Access-Control-Allow-Origin"] == "*"
    css = response.text
    assert "body{color:gray}" in css
    assert "a{color:red}" in css
    assert css.index("body{color:gray}") < css.index("a{color:red}")
    assert '"ontbreekt" niet gevonden' in css

    js = await api.client.get(f"/host/{host['hostname']}.js")
    assert js.headers["Content-Type"] == "text/javascript; charset=utf-8"
    assert "window.netwerk=1" in js.text

    etag = response.headers["ETag"]
    again = await api.client.get(f"/host/{host['hostname']}.css", headers={"If-None-Match": etag})
    assert again.status_code == 304


async def test_default_binding_and_unknown_host(api: Api) -> None:
    unknown = hostname()
    response = await api.client.get(f"/host/{unknown}.css", follow_redirects=True)
    assert response.status_code == 200
    assert "geen koppeling" in response.text

    (api.css_dir / "standaard.css").write_text("html{}\n")
    await create(api, hostname="*", styles=["standaard"])
    response = await api.client.get(f"/host/{unknown}.css", follow_redirects=True)
    assert "html{}" in response.text
    assert "(koppeling *)" in response.text


async def test_disabled_host_gets_nothing_not_even_default(api: Api) -> None:
    (api.css_dir / "standaard.css").write_text("html{}\n")
    await create(api, hostname="*", styles=["standaard"])
    host = await create(api, styles=["standaard"], enabled=False)
    response = await api.client.get(f"/host/{host['hostname']}.css")
    assert "html{}" not in response.text
    assert "staat uit" in response.text


async def test_invalid_hostname_is_404(api: Api) -> None:
    response = await api.client.get("/host/a..b.css")
    assert response.status_code == 404


async def test_crud_and_conflict(api: Api) -> None:
    host = await create(api, hostname="  HTTPS://It-Crud.Example.be/ ", styles=["a"])
    assert host["hostname"] == "it-crud.example.be"

    conflict = await api.client.post(HOSTS, json={"hostname": "it-crud.example.be"})
    assert conflict.status_code == 409
    assert conflict.json()["code"] == "host_conflict"

    updated = await api.client.put(
        f"{HOSTS}/{host['id']}",
        json={"hostname": "it-crud.example.be", "styles": ["b", "a"], "scripts": []},
    )
    assert updated.status_code == 200
    assert updated.json()["styles"] == ["b", "a"]
    assert "/host/it-crud.example.be.css" in await api.refreshed()

    listed = (await api.client.get(HOSTS)).json()
    assert any(item["id"] == host["id"] for item in listed)

    deleted = await api.client.delete(f"{HOSTS}/{host['id']}")
    assert deleted.status_code == 204
    missing = await api.client.delete(f"{HOSTS}/{host['id']}")
    assert missing.status_code == 404


async def test_invalid_names_are_rejected(api: Api) -> None:
    response = await api.client.post(HOSTS, json={"hostname": hostname(), "styles": ["../x"]})
    assert response.status_code == 422


async def test_publishing_a_theme_refreshes_hosts_that_use_it(api: Api) -> None:
    theme = await api.create_theme()
    host = await create(api, styles=[theme["slug"]])
    api.refresh_calls.clear()
    await api.save_draft(theme, "a{color:blue}")
    await api.publish(theme)
    assert f"/host/{host['hostname']}.css" in await api.refreshed()


async def test_import_from_npm_config(api: Api) -> None:
    first, second = hostname(), hostname()
    text = (
        f"# {first}\n"
        'sub_filter \'</head>\' \'<link rel="stylesheet" href="https://css.x.be/algemeen.css">'
        '<link rel="stylesheet" href="https://css.x.be/alg-proxmox.css">'
        '<script src="https://css.x.be/algemeen.js" defer></script></head>\';\n'
        f"# {second}\n"
        'sub_filter \'</head>\' \'<link rel="stylesheet" href="/alg-thema/algemeen.css">'
        "</head>';\n"
    )
    response = await api.client.post(f"{HOSTS}/import", json={"text": text})
    assert response.status_code == 200, response.text
    assert sorted(response.json()["created"]) == sorted([first, second])

    again = await api.client.post(f"{HOSTS}/import", json={"text": text})
    assert sorted(again.json()["unchanged"]) == sorted([first, second])

    listed = {item["hostname"]: item for item in (await api.client.get(HOSTS)).json()}
    assert listed[first]["styles"] == ["algemeen", "alg-proxmox"]
    assert listed[first]["scripts"] == ["algemeen"]
    assert listed[second]["scripts"] == []


async def test_export_and_import_back_as_json(api: Api) -> None:
    """R4-3: alle koppelingen als JSON, en via dezelfde import terug (ook aan/uit en notitie)."""
    host = await create(api, styles=["a", "b"], enabled=False)
    response = await api.client.get(f"{HOSTS}/export")
    assert response.status_code == 200
    assert "cssthema-hosts-" in response.headers["content-disposition"]
    data = response.json()
    assert data["format"] == "cssthema-hosts" and data["version"] == 1
    mine = next(h for h in data["hosts"] if h["hostname"] == host["hostname"])
    assert mine == {
        "hostname": host["hostname"],
        "styles": ["a", "b"],
        "scripts": [],
        "enabled": False,
        "note": None,
    }

    # Verwijderen en terugzetten uit de export, met een ongeldige host erbij.
    await api.client.delete(f"{HOSTS}/{host['id']}")
    data["hosts"] = [{**mine, "note": "terug"}, {"hostname": "../x", "styles": []}]
    restored = await api.client.post(f"{HOSTS}/import", json={"text": json.dumps(data)})
    assert restored.status_code == 200, restored.text
    body = restored.json()
    assert body["created"] == [host["hostname"]]
    assert [s["line"] for s in body["skipped"]] == [2]
    listed = {item["hostname"]: item for item in (await api.client.get(HOSTS)).json()}
    assert listed[host["hostname"]]["enabled"] is False
    assert listed[host["hostname"]]["note"] == "terug"

    wrong = await api.client.post(
        f"{HOSTS}/import", json={"text": json.dumps({"format": "cssthema-hosts", "version": 9})}
    )
    assert wrong.json()["skipped"][0]["reason"].startswith("Onbekende versie")


async def test_options_list_themes_files_and_snippet(api: Api) -> None:
    (api.css_dir / "handgemaakt.css").write_text("a{}")
    (api.css_dir / "netwerk.js").write_text("1")
    theme = await api.published_theme(css="a{}")
    options = (await api.client.get(f"{HOSTS}/options")).json()
    assert "handgemaakt" in options["styles"]
    assert theme["slug"] in options["styles"]
    assert options["scripts"] == ["netwerk"]
    assert "https://css.example.be/host/$host.css" in options["snippet"]
    assert "more_set_input_headers" in options["snippet"]
    assert "/alg-thema/host/$host.css" in options["snippet_own_domain"]
    assert ".js" not in options["snippet_own_domain"]
    assert "/alg-thema/host/$host.js" in options["snippet_own_domain_script"]
    assert "proxy_pass https://css.example.be/;" in options["snippet_own_domain"]
    assert options["excluded_hosts"] == ["css.example.be"]


# --- gezondheid (C3) --------------------------------------------------------------------------


async def health(api: Api) -> dict[str, Any]:
    response = await api.client.get(f"{HOSTS}/health")
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


def entry(overview: dict[str, Any], name: str) -> dict[str, Any]:
    return next(h for h in overview["hosts"] if h["hostname"] == name)


async def test_health_lists_seen_hosts_and_missing_parts(api: Api) -> None:
    (api.css_dir / "algemeen.css").write_text("body{}\n")
    bound = await create(api, styles=["algemeen", "weg"], scripts=["geen-script"])
    unbound = hostname()
    await api.client.get(f"/host/{bound['hostname']}.css")
    await api.client.get(f"/host/{unbound}.css")
    # De nginx-refresh van cssthema zelf telt niet als geladen; .js ook niet.
    refreshed = hostname()
    await api.client.get(f"/host/{refreshed}.css", headers={"X-Cssthema-Refresh": "1"})
    await api.client.get(f"/host/{refreshed}.js")

    overview = await health(api)
    item = entry(overview, bound["hostname"])
    assert item["bound"] is True
    assert item["last_seen"] is not None
    assert item["missing_styles"] == ["weg"]
    assert item["missing_scripts"] == ["geen-script"]
    assert item["level"] == "warn"
    assert entry(overview, unbound)["bound"] is False
    assert all(h["hostname"] != refreshed for h in overview["hosts"])

    response = await api.client.delete(f"{HOSTS}/seen/{unbound}")
    assert response.status_code == 204
    assert all(h["hostname"] != unbound for h in (await health(api))["hosts"])


async def test_health_lints_the_stack_of_a_host(api: Api) -> None:
    """Z5: scanlijnen en twee basisthema's in de stapel geven `lint` en niveau warn."""
    (api.css_dir / "algemeen.css").write_text("body{}\n")
    (api.css_dir / "alg-kern.css").write_text(":root{}\n")
    (api.css_dir / "strepen.css").write_text(
        "body::after{content:'';background:repeating-linear-gradient(0deg,#000 0 1px)}\n"
    )
    bad = await create(api, styles=["algemeen", "alg-kern", "strepen"])
    clean = await create(api, styles=["alg-kern"])
    overview = await health(api)
    found = {(f["code"], f["style"]) for f in entry(overview, bad["hostname"])["lint"]}
    assert found == {
        ("dubbele_basis", "alg-kern"),
        ("scanlijnen", "strepen"),
        ("overlay", "strepen"),
    }
    assert entry(overview, bad["hostname"])["level"] in ("warn", "error")
    assert entry(overview, clean["hostname"])["lint"] == []


async def test_health_lint_is_off_with_its_plugin(api: Api) -> None:
    """Plugin stapelcontrole uit: geen `lint` en geen waarschuwing daardoor."""
    from tests.integration.api_helpers import plugin_off

    (api.css_dir / "strepen.css").write_text(
        "body::after{content:'';background:repeating-linear-gradient(0deg,#000 0 1px)}\n"
    )
    bad = await create(api, styles=["strepen"])
    async with plugin_off(api, "stapelcontrole"):
        assert entry(await health(api), bad["hostname"])["lint"] == []


async def test_check_stores_results_per_bound_host(api: Api) -> None:
    good = await create(api, styles=["a"])
    bad = await create(api, styles=["a"])
    off = await create(api, styles=["a"], enabled=False)
    pages = {
        good["hostname"]: f'<link href="https://css.example.be/host/{good["hostname"]}.css">',
        bad["hostname"]: "<html><head></head></html>",
    }

    async def fetch(name: str) -> dict[str, Any]:
        verdict = host_health_domain.classify(
            name,
            "https://css.example.be",
            status=200,
            content_type="text/html",
            csp=None,
            html=pages.get(name, ""),
        )
        return host_health._result(verdict, 200)

    state = api.app.state
    checked = await host_health.run_check(
        state.sessionmaker, state.redis, state.settings, fetch=fetch
    )
    assert checked >= 2

    overview = await health(api)
    assert overview["check_running"] is False
    assert overview["check_finished_at"] is not None
    assert entry(overview, good["hostname"])["check"]["code"] == "rule_active"
    assert entry(overview, good["hostname"])["level"] in ("ok", "warn")
    assert entry(overview, bad["hostname"])["level"] == "error"
    assert entry(overview, off["hostname"])["check"] is None


async def test_check_only_some_hosts_keeps_the_others(api: Api) -> None:
    """R3-2: één host opnieuw controleren laat de resultaten van de andere staan."""
    first = await create(api, styles=["a"])
    second = await create(api, styles=["a"])
    seen: list[str] = []

    async def fetch(name: str) -> dict[str, Any]:
        seen.append(name)
        verdict = host_health_domain.classify(
            name, "https://css.example.be", status=200, content_type="text/html", csp=None, html=""
        )
        return host_health._result(verdict, 200)

    state = api.app.state
    await host_health.run_check(state.sessionmaker, state.redis, state.settings, fetch=fetch)
    assert {first["hostname"], second["hostname"]} <= set(seen)
    seen.clear()
    checked = await host_health.run_check(
        state.sessionmaker, state.redis, state.settings, fetch=fetch, only={first["hostname"]}
    )
    assert (checked, seen) == (1, [first["hostname"]])
    overview = await health(api)
    assert entry(overview, second["hostname"])["check"] is not None


async def test_check_endpoint_takes_hostnames(api: Api) -> None:
    await api.app.state.redis.set(host_health.CHECK_LOCK_KEY, "1")
    response = await api.client.post(f"{HOSTS}/check", json={"hostnames": ["Een.Example.be"]})
    assert response.status_code == 202
    assert response.json() == {"started": False}
    response = await api.client.post(f"{HOSTS}/check", json={"hostnames": ["x"] * 101})
    assert response.status_code == 422


async def test_check_endpoint_refuses_a_second_run(api: Api) -> None:
    await api.app.state.redis.set(host_health.CHECK_LOCK_KEY, "1")
    response = await api.client.post(f"{HOSTS}/check")
    assert response.status_code == 202
    assert response.json() == {"started": False}
    assert (await health(api))["check_running"] is True


async def test_unbound_hosts_share_the_default_bundle(api: Api) -> None:
    follower = hostname()
    response = await api.client.get(f"/host/{follower}.css")
    assert response.status_code == 302
    assert response.headers["Location"] == "*.css"
    js = await api.client.get(f"/host/{follower}.js")
    assert js.headers["Location"] == "*.js"
    # Ook de redirect telt als geladen.
    assert any(h["hostname"] == follower for h in (await health(api))["hosts"])


async def test_renaming_a_theme_updates_host_bindings(api: Api) -> None:
    theme = await api.published_theme(css="a { color: red; }")
    host = await create(api, styles=[theme["slug"], "andere"])
    new_slug = f"{theme['slug']}-nieuw"
    response = await api.client.patch(
        f"/api/v1/themes/{theme['id']}",
        json={"slug": new_slug},
        headers={"If-Match": f'"lv-{theme["lock_version"]}"'},
    )
    assert response.status_code == 200, response.text
    hosts = (await api.client.get(HOSTS)).json()
    assert next(h for h in hosts if h["id"] == host["id"])["styles"] == [new_slug, "andere"]
    assert f"/host/{host['hostname']}.css" in await api.refreshed()


# --- nooit injecteren, diensten, 'laatst geladen' en bulk ------------------------------------


def exclude(api: Api, *, dashboard: list[str] = (), excluded: list[str] = ()) -> None:  # type: ignore[assignment]
    settings = api.app.state.settings
    api.app.state.settings = settings.model_copy(
        update={"dashboard_host": list(dashboard), "excluded_hosts": list(excluded)}
    )


async def add_services(api: Api, hostnames: list[str]) -> None:
    async with api.app.state.sessionmaker() as session:
        for name in hostnames:
            session.add(Service(slug=name.split(".")[0], name=name, base_url=f"https://{name}/"))
        await session.commit()


async def test_never_injected_hosts_get_the_off_bundle(api: Api) -> None:
    (api.css_dir / "standaard.css").write_text("html{}\n")
    (api.css_dir / "standaard.js").write_text("void 0\n")
    await create(api, hostname="*", styles=["standaard"], scripts=["standaard"])
    dashboard, excluded = hostname(), hostname()
    exclude(api, dashboard=[dashboard], excluded=[excluded])
    # Zelfs met een eigen koppeling: nooit iets.
    await create(api, hostname=excluded, styles=["standaard"], scripts=["standaard"])
    for name in ("css.example.be", dashboard, excluded):
        for kind in ("css", "js"):
            response = await api.client.get(f"/host/{name}.{kind}")
            assert response.status_code == 200, name
            assert "staat uit (nooit injecteren" in response.text
            assert "html{}" not in response.text
            assert "void 0" not in response.text

    overview = await health(api)
    assert all(h["hostname"] not in ("css.example.be", dashboard) for h in overview["hosts"])
    item = entry(overview, excluded)
    assert item["excluded"] is True
    assert item["level"] == "unknown"
    assert item["stale"] is False
    options = (await api.client.get(f"{HOSTS}/options")).json()
    assert options["excluded_hosts"] == sorted(["css.example.be", dashboard, excluded])


async def test_check_covers_services_that_follow_the_default(api: Api) -> None:
    await create(api, hostname="*", styles=["a"])
    bound = (await create(api, styles=["a"]))["hostname"]
    follower, seen_only, excluded = hostname(), hostname(), hostname()
    await add_services(api, [follower, bound, excluded])
    await api.client.get(f"/host/{seen_only}.css")
    exclude(api, excluded=[excluded])
    checked: list[str] = []

    async def fetch(name: str) -> dict[str, Any]:
        checked.append(name)
        verdict = host_health_domain.Verdict(
            host_health_domain.Level.OK, host_health_domain.Code.RULE_ACTIVE, "ok"
        )
        return host_health._result(verdict, 200)

    state = api.app.state
    await host_health.run_check(state.sessionmaker, state.redis, state.settings, fetch=fetch)
    assert follower in checked
    assert bound in checked
    # Namen die alleen uit 'laatst geladen' komen (van buitenaf), en uitgesloten hosts: nooit.
    assert seen_only not in checked
    assert excluded not in checked

    overview = await health(api)
    item = entry(overview, follower)
    assert (item["bound"], item["service"], item["level"]) == (False, True, "ok")
    assert item["check"]["code"] == "rule_active"
    assert entry(overview, bound)["service"] is True
    assert entry(overview, seen_only)["check"] is None
    assert all(h["hostname"] != excluded for h in overview["hosts"])


async def test_bound_host_that_never_loaded_is_a_warning(api: Api) -> None:
    fresh, old, loaded = (await create(api))["hostname"], (await create(api))["hostname"], ""
    off = (await create(api, enabled=False))["hostname"]
    loaded = (await create(api))["hostname"]
    await api.client.get(f"/host/{loaded}.css")
    await api.app.state.redis.zadd(host_health.SEEN_KEY, {old: int(time.time()) - 15 * 86400})

    overview = await health(api)
    assert (entry(overview, fresh)["stale"], entry(overview, fresh)["level"]) == (True, "warn")
    assert (entry(overview, old)["stale"], entry(overview, old)["level"]) == (True, "warn")
    assert (entry(overview, loaded)["stale"], entry(overview, loaded)["level"]) == (
        False,
        "unknown",
    )
    assert (entry(overview, off)["stale"], entry(overview, off)["level"]) == (False, "unknown")


async def test_old_seen_hash_is_migrated_once(api: Api) -> None:
    # Vóór de sorted sets stond 'laatst geladen' in één hash: na de update mag een eigen
    # koppeling die vorige week nog laadde niet ineens 'nooit (recent) geladen' zijn.
    redis = api.app.state.redis
    week, now = int(time.time()) - 7 * 86400, int(time.time())
    old, newer = (await create(api))["hostname"], (await create(api))["hostname"]
    unbound = hostname()
    await redis.hset(
        host_health.LEGACY_SEEN_KEY,
        mapping={old: str(week), newer: str(week), unbound: str(week), "kapot": "x"},
    )
    await redis.zadd(host_health.SEEN_KEY, {newer: now})  # al geladen na de update

    overview = await health(api)
    assert (entry(overview, old)["stale"], entry(overview, old)["level"]) == (False, "unknown")
    assert await redis.exists(host_health.LEGACY_SEEN_KEY) == 0
    assert int(await redis.zscore(host_health.SEEN_KEY, old)) == week
    assert int(await redis.zscore(host_health.SEEN_KEY, newer)) == now  # nieuwere tijd blijft
    # Alleen namen zonder eigen koppeling in de begrensde lijst.
    assert await redis.zscore(host_health.SEEN_UNKNOWN_KEY, unbound) is not None
    assert await redis.zscore(host_health.SEEN_UNKNOWN_KEY, old) is None
    assert entry(overview, unbound)["bound"] is False

    await health(api)  # tweede keer: niets meer te doen
    assert int(await redis.zscore(host_health.SEEN_KEY, old)) == week


async def test_seen_cannot_be_filled_by_anyone(api: Api, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(host_health, "MAX_SEEN", 3)
    redis = api.app.state.redis
    bound = (await create(api))["hostname"]
    await api.client.get(f"/host/{bound}.css")
    expired = hostname()
    long_ago = int(time.time()) - 40 * 86400
    await redis.zadd(host_health.SEEN_KEY, {expired: long_ago})
    await redis.zadd(host_health.SEEN_UNKNOWN_KEY, {expired: long_ago})
    junk = [hostname() for _ in range(4)]
    for name in junk:
        assert (await api.client.get(f"/host/{name}.css")).status_code == 302

    seen = await host_health.seen(redis)
    assert bound in seen  # een eigen koppeling valt er nooit uit
    assert expired not in seen  # ouder dan 30 dagen: eerst weg
    assert junk[0] not in seen  # daarna de oudste
    assert all(name in seen for name in junk[1:])  # nieuwe namen komen er altijd bij
    assert await redis.zcard(host_health.SEEN_UNKNOWN_KEY) == 3


async def test_forget_all_unbound_hosts(api: Api) -> None:
    bound = (await create(api))["hostname"]
    unbound = hostname()
    await api.client.get(f"/host/{bound}.css")
    await api.client.get(f"/host/{unbound}.css")
    response = await api.client.delete(f"{HOSTS}/seen")
    assert response.status_code == 204
    seen = await host_health.seen(api.app.state.redis)
    assert bound in seen
    assert unbound not in seen


async def bulk(api: Api, **payload: Any) -> dict[str, Any]:
    response = await api.client.post(f"{HOSTS}/bulk", json=payload)
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


def styles_of(listed: list[dict[str, Any]], name: str) -> list[str]:
    return next(h for h in listed if h["hostname"] == name)["styles"]


async def test_bulk_add_replace_remove_and_toggle(api: Api) -> None:
    a = (await create(api, styles=["kern"], scripts=["algemeen"]))["hostname"]
    b = (await create(api, styles=["kern", "oud"]))["hostname"]
    await create(api, hostname="*", styles=["kern"])
    excluded = (await create(api, styles=["kern"]))["hostname"]
    exclude(api, excluded=[excluded])
    api.refresh_calls.clear()

    result = await bulk(api, hostnames=None, action="add", name="alg-var-nord.css")
    assert {a, b, "*"} <= set(result["changed"])
    assert {"hostname": excluded, "reason": result["skipped"][0]["reason"]} in result["skipped"]
    listed = (await api.client.get(HOSTS)).json()
    assert styles_of(listed, a) == ["kern", "alg-var-nord"]
    assert styles_of(listed, "*") == ["kern", "alg-var-nord"]
    assert styles_of(listed, excluded) == ["kern"]
    refreshed = await api.refreshed()
    assert {f"/host/{a}.css", f"/host/{a}.js", "/host/*.css"} <= set(refreshed)
    assert f"/host/{excluded}.css" not in refreshed

    unknown = hostname()
    result = await bulk(
        api, hostnames=[a, b, unknown], action="replace", name="oud", replacement="nieuw"
    )
    assert (result["changed"], result["unchanged"]) == ([b], [a])
    assert result["skipped"] == [{"hostname": unknown, "reason": "Geen eigen koppeling."}]
    assert styles_of((await api.client.get(HOSTS)).json(), b) == ["kern", "nieuw", "alg-var-nord"]

    result = await bulk(api, hostnames=[a], action="remove", kind="scripts", name="algemeen")
    assert result["changed"] == [a]
    result = await bulk(api, hostnames=[a, b], action="disable")
    assert sorted(result["changed"]) == sorted([a, b])
    assert sorted((await bulk(api, hostnames=[a, b], action="disable"))["unchanged"]) == sorted(
        [a, b]
    )
    listed = {h["hostname"]: h for h in (await api.client.get(HOSTS)).json()}
    assert listed[a]["scripts"] == []
    assert listed[a]["enabled"] is False


async def test_bulk_respects_the_limit_and_validates(api: Api) -> None:
    full = (await create(api, styles=[f"s{i}" for i in range(20)]))["hostname"]
    result = await bulk(api, hostnames=[full], action="add", name="nog-een")
    assert result["skipped"] == [{"hostname": full, "reason": "Hoogstens 20 namen."}]
    for payload in (
        {"action": "add"},
        {"action": "replace", "name": "a"},
        {"action": "add", "name": "../x"},
        {"action": "add", "kind": "scripts", "name": "Hoofdletters"},
        {"action": "verwijderen", "name": "a"},
    ):
        response = await api.client.post(f"{HOSTS}/bulk", json=payload)
        assert response.status_code == 422, payload


async def test_import_refreshes_in_the_background_and_keeps_trying(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(css_delivery, "REFRESH_RETRY_DELAY_S", 0)
    first = hostname()
    text = f"# {first}\nsub_filter '</head>' '<link href=\"https://css.x.be/a.css\"></head>';\n"
    api.refresh_calls.clear()
    # Meer 429's dan een gewone refresh probeert: op de achtergrond valt toch niets weg.
    api.refresh_statuses = [429] * 6
    response = await api.client.post(f"{HOSTS}/import", json={"text": text})
    assert response.status_code == 200
    calls = await api.refreshed()
    assert calls.count(f"/host/{first}.css") + calls.count(f"/host/{first}.js") == 8
    assert api.refresh_statuses == []


async def test_huisstijl_dry_run_then_apply(api: Api) -> None:
    name = f"proxmox{uuid.uuid4().int % 10**9}.example.be"
    host = await create(api, hostname=name, styles=["alg-kern", "alg-proxmox"], scripts=[])

    dry = await api.client.post(f"{HOSTS}/huisstijl", json={})
    assert dry.status_code == 200, dry.text
    plan = dry.json()
    assert plan["applied"] is False
    mine = next(h for h in plan["hosts"] if h["hostname"] == name)
    assert mine["action"] == "update"
    assert mine["after"]["styles"] == [
        "alg-kern",
        "huisstijl",
        "alg-fw-extjs",
        "alg-proxmox",
        "hs-proxmox",
    ]
    assert any(
        h["hostname"] == "authentik.example.com" or h["action"] != "skip" for h in plan["hosts"]
    )
    # droge run verandert niets
    unchanged = (await api.client.get(HOSTS)).json()
    assert next(h for h in unchanged if h["id"] == host["id"])["styles"] == [
        "alg-kern",
        "alg-proxmox",
    ]

    done = await api.client.post(f"{HOSTS}/huisstijl", json={"apply": True, "hostnames": [name]})
    assert done.status_code == 200, done.text
    result = done.json()
    assert result["applied"] is True
    assert [h["hostname"] for h in result["hosts"]] == [name]
    assert "hs-proxmox" in result["publish"] or "hs-proxmox" not in result["missing"]

    after = (await api.client.get(HOSTS)).json()
    assert next(h for h in after if h["id"] == host["id"])["styles"][-1] == "hs-proxmox"
    bundle = await api.client.get(f"/host/{name}.css")
    assert "--hs-geladen" in bundle.text

    again = await api.client.post(f"{HOSTS}/huisstijl", json={"apply": True, "hostnames": [name]})
    assert again.json()["hosts"][0]["action"] == "unchanged"


async def test_huisstijl_light_auto_publishes_the_variant(api: Api) -> None:
    name = f"proxmox{uuid.uuid4().int % 10**9}.example.be"
    await create(api, hostname=name, styles=["alg-kern", "alg-proxmox"], scripts=[])
    done = await api.client.post(
        f"{HOSTS}/huisstijl", json={"apply": True, "hostnames": [name], "light": "auto"}
    )
    assert done.status_code == 200, done.text
    assert done.json()["hosts"][0]["after"]["styles"][-1] == "alg-var-auto"
    bundle = await api.client.get(f"/host/{name}.css")
    assert "prefers-color-scheme" in bundle.text and "--alg-var" not in bundle.text
    assert "alg-var-auto" in bundle.text
    bad = await api.client.post(f"{HOSTS}/huisstijl", json={"light": "paars"})
    assert bad.status_code == 422


async def test_huisstijl_package_has_authentik_css_and_emails(api: Api) -> None:
    import io
    import zipfile

    response = await api.client.get(f"{HOSTS}/huisstijl/pakket")
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/zip"
    assert "cssthema-themapakket.zip" in response.headers["content-disposition"]
    names = set(zipfile.ZipFile(io.BytesIO(response.content)).namelist())
    assert {
        "LEESMIJ.txt",
        "README.txt",
        "authentik/custom.css",
        "nginx-proxy-manager/stylus.css",
        "authentik/email/cssthema-wachtwoord-vergeten.html",
        "authentik/cssthema-brand-blueprint.yaml",
    } <= names


async def test_huisstijl_email_previews_are_filled_in(api: Api) -> None:
    response = await api.client.get(f"{HOSTS}/huisstijl/pakket/emails")
    assert response.status_code == 200, response.text
    previews = {p["name"]: p["html"] for p in response.json()}
    assert "cssthema-wachtwoord-vergeten.html" in previews
    for html in previews.values():
        assert "{{" not in html
        assert 'href="https://authentik.voorbeeld.be/' in html


async def test_drift_reports_an_app_update_that_breaks_the_theme(api: Api) -> None:
    (api.css_dir / "it-drift.css").write_text(".login-box { color: red; }\n")
    host = await create(api, styles=["it-drift"])
    name = host["hostname"]
    page = {"html": '<script src="/main.1.js"></script><div class="login-box"></div>'}

    async def fetch(hostname: str) -> dict[str, Any]:
        verdict = host_health_domain.Verdict(
            host_health_domain.Level.OK, host_health_domain.Code.RULE_ACTIVE, "ok"
        )
        return host_health._result(
            verdict, 200, page=host_health.theme_drift.parse_page(page["html"])
        )

    hooks: list[dict[str, Any]] = []

    def hook(request: httpx.Request) -> httpx.Response:
        hooks.append(json.loads(request.content))
        return httpx.Response(204)

    state = api.app.state
    settings = state.settings.model_copy(update={"host_check_webhook_url": "https://hook.test/x"})

    async def no_bundles(hostname: str, page: Any) -> list[str]:
        return []

    async def run() -> dict[str, Any]:
        async with httpx.AsyncClient(transport=httpx.MockTransport(hook)) as webhook:
            await host_health.run_check(
                state.sessionmaker,
                state.redis,
                settings,
                fetch=fetch,
                webhook_client=webhook,
                bundle_texts=no_bundles,
            )
        return entry(await health(api), name)

    assert (await run())["check"]["drift"]["status"] == "new"
    page["html"] = '<script src="/main.2.js"></script><div class="auth-panel"></div>'
    broken = await run()
    assert broken["level"] == "error"
    assert broken["check"]["drift"]["missing"] == [".login-box"]
    assert any(h["hostname"] == name for hook_ in hooks for h in hook_["hosts"])
    overview = (await api.client.get(f"{HOSTS}/drift")).json()
    assert name in [h["hostname"] for h in overview["broken"]]

    # Blijft gebroken tot je aanvaardt; daarna is de nieuwe pagina de basis.
    assert (await run())["check"]["drift"]["status"] == "broken"
    response = await api.client.post(f"{HOSTS}/drift/accept", json={"hostnames": [name]})
    assert response.json() == {"accepted": [name]}
    assert (await run())["check"]["drift"]["status"] == "same"
    events = (await api.client.get(f"{HOSTS}/drift")).json()["history"]
    mine = [e["status"] for e in events if e["hostname"] == name]
    assert mine == ["accepted", "broken"]


async def test_npm_config_per_host_and_default(api: Api) -> None:
    await api.client.delete(f"{HOSTS}/seen")
    (api.css_dir / "huisstijl.css").write_text("a{}\n")
    gone = f"weg-{uuid.uuid4().hex[:8]}"
    own = await create(api, styles=["huisstijl", "hs-proxmox", gone], scripts=["weg-script"])
    response = await api.client.get(
        f"{HOSTS}/npm-config", params={"hostname": f"https://{own['hostname'].upper()}/"}
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["hostname"] == own["hostname"]
    assert data["matched"] == own["hostname"]
    assert 'href="https://css.example.be/huisstijl.css"' in data["block"]
    assert f'data-cssthema="vast-{data["fingerprint"]}"' in data["block"]
    assert '<script src="https://css.example.be/weg-script.js" defer></script>' in data["block"]
    assert data["missing"] == [gone, "weg-script.js"]

    own_domain = await api.client.get(
        f"{HOSTS}/npm-config", params={"hostname": own["hostname"], "variant": "own_domain"}
    )
    assert "<script" not in own_domain.json()["block"]
    assert "/alg-thema/hs-proxmox.css" in own_domain.json()["block"]

    off = await create(api, styles=["a"], enabled=False)
    off_data = (
        await api.client.get(f"{HOSTS}/npm-config", params={"hostname": off["hostname"]})
    ).json()
    assert off_data["block"] == "" and "staat uit" in off_data["reason"]

    bad = await api.client.get(f"{HOSTS}/npm-config", params={"hostname": "*"})
    assert bad.status_code == 400
    wrong = await api.client.get(f"{HOSTS}/npm-config", params={"hostname": "a.be", "variant": "x"})
    assert wrong.status_code == 422

    overview = (await api.client.get(f"{HOSTS}/npm-config/overview")).json()
    assert overview["public_base_url"] == "https://css.example.be"
    mine = next(h for h in overview["hosts"] if h["hostname"] == own["hostname"])
    assert mine["fingerprint"] == data["fingerprint"]
    assert mine["missing"] == [gone, "weg-script.js"]
    assert all(h["hostname"] != "*" for h in overview["hosts"])


async def test_check_flags_an_outdated_per_app_block(api: Api) -> None:
    from cssthema.domain import hosts as hosts_domain

    for name in ("huisstijl", "hs-proxmox"):
        (api.css_dir / f"{name}.css").write_text("a{}\n")
    current = await create(api, styles=["huisstijl"])
    outdated = await create(api, styles=["huisstijl", "hs-proxmox"])

    def tags(name: str, styles: list[str]) -> str:
        return hosts_domain.snippet_per_app("https://css.example.be", name, styles, []).split("'")[
            3
        ]

    pages = {
        current["hostname"]: tags(current["hostname"], ["huisstijl"]),
        outdated["hostname"]: tags(outdated["hostname"], ["huisstijl"]),
    }

    async def fetch(name: str) -> dict[str, Any]:
        verdict = host_health_domain.classify(
            name,
            "https://css.example.be",
            status=200,
            content_type="text/html",
            csp=None,
            html=pages.get(name, ""),
        )
        result = host_health._result(verdict, 200)
        if verdict.code is host_health_domain.Code.PER_APP_RULE:
            result[host_health.PER_APP_FIELD] = hosts_domain.per_app_marker(pages[name])
        return result

    state = api.app.state
    await host_health.run_check(state.sessionmaker, state.redis, state.settings, fetch=fetch)
    overview = await health(api)
    ok = entry(overview, current["hostname"])
    assert (ok["check"]["code"], ok["level"], ok["stale"]) == ("per_app_rule", "ok", False)
    old = entry(overview, outdated["hostname"])
    assert (old["check"]["code"], old["level"]) == ("per_app_rule", "warn")
    assert "verouderd" in old["check"]["detail"]


async def test_npm_fetch_with_2fa_and_huisstijl_extra(api: Api) -> None:
    import httpx

    from cssthema.services import npm_service

    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.url.path)
        if request.url.path == "/api/tokens":
            return httpx.Response(200, json={"requires_2fa": True, "challenge_token": "ch"})
        if request.url.path == "/api/tokens/2fa":
            if b'"code":"123456"' not in request.content.replace(b" ", b""):
                return httpx.Response(400, json={"error": "code"})
            return httpx.Response(200, json={"token": "tok"})
        assert request.headers["Authorization"] == "Bearer tok"
        return httpx.Response(
            200,
            json=[
                {
                    "id": 1,
                    "domain_names": ["jellyfin.example.be"],
                    "enabled": True,
                    "advanced_config": "sub_filter x '/host/$host.css';",
                },
                {
                    "id": 2,
                    "domain_names": ["oud.example.be"],
                    "enabled": True,
                    "advanced_config": "sub_filter '</head>' '<link href=\"x/oud.css\">';",
                },
            ],
        )

    npm_service.transport = httpx.MockTransport(handler)
    try:
        body = {"base_url": "http://npm.lan:81", "identity": "a@b.be", "secret": "geheim"}
        first = await api.client.post(f"{HOSTS}/npm", json=body)
        assert first.status_code == 200, first.text
        assert first.json()["requires_2fa"] is True
        wrong = await api.client.post(
            f"{HOSTS}/npm", json={**body, "challenge_token": "ch", "code": "000000"}
        )
        assert wrong.status_code == 422
        assert wrong.json()["code"] == "npm_login_failed"
        ok = await api.client.post(
            f"{HOSTS}/npm", json={**body, "challenge_token": "ch", "code": "123 456"}
        )
        assert ok.status_code == 200, ok.text
        hosts = ok.json()["hosts"]
        assert [(h["hostnames"][0], h["rule"]) for h in hosts] == [
            ("jellyfin.example.be", "active"),
            ("oud.example.be", "old"),
        ]
        bad = await api.client.post(f"{HOSTS}/npm", json={**body, "base_url": "file:///etc"})
        assert bad.status_code == 502
    finally:
        npm_service.transport = None

    plan = await api.client.post(
        f"{HOSTS}/huisstijl", json={"extra_hostnames": ["jellyfin.example.be", "oud.example.be"]}
    )
    names = {h["hostname"]: h for h in plan.json()["hosts"]}
    assert names["jellyfin.example.be"]["action"] == "create"
    assert names["jellyfin.example.be"]["after"]["styles"][-1] == "hs-media"
    assert "oud.example.be" not in names


async def test_huisstijl_remove(api: Api) -> None:
    name = f"proxmox{uuid.uuid4().int % 10**9}.example.be"
    await create(api, hostname=name, styles=["alg-kern", "huisstijl", "alg-proxmox", "hs-proxmox"])
    dry = (await api.client.post(f"{HOSTS}/huisstijl", json={"remove": True})).json()
    mine = next(h for h in dry["hosts"] if h["hostname"] == name)
    assert mine["action"] == "update"
    assert dry["publish"] == []
    done = await api.client.post(
        f"{HOSTS}/huisstijl", json={"remove": True, "apply": True, "hostnames": [name]}
    )
    assert done.status_code == 200, done.text
    hosts = (await api.client.get(HOSTS)).json()
    assert next(h for h in hosts if h["hostname"] == name)["styles"] == ["alg-kern", "alg-proxmox"]


async def test_repo_themes_that_differ_from_live_can_be_published(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Z4: een repo-thema dat anders is dan live wordt gemeld en met één klik gepubliceerd."""
    from cssthema.services import huisstijl_service
    from tests.integration.api_helpers import unique_slug

    slug = unique_slug()
    same = unique_slug()
    for name, css in ((slug, "a{color:red}"), (same, "b{color:blue}")):
        await api.publish(await api.create_theme(slug=name, css=css))
    repo = {
        slug: (f"apps/{slug}.css", "a{color:green}\n"),
        same: (f"apps/{same}.css", "b{color:blue}  \n"),
    }
    monkeypatch.setattr(huisstijl_service, "_repo_styles", lambda _dir: repo)

    listed = (await api.client.get(f"{HOSTS}/huisstijl/updates")).json()
    assert [item["slug"] for item in listed] == [slug]
    assert listed[0]["live_version"] == 1 and listed[0]["source"] == f"apps/{slug}.css"

    done = await api.client.post(f"{HOSTS}/huisstijl/updates", json={"slugs": [slug, same]})
    assert done.status_code == 200, done.text
    assert [item["slug"] for item in done.json()] == [slug]
    live = await api.client.get(f"https://css.example.be/{slug}.css")
    assert "green" in live.text
    assert (await api.client.get(f"{HOSTS}/huisstijl/updates")).json() == []
