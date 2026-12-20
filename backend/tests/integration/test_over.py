"""Beheer > Over & updates (plugin `updates`): scherm, releases, ClusterForge en zelfupdate."""

import json
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncEngine

from cssthema import plugins
from cssthema.config import Settings
from cssthema.db.models import Setting
from cssthema.main import create_app
from cssthema.services import crashlog, over
from tests.integration.test_oidc import PASSWORD, _fresh_code, _local_login, _ready_local

TAG_SHA = "c" * 40


def _github(request: httpx.Request) -> httpx.Response:
    if request.url.path == "/repos/acme/cssthema/releases":
        return httpx.Response(
            200,
            json=[
                {
                    "tag_name": "v99.0.0",
                    "name": "Grote release",
                    "body": "- nieuw",
                    "html_url": "https://github.com/acme/cssthema/releases/tag/v99.0.0",
                    "target_commitish": "main",
                }
            ],
        )
    if request.url.path == "/repos/acme/cssthema/commits/v99.0.0":
        return httpx.Response(200, text=TAG_SHA)
    return httpx.Response(404)


async def _clear(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(delete(Setting).where(Setting.key.in_([over.KEY, plugins.KEY])))
    plugins.forget()
    over.forget()


@pytest.fixture
async def setup(
    settings: Settings, engine: AsyncEngine, tmp_path: Path
) -> AsyncIterator[tuple[AsyncClient, Path, Settings]]:
    await _clear(engine)
    root = tmp_path / "root"
    root.mkdir()
    s = settings.model_copy(
        update={
            "auth_mode": "lokaal",
            "update_dir": tmp_path / "update",
            "update_status_dir": tmp_path / "update-status",
            "update_repo": "acme/cssthema",
            "update_api_url": "https://gh.test",
            "storage_dir": tmp_path / "storage",
        }
    )
    s.update_dir.mkdir()
    app = create_app(s)
    app.state.install_root = root
    app.state.over_transport = httpx.MockTransport(_github)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client,
    ):
        yield client, root, s
    await _clear(engine)


def _touch(root: Path, *names: str) -> None:
    for name in names:
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text("")


async def test_screen_releases_and_settings(
    setup: tuple[AsyncClient, Path, Settings], engine: AsyncEngine
) -> None:
    client, _root, _s = setup
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)

    info = (await client.get("/api/v1/over")).json()
    assert info["build"]["version"]
    assert info["install"]["mode"] == "handmatig"
    assert info["repo"] == "acme/cssthema" and info["repo_source"] == "omgeving"
    assert info["docs_url"] == "https://github.com/acme/cssthema/tree/main/docs"
    assert info["coffee_url"] == "https://buymeacoffee.com/jbogaertlabs"
    assert info["sponsor_url"] == "https://github.com/sponsors/Jonasz1996"

    releases = (await client.get("/api/v1/over/releases")).json()
    assert releases["error"] is None
    assert releases["update_available"] is True
    assert releases["latest"]["tag"] == "v99.0.0"
    assert releases["latest"]["branch"] == "main"
    assert releases["latest_commit"] == TAG_SHA

    bad = await client.put("/api/v1/over/instellingen", json={"coffee_url": "javascript:x"})
    assert bad.status_code == 422
    bad_repo = await client.put("/api/v1/over/instellingen", json={"repo": "geen repo"})
    assert bad_repo.status_code == 422
    saved = await client.put(
        "/api/v1/over/instellingen",
        json={"coffee_url": "https://buymeacoffee.com/test", "docs_url": "https://docs.test"},
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["coffee_url"] == "https://buymeacoffee.com/test"
    assert body["coffee_url_source"] == "dashboard"
    assert body["docs_url"] == "https://docs.test"


async def test_no_self_update_under_clusterforge(
    setup: tuple[AsyncClient, Path, Settings], engine: AsyncEngine
) -> None:
    client, root, s = setup
    _touch(
        root,
        "etc/cf-cssthema/cssthema.env",
        "etc/cssthema/cssthema.env",
        "usr/local/sbin/cssthema-update",
        "etc/systemd/system/cssthema-update.path",
    )
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)
    info = (await client.get("/api/v1/over")).json()["install"]
    assert info["mode"] == "clusterforge" and info["self_update"] is False
    code = await _fresh_code(engine, email, secret)
    refused = await client.post(
        "/api/v1/over/update", json={"tag": "v99.0.0", "password": PASSWORD, "code": code}
    )
    assert refused.status_code == 409
    assert refused.json()["code"] == "self_update_unavailable"
    assert not (s.update_dir / "aanvraag.json").exists()


