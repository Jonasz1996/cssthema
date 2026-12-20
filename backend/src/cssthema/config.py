"""Applicatie-instellingen uit omgevingsvariabelen (12-factor)."""

import re
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import Field, PostgresDsn, RedisDsn, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict
from sqlalchemy.engine import URL

from cssthema.domain.hosts import DEFAULT_HOST, normalize_hostname

LogLevel = Literal["CRITICAL", "ERROR", "WARNING", "INFO", "DEBUG"]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: Literal["development", "test", "production"] = "production"
    public_base_url: str = "http://localhost:8080"
    log_level: LogLevel = "INFO"
    log_json: bool = True

    # Ofwel een volledige DATABASE_URL, ofwel de losse POSTGRES_*-delen (zoals docker
    # compose ze doorgeeft). Uit de delen bouwen we de URL zelf, met het wachtwoord
    # URL-gecodeerd, zodat tekens als / # ? % in POSTGRES_PASSWORD geen probleem zijn.
    database_url: PostgresDsn | None = None
    postgres_host: str = "localhost"
    postgres_port: int = 5432
    postgres_user: str = "cssthema"
    postgres_password: SecretStr = SecretStr("cssthema")
    postgres_db: str = "cssthema"
    database_pool_size: int = 10
    redis_url: RedisDsn = Field(default=RedisDsn("redis://localhost:6379/0"))

    secret_key: SecretStr = SecretStr("change-me")
    encryption_key: SecretStr | None = None

    # AI-voorstellen (stappenplan D6): zonder sleutel staat de knop in de editor uit.
    anthropic_api_key: SecretStr | None = None
    ai_model: str = "claude-opus-5-5"

    # Aanmelden op het dashboard. `geen` (standaard): geen login, elke request is de beheerder
    # (dashboard alleen op het LAN of achter Authentik). `lokaal`: eigen accounts met wachtwoord
    # en verplichte MFA (TOTP), beheerd met `cssthema-account` op de server. Authentik (of een
    # andere OIDC-provider) komt erbij zodra OIDC_ISSUER, OIDC_CLIENT_ID en OIDC_CLIENT_SECRET
    # ingevuld zijn (S6); de lokale accounts blijven altijd werken. `oidc` is een alias van
    # `lokaal` met Authentik erbij, en vraagt die drie dan ook verplicht.
    auth_mode: Literal["geen", "lokaal", "oidc"] = "geen"
    # OIDC (AUTH_MODE=oidc). OIDC_ISSUER is de "OpenID Configuration Issuer" van de provider in
    # Authentik, bv. https://auth.example.be/application/o/cssthema/
    oidc_issuer: str = ""
    oidc_client_id: str = ""
    oidc_client_secret: SecretStr = SecretStr("")
    # Leeg: afgeleid van het adres waarop het dashboard geopend wordt
    # (http://<host>/api/v1/auth/oidc/callback). Zet hem vast als dat achter een proxy misloopt.
    oidc_redirect_uri: str = ""
    oidc_scopes: str = "openid email profile"
    # Afmelden in cssthema meldt een Authentik-gebruiker ook af bij Authentik (end-session van
    # de provider), zodat de volgende aanmelding weer om een wachtwoord vraagt. Uit: alleen
    # cssthema afmelden (Authentik blijft aangemeld, handig met meerdere apps).
    oidc_logout_at_provider: bool = True
    # Mag een Authentik-login een nieuw account aanmaken voor iemand die nog geen account heeft?
    # Standaard niet (SSO-principe): een admin maakt het account, de gebruiker koppelt Authentik
    # zelf in Beheer > Mijn account. Aan: wie in een cssthema-groep zit, krijgt een account.
    oidc_auto_create: bool = False
    # Authentik-groepen per rol (komma-gescheiden). Wie in geen enkele zit, komt er niet in.
    # Zit iemand in meerdere, dan telt de hoogste rol.
    oidc_admin_groups: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["cssthema-admins"]
    )
    oidc_editor_groups: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["cssthema-editors"]
    )
    oidc_viewer_groups: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["cssthema-viewers"]
    )
    # Hoe lang een aanmelding geldig blijft.
    session_hours: int = Field(default=12, gt=0, le=24 * 30)
    # Hoe lang een tijdelijk wachtwoord van `cssthema-account reset` geldig is.
    temp_password_hours: int = Field(default=24, gt=0, le=24 * 14)

    # CSS-levering en -validatie (fase 1). De standaardwaarden werken zonder extra
    # configuratie voor de installatie zonder Docker (deploy/debian); docker compose
    # zet CSS_REFRESH_URL op de nginx-container.
    css_max_bytes: int = Field(default=1024 * 1024, gt=0)
    # Hosts die url()/@import in thema's mogen gebruiken (security-lint). Via de
    # omgeving komma-gescheiden: CSS_URL_ALLOWLIST=fonts.googleapis.com,fonts.gstatic.com
    # De host van PUBLIC_BASE_URL is altijd toegestaan (zie css_allowed_hosts).
    css_url_allowlist: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["fonts.googleapis.com", "fonts.gstatic.com"]
    )
    # Interne refresh-server van nginx (spike S3). Leeg = geen refresh, alleen de
    # Redis-cache wordt dan geleegd (nginx is hooguit 60 s achter).
    css_refresh_url: str = "http://127.0.0.1:8081"
    # Handgemaakte CSS-bestanden die nginx vóór de api serveert (installatie zonder
    # Docker). Bestaat de map niet (Docker), dan zijn er gewoon geen lokale bestanden.
    css_files_dir: Path = Path("/var/lib/cssthema/css-files")
    # De thema's uit de repo (themes/: huisstijl/, modules/, apps/, hosts-modules.conf). De knop
    # "Huisstijl op alle hosts" publiceert daaruit wat nog ontbreekt. Standaard de map naast
    # backend/ in de checkout (installatie zonder Docker); de Docker-image zet THEMES_DIR.
    themes_dir: Path = Path(__file__).resolve().parents[3] / "themes"
    # Bij het starten alle meegeleverde thema's en scripts uit themes_dir aanbieden: wat nog niet
    # bestaat, wordt gepubliceerd en is meteen te kiezen op Hosts (services/bundled_themes.py).
    bundled_themes: bool = True
    # Assets (snapshots, stylesheets en screenshots uit de capture-zips), content-addressed.
    storage_dir: Path = Path("/var/lib/cssthema/storage")
    # Hier zet cssthema-backup `laatste-backup` en `laatste-controle` (tijdstippen), die Beheer >
    # Systeem en het dashboard tonen (R6-6). Bestaat de map niet (Docker), dan geen back-upinfo.
    state_dir: Path = Path("/var/lib/cssthema")
    # Grootte van één capture-zip (vastleggen.py maakt delen van hoogstens 24 MB).
    capture_max_bytes: int = Field(default=25 * 1024 * 1024, gt=0)
    # Hostnamen van het dashboard en de API (gescheiden door spaties of komma's), bv.
    # DASHBOARD_HOST=cssthema.example.com. Mogen muteren (CSRF) en krijgen nooit een thema.
    dashboard_host: Annotated[list[str], NoDecode] = Field(default_factory=list)
    # Hosts die nooit iets krijgen via /host/, ook niet met een koppeling of via `*`
    # (bv. Authentik en de NPM-beheerpagina). Zelfde notatie als DASHBOARD_HOST.
    excluded_hosts: Annotated[list[str], NoDecode] = Field(default_factory=list)
    # Controle van alle hosts (regel actief? breekt een app-update het thema?): elke zoveel
    # minuten via de worker; 0 = alleen met de knop op de Hosts-pagina.
    host_check_interval_minutes: int = Field(default=360, ge=0)
    # Audit-log: rijen ouder dan zoveel dagen gaan elke nacht weg (0 = alles bewaren).
    audit_retention_days: int = Field(default=730, ge=0)
    # Optioneel: POST (JSON) hierheen als een app-update het thema breekt of een app veranderde,
    # bv. een Discord-, Gotify-, ntfy- of n8n-webhook. Leeg = alleen de Hosts-pagina en de log.
    host_check_webhook_url: str = ""
    # Plugin ntfy (meldingen): de centrale ntfy-server. ClusterForge zet deze drie; leeg = wat
    # een admin in Beheer > Meldingen (ntfy) bewaarde (geen standaard-URL), topic standaard
    # cssthema. Zonder token staat melden uit; cssthema werkt gewoon verder.
    ntfy_url: str = ""
    ntfy_token: SecretStr = SecretStr("")
    ntfy_topic: str = ""
    # Plugins die vast uit staan (komma-gescheiden sleutels, bv. PLUGINS_UIT=ai,npm); de rest
    # zet een admin aan of uit in Beheer > Plugins (cssthema.plugins).
    plugins_uit: Annotated[list[str], NoDecode] = Field(default_factory=list)
    # Standaardtaal van het dashboard voor accounts zonder eigen keuze (bv. en, nl). Leeg = wat
    # een admin in Beheer > Systeem koos, anders Engels (services/taal.py).
    default_language: str = ""
    # Plugin "Over & updates" (docs/ops/over-en-updates.md). Versie-info van de build: de
    # Docker-image zet BUILD_COMMIT en BUILD_DATE; leeg = uit de git-checkout van de code.
    build_commit: str = ""
    build_date: str = ""
    # Releases: owner/naam op GitHub (leeg = Beheer-scherm, anders de origin van de checkout) en
    # de API-basis (leeg = https://api.github.com). Docs-, sponsor- en "Buy me a coffee"-link:
    # leeg = wat een admin in het scherm bewaarde, anders de standaardlink (services/over.py).
    update_repo: str = ""
    update_api_url: str = ""
    docs_url: str = ""
    coffee_url: str = ""
    sponsor_url: str = ""
    # Wie beheert deze installatie: leeg = herkennen (ClusterForge, Docker, install.sh).
    install_beheer: Literal["", "clusterforge", "debian", "docker", "handmatig"] = ""
    # Zelfupdate zonder ClusterForge: de api legt hier een aanvraag neer (aanvraag.json) en
    # leest de voortgang van cssthema-update.service (root) in UPDATE_STATUS_DIR/status.json.
    update_dir: Path = Path("/var/lib/cssthema/update")
    update_status_dir: Path = Path("/var/lib/cssthema/update-status")
    # Map op de Docker-host met compose.yaml en .env (gezet door docs/install.sh of install.ps1);
    # alleen voor het updatecommando op Beheer > Over & updates.
    compose_dir: str = ""
    # /.well-known/security.txt (pentest 13/12): Contact (komma-gescheiden mailto:/https:) en
    # Policy. Leeg = het meldformulier van GitHub van de repository, zoals in SECURITY.md.
    security_contact: str = ""
    security_policy_url: str = ""

    @field_validator("css_url_allowlist", mode="before")
    @classmethod
    def _split_allowlist(cls, value: object) -> object:
        if isinstance(value, str):
            value = value.split(",")
        if isinstance(value, list | tuple):
            hosts = (str(host).strip().lower().rstrip(".") for host in value)
            return list(dict.fromkeys(host for host in hosts if host))
        return value

    @field_validator("dashboard_host", "excluded_hosts", mode="before")
    @classmethod
    def _split_hosts(cls, value: object) -> object:
        if isinstance(value, str):
            value = re.split(r"[\s,]+", value)
        if isinstance(value, list | tuple):
            hosts = (str(host).strip() for host in value)
            return list(dict.fromkeys(_hostname(host) for host in hosts if host))
        return value

    @field_validator("plugins_uit", mode="before")
    @classmethod
    def _split_plugins(cls, value: object) -> object:
        if isinstance(value, str):
            value = re.split(r"[\s,]+", value)
        if isinstance(value, list | tuple):
            keys = (str(key).strip().lower() for key in value)
            return list(dict.fromkeys(key for key in keys if key))
        return value

    @field_validator("oidc_admin_groups", "oidc_editor_groups", "oidc_viewer_groups", mode="before")
    @classmethod
    def _split_groups(cls, value: object) -> object:
        if isinstance(value, str):
            value = value.split(",")
        if isinstance(value, list | tuple):
            return list(dict.fromkeys(str(group).strip() for group in value if str(group).strip()))
        return value

    @field_validator("oidc_issuer", "oidc_client_id", "oidc_redirect_uri")
    @classmethod
    def _strip(cls, value: str) -> str:
        return value.strip()

    @field_validator("css_refresh_url")
    @classmethod
    def _strip_refresh_url(cls, value: str) -> str:
        return value.strip().rstrip("/")

    @field_validator("log_level", mode="before")
    @classmethod
    def _upper_log_level(cls, value: object) -> object:
        return value.upper() if isinstance(value, str) else value

    @field_validator("auth_mode", mode="before")
    @classmethod
    def _lower_auth_mode(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value

    @model_validator(mode="after")
    def _check_secret_for_login(self) -> "Settings":
        # Met de standaard-SECRET_KEY kan iedereen een sessiecookie namaken.
        if (
            self.auth_mode != "geen"
            and self.environment == "production"
            and self.secret_key.get_secret_value() in {"", "change-me"}
        ):
            raise ValueError(
                f"AUTH_MODE={self.auth_mode} vraagt een eigen SECRET_KEY (openssl rand -hex 32)"
            )
        if self.auth_mode == "oidc":
            missing = [
                name
                for name, value in (
                    ("OIDC_ISSUER", self.oidc_issuer),
                    ("OIDC_CLIENT_ID", self.oidc_client_id),
                    ("OIDC_CLIENT_SECRET", self.oidc_client_secret.get_secret_value()),
                )
                if not value
            ]
            if missing:
                raise ValueError(f"AUTH_MODE=oidc vraagt ook {', '.join(missing)}")
        if self.sso_enabled and urlsplit(self.oidc_issuer).scheme not in {"http", "https"}:
            raise ValueError("OIDC_ISSUER moet een volledige URL zijn (https://...)")
        return self

    @model_validator(mode="after")
    def _assemble_database_url(self) -> "Settings":
        if self.database_url is None:
            url = URL.create(
                "postgresql+asyncpg",
                username=self.postgres_user,
                password=self.postgres_password.get_secret_value(),
                host=self.postgres_host,
                port=self.postgres_port,
                database=self.postgres_db,
            )
            self.database_url = PostgresDsn(url.render_as_string(hide_password=False))
        return self

    @property
    def login_required(self) -> bool:
        """Moet je je aanmelden op het dashboard (AUTH_MODE lokaal of oidc)?"""
        return self.auth_mode != "geen"

    @property
    def sso_enabled(self) -> bool:
        """Staat Authentik aan als extra aanmeldweg naast de lokale accounts (S6)?

        Met `oidc` altijd; met `lokaal` zodra issuer, client ID en secret ingevuld zijn.
        """
        if self.auth_mode == "oidc":
            return True
        return self.auth_mode == "lokaal" and all(
            (self.oidc_issuer, self.oidc_client_id, self.oidc_client_secret.get_secret_value())
        )

    @property
    def is_development(self) -> bool:
        return self.environment == "development"

    @property
    def css_allowed_hosts(self) -> frozenset[str]:
        """Allowlist voor de security-lint, aangevuld met de eigen host."""
        hosts = set(self.css_url_allowlist)
        own_host = urlsplit(self.public_base_url).hostname
        if own_host:
            hosts.add(own_host.lower())
        return frozenset(hosts)

    @property
    def public_base(self) -> str:
        """PUBLIC_BASE_URL zonder afsluitende slash, voor absolute CSS-URL's."""
        return self.public_base_url.rstrip("/")

    @property
    def public_host(self) -> str | None:
        """De hostnaam van PUBLIC_BASE_URL (het CSS-domein), in kleine letters."""
        host = urlsplit(self.public_base_url).hostname
        return host.lower() if host else None

    @property
    def never_inject_hosts(self) -> frozenset[str]:
        """Hosts die via /host/ nooit iets krijgen: het dashboard, het CSS-domein en
        EXCLUDED_HOSTS. Een thema of script van cssthema hoort daar niet in te draaien."""
        hosts = {*self.dashboard_host, *self.excluded_hosts}
        if self.public_host:
            hosts.add(self.public_host)
        return frozenset(hosts)


def _hostname(raw: str) -> str:
    """`https://CssThema.x.be/` → `cssthema.x.be`; ValueError bij een ongeldige naam of `*`."""
    name = normalize_hostname(raw)
    if name == DEFAULT_HOST:
        raise ValueError("* is geen hostnaam")
    return name


@lru_cache
def get_settings() -> Settings:
    return Settings()
