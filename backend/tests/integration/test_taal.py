"""Taal van het dashboard: eigen keuze per account en de standaardtaal van de installatie."""

from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncEngine

from cssthema.config import Settings
from cssthema.db.models import Setting
from cssthema.main import create_app
from cssthema.services import taal
from tests.integration.test_oidc import _local_login, _ready_local


async def _clear(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(delete(Setting).where(Setting.key == taal.KEY))


@pytest.fixture
async def client(settings: Settings, engine: AsyncEngine) -> AsyncIterator[AsyncClient]:
    await _clear(engine)
    app = create_app(settings.model_copy(update={"auth_mode": "lokaal"}))
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c,
    ):
        yield c
    await _clear(engine)


async def test_default_and_own_language(client: AsyncClient, engine: AsyncEngine) -> None:
    assert (await client.get("/api/v1/meta")).json()["default_language"] == "en"
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)
    assert (await client.get("/api/v1/auth/me")).json()["user"]["language"] is None

    bad = await client.put("/api/v1/account/taal", json={"language": "nederlands!"})
    assert bad.status_code == 422
    mine = await client.put("/api/v1/account/taal", json={"language": "nl"})
    assert mine.status_code == 200, mine.text
    assert (await client.get("/api/v1/auth/me")).json()["user"]["language"] == "nl"
    back = await client.put("/api/v1/account/taal", json={"language": None})
    assert back.json()["language"] is None

    start = (await client.get("/api/v1/settings/taal")).json()
    assert start == {"language": "en", "source": "standaard"}
    saved = await client.put("/api/v1/settings/taal", json={"language": "nl"})
    assert saved.json() == {"language": "nl", "source": "dashboard"}
    assert (await client.get("/api/v1/meta")).json()["default_language"] == "nl"


async def test_environment_wins(settings: Settings, engine: AsyncEngine) -> None:
    await _clear(engine)
    app = create_app(settings.model_copy(update={"auth_mode": "lokaal", "default_language": "nl"}))
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c,
    ):
        assert (await c.get("/api/v1/meta")).json()["default_language"] == "nl"
        email, secret = await _ready_local(engine, mfa=True)
        await _local_login(c, engine, email, secret)
        assert (await c.get("/api/v1/settings/taal")).json()["source"] == "omgeving"
        refused = await c.put("/api/v1/settings/taal", json={"language": "en"})
        assert refused.status_code == 409
