"""Plugin ntfy: meldingen naar ntfy, ontdubbelen, opgelost-meldingen en Beheer > Meldingen."""

from collections.abc import AsyncIterator

import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from cssthema import plugins
from cssthema.config import Settings
from cssthema.db.models import Setting
from cssthema.main import create_app
from cssthema.services import ntfy
from tests.integration.test_oidc import _local_login, _ready_local

TOKEN = "tk_testtoken_niet_echt"


class FakeNtfy:
    def __init__(self, *, fail: bool = False) -> None:
        self.requests: list[httpx.Request] = []
        self.fail = fail

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.fail:
            raise httpx.ConnectError("plat", request=request)
        self.requests.append(request)
        return httpx.Response(200, json={"id": "x"})

    @property
    def titles(self) -> list[str]:
        return [r.headers["Title"] for r in self.requests]


async def _clear(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            delete(Setting).where(Setting.key.in_([ntfy.KEY, ntfy.STATE_KEY, plugins.KEY]))
        )
    plugins.forget()


@pytest.fixture
async def clean(engine: AsyncEngine) -> AsyncIterator[None]:
    await _clear(engine)
    yield
    await _clear(engine)


def _with_token(settings: Settings) -> Settings:
    return settings.model_copy(
        update={"ntfy_token": SecretStr(TOKEN), "ntfy_url": "http://ntfy.test"}
    )


async def _update(engine: AsyncEngine, settings: Settings, fake: FakeNtfy, **kw: object) -> int:
    async with (
        async_sessionmaker(engine, expire_on_commit=False)() as session,
        httpx.AsyncClient(transport=httpx.MockTransport(fake)) as http,
    ):
        return await ntfy.update(session, settings, http=http, **kw)  # type: ignore[arg-type]


async def _state(engine: AsyncEngine) -> dict[str, dict[str, object]]:
    async with async_sessionmaker(engine)() as session:
        row = (await session.execute(select(Setting).where(Setting.key == ntfy.STATE_KEY))).scalar()
        return dict((row.value or {}).get("problems", {})) if row else {}


async def test_without_token_nothing_happens(
    settings: Settings, engine: AsyncEngine, clean: None
) -> None:
    fake = FakeNtfy()
    sent = await _update(engine, settings, fake, problems=ntfy.backup_failed("pg_dump"))
    assert sent == 0 and fake.requests == []
    assert await _state(engine) == {}


async def test_problem_once_then_resolved_and_no_flapping(
    settings: Settings, engine: AsyncEngine, clean: None
) -> None:
    s = _with_token(settings)
    fake = FakeNtfy()
    assert await _update(engine, s, fake, problems=ntfy.backup_failed("pg_dump")) == 1
    first = fake.requests[0]
    assert str(first.url) == "http://ntfy.test/cssthema"
    assert first.headers["Authorization"] == f"Bearer {TOKEN}"
    assert first.headers["Priority"] == "high"
    assert TOKEN not in first.content.decode()

    # Ontdubbelen: dezelfde fout opnieuw geeft geen tweede melding.
    assert await _update(engine, s, fake, problems=ntfy.backup_failed("pg_dump")) == 0
    # Weer gelukt: één "opgelost".
    assert await _update(engine, s, fake, resolved=["backup"]) == 1
    assert fake.titles[-1].startswith("Opgelost: ")
    assert fake.requests[-1].headers["Priority"] == "default"
    # Nog eens gelukt: niets.
    assert await _update(engine, s, fake, resolved=["backup"]) == 0
    # Binnen het uur weer stuk: klapperen, geen nieuwe melding.
    assert await _update(engine, s, fake, problems=ntfy.backup_failed("pg_dump")) == 0
    assert len(fake.requests) == 2


async def test_plugin_off_sends_nothing(
    settings: Settings, engine: AsyncEngine, clean: None
) -> None:
    async with async_sessionmaker(engine)() as session:
        session.add(Setting(key=plugins.KEY, value={"uit": ["ntfy"]}))
        await session.commit()
    plugins.forget()
    fake = FakeNtfy()
    s = _with_token(settings)
    assert await _update(engine, s, fake, problems=ntfy.backup_failed("x")) == 0
    assert fake.requests == [] and await _state(engine) == {}


