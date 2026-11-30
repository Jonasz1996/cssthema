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
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from cssthema.config import Settings
from cssthema.db.models.enums import UserRole
from cssthema.main import create_app
from cssthema.services import accounts, oidc_login

ISSUER = "https://auth.example.be/application/o/cssthema/"


class FakeAuthentik:
    def __init__(self) -> None:
        self.claims: dict[str, Any] = {}
        self.token_requests: list[dict[str, list[str]]] = []
        self.verifier_ok = True

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/.well-known/openid-configuration"):
            return httpx.Response(
                200,
                json={
                    "issuer": ISSUER,
                    "authorization_endpoint": "https://auth.example.be/application/o/authorize/",
                    "token_endpoint": "https://auth.example.be/application/o/token/",
                    "userinfo_endpoint": "https://auth.example.be/application/o/userinfo/",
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
    authentik.claims = {
        "sub": uuid.uuid4().hex,
        "email": "jonas@example.be",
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


async def test_api_keys_act_as_owner_and_respect_read_only(
    client: AsyncClient, authentik: FakeAuthentik
) -> None:
    await _login(client, authentik, ["cssthema-admins"])
    read = (await client.post("/api/v1/api-keys", json={"name": "lezen"})).json()
    write = (
        await client.post("/api/v1/api-keys", json={"name": "schrijven", "read_only": False})
    ).json()
    assert read["token"].startswith("ct_") and read["read_only"] is True
    listed = (await client.get("/api/v1/api-keys")).json()
    assert all("token" not in key for key in listed)

    async with AsyncClient(transport=client._transport, base_url="http://test") as script:
        bearer = {"Authorization": f"Bearer {read['token']}"}
        assert (await script.get("/api/v1/themes", headers=bearer)).status_code == 200
        denied = await script.post("/api/v1/themes", json={"slug": "x"}, headers=bearer)
        assert denied.json()["code"] == "read_only_key"
        nested = await script.post(
            "/api/v1/api-keys",
            json={"name": "x"},
            headers={"Authorization": f"Bearer {write['token']}"},
        )
        assert nested.status_code == 403
        wrong = await script.get("/api/v1/themes", headers={"Authorization": "Bearer ct_00_x"})
        assert wrong.status_code == 401 and wrong.json()["code"] == "invalid_api_key"
        await client.delete(f"/api/v1/api-keys/{read['id']}")
        assert (await script.get("/api/v1/themes", headers=bearer)).status_code == 401


async def test_login_attempts_are_rate_limited(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Vaste klok: anders kan een nieuw venster van 60 s midden in de test beginnen.
    from cssthema.api import rate_limit

    monkeypatch.setattr(rate_limit, "_now", lambda: 1_800_000_010.0)
    app = create_app(settings.model_copy(update={"auth_mode": "lokaal", "auth_rate_per_minute": 3}))
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client,
    ):
        await app.state.redis.delete(*(await app.state.redis.keys("ratelimit:login:*")) or ["x"])
        body = {"email": "niemand@example.be", "password": "x" * 12}
        codes = [(await client.post("/api/v1/auth/login", json=body)).status_code for _ in range(4)]
        assert codes == [401, 401, 401, 429]
        last = await client.post("/api/v1/auth/login", json=body)
        assert last.json()["code"] == "rate_limited" and "retry-after" in last.headers
