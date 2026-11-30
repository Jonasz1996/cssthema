"""Rate limit op aanmelden: per IP hoogstens AUTH_RATE_PER_MINUTE pogingen per minuut.

Geldt voor `POST /auth/login`, de terugkeer van Authentik en ongeldige API-keys. Teller in
Redis (vaste vensters van 60 s); ligt Redis plat, dan laat de limiet alles door: de lockout
per account (10 fouten → 15 min) blijft dan nog werken.
"""

import ipaddress
import time

from fastapi import Request

from cssthema.api.errors import ProblemError
from cssthema.logging import get_logger

WINDOW = 60
_now = time.time  # te vervangen in tests
log = get_logger(__name__)


def _ip(request: Request) -> str:
    host = request.client.host if request.client else ""
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        return "onbekend"


async def hit(request: Request, bucket: str) -> None:
    """Tel een poging; 429 als het IP de limiet in dit venster overschrijdt."""
    limit = request.app.state.settings.auth_rate_per_minute
    redis = getattr(request.app.state, "redis", None)
    ip = _ip(request)
    if limit <= 0 or redis is None:
        return
    window = int(_now()) // WINDOW
    key = f"ratelimit:{bucket}:{ip}:{window}"
    try:
        count = await redis.incr(key)
        if count == 1:
            await redis.expire(key, WINDOW + 5)
    except Exception as exc:  # Redis plat: niet blokkeren
        log.warning("auth_rate_limit_unavailable", error=str(exc))
        return
    if count > limit:
        retry = WINDOW - int(_now()) % WINDOW
        raise ProblemError(
            429,
            "rate_limited",
            "Te veel aanmeldpogingen",
            detail=f"Wacht {retry} seconden en probeer opnieuw.",
            headers={"Retry-After": str(retry)},
        )
