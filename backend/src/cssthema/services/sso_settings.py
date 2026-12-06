"""Authentik (OIDC) instellen vanuit het dashboard, zonder env-variabelen.

Bron van de instellingen, in deze volgorde:

1. **Omgeving**: staan OIDC_ISSUER, OIDC_CLIENT_ID en OIDC_CLIENT_SECRET in de env (of
   AUTH_MODE=oidc), dan gelden die en is het scherm alleen-lezen. Zo blijft een ClusterForge-
   of installer-configuratie de baas.
2. **Database**: anders wat een admin in Beheer > Authentik bewaarde (tabel `settings`, sleutel
   `sso.oidc`). Het client secret staat daar alleen versleuteld (AES-GCM, sleutel afgeleid van
   ENCRYPTION_KEY of anders SECRET_KEY) en gaat nooit terug naar de browser.

Authentik is altijd een toevoeging: met AUTH_MODE=geen doet dit niets, en de lokale accounts
(wachtwoord + MFA) blijven werken, ook als Authentik onbereikbaar of verkeerd ingesteld is.
"""

import os
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Literal
from urllib.parse import urlsplit

import structlog
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from cssthema.config import Settings
from cssthema.db.models import AuditLog, Setting

log = structlog.get_logger(__name__)

KEY = "sso.oidc"
# Hoe lang een node de instellingen bewaart voor hij ze opnieuw leest (andere nodes van het
# cluster zien een wijziging dus binnen deze tijd; de eigen node meteen).
CACHE_SECONDS = 5.0
_AAD = b"cssthema:sso.oidc:client_secret"
_VERSION = b"\x01"

Source = Literal["omgeving", "dashboard", "uit"]


class SecretUnreadableError(Exception):
    """Het opgeslagen secret is niet te ontsleutelen (andere SECRET_KEY/ENCRYPTION_KEY)."""


def _cipher(settings: Settings) -> AESGCM:
    material = (
        settings.encryption_key.get_secret_value()
        if settings.encryption_key and settings.encryption_key.get_secret_value()
        else settings.secret_key.get_secret_value()
    )
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=b"cssthema-settings", info=_AAD).derive(
        material.encode()
    )
    return AESGCM(key)


def encrypt(settings: Settings, plain: str) -> bytes:
    nonce = os.urandom(12)
    return _VERSION + nonce + _cipher(settings).encrypt(nonce, plain.encode(), _AAD)


def decrypt(settings: Settings, blob: bytes) -> str:
    if len(blob) < 1 + 12 + 16 or blob[:1] != _VERSION:
        raise SecretUnreadableError("onbekend formaat")
    try:
        return _cipher(settings).decrypt(blob[1:13], blob[13:], _AAD).decode()
    except (InvalidTag, UnicodeDecodeError) as exc:
        raise SecretUnreadableError("sleutel klopt niet") from exc


@dataclass
class Stored:
    """Wat het dashboard bewaart (zonder het secret zelf)."""

    enabled: bool = False
    issuer: str = ""
    client_id: str = ""
    redirect_uri: str = ""
    admin_groups: list[str] = field(default_factory=lambda: ["cssthema-admins"])
    editor_groups: list[str] = field(default_factory=lambda: ["cssthema-editors"])
    viewer_groups: list[str] = field(default_factory=lambda: ["cssthema-viewers"])
    logout_at_provider: bool = True
    auto_create: bool = False

    @classmethod
    def from_value(cls, value: dict[str, Any] | None) -> "Stored":
        value = value or {}
        base = cls()

        def groups(name: str, default: list[str]) -> list[str]:
            raw = value.get(name)
            if not isinstance(raw, list):
                return default
            return [str(item).strip() for item in raw if str(item).strip()]

        return cls(
            enabled=bool(value.get("enabled", base.enabled)),
            issuer=str(value.get("issuer") or ""),
            client_id=str(value.get("client_id") or ""),
            redirect_uri=str(value.get("redirect_uri") or ""),
            admin_groups=groups("admin_groups", base.admin_groups),
            editor_groups=groups("editor_groups", base.editor_groups),
            viewer_groups=groups("viewer_groups", base.viewer_groups),
            logout_at_provider=bool(value.get("logout_at_provider", base.logout_at_provider)),
            auto_create=bool(value.get("auto_create", base.auto_create)),
        )

    def as_value(self) -> dict[str, Any]:
        return {
            "enabled": self.enabled,
            "issuer": self.issuer,
            "client_id": self.client_id,
            "redirect_uri": self.redirect_uri,
            "admin_groups": self.admin_groups,
            "editor_groups": self.editor_groups,
            "viewer_groups": self.viewer_groups,
            "logout_at_provider": self.logout_at_provider,
            "auto_create": self.auto_create,
        }


