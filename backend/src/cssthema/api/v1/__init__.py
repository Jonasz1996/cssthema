"""Versie 1 van de REST API (docs/05); één router per module."""

from fastapi import APIRouter, Depends

from cssthema.api.deps import require_login, require_same_origin
from cssthema.api.v1 import (
    auth,
    dashboard,
    hosts,
    meta,
    ntfy,
    over,
    palettes,
    plugins,
    preview,
    scripts,
    security,
    services,
    sso_settings,
    taal,
    themaset,
    themes,
    users,
)
from cssthema.plugins import require_enabled

# Elke muterende call (POST/PUT/PATCH/DELETE) alleen vanaf het dashboard zelf (CSRF).
router = APIRouter(prefix="/api/v1", dependencies=[Depends(require_same_origin)])
# Aanmelden zelf kan zonder login; al de rest vraagt een login als AUTH_MODE=lokaal.
# /meta (naam, versie) ook: geen geheimen.
router.include_router(auth.router)
router.include_router(meta.router)
# Na de login: een route van een plugin die uit staat, antwoordt 404 (cssthema.plugins).
_protected = APIRouter(dependencies=[Depends(require_login), Depends(require_enabled)])
_protected.include_router(dashboard.router)
_protected.include_router(themes.router)
_protected.include_router(palettes.router)
_protected.include_router(scripts.router)
_protected.include_router(hosts.router)
_protected.include_router(services.router)
_protected.include_router(preview.router)
_protected.include_router(security.router)
_protected.include_router(users.router)
_protected.include_router(sso_settings.router)
_protected.include_router(ntfy.router)
_protected.include_router(plugins.router)
_protected.include_router(over.router)
_protected.include_router(taal.router)
_protected.include_router(themaset.router)
router.include_router(_protected)
