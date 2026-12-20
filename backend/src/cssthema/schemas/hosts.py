"""Schema's voor host-koppelingen: welke thema's en scripts een proxy host krijgt."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_serializer, field_validator, model_validator

from cssthema import locales
from cssthema.domain import hosts as domain
from cssthema.domain.host_lint import LintCode
from cssthema.schemas.text import Translated


class HostBindingInput(BaseModel):
    hostname: str = Field(
        max_length=300,
        examples=["proxmox100.example.com"],
        description="Hostnaam van de proxy host, of `*` voor elke host zonder eigen koppeling.",
    )
    styles: list[str] = Field(
        default_factory=list,
        max_length=domain.MAX_STYLES,
        examples=[["algemeen", "alg-proxmox"]],
        description=(
            "Thema-slugs of namen van bestanden in css-files (zonder `.css`), in laadvolgorde. "
            "Een bestand in css-files gaat voor op een thema met dezelfde naam, zoals in nginx."
        ),
    )
    scripts: list[str] = Field(
        default_factory=list,
        max_length=domain.MAX_SCRIPTS,
        examples=[["algemeen"]],
        description="Thema-scripts (zonder `.js`), bv. leeg voor een wachtwoordkluis.",
    )
    enabled: bool = Field(default=True, description="Uit: de host krijgt niets, ook niet `*`.")
    note: str | None = Field(default=None, max_length=500)

    @field_validator("hostname")
    @classmethod
    def _hostname(cls, value: str) -> str:
        return domain.normalize_hostname(value)

    @field_validator("styles")
    @classmethod
    def _styles(cls, value: list[str]) -> list[str]:
        return domain.normalize_names(value, kind="styles")

    @field_validator("scripts")
    @classmethod
    def _scripts(cls, value: list[str]) -> list[str]:
        return domain.normalize_names(value, kind="scripts")


class HostBinding(HostBindingInput):
    id: uuid.UUID
    css_url: str = Field(
        examples=["https://css.example.com/host/proxmox100.example.com.css"],
        description="Publieke URL van de samengevoegde CSS van deze host.",
    )
    js_url: str
    created_at: datetime
    updated_at: datetime


class HostImportRequest(BaseModel):
    text: str = Field(
        max_length=domain.MAX_IMPORT_CHARS,
        description=(
            "NPM-config met `# <hostnaam>` boven elke `sub_filter`-regel, bv. de inhoud van "
            "npm-sub_filter-per-dienst.conf."
        ),
    )
    replace: bool = Field(
        default=True,
        description="Bestaande koppelingen overschrijven (thema's en scripts); anders overslaan.",
    )


class HostImportSkipped(BaseModel):
    line: int
    reason: Translated


class HostImportResult(BaseModel):
    created: list[str]
    updated: list[str]
    unchanged: list[str]
    skipped: list[HostImportSkipped]


class HostOptions(BaseModel):
    styles: list[str] = Field(
        description="Gepubliceerde thema's en CSS-bestanden in css-files (zonder `.css`)."
    )
    scripts: list[str] = Field(description="Scripts in css-files (zonder `.js`).")
    snippet: str = Field(
        description=(
            "Het blok voor Advanced (server-niveau) van elke proxy host in NPM, tussen "
            "`# cssthema…` en `# /cssthema`."
        )
    )
    snippet_own_domain: str = Field(
        description=(
            "Variant via `/alg-thema/` op het eigen domein, alleen CSS, voor apps waarvan de "
            "CSP het CSS-domein weigert (met de `location ^~ /alg-thema/` erin)."
        )
    )
    snippet_own_domain_script: str = Field(
        default_factory=str,
        description=(
            "Dezelfde variant met het script erbij, voor apps die alleen scripts van een ander "
            "domein weigeren. Nooit voor een wachtwoordkluis: het script draait daar "
            "same-origin."
        ),
    )
    excluded_hosts: list[str] = Field(
        default_factory=list,
        description=(
            "Hosts die nooit iets krijgen (DASHBOARD_HOST, de host van PUBLIC_BASE_URL en "
            "EXCLUDED_HOSTS): de regel hoort daar niet."
        ),
    )


HealthLevel = Literal["ok", "warn", "error", "unknown"]


class HostDrift(BaseModel):
    """Breekt een app-update het thema? Vergelijking met de basis (de eerste goede controle,
    of de pagina die je laatst aanvaardde)."""

    status: Literal["new", "same", "updated", "broken"] = Field(
        description="`new`: eerste controle, nu de basis; `same`: app niet veranderd; "
        "`updated`: app veranderd, het thema vindt alles nog terug (één keer gemeld); "
        "`broken`: klassen/id's van het thema staan niet meer in de pagina (blijft tot je "
        "aanvaardt)."
    )
    missing: list[str] = Field(
        default_factory=list,
        description="Klassen/id's uit het thema die in de basis wel en nu niet in de pagina staan.",
    )
    checked_tokens: int = Field(
        default=0, description="Hoeveel klassen/id's van het thema in de basispagina stonden."
    )
    fingerprint: str = Field(description="Hash van de scripts/stylesheets van de app.")
    baseline_fingerprint: str
    generator: str | None = None
    baseline_generator: str | None = None
    version: str | None = Field(
        default=None,
        description="Herkende app-versie (generator-meta of versienummer in de asset-URL's).",
    )
    baseline_version: str | None = Field(default=None, description="App-versie van de basispagina.")


class HostCheck(BaseModel):
    level: HealthLevel
    code: str = Field(
        description="rule_active, per_app_rule, old_rule, no_rule, csp_blocked, login, not_html, "
        "http_error, unreachable"
    )
    detail: str

    @field_serializer("detail")
    def _detail_in_language(self, value: str) -> str:
        return locales.translate_current(value)

    http_status: int | None
    checked_at: datetime
    content_encoding: str | None = Field(
        default=None,
        description="Alleen bij `no_rule` doordat de app haar HTML comprimeert (zonder compressie "
        "staat het thema er wel): de Content-Encoding van dat antwoord (bv. `gzip`); anders null.",
    )
    drift: HostDrift | None = Field(
        default=None, description="Alleen als de pagina zelf gelezen kon worden (geen login)."
    )
    per_app: str | None = Field(
        default=None,
        description="Alleen bij `per_app_rule`: de vingerafdruk van het vaste blok in de pagina.",
    )


class HostLint(BaseModel):
    """Z5: iets in de bundel van de host dat er niet thuishoort."""

    code: LintCode
    style: str = Field(description="Naam in de stapel.")
    detail: Translated


class HostHealth(BaseModel):
    hostname: str
    bound: bool = Field(description="Heeft een eigen koppeling (anders volgt de host `*`).")
    enabled: bool
    level: HealthLevel = Field(description="Samenvatting van ontbrekende onderdelen en controle.")
    last_seen: datetime | None = Field(
        description="Wanneer een browser `/host/<host>.css` laatst ophaalde (± 1 minuut)."
    )
    missing_styles: list[str]
    missing_scripts: list[str]
    check: HostCheck | None
    stale: bool = Field(
        default_factory=bool,
        description="Eigen, ingeschakelde koppeling, maar nooit of al 14 dagen niet geladen "
        "(niveau minstens `warn`).",
    )
    service: bool = Field(
        default_factory=bool,
        description="Hostnaam van een geïmporteerde dienst: zonder eigen koppeling volgt hij `*` "
        "en wordt hij ook gecontroleerd.",
    )
    excluded: bool = Field(
        default_factory=bool,
        description="Krijgt nooit iets (DASHBOARD_HOST, het CSS-domein of EXCLUDED_HOSTS).",
    )
    lint: list[HostLint] = Field(
        default_factory=list,
        description="Z5: scanlijnen, overlays over de hele pagina of twee basisthema's in de "
        "stapel (niveau minstens `warn`).",
    )


class HostHealthOverview(BaseModel):
    hosts: list[HostHealth] = Field(description="`*` eerst, dan eigen koppelingen, dan de rest.")
    check_running: bool
    check_started_at: datetime | None
    check_finished_at: datetime | None


class HostDriftEntry(HostDrift):
    hostname: str
    checked_at: datetime


class HostDriftEvent(BaseModel):
    hostname: str
    status: Literal["broken", "updated", "accepted"] = Field(
        description="`broken`/`updated`: nieuwe melding van de controle; `accepted`: nieuwe basis."
    )
    missing: list[str] = Field(default_factory=list)
    generator: str | None = None
    version: str | None = None
    baseline_version: str | None = None
    at: datetime


class HostDriftOverview(BaseModel):
    """Voor Zabbix, Uptime Kuma of een script: welke hosts een app-update meldt."""

    broken: list[HostDriftEntry]
    updated: list[HostDriftEntry]
    checked: int = Field(description="Hosts waarvan de pagina gelezen kon worden.")
    check_finished_at: datetime | None
    history: list[HostDriftEvent] = Field(
        default_factory=list, description="De laatste 50 meldingen, nieuwste eerst."
    )


class HostDriftAccept(BaseModel):
    hostnames: list[str] | None = Field(
        default=None,
        max_length=5000,
        description="null: alle hosts met een gebroken thema.",
    )


class HostDriftAccepted(BaseModel):
    accepted: list[str]


class HostCheckRequest(BaseModel):
    hostnames: list[str] | None = Field(
        default=None,
        max_length=100,
        description="Alleen deze hosts opnieuw controleren (R3-2); null of geen body = alle.",
    )


class HostCheckStarted(BaseModel):
    started: bool = Field(description="False als er al een controle loopt.")


HostBulkAction = Literal["add", "remove", "replace", "enable", "disable"]


class HostBulkRequest(BaseModel):
    """Eén wijziging voor veel hosts tegelijk, bv. een kleurvariant overal toevoegen."""

    hostnames: list[str] | None = Field(
        default=None,
        max_length=5000,
        examples=[["proxmox100.example.com", "*"]],
        description="De koppelingen om aan te passen; null: alle (ook `*`).",
    )
    action: HostBulkAction = Field(
        description="`add` (achteraan), `remove`, `replace` (`name` door `replacement`), "
        "`enable` of `disable`."
    )
    kind: Literal["styles", "scripts"] = Field(
        default="styles", description="Voor add/remove/replace: thema's of scripts."
    )
    name: str | None = Field(default=None, max_length=200, examples=["alg-var-nord"])
    replacement: str | None = Field(default=None, max_length=200, examples=["alg-var-dracula"])

    @field_validator("hostnames")
    @classmethod
    def _hostnames(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return list(dict.fromkeys(domain.normalize_hostname(name) for name in value))

    @model_validator(mode="after")
    def _names(self) -> "HostBulkRequest":
        normalize = (
            domain.normalize_style_name if self.kind == "styles" else domain.normalize_script_name
        )
        if self.action in ("enable", "disable"):
            self.name = self.replacement = None
            return self
        if not self.name or not self.name.strip():
            raise ValueError("Geef de naam van een thema of script.")
        self.name = normalize(self.name)
        if self.action == "replace":
            if not self.replacement or not self.replacement.strip():
                raise ValueError("Geef ook de nieuwe naam.")
            self.replacement = normalize(self.replacement)
        else:
            self.replacement = None
        return self


class HostBulkSkipped(BaseModel):
    hostname: str
    reason: Translated


class HostBulkResult(BaseModel):
    changed: list[str] = Field(description="Aangepast; hun bundels zijn ververst.")
    unchanged: list[str] = Field(description="Al zoals gevraagd (of de naam stond er niet in).")
    skipped: list[HostBulkSkipped] = Field(
        description="Niet aangepast: geen koppeling, uitgesloten host of te veel namen."
    )


NpmVariant = Literal["main", "own_domain", "own_domain_script"]


class HostNpmConfig(BaseModel):
    """Het vaste Advanced-blok voor één proxy host (knop "NPM-config kopiëren")."""

    hostname: str
    matched: str | None = Field(
        description="De koppeling die geldt: de host zelf, `*`, of null (geen koppeling)."
    )
    enabled: bool
    excluded: bool = Field(description="DASHBOARD_HOST, CSS-domein of EXCLUDED_HOSTS.")
    variant: NpmVariant
    styles: list[str]
    scripts: list[str] = Field(
        description="Wat de koppeling heeft; zie `block` voor wat erin staat."
    )
    fingerprint: str = Field(description="Staat in het blok; de hostcontrole vergelijkt hem.")
    block: str = Field(
        description="Het blok voor Advanced (server-niveau), tussen `# cssthema…` en "
        "`# /cssthema`. Leeg als de host niets krijgt (zie `reason`)."
    )
    reason: Translated = ""
    missing: list[str] = Field(
        default_factory=list,
        description="Thema's en scripts (`naam.js`) die niet op de server staan (link geeft 404).",
    )


class HostResolved(BaseModel):
    hostname: str
    enabled: bool
    styles: list[str]
    scripts: list[str]
    fingerprint: str
    missing: list[str] = Field(
        default_factory=list,
        description="Thema's en scripts (`naam.js`) die niet op de server staan (link geeft 404).",
    )


class HostNpmOverview(BaseModel):
    """Alle koppelingen zoals `regel.py --per-app` ze nodig heeft."""

    public_base_url: str
    default: HostResolved | None = Field(description="De koppeling `*`, of null.")
    hosts: list[HostResolved] = Field(description="Elke eigen koppeling (zonder `*`).")
    excluded_hosts: list[str]


class HuisstijlRequest(BaseModel):
    """Huisstijl op alle hosts: eerst zonder `apply` (droge run), dan met de getoonde hosts."""

    apply: bool = Field(
        default=False,
        description="False: alleen tonen wat er zou veranderen (droge run). True: toepassen.",
    )
    remove: bool = Field(
        default=False,
        description="True: de huisstijl weer weghalen (`huisstijl` en `hs-*` uit elke koppeling).",
    )
    hostnames: list[str] | None = Field(
        default=None,
        max_length=5000,
        description="Bij `apply`: alleen deze hosts (zoals de droge run ze toonde); null: alle.",
    )
    extra_hostnames: list[str] | None = Field(
        default=None,
        max_length=5000,
        description="Extra hosts om mee te nemen, bv. de proxy hosts uit NPM (Hosts > Uit NPM).",
    )
    light: Literal["auto", "licht", "uit"] | None = Field(
        default=None,
        description=(
            "Licht/donker: `auto` volgt de systeeminstelling van het toestel (alg-var-auto), "
            "`licht` is altijd licht (alg-var-licht), `uit` haalt de lichte variant weg; "
            "null laat hem zoals hij is."
        ),
    )

    @field_validator("extra_hostnames")
    @classmethod
    def _extra(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        names: list[str] = []
        for name in value:
            try:
                names.append(domain.normalize_hostname(name))
            except ValueError:
                continue
        return list(dict.fromkeys(names))

    @field_validator("hostnames")
    @classmethod
    def _hostnames(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return list(dict.fromkeys(domain.normalize_hostname(name) for name in value))


class HuisstijlStack(BaseModel):
    styles: list[str]
    scripts: list[str]


HuisstijlAction = Literal["create", "update", "unchanged", "skip"]


class HuisstijlHost(BaseModel):
    hostname: str
    action: HuisstijlAction = Field(
        description="`create` (nieuwe koppeling), `update`, `unchanged` of `skip` (met reden)."
    )
    app: Translated | None = Field(description="Herkende app (bv. Proxmox VE), anders null.")
    before: HuisstijlStack | None = Field(description="Nu; null zonder eigen koppeling.")
    after: HuisstijlStack | None = Field(description="Met de huisstijl; null bij `skip`.")
    reason: Translated | None = None


class RepoThemeUpdate(BaseModel):
    """Z4: een thema uit de repo (`themes/`) dat anders is dan zijn live versie."""

    slug: str
    theme_id: uuid.UUID
    live_version: int = Field(description="Nummer van de live versie op de server.")
    source: str = Field(description="Bestand in de repo, bv. `apps/alg-zabbix.css`.")
    draft_dirty: bool = Field(
        description="De draft wijkt af van live: bijwerken zet de repo-versie ook in de draft."
    )


class RepoThemeUpdateRequest(BaseModel):
    slugs: list[str] = Field(min_length=1, max_length=200)


class HuisstijlPlan(BaseModel):
    applied: bool = Field(description="True als de wijzigingen zijn doorgevoerd.")
    hosts: list[HuisstijlHost] = Field(description="`*` eerst, dan op naam.")
    publish: list[str] = Field(
        description="Thema's en scripts die nog niet op de server staan en uit de repo "
        "(themes/) gepubliceerd worden bij toepassen (bij `applied`: die zijn gepubliceerd)."
    )
    missing: list[str] = Field(
        description="Namen die niet op de server en niet in de repo staan: die hosts tonen een "
        "melding in hun bundel tot je ze uploadt."
    )


class NpmFetchRequest(BaseModel):
    """Inloggen bij NPM en de proxy hosts lezen. Niets hiervan wordt bewaard."""

    base_url: str = Field(
        max_length=300,
        examples=["http://192.0.2.10:81"],
        description="Adres van de beheerpagina van NPM.",
    )
    identity: str = Field(default="", max_length=300, description="E-mailadres in NPM.")
    secret: str = Field(default="", max_length=500, description="Wachtwoord (niet bewaard).")
    challenge_token: str | None = Field(
        default=None, max_length=4000, description="Uit het eerste antwoord als NPM 2FA vraagt."
    )
    code: str | None = Field(
        default=None, max_length=40, description="Code uit de authenticator-app (bij 2FA)."
    )


class NpmProxyHost(BaseModel):
    id: int
    hostnames: list[str]
    enabled: bool
    forward: str = Field(examples=["http://192.0.2.20:8006"])
    rule: Literal["active", "old", "none"] = Field(
        description="`active`: de regel van cssthema staat erin; `old`: een eigen sub_filter "
        "naar .css/.js (oude manier); `none`: geen regel."
    )
    excluded: bool = Field(description="Krijgt nooit iets (EXCLUDED_HOSTS, dashboard, CSS-domein).")


class NpmFetchResult(BaseModel):
    requires_2fa: bool = Field(description="True: stuur hetzelfde verzoek met `code` en dit token.")
    challenge_token: str | None
    hosts: list[NpmProxyHost]


class EmailPreview(BaseModel):
    """Een e-mailtemplate van het themapakket, ingevuld met voorbeeldgegevens (R2-4)."""

    name: str = Field(description="Bestandsnaam, bv. cssthema-wachtwoord-vergeten.html")
    html: str = Field(description="De mail als HTML, met voorbeeldgegevens in plaats van {{ }}.")
