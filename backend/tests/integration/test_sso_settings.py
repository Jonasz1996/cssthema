"""Beheer > Authentik: OIDC instellen vanuit het dashboard (zonder env-variabelen)."""

import uuid
from collections.abc import AsyncIterator
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from cssthema.config import Settings
from cssthema.db.models import AuditLog, Setting, User
from cssthema.main import create_app
from cssthema.services import oidc_login, sso_settings
from tests.integration.test_oidc import (
    ISSUER,
    FakeAuthentik,
    _link,
    _local_login,
    _ready_local,
)

SECRET = "authentik-client-secret-1234"


@pytest.fixture
def authentik() -> FakeAuthentik:
    oidc_login._cache.clear()
    return FakeAuthentik()


async def _clear(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(delete(Setting).where(Setting.key == sso_settings.KEY))
    sso_settings.forget()


async def _app_client(
    settings: Settings, authentik: FakeAuthentik, **update: object
) -> AsyncIterator[AsyncClient]:
    app = create_app(settings.model_copy(update={"auth_mode": "lokaal", **update}))
    app.state.oidc_transport = httpx.MockTransport(authentik)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client,
    ):
        yield client


@pytest.fixture
async def client(
    settings: Settings, authentik: FakeAuthentik, engine: AsyncEngine
) -> AsyncIterator[AsyncClient]:
    await _clear(engine)
    try:
        async for c in _app_client(settings, authentik):
            yield c
    finally:
        await _clear(engine)


@pytest.fixture
async def env_client(
    settings: Settings, authentik: FakeAuthentik, engine: AsyncEngine
) -> AsyncIterator[AsyncClient]:
    await _clear(engine)
    async for c in _app_client(
        settings,
        authentik,
        oidc_issuer=ISSUER,
        oidc_client_id="uit-env",
        oidc_client_secret=SecretStr("env-secret"),
    ):
        yield c


async def _admin(client: AsyncClient, engine: AsyncEngine) -> tuple[str, str | None]:
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)
    return email, secret


def _body(**extra: object) -> dict[str, object]:
    return {"enabled": True, "issuer": ISSUER, "client_id": "cssthema", **extra}


async def test_off_by_default_and_turn_on_from_dashboard(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    await _admin(client, engine)
    view = (await client.get("/api/v1/settings/sso")).json()
    assert view["source"] == "uit" and view["active"] is False and view["secret_set"] is False
    assert view["redirect_uri_default"] == "http://test/api/v1/auth/oidc/callback"
    assert view["launch_url"] == "http://test/api/v1/auth/oidc/start"
    assert view["auto_create"] is False

    # Aanzetten zonder secret kan niet.
    missing = await client.put("/api/v1/settings/sso", json=_body())
    assert missing.status_code == 422 and "client secret" in missing.json()["detail"]

    saved = await client.put("/api/v1/settings/sso", json=_body(client_secret=SECRET))
    assert saved.status_code == 200, saved.text
    data = saved.json()
    assert data["source"] == "dashboard" and data["active"] is True and data["secret_set"]
    assert SECRET not in saved.text
    assert (await client.get("/api/v1/auth/me")).json()["sso_available"] is True

    # Het secret staat versleuteld in de databank, en de audit noemt het niet.
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        row = await session.get(Setting, sso_settings.KEY)
        assert row is not None and row.encrypted_value
        assert SECRET.encode() not in row.encrypted_value
        assert SECRET not in str(row.value)
        audit = await session.scalar(
            select(AuditLog)
            .where(AuditLog.action == "settings.sso_updated")
            .order_by(AuditLog.id.desc())
        )
        assert audit is not None and SECRET not in str(audit.changes)

    # De login gebruikt het bewaarde secret.
    start = await client.get("/api/v1/auth/oidc/start")
    assert urlsplit(start.headers["location"]).netloc == "auth.example.be"
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    authentik.claims = {"sub": uuid.uuid4().hex, "email": "x@example.be", "groups": []}
    await client.get("/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": state})
    assert authentik.token_requests[-1]["client_secret"] == [SECRET]

    # Opnieuw bewaren zonder secret laat het staan; uitzetten zet Authentik uit.
    again = await client.put(
        "/api/v1/settings/sso", json=_body(enabled=False, admin_groups=["beheer", " beheer "])
    )
    assert again.status_code == 200
    assert again.json()["secret_set"] is True and again.json()["active"] is False
    assert again.json()["admin_groups"] == ["beheer"]
    assert (await client.get("/api/v1/auth/me")).json()["sso_available"] is False


async def test_toggle_off_and_on_keeps_issuer_and_client_id(
    client: AsyncClient, engine: AsyncEngine
) -> None:
    """Bug 6/12: uit- en weer aanvinken bewaarde issuer en client-ID leeg."""
    await _admin(client, engine)
    on = await client.put("/api/v1/settings/sso", json=_body(client_secret=SECRET))
    assert on.status_code == 200 and on.json()["active"] is True

    # Uitzetten met lege velden (zoals een formulier dat ze kwijt was) wist niets.
    off = await client.put(
        "/api/v1/settings/sso", json={"enabled": False, "issuer": "", "client_id": ""}
    )
    assert off.status_code == 200, off.text
    assert off.json()["issuer"] == ISSUER and off.json()["client_id"] == "cssthema"
    assert off.json()["active"] is False and off.json()["secret_set"] is True

    # Weer aanzetten zonder iets opnieuw te typen werkt meteen.
    again = await client.put(
        "/api/v1/settings/sso", json=_body(issuer=ISSUER, client_id="cssthema")
    )
    assert again.status_code == 200 and again.json()["active"] is True

    # Aanzetten met een lege issuer wordt geweigerd, en er verandert niets.
    empty = await client.put("/api/v1/settings/sso", json=_body(issuer=""))
    assert empty.status_code == 422 and "issuer" in empty.json()["detail"]
    view = (await client.get("/api/v1/settings/sso")).json()
    assert view["issuer"] == ISSUER and view["active"] is True


