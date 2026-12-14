# Release 1.0.0: hardening, versie en uitbrengen

Wat fase 4 (docs/07 § 7) aan cssthema toevoegde, hoe je bijwerkt naar 1.0.0 en hoe een volgende
versie uitkomt. Monitoring (Zabbix, Uptime Kuma) staat in [monitoring.md](monitoring.md). Installeren via ClusterForge staat in [deploy/clusterforge](../../deploy/clusterforge/README.md). Als er iets misgaat: [runbook.md](runbook.md).

## Bijwerken naar 1.0.0 (je LXC 192.0.2.160)

Als root op de LXC, nadat de PR's gemerged zijn:

```bash
git -C /opt/cssthema checkout main && git -C /opt/cssthema pull && bash /opt/cssthema/deploy/debian/install.sh
```

Of vast op de release (zodra de tag `v1.0.0` bestaat, zie onder):

```bash
git -C /opt/cssthema fetch --tags && git -C /opt/cssthema checkout --detach v1.0.0 && bash /opt/cssthema/deploy/debian/install.sh
```

Er is geen nieuwe databasemigratie; `install.sh` maakt toch eerst een back-up.

Controle: `curl -s http://127.0.0.1/healthz` geeft `"version":"1.0.0"`, en op het dashboard
staat **🔐 Beheer** met de versie.

## Hardening

| Wat | Waar | Hoe controleren |
| --- | --- | --- |
| API-keys `ct_…` met scopes | Beheer → API-keys, `GET/POST/DELETE /api/v1/api-keys` | Zie "API-keys" hieronder |
| Audit-log van elke wijziging | Beheer → Logboek, `GET /api/v1/audit` (Admin) | Wijzig een thema en kijk in Logboek |
| Geheimen gemaskeerd in de logs | `backend/src/cssthema/logging.py` | `journalctl -u cssthema-api` toont `***` waar een wachtwoord of token stond |
| Hoogstens 10 aanmeldpogingen per minuut per IP | nginx-zone `login` | De 11e poging binnen een minuut geeft 429 |
| Extra security headers, CSP op het dashboard | `docker/nginx/snippets/security-headers.conf`, `dashboard-csp.conf` | `curl -sI http://127.0.0.1/` toont `Content-Security-Policy` |
| Back-up proefterugzetten | `cssthema-backup controleren`, ook elke nacht | Zie "Back-ups" hieronder |
| Bekende kwetsbaarheden in afhankelijkheden | Workflow **Audit** (`pip-audit`, `pnpm audit`), ook elke maandag | Actions → Audit |
| Versie in `/healthz` en `/readyz` | `api/health.py` | `curl -s http://127.0.0.1/readyz` |
| Audit-log blijft 2 jaar, daarna elke nacht opgeruimd | `AUDIT_RETENTION_DAYS=730` in `/etc/cssthema/cssthema.env` (0 = alles bewaren) | Logboek toont `audit.prune` na een opruiming |

Wat al bestond en blijft: blokkering van een account na 10 foute aanmeldingen, CSRF-controle op
`Origin`/`Sec-Fetch-Site`, de api alleen voor `TRUSTED_PROXIES`, rate limits op de api en de
publieke CSS, `server_tokens off`, append-only audit-tabel.

### API-keys

Een key handelt als de gebruiker die hem maakte, met hoogstens de scopes van diens rol (Viewer:
alleen `*:read`; Editor: alles behalve `audit:read`; Admin: alles). Een key zonder schrijf-scope
(`themes:write`, `themes:publish`, `services:write`) mag alleen lezen. Keys beheren kan alleen
in het dashboard, niet met een key. Met `AUTH_MODE=geen` werkt een key ook; nginx laat de api
dan nog steeds alleen toe vanaf `TRUSTED_PROXIES`.

Voorbeeld voor Uptime Kuma of een script (vervang de key door die uit Beheer):

```bash
# De key uit Beheer → API-keys (begint met ct_)
CSSTHEMA_KEY=ct_0123abcd_plak-hier-de-rest
curl -fsS -H "Authorization: Bearer $CSSTHEMA_KEY" http://192.0.2.160/api/v1/hosts/drift
```

### Back-ups

```bash
cssthema-backup controleren
```

zet de nieuwste back-up terug in een tijdelijke database `cssthema_controle`, leest de archieven
en telt de rijen per tabel naast de live database; daarna verdwijnt de tijdelijke database. De
nachtelijke back-up (`cssthema-backup.timer`) doet dit nu ook; mislukt het, dan staat
`cssthema-backup.service` op *failed* (`systemctl status cssthema-backup`). Het tijdstip van de
laatste geslaagde controle staat in `/var/lib/cssthema/laatste-controle`.

## Een versie uitbrengen

Kort: schrijf de releasenotities in `docs/releases/v<versie>.md` (Engels, voor de GitHub-release)
en draai `bash scripts/release/voorbereiden.sh <versie>` op een eigen branch; dat doet stap 1 en 2.
De eerste publieke release, `v0.9.0`, staat zo klaar: [docs/releases/v0.9.0.md](../releases/v0.9.0.md).

1. Zet het nieuwe nummer in `backend/pyproject.toml`, `backend/src/cssthema/__init__.py`,
   `backend/uv.lock` (pakket `cssthema`) en `frontend/package.json`. Een test controleert dat ze
   gelijk zijn.
2. Voeg bovenaan `CHANGELOG.md` een blok `## [x.y.z] - datum` toe.
3. Merge naar `main`. Er gebeurt dan nog niets: geen workflow maakt tags of releases.
   Jonas publiceert de release zelf in de webinterface (Releases → Draft a new release → tag
   `vx.y.z` op `main`, tekst uit `docs/releases/vx.y.z.md` → Publish release).
4. Het publiceren start de workflow **Release** (`.github/workflows/release.yml`, op
   `release: types: [published]`): die controleert dat de tag gelijk is aan de versie in de code
   en laat **Images** (`.github/workflows/images.yml`) bouwen: de Docker-images
   `ghcr.io/<owner>/cssthema-web`, `-api` en `-worker` (amd64 en arm64) met de tags `vx.y.z`,
   `vx.y`, `latest` (niet bij een pre-release) en `sha-<commit>`, met `BUILD_COMMIT` en
   `BUILD_DATE` erin. Opnieuw: Actions → Images → Run workflow met de tag. Een pakket op GHCR
   is privé zolang de repository privé is; bij de publieke release zet je het pakket op
   *Public* (Package settings → Change visibility).