async def test_drift_prefix_resolves_and_bundles(
    settings: Settings, engine: AsyncEngine, clean: None
) -> None:
    s = _with_token(settings)
    fake = FakeNtfy()
    two = {**ntfy.theme_broken("a.example.be", ["x"]), **ntfy.theme_broken("b.example.be", [])}
    assert await _update(engine, s, fake, problems=two, prefix="thema:") == 2
    assert "Click" not in fake.requests[0].headers  # nog geen adres van het dashboard
    left = ntfy.theme_broken("a.example.be", ["x"])
    assert await _update(engine, s, fake, problems=left, prefix="thema:") == 1
    assert "b.example.be" in fake.titles[-1]

    many: dict[str, ntfy.Problem] = {}
    for n in range(5):
        many.update(ntfy.theme_broken(f"h{n}.example.be", []))
    # Vijf nieuwe in één bundel, plus "opgelost" voor a.example.be.
    assert await _update(engine, s, fake, problems=many, prefix="thema:") == 2
    assert "cssthema: 5 problemen" in fake.titles[-2:]


async def test_min_priority_and_ntfy_down(
    settings: Settings, engine: AsyncEngine, clean: None
) -> None:
    s = _with_token(settings)
    async with async_sessionmaker(engine)() as session:
        await ntfy.save_config(
            session,
            s,
            url="",
            topic="",
            min_priority="urgent",
            token=None,
            clear_token=False,
            click_base="http://192.0.2.10",
            actor=None,
        )
    fake = FakeNtfy()
    assert await _update(engine, s, fake, problems=ntfy.backup_failed("x")) == 0
    assert fake.requests == []

    down = FakeNtfy(fail=True)
    problem = {"x": ntfy.Problem("t", "b", priority="urgent")}
    assert await _update(engine, s, down, problems=problem) == 0  # gooit niet


@pytest.fixture
async def client(
    settings: Settings, engine: AsyncEngine, clean: None
) -> AsyncIterator[tuple[AsyncClient, FakeNtfy]]:
    app = create_app(settings.model_copy(update={"auth_mode": "lokaal"}))
    fake = FakeNtfy()
    app.state.ntfy_transport = httpx.MockTransport(fake)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c,
    ):
        yield c, fake


async def test_settings_screen(client: tuple[AsyncClient, FakeNtfy], engine: AsyncEngine) -> None:
    c, fake = client
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(c, engine, email, secret)

    start = (await c.get("/api/v1/settings/ntfy")).json()
    assert start["active"] is False and start["url"] == ntfy.DEFAULT_URL
    assert start["topic"] == "cssthema" and start["token_source"] == "geen"
    nothing = (await c.post("/api/v1/settings/ntfy/test")).json()
    assert nothing["sent"] is False and fake.requests == []

    bad = await c.put("/api/v1/settings/ntfy", json={"topic": "a b"})
    assert bad.status_code == 422
    saved = await c.put(
        "/api/v1/settings/ntfy",
        json={"url": "http://ntfy.test/", "token": TOKEN, "min_priority": "high"},
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["active"] is True and body["token_source"] == "dashboard"
    assert body["url"] == "http://ntfy.test" and body["click_base"] == "http://test"
    assert TOKEN not in saved.text
    async with async_sessionmaker(engine)() as session:
        row = await session.get(Setting, ntfy.KEY)
        assert row is not None and TOKEN.encode() not in (row.encrypted_value or b"")
        assert TOKEN not in str(row.value)

    test = (await c.post("/api/v1/settings/ntfy/test")).json()
    assert test == {"sent": True, "error": None}
    assert fake.requests[-1].headers["Authorization"] == f"Bearer {TOKEN}"
    assert fake.requests[-1].headers["Click"] == "http://test/settings"

    # Token blijft staan als het veld leeg is; wissen kan apart.
    kept = (await c.put("/api/v1/settings/ntfy", json={"url": "http://ntfy.test"})).json()
    assert kept["token_set"] is True
    cleared = (await c.put("/api/v1/settings/ntfy", json={"clear_token": True})).json()
    assert cleared["token_set"] is False and cleared["active"] is False

    off = await c.put("/api/v1/plugins/ntfy", json={"enabled": False})
    assert off.status_code == 200
    gone = await c.get("/api/v1/settings/ntfy")
    assert gone.status_code == 404 and gone.json()["code"] == "plugin_uit"


async def test_env_wins(settings: Settings, engine: AsyncEngine, clean: None) -> None:
    s = settings.model_copy(
        update={
            "ntfy_url": "http://192.168.109.10/",
            "ntfy_token": SecretStr(TOKEN),
            "ntfy_topic": "cssthema-test",
        }
    )
    async with async_sessionmaker(engine)() as session:
        config = await ntfy.load_config(session, s)
    assert config.url == "http://192.168.109.10" and config.url_source == "omgeving"
    assert config.topic == "cssthema-test" and config.token_source == "omgeving"
    assert config.active and TOKEN not in repr(config)
