"""Schema's voor API-keys en de audit-log (docs/05 § 2, § 4.2 en § 4.12)."""

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

from cssthema.db.models.enums import ApiKeyScope
from cssthema.schemas.common import SafeText


class ApiKeyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    name: str
    prefix: str
    scopes: list[ApiKeyScope]
    expires_at: datetime | None
    last_used_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime


class ApiKeyCreate(BaseModel):
    name: SafeText = Field(min_length=1, max_length=80)
    scopes: list[ApiKeyScope] = Field(min_length=1, max_length=len(ApiKeyScope))
    expires_at: datetime | None = None


class ApiKeyRename(BaseModel):
    name: SafeText = Field(min_length=1, max_length=80)


class ApiKeyCreated(ApiKeyOut):
    secret: str = Field(
        description="Het volledige token `ct_<prefix>_<geheim>`; alleen in dit antwoord."
    )


class AuditEntry(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    at: datetime
    actor_user_id: uuid.UUID | None
    actor_name: str | None = None
    actor_api_key_id: uuid.UUID | None
    action: str
    entity_type: str | None
    entity_id: uuid.UUID | None
    ip: str | None
    request_id: str | None
    changes: dict[str, Any]

    @field_validator("ip", mode="before")
    @classmethod
    def _ip_as_text(cls, value: Any) -> str | None:
        return None if value is None else str(value)


class AuditPage(BaseModel):
    items: list[AuditEntry]
    next_before_id: int | None = Field(
        default=None, description="Geef mee als `before_id` voor de volgende (oudere) pagina."
    )
