"""Aanmelden via Authentik (AUTH_MODE=oidc), met een nagebootste provider (httpx.MockTransport)."""

import json
import uuid
from collections.abc import AsyncIterator
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from cssthema.config import Settings
from cssthema.db.models import AuditLog, User
from cssthema.db.models.enums import UserRole
from cssthema.domain.auth import passwords, totp
from cssthema.main import create_app
from cssthema.services import accounts, oidc_login
from cssthema.services.errors import NotFoundError, StateConflictError

ISSUER = "https://auth.example.be/application/o/cssthema/"
END_SESSION = "https://auth.example.be/application/o/cssthema/end-session/"


class FakeAuthentik:
    def __init__(self) -> None:
        self.claims: dict[str, Any] = {}
        self.token_requests: list[dict[str, list[str]]] = []
        self.verifier_ok = True
        self.end_session = True
        self.down = False

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("Authentik ligt plat", request=request)
        path = request.url.path
        if path.endswith("/.well-known/openid-configuration"):
            return httpx.Response(
                200,
                json={
                    "issuer": ISSUER,
                    "authorization_endpoint": "https://auth.example.be/application/o/authorize/",
                    "token_endpoint": "https://auth.example.be/application/o/token/",
                    "userinfo_endpoint": "https://auth.example.be/application/o/userinfo/",
                    **({"end_session_endpoint": END_SESSION} if self.end_session else {}),
                },
            )
        if path == "/application/o/token/":
            form = parse_qs(request.content.decode())
            self.token_requests.append(form)
            if form.get("code") != ["goede-code"] or not self.verifier_ok:
                return httpx.Response(400, json={"error": "invalid_grant"})
            return httpx.Response(200, json={"access_token": "at", "token_type": "Bearer"})
        if path == "/application/o/userinfo/":
            assert request.headers["authorization"] == "Bearer at"
            return httpx.Response(200, content=json.dumps(self.claims))
        return httpx.Response(404)


@pytest.fixture
def authentik() -> FakeAuthentik:
    oidc_login._cache.clear()
    return FakeAuthentik()


@pytest.fixture
async def client(settings: Settings, authentik: FakeAuthentik) -> AsyncIterator[AsyncClient]:
    app = create_app(
        settings.model_copy(
            update={
                "auth_mode": "oidc",
                "oidc_issuer": ISSUER,
                "oidc_client_id": "cssthema",
                "oidc_client_secret": SecretStr("s3cret"),
                "oidc_auto_create": True,
            }
        )
    )
    app.state.oidc_transport = httpx.MockTransport(authentik)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client,
    ):
        yield client


async def _login(
    client: AsyncClient, authentik: FakeAuthentik, groups: list[str]
) -> httpx.Response:
    sub = uuid.uuid4().hex
    authentik.claims = {
        "sub": sub,
        "email": f"jonas-{sub[:8]}@example.be",
        "name": "Jonas",
        "groups": groups,
    }
    start = await client.get("/api/v1/auth/oidc/start")
    assert start.status_code == 303
    target = urlsplit(start.headers["location"])
    query = parse_qs(target.query)
    assert target.netloc == "auth.example.be"
    assert query["code_challenge_method"] == ["S256"]
    assert query["redirect_uri"] == ["http://test/api/v1/auth/oidc/callback"]
    return await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": query["state"][0]}
    )


async def test_start_closed_and_login_page_says_oidc(client: AsyncClient) -> None:
    assert (await client.get("/api/v1/themes")).status_code == 401
    assert (await client.get("/api/v1/auth/me")).json()["mode"] == "oidc"


async def test_full_login_with_pkce_and_role_from_group(
    client: AsyncClient, authentik: FakeAuthentik
) -> None:
    done = await _login(client, authentik, ["cssthema-editors"])
    assert done.status_code == 303 and done.headers["location"] == "/"
    sent = authentik.token_requests[-1]
    assert sent["client_secret"] == ["s3cret"] and len(sent["code_verifier"][0]) >= 43
    me = (await client.get("/api/v1/auth/me")).json()
    assert me["user"]["role"] == "editor" and me["user"]["display_name"] == "Jonas"
    assert me["mfa_setup_required"] is False  # MFA regelt Authentik
    assert (await client.get("/api/v1/themes")).status_code == 200


