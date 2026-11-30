# Wijzigingen

Alle noemenswaardige wijzigingen aan cssthema. Versies volgen [SemVer](https://semver.org/lang/nl/):
een migratie die je niet zonder back-up terugdraait of een gewijzigde NPM-regel is een nieuwe
hoofdversie.

Een nieuwe versie uitbrengen: zet het nummer in `backend/pyproject.toml`,
`backend/src/cssthema/__init__.py`, `backend/uv.lock` (pakket `cssthema`) en
`frontend/package.json`, voeg hieronder een blok `## [x.y.z]` toe en merge naar `main`. De
workflow *Release* maakt dan zelf de tag `vx.y.z` en de GitHub-release (docs/ops/release.md).

## [Unreleased]

### Gewijzigd
- Aanmelden is verplicht, ook op het LAN: `AUTH_MODE=lokaal` is de standaard, en een installatie
  die nog op `AUTH_MODE=geen` stond, schakelt bij de update over. De installer maakt dan
  `admin@cssthema` met een tijdelijk wachtwoord. Open laten kan alleen nog met een expliciete
  `AUTH_MODE=geen`; het dashboard toont dan een rode waarschuwing.

### Toegevoegd
- Pagina Gebruikers (Admin): rollen vastzetten of uit Authentik-groepen laten komen, toegang
  uitschakelen, recente aanmeldingen per gebruiker.

## [1.0.0] - 2026-12-01

Eerste stabiele versie (de MVP uit docs/07): één centraal platform voor de CSS-thema's van alle
apps achter Nginx Proxy Manager, geïnstalleerd zonder Docker op een Debian 13-LXC of via
ClusterForge.

### Thema's en editor
- Thema's maken, dupliceren, verwijderen, exporteren en importeren (ook als zip); draft en
  gepubliceerde versies, versiegeschiedenis met diff en rollback.
- Monaco-editor met CSS-lint, autosave met conflictdetectie, paletten als `--ct-*`-tokens.
- Live preview op een echte pagina: capture-zips van `vastleggen.py`, geüploade HTML-pagina's
  en (nieuw) import via URL, met DOM-analyse, "selector matcht niets" en de gepubliceerde
  versie ernaast (#20, #24, #32).
- Huisstijl in de stijl van de homepage, met afgeleide thema's voor Proxmox, PBS, OPNsense,
  Authentik, NPM, Uptime Kuma, Vault-X, het media-platform en ClusterForge, en de knop
  "Huisstijl op alle hosts" met dry-run (#33).

### Levering en injectie
- Publieke CSS op `/<slug>.css`, `/themes/<slug>.css` en `@<n>`, met ETag/304, microcache en
  `stale-if-error`; thema-scripts (`.js`) zoals het algemene netwerkthema.
- Eén identieke `sub_filter`-regel in elke proxy host; per host kies je op de pagina Hosts welke
  thema's en scripts hij krijgt. `scripts/npm/regel.py` zet de regel in alle proxy hosts.
- Controle per host: wordt het thema geladen, en meldt het wanneer een app-update het thema
  breekt (webhook, Zabbix-items, Uptime Kuma) (#30).

### Aanmelden en beveiliging
- Dashboard op het LAN zonder login (standaard), lokale accounts met wachtwoord en MFA
  (`cssthema-account`, #28) of aanmelden via Authentik OIDC met rollen uit groepen, de lokale
  accounts als noodweg (#31).
- API-keys `ct_…` met scopes voor scripts en monitoring (Beheer → API-keys); een key zonder
  schrijf-scope mag alleen lezen.
- Audit-log van elke wijziging, te bekijken in Beheer → Logboek of via `GET /api/v1/audit`.
- Geheimen (wachtwoorden, tokens, API-keys, wachtwoorden in database-URL's) worden in de logs
  gemaskeerd.
- nginx: hoogstens 10 aanmeldpogingen per minuut per IP (naast de blokkering per account),
  extra security headers (`Cross-Origin-Opener-Policy`, `X-Permitted-Cross-Domain-Policies`).

### Beheer
- `deploy/debian/install.sh`: installeren en bijwerken met één commando, back-up vooraf,
  dashboard op elk IP van de machine (#23, #27).
- `cssthema-backup controleren`: proefterugzetting van een back-up in een aparte database;
  draait ook elke nacht na de back-up.
- `/healthz` en `/readyz` geven het versienummer; het dashboard toont het in Beheer.
- Installatie via ClusterForge: het recept `deploy/clusterforge/cssthema.cfr` voor één node, en
  de HA-template `cssthema` 1.0.0 van ClusterForge met Versie `v1.0.0` (deploy/clusterforge).
- Afhankelijkheden bijgewerkt (Dependabot, #29).