@dataclass
class Loaded:
    stored: Stored
    secret_set: bool
    secret_ok: bool
    secret: str | None
    updated_at: Any = None


def from_env(settings: Settings) -> bool:
    """Komt Authentik uit de omgeving? Dan wint die en is het scherm alleen-lezen."""
    return settings.auth_mode == "oidc" or bool(
        settings.oidc_issuer
        or settings.oidc_client_id
        or settings.oidc_client_secret.get_secret_value()
    )


async def load(session: AsyncSession, settings: Settings) -> Loaded:
    row = await session.get(Setting, KEY, populate_existing=True)
    if row is None:
        return Loaded(Stored(), secret_set=False, secret_ok=False, secret=None)
    secret: str | None = None
    ok = False
    if row.encrypted_value:
        try:
            secret = decrypt(settings, row.encrypted_value)
            ok = True
        except SecretUnreadableError as exc:
            log.warning("sso_secret_unreadable", reason=str(exc))
    return Loaded(
        Stored.from_value(row.value),
        secret_set=bool(row.encrypted_value),
        secret_ok=ok,
        secret=secret,
        updated_at=row.updated_at,
    )


def complete(stored: Stored, secret: str | None) -> bool:
    return bool(stored.issuer and stored.client_id and secret)


def apply(settings: Settings, loaded: Loaded) -> Settings:
    """`settings` met de dashboardinstellingen erin, als die aan staan en volledig zijn."""
    stored = loaded.stored
    if (
        from_env(settings)
        or settings.auth_mode != "lokaal"
        or not stored.enabled
        or not complete(stored, loaded.secret)
    ):
        return settings
    return settings.model_copy(
        update={
            "oidc_issuer": stored.issuer,
            "oidc_client_id": stored.client_id,
            "oidc_client_secret": SecretStr(loaded.secret or ""),
            "oidc_redirect_uri": stored.redirect_uri,
            "oidc_admin_groups": list(stored.admin_groups),
            "oidc_editor_groups": list(stored.editor_groups),
            "oidc_viewer_groups": list(stored.viewer_groups),
            "oidc_logout_at_provider": stored.logout_at_provider,
            "oidc_auto_create": stored.auto_create,
        }
    )


_cache: dict[int, tuple[float, Settings]] = {}


def forget() -> None:
    _cache.clear()


async def effective(session: AsyncSession, settings: Settings) -> Settings:
    """De instellingen voor deze request: env, aangevuld met wat het dashboard bewaarde.

    Een fout bij het lezen (database even weg) valt terug op de env: aanmelden met een lokaal
    account mag daar nooit op stuklopen.
    """
    if from_env(settings) or settings.auth_mode != "lokaal":
        return settings
    cached = _cache.get(id(settings))
    if cached and cached[0] > time.monotonic():
        return cached[1]
    try:
        result = apply(settings, await load(session, settings))
    except Exception as exc:
        log.warning("sso_settings_load_failed", error=str(exc))
        return settings
    _cache[id(settings)] = (time.monotonic() + CACHE_SECONDS, result)
    return result


