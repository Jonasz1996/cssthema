"""Schema's voor diensten en snapshots uit de capture-zips van vastleggen.py (D1/D2)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from cssthema.schemas.text import Translated, TranslatedList


class CaptureSkipped(BaseModel):
    path: str
    reason: Translated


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


class VersionChange(BaseModel):
    """De app van deze pagina kreeg een nieuwe versie (V1, gemeld door de agent)."""

    from_version: str = Field(description="Versie van de vorige snapshot, bv. `7.4.2`.")
    to_version: str = Field(description="Versie van deze snapshot, bv. `8.0.0`.")
    changed_at: datetime | None = Field(description="Wanneer cssthema de wissel zag.")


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
    app: str | None = Field(default=None, description="Herkende app (sleutel), of null.")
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
    refetchable: bool = Field(
        default=False, description="Via URL geïmporteerd: opnieuw op te halen met één klik."
    )
    agent: AgentSource | None = Field(
        default=None, description="Gezet als een agent (ClusterForge) de pagina aanlevert."
    )
    version_change: VersionChange | None = Field(
        default=None,
        description="De app kreeg bij deze snapshot een nieuwe versie (V1); null als niet.",
    )


class ServiceTheme(BaseModel):
    """Een (niet verwijderd) thema dat aan de dienst gekoppeld is (R16-1)."""

    id: uuid.UUID
    slug: str
    name: str
    by_name: bool = Field(
        description="Niet gekoppeld maar herkend aan de slug (`alg-npm` → `npm.<domein>`, R17-1).",
    )


class ServiceSummary(BaseModel):
    id: uuid.UUID
    slug: str
    name: str
    hostname: str
    base_url: str
    snapshots: list[SnapshotSummary] = Field(description="Nieuwste eerst.")
    themes: list[ServiceTheme] = Field(description="Thema's voor deze dienst, op naam (R16-1).")


class SnapshotDocument(BaseModel):
    id: uuid.UUID
    service_id: uuid.UUID
    hostname: str
    title: str | None
    url: str
    html: str = Field(description="snapshot.html zoals vastgelegd (zonder scripts).")
    stylesheets: list[str] = Field(description="De CSS van de app, in de volgorde van de pagina.")


class UncoveredRule(BaseModel):
    """Nieuwe regel van de app die licht kleurt en die het thema niet kent (V2)."""

    selector: str
    property: str
    value: str
    kind: Literal["lichte_achtergrond", "donkere_tekst"]


class SnapshotChanges(BaseModel):
    """Wat veranderde aan de CSS tussen de vorige versie van een pagina en deze."""

    snapshot_id: uuid.UUID
    previous_id: uuid.UUID
    previous_version: str | None = Field(description="App-versie van de vorige (ClusterForge).")
    version: str | None = Field(description="App-versie van deze snapshot (ClusterForge).")
    unified: str = Field(description="Unified diff van de stylesheets, één regel per CSS-regel.")
    added: int
    removed: int
    truncated: bool = Field(description="Het verschil was te groot en is afgekapt.")
    classes_added: list[str] = Field(
        default_factory=list,
        description="Klassen die in de HTML bijkwamen (hoogstens 200, alfabetisch).",
    )
    classes_removed: list[str] = Field(
        default_factory=list,
        description="Klassen die uit de HTML verdwenen (hoogstens 200, alfabetisch).",
    )
    themes: list[str] = Field(
        default_factory=list,
        description="Slugs van de thema's van deze dienst waartegen geanalyseerd is (V2).",
    )
    theme_missing: list[str] = Field(
        default_factory=list,
        description="Klassen/id's uit die thema's die in deze versie van de app weg zijn (V2).",
    )
    uncovered: list[UncoveredRule] = Field(
        default_factory=list,
        description="Nieuwe lichte regels van de app die de thema's niet dekken (V2, max. 100).",
    )


class VersionProposalTheme(BaseModel):
    id: uuid.UUID
    slug: str
    rules: int = Field(description="Aantal regels in het automatische blok.")
    changed: bool = Field(description="De draft veranderde (anders stond hetzelfde er al).")


class VersionProposal(BaseModel):
    """Automatisch voorstel na een app-update (V3): een blok in de draft van elk thema."""

    snapshot_id: uuid.UUID
    version: str | None
    themes: list[VersionProposalTheme]


class AgentCleanupRequest(BaseModel):
    days: int = Field(
        default=30, ge=7, le=3650, description="Niet meer gezien door ClusterForge sinds."
    )


class AgentCleanupResult(BaseModel):
    """Wat het opruimen van oude agent-snapshots weghaalde."""

    snapshots: int = Field(description="Verwijderde snapshots (met hun vorige versies).")
    services: int = Field(description="Diensten die daarna leeg waren en ook weg zijn.")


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
    host_check_started: bool = Field(
        default=False,
        description="De pagina veranderde (bv. na een app-update): de thema-controle van alle "
        "hosts is meteen gestart, in plaats van pas bij de volgende ronde. False als er niets "
        "veranderde of er al een controle liep.",
    )
    version_changed: bool = Field(
        default=False,
        description="V1: de agent meldde een andere app-versie dan de vorige keer.",
    )
    version_proposal: VersionProposal | None = Field(
        default=None,
        description="V4: bij een versiewissel schreef cssthema meteen het automatische blok in de "
        "draft van de thema's van deze dienst (niets gepubliceerd). Leeg als er geen vorige "
        "versie was om mee te vergelijken.",
    )


class UrlImportRequest(BaseModel):
    url: str = Field(
        min_length=1,
        max_length=2048,
        description="Adres van de pagina, bv. https://proxmox.example.com/ of het LAN-adres "
        "van de app (http://192.0.2.20:8006/).",
    )
    hostname: str | None = Field(
        default=None,
        max_length=300,
        description="Host van de app waar de snapshot bij hoort; anders de host uit de URL. "
        "Handig als je de app via haar LAN-adres ophaalt (langs Authentik heen).",
    )
    page: str | None = Field(default=None, max_length=100, description="Naam van de pagina.")
    verify_tls: bool = Field(
        default=True, description="Certificaat controleren (uit voor een zelfondertekend cert)."
    )


class UrlImportResult(PageUploadResult):
    final_url: str = Field(description="Waar de server na redirects uitkwam.")
    redirected: bool = Field(description="De pagina stuurde door naar een andere host.")
    login_page: bool = Field(
        description="Doorgestuurd naar wat op een loginpagina lijkt (bv. Authentik): de "
        "snapshot toont dan die login, niet de app."
    )
    failed_stylesheets: list[str] = Field(description="Stylesheets die niet op te halen waren.")


class AnalysisItem(BaseModel):
    name: str
    count: int


class AnalysisComponent(BaseModel):
    name: str = Field(description="Soort: navigatie, zijbalk, knop, kaart, login, …")
    selector: str = Field(description="Voorbeeld-selector uit de pagina.")
    count: int


class AppDetection(BaseModel):
    key: str = Field(description="proxmox, pbs, opnsense, authentik, nextcloud, …")
    name: str
    score: int = Field(description="Hoe zeker: punten van de herkenning (minstens 3).")
    pitfalls: TranslatedList = Field(description="Bekende valkuilen bij een thema voor deze app.")
    root_selectors: list[str] = Field(description="Goede startpunten voor selectors.")


class SnapshotAnalysis(BaseModel):
    id: uuid.UUID
    hostname: str
    app: AppDetection | None = Field(description="Herkende app (fase 2.8), of null.")
    frameworks: list[str]
    class_count: int
    id_count: int
    variable_count: int
    classes: list[AnalysisItem] = Field(description="Meest gebruikte classes (top 60).")
    ids: list[AnalysisItem] = Field(description="Id's (top 30).")
    variables: list[AnalysisItem] = Field(
        description="CSS-variabelen van de app (top 60; `count` is altijd 1)."
    )
    components: list[AnalysisComponent]
    structure: list[str] = Field(
        description="Bovenste lagen van de body als `tag#id.class`, ingesprongen per niveau."
    )
