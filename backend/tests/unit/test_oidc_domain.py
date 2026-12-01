import base64
import hashlib

from cssthema.db.models.enums import UserRole
from cssthema.domain.auth import oidc


def test_pkce_s256_matches_rfc7636_example() -> None:
    verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
    assert oidc.challenge(verifier) == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    fresh = oidc.new_verifier()
    assert 43 <= len(fresh) <= 128
    digest = base64.urlsafe_b64encode(hashlib.sha256(fresh.encode()).digest()).rstrip(b"=")
    assert oidc.challenge(fresh) == digest.decode()


def test_flow_cookie_roundtrip_tamper_and_expiry() -> None:
    token = oidc.issue_flow("geheim", "st", "ver", "http://x/cb")
    flow = oidc.read_flow("geheim", token)
    assert flow is not None and (flow.state, flow.verifier, flow.redirect_uri) == (
        "st",
        "ver",
        "http://x/cb",
    )
    assert oidc.read_flow("ander-geheim", token) is None
    assert oidc.read_flow("geheim", token[:-2] + "xx") is None
    assert oidc.read_flow("geheim", token, now=flow.expires_at + 1) is None
    assert oidc.read_flow("geheim", None) is None


def test_highest_role_wins_and_no_group_means_no_access() -> None:
    groups = {"admin": ["cssthema-admins"], "editor": ["cssthema-editors"], "viewer": ["Kijkers"]}
    assert oidc.role_for_groups(["kijkers", "cssthema-editors"], **groups) == UserRole.EDITOR
    assert oidc.role_for_groups(["CSSthema-Admins"], **groups) == UserRole.ADMIN
    assert oidc.role_for_groups(["authentik Admins"], **groups) is None
    assert oidc.groups_from_claims({"groups": "één"}) == ["één"]
    assert oidc.groups_from_claims({"groups": ["a", 3]}) == ["a"]
    assert oidc.groups_from_claims({}) == []


def test_oidc_mode_needs_issuer_client_and_secret() -> None:
    import pytest
    from pydantic import ValidationError

    from cssthema.config import Settings

    with pytest.raises(ValidationError, match="OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET"):
        Settings(auth_mode="oidc", secret_key="x" * 32, _env_file=None)
    ok = Settings(
        auth_mode="oidc",
        secret_key="x" * 32,
        oidc_issuer="https://auth.example.be/application/o/cssthema/",
        oidc_client_id="id",
        oidc_client_secret="geheim",
        oidc_admin_groups="Beheer, cssthema-admins",
        _env_file=None,
    )
    assert ok.oidc_admin_groups == ["Beheer", "cssthema-admins"] and ok.login_required


def test_local_mode_plus_oidc_values_adds_sso() -> None:
    """S6: AUTH_MODE=lokaal + de drie OIDC-waarden = Authentik erbij; oidc blijft een alias."""
    import pytest
    from pydantic import ValidationError

    from cssthema.config import Settings

    full = {
        "oidc_issuer": "https://auth.example.be/application/o/cssthema/",
        "oidc_client_id": "id",
        "oidc_client_secret": "geheim",
    }
    base = {"secret_key": "x" * 32, "_env_file": None}
    assert Settings(auth_mode="lokaal", **base, **full).sso_enabled  # type: ignore[arg-type]
    assert Settings(auth_mode="oidc", **base, **full).sso_enabled  # type: ignore[arg-type]
    partial = Settings(auth_mode="lokaal", oidc_issuer=full["oidc_issuer"], **base)  # type: ignore[arg-type]
    assert not partial.sso_enabled and partial.login_required
    assert not Settings(auth_mode="lokaal", **base).sso_enabled  # type: ignore[arg-type]
    assert not Settings(auth_mode="geen", **base, **full).sso_enabled  # type: ignore[arg-type]
    with pytest.raises(ValidationError, match="OIDC_ISSUER moet een volledige URL"):
        Settings(auth_mode="lokaal", **base, **{**full, "oidc_issuer": "auth.example.be"})  # type: ignore[arg-type]
