"""`/.well-known/security.txt` (RFC 9116, pentest 13/12).

Contact komt uit SECURITY_CONTACT (komma-gescheiden: `mailto:...` of `https://...`); leeg is
het meldformulier van GitHub voor de repository van deze installatie, zoals SECURITY.md het
beschrijft. Expires ligt altijd een jaar vooruit, zodat het bestand nooit verloopt.
"""

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Request, Response

from cssthema.config import Settings
from cssthema.services import over

router = APIRouter(tags=["public"])

DEFAULT_REPO = "jbogaert-labs/cssthema"
TEXT_MEDIA_TYPE = "text/plain; charset=utf-8"


def contacts(settings: Settings) -> list[str]:
    own = [c.strip() for c in settings.security_contact.split(",") if c.strip()]
    if own:
        return own
    repo = settings.update_repo.strip() or over.origin_repo_cached() or DEFAULT_REPO
    return [f"https://github.com/{repo}/security/advisories/new"]


def render(settings: Settings, now: datetime | None = None) -> str:
    now = now or datetime.now(UTC)
    expires = (now + timedelta(days=365)).replace(microsecond=0)
    lines = [f"Contact: {c}" for c in contacts(settings)]
    lines.append(f"Expires: {expires.strftime('%Y-%m-%dT%H:%M:%SZ')}")
    lines.append("Preferred-Languages: en, nl")
    if settings.security_policy_url.strip():
        lines.append(f"Policy: {settings.security_policy_url.strip()}")
    base = settings.public_base_url.strip().rstrip("/")
    if base.startswith("https://"):
        lines.append(f"Canonical: {base}/.well-known/security.txt")
    return "\n".join(lines) + "\n"


@router.get(
    "/.well-known/security.txt",
    response_class=Response,
    responses={200: {"content": {"text/plain": {}}}},
    operation_id="security_txt",
)
async def security_txt(request: Request) -> Response:
    settings: Settings = request.app.state.settings
    return Response(
        render(settings),
        media_type=TEXT_MEDIA_TYPE,
        headers={"Cache-Control": "public, max-age=3600"},
    )
