"""Beheer > Plugins: optionele onderdelen aan- of uitzetten."""

from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncEngine

from cssthema import plugins
from cssthema.config import Settings
from cssthema.db.models import Setting
from cssthema.main import create_app
from tests.integration.test_oidc import _local_login, _ready_local


async def _clear(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(delete(Setting).where(Setting.key == plugins.KEY))
    plugins.forget()


async def _client(settings: Settings, **update: object) -> AsyncIterator[AsyncClient]:
    app = create_app(settings.model_copy(update={"auth_mode": "lokaal", **update}))
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client,
    ):
        yield client


@pytest.fixture
async def client(settings: Settings, engine: AsyncEngine) -> AsyncIterator[AsyncClient]:
    await _clear(engine)
    try:
        async for c in _client(settings):
            yield c
    finally:
        await _clear(engine)


def test_every_plugin_operation_exists(settings: Settings) -> None:
    """Een tikfout in de registry zou een plugin stil niets laten uitzetten."""
    app = create_app(settings)
    operations = {
        op["operationId"]
        for path in app.openapi()["paths"].values()
        for op in path.values()
        if "operationId" in op
    }
    for plugin in plugins.PLUGINS:
        missing = plugin.operations - operations
        assert not missing, f"{plugin.key}: {missing}"


async def test_switch_off_and_on(client: AsyncClient, engine: AsyncEngine) -> None:
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)

    listed = (await client.get("/api/v1/plugins")).json()
    assert {p["key"] for p in listed} >= {"huisstijl", "npm", "hostcontrole", "ai"}
    assert all(p["enabled"] and p["source"] == "standaard" for p in listed)
    assert (await client.get("/api/v1/hosts/huisstijl/pakket/emails")).status_code == 200

    off = await client.put("/api/v1/plugins/huisstijl", json={"enabled": False})
    assert off.status_code == 200, off.text
    state = {p["key"]: p for p in off.json()}
    assert state["huisstijl"]["enabled"] is False and state["huisstijl"]["source"] == "dashboard"
    assert (await client.get("/api/v1/plugins/uit")).json() == ["huisstijl"]

    gone = await client.get("/api/v1/hosts/huisstijl/pakket/emails")
    assert gone.status_code == 404 and gone.json()["code"] == "plugin_uit"
    # De kern werkt gewoon door.
    assert (await client.get("/api/v1/hosts")).status_code == 200

    on = await client.put("/api/v1/plugins/huisstijl", json={"enabled": True})
    assert on.status_code == 200
    assert (await client.get("/api/v1/hosts/huisstijl/pakket/emails")).status_code == 200

    unknown = await client.put("/api/v1/plugins/bestaat-niet", json={"enabled": False})
    assert unknown.status_code == 404


async def test_env_forces_off(settings: Settings, engine: AsyncEngine) -> None:
    await _clear(engine)
    async for client in _client(settings, plugins_uit=["ai", "npm"]):
        email, secret = await _ready_local(engine, mfa=True)
        await _local_login(client, engine, email, secret)
        state = {p["key"]: p for p in (await client.get("/api/v1/plugins")).json()}
        assert state["npm"]["enabled"] is False and state["npm"]["source"] == "omgeving"
        blocked = await client.put("/api/v1/plugins/npm", json={"enabled": True})
        assert blocked.status_code == 409
        gone = await client.get("/api/v1/hosts/npm-config/overview")
        assert gone.status_code == 404 and gone.json()["code"] == "plugin_uit"


def test_plugins_uit_from_env_string() -> None:
    parsed = Settings(plugins_uit="AI, npm  hostcontrole")  # type: ignore[arg-type]
    assert parsed.plugins_uit == ["ai", "npm", "hostcontrole"]
