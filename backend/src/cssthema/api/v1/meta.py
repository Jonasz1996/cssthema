from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from cssthema import __version__
from cssthema.config import Settings
from cssthema.services import taal

router = APIRouter(tags=["meta"])


class MetaInfo(BaseModel):
    name: str
    version: str
    environment: str
    public_base_url: str
    css_max_bytes: int
    ai_enabled: bool = False
    default_language: str = Field(
        default="en", description="Standaardtaal van het dashboard voor wie zelf niets koos."
    )


async def _default_language(request: Request, settings: Settings) -> str:
    """De standaardtaal; zonder databank (of bij een fout) die uit de omgeving of Engels."""
    try:
        async with request.app.state.sessionmaker() as session:
            return (await taal.default_language(session, settings))[0]
    except Exception:
        return settings.default_language.strip() or taal.FALLBACK


@router.get("/meta", response_model=MetaInfo, operation_id="meta_get")
async def get_meta(request: Request) -> MetaInfo:
    settings: Settings = request.app.state.settings
    return MetaInfo(
        name="cssthema",
        version=__version__,
        environment=settings.environment,
        public_base_url=settings.public_base_url,
        css_max_bytes=settings.css_max_bytes,
        default_language=await _default_language(request, settings),
        ai_enabled=bool(
            settings.anthropic_api_key and settings.anthropic_api_key.get_secret_value().strip()
        ),
    )
