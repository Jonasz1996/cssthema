"""/.well-known/security.txt (RFC 9116, pentest 13/12)."""

from datetime import UTC, datetime

from httpx import ASGITransport, AsyncClient

from cssthema.api import well_known
from cssthema.config import Settings
from cssthema.main import create_app


def test_default_contact_is_github_advisories(settings: Settings) -> None:
    s = settings.model_copy(update={"security_contact": "", "update_repo": "acme/cssthema"})
    text = well_known.render(s, now=datetime(2026, 12, 13, 12, 0, tzinfo=UTC))
    assert "Contact: https://github.com/acme/cssthema/security/advisories/new\n" in text
    assert "Expires: 2027-12-13T12:00:00Z\n" in text
    assert "Preferred-Languages: en, nl\n" in text


def test_own_contacts_policy_and_canonical(settings: Settings) -> None:
    s = settings.model_copy(
        update={
            "security_contact": "mailto:security@example.com, https://example.com/meld",
            "security_policy_url": "https://example.com/beleid",
            "public_base_url": "https://css.example.com/",
        }
    )
    text = well_known.render(s)
    assert text.splitlines()[:2] == [
        "Contact: mailto:security@example.com",
        "Contact: https://example.com/meld",
    ]
    assert "Policy: https://example.com/beleid\n" in text
    assert "Canonical: https://css.example.com/.well-known/security.txt\n" in text


async def test_served_as_plain_text(settings: Settings) -> None:
    app = create_app(settings.model_copy(update={"security_contact": "mailto:sec@example.com"}))
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.get("/.well-known/security.txt")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/plain")
    assert "Contact: mailto:sec@example.com" in r.text
    assert "Expires: " in r.text