async def test_no_group_no_access(client: AsyncClient, authentik: FakeAuthentik) -> None:
    done = await _login(client, authentik, ["iets-anders"])
    assert done.headers["location"] == "/?oidc_fout=geen_rol"
    assert (await client.get("/api/v1/auth/me")).json()["user"] is None


async def test_viewer_may_read_but_not_write(client: AsyncClient, authentik: FakeAuthentik) -> None:
    await _login(client, authentik, ["cssthema-viewers"])
    assert (await client.get("/api/v1/themes")).status_code == 200
    denied = await client.post("/api/v1/themes", json={"slug": "x", "name": "x"})
    assert denied.status_code == 403 and denied.json()["code"] == "forbidden_role"


async def test_wrong_state_or_provider_error(client: AsyncClient, authentik: FakeAuthentik) -> None:
    await client.get("/api/v1/auth/oidc/start")
    bad = await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": "vals"}
    )
    assert bad.headers["location"] == "/?oidc_fout=verlopen"
    denied = await client.get("/api/v1/auth/oidc/callback", params={"error": "access_denied"})
    assert denied.headers["location"] == "/?oidc_fout=geweigerd"
    start = await client.get("/api/v1/auth/oidc/start")
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    wrong = await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "foute-code", "state": state}
    )
    assert wrong.headers["location"] == "/?oidc_fout=token_geweigerd"


async def test_local_account_still_works_as_fallback(
    client: AsyncClient, engine: AsyncEngine
) -> None:
    email = f"nood-{uuid.uuid4().hex[:8]}@example.be"
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        _, temp = await accounts.create_local(
            session, email, role=UserRole.ADMIN, display_name=None, hours=24
        )
        await session.commit()
    login = await client.post("/api/v1/auth/login", json={"email": email, "password": temp})
    assert login.status_code == 200
    state = login.json()
    assert state["mode"] == "oidc" and state["must_change_password"] is True


async def test_sso_never_adds_a_second_account_for_an_existing_email(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    """SSO-principe: bestaat de gebruiker al (lokaal), dan geen nieuw leeg account en geen
    automatische koppeling; lokaal aanmelden blijft gewoon werken."""
    email = f"Bestaat-{uuid.uuid4().hex[:8]}@Example.be"
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        _, temp = await accounts.create_local(
            session, email.lower(), role=UserRole.ADMIN, display_name=None, hours=24
        )
        await session.commit()
        before = await session.scalar(select(func.count()).select_from(User))
    authentik.claims = {
        "sub": uuid.uuid4().hex,
        "email": email,
        "name": "Dubbel",
        "groups": ["cssthema-admins"],
    }
    start = await client.get("/api/v1/auth/oidc/start")
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    done = await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": state}
    )
    assert done.status_code == 303 and done.headers["location"] == "/?oidc_fout=account_bestaat"
    assert (await client.get("/api/v1/auth/me")).json()["user"] is None
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        assert await session.scalar(select(func.count()).select_from(User)) == before
        denied = await session.scalar(
            select(AuditLog)
            .where(AuditLog.action == "account.oidc_denied")
            .order_by(AuditLog.id.desc())
            .limit(1)
        )
        assert denied is not None and denied.changes["reden"] == "account_bestaat"
    login = await client.post("/api/v1/auth/login", json={"email": email.lower(), "password": temp})
    assert login.status_code == 200