def source(settings: Settings, effective_settings: Settings) -> Source:
    if from_env(settings):
        return "omgeving"
    return "dashboard" if effective_settings.sso_enabled else "uit"


class InvalidSsoSettingsError(ValueError):
    pass


def _clean_groups(groups: list[str]) -> list[str]:
    seen: list[str] = []
    for group in groups:
        name = group.strip()
        if name and name not in seen:
            seen.append(name[:120])
    return seen[:20]


def validate_url(value: str, name: str) -> str:
    value = value.strip()
    if not value:
        return ""
    parts = urlsplit(value)
    if parts.scheme not in {"http", "https"} or not parts.netloc:
        raise InvalidSsoSettingsError(f"{name} moet een volledige URL zijn (https://...)")
    if any(ch.isspace() for ch in value) or len(value) > 500:
        raise InvalidSsoSettingsError(f"{name} is geen geldige URL")
    return value


async def save(
    session: AsyncSession,
    settings: Settings,
    new: Stored,
    *,
    client_secret: str | None,
    actor: uuid.UUID,
    ip: str | None,
) -> Loaded:
    """Bewaren. `client_secret` None of leeg: het bestaande secret blijft staan."""
    new.issuer = validate_url(new.issuer, "Issuer")
    new.redirect_uri = validate_url(new.redirect_uri, "Redirect-URI")
    new.client_id = new.client_id.strip()[:200]
    new.admin_groups = _clean_groups(new.admin_groups)
    new.editor_groups = _clean_groups(new.editor_groups)
    new.viewer_groups = _clean_groups(new.viewer_groups)
    row = await session.get(Setting, KEY)
    before = Stored.from_value(row.value) if row else Stored()
    if not new.enabled:
        # Uitzetten wist niets: lege velden houden wat er al stond, zodat weer aanzetten
        # meteen kan (bug 6/12: uit- en aanvinken bewaarde issuer en client-ID leeg).
        new.issuer = new.issuer or before.issuer
        new.client_id = new.client_id or before.client_id
        new.redirect_uri = new.redirect_uri or before.redirect_uri
    secret_changed = bool(client_secret and client_secret.strip())
    blob = (
        encrypt(settings, client_secret.strip())
        if client_secret and secret_changed
        else (row.encrypted_value if row else None)
    )
    if new.enabled:
        if not new.issuer:
            raise InvalidSsoSettingsError(
                "Vul eerst de issuer in; zonder issuer kan Authentik niet aan."
            )
        missing = [
            label
            for label, value in (
                ("issuer", new.issuer),
                ("client-ID", new.client_id),
                ("client secret", blob),
            )
            if not value
        ]
        if missing:
            raise InvalidSsoSettingsError(
                f"Om Authentik aan te zetten ontbreekt: {', '.join(missing)}"
            )
        if not secret_changed and blob is not None:
            try:
                decrypt(settings, blob)
            except SecretUnreadableError as exc:
                raise InvalidSsoSettingsError(
                    "Het bewaarde client secret is niet meer leesbaar (andere SECRET_KEY); "
                    "plak het opnieuw."
                ) from exc
    if row is None:
        row = Setting(key=KEY, value=new.as_value(), encrypted_value=blob, updated_by=actor)
        session.add(row)
    else:
        row.value = new.as_value()
        row.encrypted_value = blob
        row.updated_by = actor
    changes: dict[str, Any] = {
        name: [before.as_value()[name], value]
        for name, value in new.as_value().items()
        if before.as_value()[name] != value
    }
    if secret_changed:
        changes["client_secret"] = "gewijzigd"  # noqa: S105 - alleen een markering
    session.add(
        AuditLog(
            actor_user_id=actor,
            action="settings.sso_updated",
            entity_type="setting",
            ip=ip,
            changes=changes,
        )
    )
    await session.commit()
    forget()
    return await load(session, settings)