async def test_self_update_request_needs_password_and_mfa(
    setup: tuple[AsyncClient, Path, Settings], engine: AsyncEngine
) -> None:
    client, root, s = setup
    _touch(
        root,
        "etc/cssthema/cssthema.env",
        "usr/local/sbin/cssthema-update",
        "etc/systemd/system/cssthema-update.path",
    )
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)
    assert (await client.get("/api/v1/over")).json()["install"]["self_update"] is True
    assert (await client.get("/api/v1/over/update")).json()["state"] == "geen"

    wrong = await client.post(
        "/api/v1/over/update", json={"tag": "v99.0.0", "password": "fout", "code": "000000"}
    )
    assert wrong.status_code == 422
    bad_tag = await client.post("/api/v1/over/update", json={"tag": "main", "password": PASSWORD})
    assert bad_tag.status_code == 422
    assert not (s.update_dir / "aanvraag.json").exists()

    code = await _fresh_code(engine, email, secret)
    started = await client.post(
        "/api/v1/over/update",
        json={"tag": "v99.0.0", "password": PASSWORD, "code": code, "dry_run": True},
    )
    assert started.status_code == 202, started.text
    assert started.json()["state"] == "aangevraagd"
    request = json.loads((s.update_dir / "aanvraag.json").read_text())
    assert request["tag"] == "v99.0.0" and request["dry_run"] is True and request["by"] == email

    code = await _fresh_code(engine, email, secret)
    busy = await client.post(
        "/api/v1/over/update", json={"tag": "v99.0.0", "password": PASSWORD, "code": code}
    )
    assert busy.status_code == 409 and busy.json()["code"] == "update_busy"


async def test_plugin_off_hides_everything(
    setup: tuple[AsyncClient, Path, Settings], engine: AsyncEngine
) -> None:
    client, _root, _s = setup
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)
    off = await client.put("/api/v1/plugins/updates", json={"enabled": False})
    assert off.status_code == 200
    for path in (
        "/api/v1/over",
        "/api/v1/over/releases",
        "/api/v1/over/update",
        "/api/v1/over/crashlog",
        "/api/v1/over/crashlog/export",
    ):
        response = await client.get(path)
        assert response.status_code == 404, path
        assert response.json()["code"] == "plugin_uit"


async def test_crashlog_shows_exports_and_clears_errors(
    setup: tuple[AsyncClient, Path, Settings], engine: AsyncEngine
) -> None:
    client, _root, s = setup
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)
    folder = crashlog.directory(s.storage_dir)
    folder.mkdir(parents=True)
    lines = [
        {"timestamp": "2026-12-19T05:00:00Z", "level": "error", "event": "oud", "rol": "api"},
        {
            "timestamp": "2026-12-19T06:00:00Z",
            "level": "error",
            "logger": "cssthema.worker",
            "event": "job_failed",
            "exception": "Traceback ...\nValueError: kapot",
            "rol": "worker",
            "job": "hostcontrole",
        },
    ]
    (folder / "node1-api.jsonl").write_text(
        "\n".join(json.dumps(line) for line in lines) + "\nkapotte regel\n", encoding="utf-8"
    )

    body = (await client.get("/api/v1/over/crashlog")).json()
    assert body["enabled"] is True and body["total"] == 2
    assert [e["event"] for e in body["entries"]] == ["job_failed", "oud"]
    assert body["entries"][0]["exception"].endswith("ValueError: kapot")
    assert body["entries"][0]["extra"] == {"job": "hostcontrole"}

    off = (await client.put("/api/v1/over/crashlog", json={"enabled": False})).json()
    assert off["enabled"] is False and (folder / "uit").exists()
    on = (await client.put("/api/v1/over/crashlog", json={"enabled": True})).json()
    assert on["enabled"] is True and not (folder / "uit").exists()

    export = await client.get("/api/v1/over/crashlog/export")
    assert export.status_code == 200
    assert export.headers["content-disposition"].startswith(
        'attachment; filename="cssthema-crashlog-'
    )
    data = export.json()
    assert data["cssthema_crashlog"] == 1
    assert data["build"]["version"] and data["install"]["mode"] == "handmatig"
    assert len(data["entries"]) == 2

    cleared = (await client.delete("/api/v1/over/crashlog")).json()
    assert cleared["total"] == 0 and cleared["entries"] == []
    assert not list(folder.glob("*.jsonl"))
