"""Schema's voor diensten en snapshots uit de capture-zips van vastleggen.py (D1/D2)."""

import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class CaptureSkipped(BaseModel):
    path: str
    reason: str


class CaptureImportResult(BaseModel):
    services_created: list[str] = Field(description="Hostnamen van nieuwe diensten.")
    services_updated: list[str] = Field(description="Hostnamen van bestaande diensten.")
    snapshots: int = Field(description="Aantal pagina's met een snapshot.")
    without_snapshot: list[str] = Field(
        description="Hostnamen zonder snapshot.html (bv. de app antwoordde niet): alleen "
        "status en screenshots."
    )
    kept_previous: list[str] = Field(
        default_factory=list,
        description="Pagina's (hostnaam, of `hostnaam/pagina`) waarvan de vorige snapshot bleef "
        "staan: de nieuwe opname mislukte (fout, geen html, Authentik-login of http-5xx) en "
        "gaf alleen haar status en tijd (zonder tijd in info.json die van de import).",
    )
    skipped: list[CaptureSkipped]


class AgentSource(BaseModel):
    """Waar een snapshot van een agent (ClusterForge) vandaan kwam."""

    system: str = Field(description="Het systeem van de agent, nu altijd `clusterforge`.")
    app: str | None = Field(default=None, description="App van de node (template), bv. `npm`.")
    app_version: str | None = Field(default=None, description="Versie van die app.")
    node: str | None = Field(default=None, description="Node die de pagina ophaalde.")
    cluster: str | None = Field(default=None, description="Cluster van die node.")
    path: str | None = Field(default=None, description="Pad dat de agent opvroeg, bv. `/login`.")
    checked_at: datetime | None = Field(
        default=None, description="Laatste keer dat de agent de pagina aanleverde."
    )
    changed_at: datetime | None = Field(
        default=None, description="Laatste keer dat de HTML of CSS echt anders was."
    )


class SnapshotSummary(BaseModel):
    id: uuid.UUID
    page: str = Field(description="Map in de zip: `start`, of de naam van een handmatige opname.")
    page_kind: str
    title: str | None
    url: str
    status: str | None = Field(description="Uit vastleggen.py: ok, inlogpagina, http-502, …")
    has_document: bool = Field(description="Er is een snapshot.html om tegen te previewen.")
    frameworks: list[str]
    class_count: int
    has_shadow_dom: bool
    theme_links: list[str] = Field(description="Thema-bestanden die de app toen laadde.")
    csp_errors: int
    screenshots: dict[str, str] = Field(
        description="`origineel`, `met_thema`, `mobiel` → URL van de afbeelding."
    )
    captured_at: datetime | None = Field(description="Tijd van de laatste opname.")
    document_captured_at: datetime | None = Field(
        default=None,
        description="Alleen als een mislukte opname de vorige snapshot behield: wanneer het "
        "document en de screenshots vastgelegd zijn.",
    )
    imported_at: datetime
    agent: AgentSource | None = Field(
        default=None, description="Gezet als een agent (ClusterForge) de pagina aanlevert."
    )


class ServiceSummary(BaseModel):
    id: uuid.UUID
    slug: str
    name: str
    hostname: str
    base_url: str
    snapshots: list[SnapshotSummary] = Field(description="Nieuwste eerst.")


class SnapshotDocument(BaseModel):
    id: uuid.UUID
    service_id: uuid.UUID
    hostname: str
    title: str | None
    url: str
    html: str = Field(description="snapshot.html zoals vastgelegd (zonder scripts).")
    stylesheets: list[str] = Field(description="De CSS van de app, in de volgorde van de pagina.")


class PageUploadResult(BaseModel):
    snapshot_id: uuid.UUID = Field(description="De snapshot om in de editor tegen te previewen.")
    service_id: uuid.UUID
    hostname: str
    page: str = Field(description="Naam van de pagina (uit het bestand, of opgegeven).")
    service_created: bool = Field(description="Er is een nieuwe dienst voor de host gemaakt.")
    stylesheets: int = Field(description="Gelinkte stylesheets uit de upload.")
    inlined_files: int = Field(description="Afbeeldingen en fonts die in de pagina zijn gezet.")
    missing_stylesheets: list[str] = Field(
        description="Gelinkte CSS die niet in de upload zat (de preview laadt niets van het "
        "netwerk); upload dan een zip met de map `<naam>_files`."
    )
    detected_url: str | None = Field(description="Adres van de pagina, als het erin staat.")


class AgentSnapshotResult(PageUploadResult):
    unchanged: bool = Field(
        description="HTML en CSS waren dezelfde als de vorige keer: alleen `checked_at` is "
        "bijgewerkt, de snapshot (en de editor-preview) bleef staan."
    )