async def test_no_account_is_created_by_default(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    await _admin(client, engine)
    await client.put("/api/v1/settings/sso", json=_body(client_secret=SECRET))
    await client.post("/api/v1/auth/logout")
    async with async_sessionmaker(engine)() as session:
        before = await session.scalar(select(func.count()).select_from(User))

    async def attempt() -> str:
        authentik.claims = {
            "sub": uuid.uuid4().hex,
            "email": f"nieuw-{uuid.uuid4().hex[:6]}@example.be",
            "groups": ["cssthema-admins"],
        }
        start = await client.get("/api/v1/auth/oidc/start")
        state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
        done = await client.get(
            "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": state}
        )
        return str(done.headers["location"])

    assert await attempt() == "/?oidc_fout=geen_account"
    async with async_sessionmaker(engine)() as session:
        assert await session.scalar(select(func.count()).select_from(User)) == before


async def test_auto_create_when_switched_on(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    await _admin(client, engine)
    await client.put("/api/v1/settings/sso", json=_body(client_secret=SECRET, auto_create=True))
    await client.post("/api/v1/auth/logout")
    authentik.claims = {
        "sub": uuid.uuid4().hex,
        "email": f"auto-{uuid.uuid4().hex[:6]}@example.be",
        "groups": ["cssthema-viewers"],
    }
    start = await client.get("/api/v1/auth/oidc/start")
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    done = await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": state}
    )
    assert done.headers["location"] == "/"
    assert (await client.get("/api/v1/auth/me")).json()["user"]["role"] == "viewer"


async def test_link_from_my_account_and_local_login_while_authentik_down(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    email, secret = await _admin(client, engine)
    await client.put("/api/v1/settings/sso", json=_body(client_secret=SECRET))
    sub = uuid.uuid4().hex
    authentik.claims = {"sub": sub, "email": email, "groups": []}
    await _link(client, engine, email, secret, sub)
    assert (await client.get("/api/v1/auth/me")).json()["sso_linked"] is True
    assert (await client.get("/api/v1/settings/sso")).json()["linked_accounts"] >= 1
    await client.post("/api/v1/auth/logout")

    # Een gekoppeld account komt via Authentik binnen, ook zonder automatisch aanmaken.
    authentik.claims = {"sub": sub, "email": email, "groups": []}
    start = await client.get("/api/v1/auth/oidc/start")
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    done = await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": state}
    )
    assert done.headers["location"] == "/"
    await client.post("/api/v1/auth/logout")

    # Authentik plat: lokaal aanmelden met wachtwoord + MFA blijft werken.
    oidc_login._cache.clear()
    authentik.down = True
    start = await client.get("/api/v1/auth/oidc/start")
    assert start.headers["location"] == "/?oidc_fout=provider_onbereikbaar"
    await _local_login(client, engine, email, secret)
    assert (await client.get("/api/v1/themes")).status_code == 200
    test = await client.post("/api/v1/settings/sso/test", json={"issuer": ISSUER})
    assert test.status_code == 200 and test.json()["reachable"] is False


async def test_unreadable_secret_keeps_local_login(
    client: AsyncClient, engine: AsyncEngine
) -> None:
    """Andere SECRET_KEY (secret niet te ontsleutelen): Authentik uit, lokaal werkt."""
    email, secret = await _admin(client, engine)
    await client.put("/api/v1/settings/sso", json=_body(client_secret=SECRET))
    async with async_sessionmaker(engine)() as session:
        row = await session.get(Setting, sso_settings.KEY)
        assert row is not None and row.encrypted_value
        row.encrypted_value = b"\x01" + b"0" * 40
        await session.commit()
    sso_settings.forget()
    me = (await client.get("/api/v1/auth/me")).json()
    assert me["sso_available"] is False and me["user"]["email"] == email
    view = (await client.get("/api/v1/settings/sso")).json()
    assert view["secret_set"] is True and view["secret_ok"] is False
    resave = await client.put("/api/v1/settings/sso", json=_body())
    assert resave.status_code == 422 and "opnieuw" in resave.json()["detail"]
    await client.post("/api/v1/auth/logout")
    await _local_login(client, engine, email, secret)


async def test_env_wins_and_screen_is_read_only(
    env_client: AsyncClient, engine: AsyncEngine
) -> None:
    await _admin(env_client, engine)
    view = (await env_client.get("/api/v1/settings/sso")).json()
    assert view["source"] == "omgeving" and view["client_id"] == "uit-env"
    assert "env-secret" not in str(view)
    blocked = await env_client.put("/api/v1/settings/sso", json=_body(client_secret=SECRET))
    assert blocked.status_code == 409 and blocked.json()["code"] == "sso_from_env"


async def test_only_admin_sessions(client: AsyncClient, engine: AsyncEngine) -> None:
    await _admin(client, engine)
    created = await client.post(
        "/api/v1/api-keys", json={"name": "sso-test", "scopes": ["themes:read", "audit:read"]}
    )
    assert created.status_code == 201, created.text
    key = {"Authorization": f"Bearer {created.json()['secret']}"}
    client.cookies.clear()
    assert (await client.get("/api/v1/settings/sso")).status_code == 401
    assert (await client.get("/api/v1/settings/sso", headers=key)).status_code == 403