async def test_admin_manages_users_and_sees_logins(
    client: AsyncClient, authentik: FakeAuthentik
) -> None:
    # Eerst een editor, dan een admin (in dezelfde browser: de laatste cookie telt).
    await _login(client, authentik, ["cssthema-editors"])
    assert (await client.get("/api/v1/users")).status_code == 403
    await _login(client, authentik, ["cssthema-admins"])
    users = (await client.get("/api/v1/users")).json()
    me = next(u for u in users if u["is_me"])
    editor = next(
        u for u in users if u["source"] == "oidc" and not u["is_me"] and u["role"] == "editor"
    )
    assert me["role"] == "admin" and editor["follows_groups"] is True
    own = await client.patch(f"/api/v1/users/{me['id']}", json={"is_active": False})
    assert own.status_code == 409
    fixed = await client.patch(f"/api/v1/users/{editor['id']}", json={"role": "viewer"})
    assert fixed.json()["role"] == "viewer" and fixed.json()["follows_groups"] is False
    back = await client.patch(f"/api/v1/users/{editor['id']}", json={"follows_groups": True})
    assert back.json()["follows_groups"] is True
    logins = (await client.get("/api/v1/users/logins")).json()
    assert {"account.oidc_login", "user.update"} <= {event["action"] for event in logins}


async def test_logout_also_at_authentik(client: AsyncClient, authentik: FakeAuthentik) -> None:
    """R3-6: afmelden geeft het end-session-adres van Authentik mee."""
    await _login(client, authentik, ["cssthema-viewers"])
    response = await client.post("/api/v1/auth/logout")
    assert response.status_code == 200
    assert response.json() == {"redirect_to": END_SESSION}
    assert (await client.get("/api/v1/themes")).status_code == 401
    # Niet aangemeld: niets bij Authentik te doen.
    again = await client.post("/api/v1/auth/logout")
    assert again.json() == {"redirect_to": None}


async def test_logout_stays_local_without_end_session(
    client: AsyncClient, authentik: FakeAuthentik
) -> None:
    authentik.end_session = False
    await _login(client, authentik, ["cssthema-viewers"])
    response = await client.post("/api/v1/auth/logout")
    assert response.json() == {"redirect_to": None}


# --- S4: Authentik expliciet koppelen aan een lokaal account -----------------------------------

PASSWORD = "Koppel-Test-Wachtwoord-2026!"


async def _ready_local(engine: AsyncEngine, *, mfa: bool) -> tuple[str, str | None]:
    """Een lokaal admin-account met een gewoon wachtwoord (en MFA), klaar om aan te melden."""
    email = f"lokaal-{uuid.uuid4().hex[:8]}@example.be"
    secret = totp.new_secret() if mfa else None
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        user, _ = await accounts.create_local(
            session, email, role=UserRole.ADMIN, display_name="Lokaal", hours=24
        )
        user.password_hash = passwords.hash_password(PASSWORD)
        user.must_change_password = False
        user.password_expires_at = None
        user.totp_secret = secret
        await session.commit()
    return email, secret


async def _fresh_code(engine: AsyncEngine, email: str, secret: str | None) -> str | None:
    """Een MFA-code die nog niet gebruikt is (de laatst gebruikte stap wissen)."""
    if secret is None:
        return None
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        user = await accounts.find_local(session, email)
        assert user is not None
        user.totp_last_step = None
        await session.commit()
    return totp.code_at(secret)


async def _local_login(
    client: AsyncClient, engine: AsyncEngine, email: str, secret: str | None
) -> None:
    code = await _fresh_code(engine, email, secret)
    done = await client.post(
        "/api/v1/auth/login", json={"email": email, "password": PASSWORD, "code": code}
    )
    assert done.status_code == 200, done.text


async def _link(
    client: AsyncClient, engine: AsyncEngine, email: str, secret: str | None, sub: str
) -> httpx.Response:
    code = await _fresh_code(engine, email, secret)
    start = await client.post("/api/v1/auth/sso/link", json={"password": PASSWORD, "code": code})
    assert start.status_code == 200, start.text
    query = parse_qs(urlsplit(start.json()["redirect_to"]).query)
    return await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": query["state"][0]}
    )


