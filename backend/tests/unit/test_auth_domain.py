import uuid

from cssthema.domain.auth import oidc, passwords, session_token, totp


def test_password_roundtrip() -> None:
    encoded = passwords.hash_password("geheim-wachtwoord")
    assert passwords.verify_password("geheim-wachtwoord", encoded)
    assert not passwords.verify_password("ander-wachtwoord", encoded)
    assert not passwords.verify_password("x", None)


def test_temporary_password_shape() -> None:
    temp = passwords.temporary_password()
    assert len(temp) == 19 and temp.count("-") == 3


def test_totp_rfc6238_vector() -> None:
    # RFC 6238 bijlage B, SHA-1: geheim "12345678901234567890", T=59 → 94287082 (8 cijfers).
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"  # gitleaks:allow (test-TOTP-geheim)
    assert totp.code_at(secret, now=59) == "287082"
    step = totp.verify(secret, "287082", last_step=None, now=59)
    assert step == 1
    assert totp.verify(secret, "287082", last_step=step, now=59) is None


def test_session_token() -> None:
    user_id = uuid.uuid4()
    token = session_token.issue("s", user_id, 3, 60)
    claims = session_token.read("s", token)
    assert claims is not None and claims.user_id == user_id and claims.version == 3
    assert session_token.read("andere-sleutel", token) is None
    assert session_token.read("s", token[:-2] + "xx") is None
    assert session_token.read("s", token, now=claims.expires_at + 1) is None


def test_common_passwords_are_refused() -> None:
    """R6-5: bekende wachtwoorden en hun varianten met cijfers/leestekens rondom."""
    for weak in ("Wachtwoord2024!", "azertyuiop", "1234567890", "Welkom123!!", "welkomwelkom"):
        problem = passwords.password_problem(weak)
        assert problem is not None and "te bekend" in problem, weak
    for fine in ("Een-nieuw-wachtwoord-7", "paard-batterij-nietje-correct", "geheim-wachtwoord"):
        assert passwords.password_problem(fine) is None, fine


def test_fresh_proof_is_signed_and_expires() -> None:
    """S5: het bewijs van een verse Authentik-aanmelding."""
    token = oidc.issue_fresh("geheim", "user-1", now=1000)
    assert oidc.read_fresh("geheim", token, now=1500) == "user-1"
    assert oidc.read_fresh("ander", token, now=1500) is None
    assert oidc.read_fresh("geheim", token, now=1000 + oidc.FRESH_TTL_SECONDS + 1) is None
    assert oidc.read_fresh("geheim", token.replace(".", "x.", 1), now=1500) is None
    assert oidc.read_fresh("geheim", None) is None
