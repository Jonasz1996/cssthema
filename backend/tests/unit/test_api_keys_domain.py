from cssthema.db.models.enums import ApiKeyScope, UserRole
from cssthema.domain.auth import api_keys


def test_generate_and_parse_roundtrip() -> None:
    new = api_keys.generate()
    assert api_keys.parse(new.token) == (new.prefix, new.secret)
    assert api_keys.secret_matches(new.secret, new.secret_hash)
    assert not api_keys.secret_matches(new.secret + "x", new.secret_hash)


def test_parse_rejects_other_tokens() -> None:
    for token in ("", "Bearer x", "ct_xyz_abc", "ct_0123abcd_short", "gh_0123abcd_" + "a" * 40):
        assert api_keys.parse(token) is None


def test_scopes_never_exceed_role() -> None:
    assert ApiKeyScope.AUDIT_READ not in api_keys.allowed_scopes(UserRole.EDITOR)
    assert api_keys.allowed_scopes(UserRole.VIEWER) == api_keys.READ_SCOPES
    assert api_keys.allowed_scopes(UserRole.ADMIN) == frozenset(ApiKeyScope)


def test_only_write_scopes_allow_writing() -> None:
    assert not api_keys.may_write(["themes:read", "audit:read"])
    assert api_keys.may_write(["themes:write"])
