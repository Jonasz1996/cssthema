"""`cssthema-account lijst` (R15-2): lokaal, gekoppeld en alleen-via-Authentik."""

from cssthema.account_cli import _parser, listing
from cssthema.db.models import User
from cssthema.db.models.enums import UserRole


def _user(subject: str, email: str, **extra: object) -> User:
    return User(
        oidc_subject=subject,
        email=email,
        display_name=email.split("@")[0],
        role=extra.pop("role", UserRole.ADMIN),
        is_active=extra.pop("is_active", True),
        must_change_password=extra.pop("must_change_password", False),
        totp_secret=extra.pop("totp_secret", None),
        sso_subject=extra.pop("sso_subject", None),
    )


def test_listing_shows_link_and_sso_only_accounts() -> None:
    admin = _user("lokaal:admin@cssthema", "admin@cssthema", totp_secret="X", sso_subject="oidc:1")
    temp = _user("lokaal:nieuw@x.be", "nieuw@x.be", must_change_password=True, is_active=False)
    sso = _user("oidc:2", "jan@x.be", role=UserRole.EDITOR)
    lines = listing([admin, temp], [sso])
    assert lines[0] == "admin@cssthema  (admin, MFA aan, Authentik gekoppeld)"
    assert lines[1] == "nieuw@x.be  (admin, MFA nog instellen, tijdelijk wachtwoord, UITGESCHAKELD)"
    assert lines[2] == ""
    assert "cssthema-account lokaal" in lines[3]
    assert lines[4] == "jan@x.be  (editor)"


def test_listing_without_accounts() -> None:
    assert listing([], []) == [
        "Nog geen lokale accounts. Maak er een met: cssthema-account nieuw <e-mail>"
    ]


def test_parser_knows_ontkoppel() -> None:
    """R16-6: `cssthema-account ontkoppel <e-mail>`."""
    args = _parser().parse_args(["ontkoppel", "jonas@example.be"])
    assert args.command == "ontkoppel" and args.email == "jonas@example.be"