async def test_link_local_account_explicitly_with_password_and_mfa(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)
    me = (await client.get("/api/v1/auth/me")).json()
    assert me["sso_available"] and me["local_login"] and not me["sso_linked"]

    wrong = await client.post("/api/v1/auth/sso/link", json={"password": "fout", "code": None})
    assert wrong.status_code == 422

    sub = uuid.uuid4().hex
    # Ander e-mailadres en alleen viewer bij Authentik: de rol van het account blijft admin.
    authentik.claims = {"sub": sub, "email": "ander@example.be", "groups": ["cssthema-viewers"]}
    done = await _link(client, engine, email, secret, sub)
    assert done.status_code == 303 and done.headers["location"] == "/settings?sso=gekoppeld"
    assert (await client.get("/api/v1/auth/me")).json()["sso_linked"] is True
    users = (await client.get("/api/v1/users")).json()
    mine = next(u for u in users if u["is_me"])
    assert mine["source"] == "lokaal" and mine["sso_linked"] is True  # R15-1

    await client.post("/api/v1/auth/logout")
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        before = await session.scalar(select(func.count()).select_from(User))
    start = await client.get("/api/v1/auth/oidc/start")
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    back = await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": state}
    )
    assert back.headers["location"] == "/"
    me = (await client.get("/api/v1/auth/me")).json()
    assert me["user"]["email"] == email and me["user"]["role"] == "admin"
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        assert await session.scalar(select(func.count()).select_from(User)) == before
        actions = set(
            await session.scalars(
                select(AuditLog.action).where(AuditLog.action.like("account.sso_%"))
            )
        )
        assert "account.sso_linked" in actions


async def test_link_never_takes_a_subject_of_another_account(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    await _login(client, authentik, ["cssthema-viewers"])  # SSO-gebruiker B
    taken = authentik.claims["sub"]
    await client.post("/api/v1/auth/logout")
    email, secret = await _ready_local(engine, mfa=False)
    await _local_login(client, engine, email, secret)
    authentik.claims = {"sub": taken, "email": "b@example.be", "groups": []}
    done = await _link(client, engine, email, secret, taken)
    assert done.headers["location"] == "/settings?sso_fout=al_gekoppeld"
    assert (await client.get("/api/v1/auth/me")).json()["sso_linked"] is False


async def test_link_callback_only_for_the_account_that_started_it(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    email, secret = await _ready_local(engine, mfa=False)
    await _local_login(client, engine, email, secret)
    start = await client.post("/api/v1/auth/sso/link", json={"password": PASSWORD})
    state = parse_qs(urlsplit(start.json()["redirect_to"]).query)["state"][0]
    client.cookies.delete("cssthema_sessie")  # afgemeld intussen
    authentik.claims = {"sub": uuid.uuid4().hex, "email": "x@example.be", "groups": []}
    done = await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": state}
    )
    assert done.headers["location"] == "/settings?sso_fout=verlopen"


async def test_unlink_with_confirmation(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)
    sub = uuid.uuid4().hex
    authentik.claims = {"sub": sub, "email": email, "groups": ["cssthema-admins"]}
    await _link(client, engine, email, secret, sub)
    no_code = await client.post("/api/v1/auth/sso/unlink", json={"password": PASSWORD})
    assert no_code.status_code == 422
    code = await _fresh_code(engine, email, secret)
    done = await client.post("/api/v1/auth/sso/unlink", json={"password": PASSWORD, "code": code})
    assert done.status_code == 200 and done.json()["sso_linked"] is False
    # Ontkoppeld: dezelfde Authentik-gebruiker met hetzelfde e-mailadres wordt weer geweigerd.
    await client.post("/api/v1/auth/logout")
    start = await client.get("/api/v1/auth/oidc/start")
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    back = await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": state}
    )
    assert back.headers["location"] == "/?oidc_fout=account_bestaat"


async def test_link_needs_oidc_mode(api: Any) -> None:
    """Zonder Authentik (AUTH_MODE=geen in de gewone testapp) kan er niets gekoppeld worden."""
    response = await api.client.post("/api/v1/auth/sso/link", json={"password": "x"})
    assert response.status_code in (401, 409)


# --- S5: een Authentik-account krijgt ook een lokaal wachtwoord + MFA ---------------------------


async def _reauth(client: AsyncClient) -> httpx.Response:
    start = await client.post("/api/v1/auth/sso/reauth")
    assert start.status_code == 200, start.text
    state = parse_qs(urlsplit(start.json()["redirect_to"]).query)["state"][0]
    return await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": state}
    )


async def test_sso_account_gets_local_password_after_fresh_authentik_login(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    await _login(client, authentik, ["cssthema-editors"])
    email = authentik.claims["email"]
    me = (await client.get("/api/v1/auth/me")).json()
    assert me["sso_linked"] and not me["local_login"]

    early = await client.post("/api/v1/auth/local/enable", json={"new_password": PASSWORD})
    assert early.status_code == 403 and early.json()["code"] == "reauth_required"

    back = await _reauth(client)
    assert back.headers["location"] == "/settings?sso=bevestigd"
    weak = await client.post("/api/v1/auth/local/enable", json={"new_password": "kort"})
    assert weak.status_code == 422
    done = await client.post("/api/v1/auth/local/enable", json={"new_password": PASSWORD})
    assert done.status_code == 200, done.text
    state = done.json()
    assert state["local_login"] and state["sso_linked"] and state["mfa_setup_required"]

    # Authentik plat? Lokaal aanmelden lukt nu (MFA instellen volgt in het dashboard).
    await client.post("/api/v1/auth/logout")
    local = await client.post("/api/v1/auth/login", json={"email": email, "password": PASSWORD})
    assert local.status_code == 200 and local.json()["user"]["role"] == "editor"

    # En via Authentik komt hij nog altijd in hetzelfde account binnen.
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        before = await session.scalar(select(func.count()).select_from(User))
    await client.post("/api/v1/auth/logout")
    start = await client.get("/api/v1/auth/oidc/start")
    query_state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    again = await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": query_state}
    )
    assert again.headers["location"] == "/"
    assert (await client.get("/api/v1/auth/me")).json()["user"]["email"] == email
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        assert await session.scalar(select(func.count()).select_from(User)) == before


async def test_fresh_login_must_be_the_same_authentik_user(
    client: AsyncClient, authentik: FakeAuthentik
) -> None:
    await _login(client, authentik, ["cssthema-viewers"])
    authentik.claims = {**authentik.claims, "sub": uuid.uuid4().hex}
    back = await _reauth(client)
    assert back.headers["location"] == "/settings?sso_fout=ander_account"
    denied = await client.post("/api/v1/auth/local/enable", json={"new_password": PASSWORD})
    assert denied.status_code == 403


async def test_cli_gives_an_sso_account_a_temporary_password(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    await _login(client, authentik, ["cssthema-admins"])
    email = authentik.claims["email"]
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        assert email in {u.email for u in await accounts.list_sso_only(session)}  # R15-2
        user, temp = await accounts.enable_local_temporary(session, email, hours=24)
        await session.commit()
        assert user.sso_subject == "oidc:" + authentik.claims["sub"]
        assert email not in {u.email for u in await accounts.list_sso_only(session)}
    login = await client.post("/api/v1/auth/login", json={"email": email, "password": temp})
    assert login.status_code == 200 and login.json()["must_change_password"] is True


# --- S6: AUTH_MODE=lokaal met ingevulde OIDC-waarden zet Authentik erbij ----------------------


@pytest.fixture
async def local_plus_sso(
    settings: Settings, authentik: FakeAuthentik
) -> AsyncIterator[AsyncClient]:
    app = create_app(
        settings.model_copy(
            update={
                "auth_mode": "lokaal",
                "oidc_issuer": ISSUER,
                "oidc_client_id": "cssthema",
                "oidc_client_secret": SecretStr("s3cret"),
                "oidc_auto_create": True,
            }
        )
    )
    app.state.oidc_transport = httpx.MockTransport(authentik)
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client,
    ):
        yield client


async def test_local_mode_with_oidc_values_offers_both(
    local_plus_sso: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    me = (await local_plus_sso.get("/api/v1/auth/me")).json()
    assert me["mode"] == "lokaal" and me["sso_available"] is True
    done = await _login(local_plus_sso, authentik, ["cssthema-editors"])
    assert done.headers["location"] == "/"
    assert (await local_plus_sso.get("/api/v1/auth/me")).json()["user"]["role"] == "editor"
    await local_plus_sso.post("/api/v1/auth/logout")
    email, secret = await _ready_local(engine, mfa=False)
    await _local_login(local_plus_sso, engine, email, secret)
    assert (await local_plus_sso.get("/api/v1/auth/me")).json()["user"]["email"] == email


async def test_local_mode_without_oidc_values_stays_local(api: Any) -> None:
    """De gewone testapp heeft geen OIDC-waarden: Authentik blijft uit."""
    start = await api.client.get("/api/v1/auth/oidc/start")
    assert start.status_code == 303 and start.headers["location"] == "/?oidc_fout=uit"


# --- S7: het principe, met een onbereikbare provider -----------------------------------------


async def test_everything_local_keeps_working_while_authentik_is_down(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    """Authentik plat (discovery faalt): alleen `/auth/oidc/*` merkt dat. Lokaal aanmelden,
    API-keys, het dashboard en afmelden blijven werken."""
    # Van vóór de storing: een key van een lokale admin en een aangemelde Authentik-gebruiker.
    email, secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, email, secret)
    created = await client.post(
        "/api/v1/api-keys", json={"name": "s7-monitoring", "scopes": ["themes:read"]}
    )
    assert created.status_code == 201, created.text
    bearer = {"Authorization": f"Bearer {created.json()['secret']}"}
    await client.post("/api/v1/auth/logout")
    await _login(client, authentik, ["cssthema-viewers"])
    oidc_login._cache.clear()
    authentik.down = True

    # Afmelden van de Authentik-gebruiker wacht niet op Authentik.
    out = await client.post("/api/v1/auth/logout")
    assert out.status_code == 200 and out.json()["redirect_to"] is None

    start = await client.get("/api/v1/auth/oidc/start")
    assert start.headers["location"] == "/?oidc_fout=provider_onbereikbaar"
    me = (await client.get("/api/v1/auth/me")).json()
    assert me["user"] is None and me["sso_available"] is True

    await _local_login(client, engine, email, secret)
    assert (await client.get("/api/v1/themes")).status_code == 200
    link = await client.post(
        "/api/v1/auth/sso/link",
        json={"password": PASSWORD, "code": await _fresh_code(engine, email, secret)},
    )
    assert link.status_code == 502 and link.json()["code"] == "provider_unreachable"
    assert (await client.get("/api/v1/auth/me")).json()["sso_linked"] is False

    client.cookies.clear()
    with_key = await client.get("/api/v1/themes", headers=bearer)
    assert with_key.status_code == 200


async def test_failed_sso_attempts_never_create_or_change_accounts(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    """Geen rol, verkeerde code, bestaand e-mailadres of een provider die wegvalt halverwege:
    er komt nooit een account bij en een bestaand account verandert niet."""
    email, _ = await _ready_local(engine, mfa=False)
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        before = await session.scalar(select(func.count()).select_from(User))

    async def attempt(claims: dict[str, Any], code: str = "goede-code") -> str:
        authentik.claims = claims
        start = await client.get("/api/v1/auth/oidc/start")
        state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
        done = await client.get("/api/v1/auth/oidc/callback", params={"code": code, "state": state})
        return str(done.headers["location"])

    sub = uuid.uuid4().hex
    assert await attempt({"sub": sub, "email": email.upper(), "groups": ["cssthema-admins"]}) == (
        "/?oidc_fout=account_bestaat"
    )
    assert await attempt({"sub": sub, "email": "nieuw@example.be", "groups": []}) == (
        "/?oidc_fout=geen_rol"
    )
    assert (
        await attempt(
            {"sub": sub, "email": "nieuw@example.be", "groups": ["cssthema-admins"]}, code="fout"
        )
        == "/?oidc_fout=token_geweigerd"
    )

    authentik.claims = {"sub": sub, "email": "nieuw@example.be", "groups": ["cssthema-admins"]}
    start = await client.get("/api/v1/auth/oidc/start")
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    authentik.down = True  # valt weg tussen vertrek en terugkeer
    done = await client.get(
        "/api/v1/auth/oidc/callback", params={"code": "goede-code", "state": state}
    )
    assert done.headers["location"] == "/?oidc_fout=provider_onbereikbaar"

    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        assert await session.scalar(select(func.count()).select_from(User)) == before
        local = await accounts.find_local(session, email)
        assert local is not None and local.sso_subject is None and local.role == UserRole.ADMIN


async def test_system_page_says_whether_authentik_is_reachable(
    client: AsyncClient, authentik: FakeAuthentik
) -> None:
    """R15-3: Instellingen > Systeem controleert Authentik vers (zonder cache)."""
    await _login(client, authentik, ["cssthema-admins"])
    up = (await client.get("/api/v1/system")).json()
    assert up["sso_enabled"] is True and up["sso_reachable"] is True
    assert isinstance(up["sso_ms"], int) and up["sso_error"] is None
    authentik.down = True
    down = (await client.get("/api/v1/system")).json()
    assert down["sso_reachable"] is False and "plat" in down["sso_error"]


async def test_admin_unlinks_authentik_for_another_account(
    client: AsyncClient, authentik: FakeAuthentik, engine: AsyncEngine
) -> None:
    """R16-5: een admin haalt de koppeling van een ander weg; die moet opnieuw aanmelden."""
    linked_email, linked_secret = await _ready_local(engine, mfa=False)
    await _local_login(client, engine, linked_email, linked_secret)
    sub = uuid.uuid4().hex
    authentik.claims = {"sub": sub, "email": "kwijt@example.be", "groups": []}
    await _link(client, engine, linked_email, linked_secret, sub)
    other = AsyncClient(transport=client._transport, base_url=str(client.base_url))
    other.cookies.update(client.cookies)  # tweede sessie van het gekoppelde account
    await client.post("/api/v1/auth/logout")

    admin_email, admin_secret = await _ready_local(engine, mfa=True)
    await _local_login(client, engine, admin_email, admin_secret)
    listed = await client.get("/api/v1/users")
    assert listed.status_code == 200, listed.text
    users = listed.json()
    me = next(u["id"] for u in users if u["is_me"])
    linked_id = next(u["id"] for u in users if u["email"] == linked_email)
    own = await client.post(f"/api/v1/users/{me}/sso-unlink")
    assert own.status_code == 409 and own.json()["code"] == "own_account"
    missing = await client.post(f"/api/v1/users/{uuid.uuid4()}/sso-unlink")
    assert missing.status_code == 404

    done = await client.post(f"/api/v1/users/{linked_id}/sso-unlink")
    assert done.status_code == 200, done.text
    assert done.json()["sso_linked"] is False
    again = await client.post(f"/api/v1/users/{linked_id}/sso-unlink")
    assert again.status_code == 409 and again.json()["code"] == "not_linked"
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        entry = (
            await session.scalars(
                select(AuditLog)
                .where(AuditLog.action == "account.sso_unlinked")
                .where(AuditLog.entity_id == uuid.UUID(linked_id))
            )
        ).one()
        assert str(entry.actor_user_id) == me and entry.changes is not None
        assert entry.changes["door"] == "admin" and entry.changes["sub"].endswith(sub)
    # De oude sessie van het ontkoppelde account geldt niet meer.
    assert (await other.get("/api/v1/auth/me")).json()["user"] is None
    await other.aclose()


async def test_cli_unlinks_authentik_from_a_local_account(engine: AsyncEngine) -> None:
    """R16-6: `cssthema-account ontkoppel <e-mail>`."""
    email, _ = await _ready_local(engine, mfa=True)
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        with pytest.raises(StateConflictError):
            await accounts.unlink_sso(session, email)
        with pytest.raises(NotFoundError):
            await accounts.unlink_sso(session, "niemand@example.be")
        user = await accounts.find_local(session, email)
        assert user is not None
        user.sso_subject = "oidc:" + uuid.uuid4().hex
        version = user.session_version
        await session.commit()
        done = await accounts.unlink_sso(session, email.upper())
        await session.commit()
        assert done.sso_subject is None and done.session_version == version + 1
        assert done.totp_secret is not None and done.password_hash
        entry = (
            await session.scalars(
                select(AuditLog)
                .where(AuditLog.action == "account.sso_unlinked")
                .where(AuditLog.entity_id == done.id)
            )
        ).one()
        assert entry.changes is not None and entry.changes["via"] == "cli"
