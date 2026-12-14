# Over & updates (plugin `updates`)

**Beheer › Over & updates** (alleen Admin) toont:

1. **Versie**: versie, commit en builddatum van wat draait.
2. **Releases** op GitHub met hun release-notes (als tekst), nieuwste eerst, met "nieuwer" en
   "draait". Eén vraag per uur per node; *Nu controleren* vraagt opnieuw.
3. **Bijwerken**: afhankelijk van wie de installatie beheert (zie hieronder) een zelfupdate-knop,
   de exacte stappen in ClusterForge, of het Docker-commando.
4. Een link naar de **documentatie** en, alleen als er een URL is ingesteld, een bescheiden
   **Buy me a coffee**-link met één zin tekst. Geen pop-ups.

Alles staat in de vertaalbestanden `frontend/src/locales/{en,nl}/over.json`.

## Versie-info

| Veld | Bron, in deze volgorde |
|---|---|
| Versie | `cssthema.__version__` (`backend/src/cssthema/__init__.py`) |
| Commit | `BUILD_COMMIT` (Docker build-arg) → `git log -1` in de checkout → `.git/HEAD` lezen → onbekend |
| Builddatum | `BUILD_DATE` (Docker build-arg) → datum van de commit (zo vermeld) → onbekend |

Docker: `docker build --build-arg BUILD_COMMIT=$(git rev-parse HEAD) --build-arg BUILD_DATE=$(date -u +%FT%TZ) …`.

## Instellingen

Per veld wint de omgeving; anders wat een admin in het scherm bewaarde; anders de standaard.

| Env | Standaard | Wat |
|---|---|---|
| `UPDATE_REPO` | `origin` van de checkout, anders `Jonasz1996/cssthema` | `eigenaar/naam` op GitHub (ook een toekomstige publieke organisatie) |
| `UPDATE_API_URL` | `https://api.github.com` | API-basis (GitHub Enterprise kan ook) |
| `DOCS_URL` | `https://github.com/<repo>/tree/main/docs` | Link naar de documentatie |
| `COFFEE_URL` | leeg = https://buymeacoffee.com/jbogaertlabs | Buy me a coffee |
| `SPONSOR_URL` | leeg = https://github.com/sponsors/Jonasz1996 | GitHub Sponsors |
| `INSTALL_BEHEER` | leeg = herkennen | `clusterforge`, `debian`, `docker` of `handmatig` |

Geen telemetrie: de enige uitgaande vraag is die naar de releases van de ingestelde repo
(`GET /repos/<repo>/releases` en `/commits/<tag>`), zonder token of gegevens over de installatie,
alleen als een admin de pagina opent.

## Wie beheert deze installatie

Het scherm herkent het zo (`cssthema.services.over.detect_install`):

1. `INSTALL_BEHEER` in de omgeving wint altijd;
2. **ClusterForge** als `/etc/cf-cssthema` of `/usr/local/lib/clusterforge/cssthema-ctl.sh`
   bestaat (het recept cssthema van ClusterForge maakt die op elke node);
3. **Docker** als `/.dockerenv` bestaat;
4. **Debian (install.sh)** als `/etc/cssthema/cssthema.env` bestaat;
5. anders handmatig.

Het scherm toont welk bestand het herkende.

### Onder ClusterForge: geen knop

De zelfupdate is geblokkeerd (de api weigert ook met `409 self_update_unavailable`). Het scherm
toont een waarschuwing en de stappen, met de nieuwste release, de **exacte commit** van die tag
en de branch ingevuld:

1. ClusterForge › Clusters › je cluster cssthema;
2. kaart **Specificatie** › **Wijzigen…**;
3. **Versie van cssthema** = de exacte commit (nooit `latest` of `main`);
4. **Plan bekijken** › **Toepassen**. ClusterForge maakt op elke node eerst een back-up en bouwt
   en herstart één node tegelijk; een extra herstart is niet nodig;
5. Ctrl+F5 op het dashboard en de versie hier controleren.

Terugdraaien: Versie op de vorige commit (staat erbij), Toepassen, en het commando
*Back-up van vóór de update terugzetten* in ClusterForge.

### Docker: geen knop

Een container werkt zichzelf niet bij (dat zou de Docker-socket vragen). Het scherm toont het
commando voor de Docker-host. Na de installatie met `docs/install.sh` of `docs/install.ps1` (de 1-liners op de docs-site) staat
`COMPOSE_DIR` in `.env` en wordt dat `cd <die map> && docker compose pull && docker compose up -d`
(of het script opnieuw draaien). Zonder `COMPOSE_DIR` (stack uit de repo):
`docker compose -f docker/compose/docker-compose.yml --env-file .env pull && … up -d`.

### Debian zonder ClusterForge: zelfupdate

install.sh installeert:

- `/usr/local/sbin/cssthema-update` (uit `deploy/debian/cssthema-update.py`, alleen de
  standaardbibliotheek van Python, los van de venv die tijdens de update herbouwd wordt);
- `cssthema-update.path` (aan) en `cssthema-update.service` (root, oneshot);
- `/var/lib/cssthema/update` (root:cssthema 0770, hier legt de api de aanvraag neer) en
  `/var/lib/cssthema/update-status` (root 0755, de voortgang, alleen-lezen voor de api).

Op de knop *Bijwerken naar vX.Y.Z* (met je wachtwoord en MFA-code ter bevestiging, net als
andere gevoelige stappen) schrijft de api `aanvraag.json` met alleen de tag. De path-unit start de
service, die de aanvraag weghaalt (geen symlinks, max 4 KB) en dan:

1. **controleren**: geldige tag, `git fetch --tags origin`, de tag bestaat, 1 GB vrij,
   cssthema-backup en install.sh zijn er;
2. **back-up**: `cssthema-backup maak voor-zelfupdate` (database, css-files, storage en
   `cssthema.env`). Mislukt die, dan stopt alles en is er niets veranderd;
3. **bijwerken**: `git checkout --detach <tag>` en `bash install.sh` (migraties, venv, dashboard);
4. **gezondheid**: `/readyz` binnen 3 minuten en de checkout staat op de commit van de tag;
5. bij een fout in 3 of 4 **terugzetten**: vorige commit, `cssthema-backup terugzetten <back-up> -y`,
   install.sh, en opnieuw de gezondheid. Lukt ook dat niet, dan staat het exacte commando in de
   status.

De code komt altijd van de `origin` van de checkout, nooit uit de aanvraag. **Proefdraaien**
(vinkje in het scherm, of `cssthema-update --dry-run v1.2.0`) doet alleen stap 1.

Met de hand, als root:

```bash
cssthema-update --dry-run v1.2.0
cssthema-update v1.2.0
cssthema-update --status
```

Ontbreken de bestanden (een installatie van vóór deze versie), dan zegt het scherm dat en toont
het `bash /opt/cssthema/deploy/debian/install.sh`: één keer draaien volstaat.

## API

| Route | Wat |
|---|---|
| `GET /api/v1/over` | versie, beheer, links |
| `GET /api/v1/over/releases[?vernieuwen=true]` | releases, nieuwste, exacte commit van de nieuwste |
| `PUT /api/v1/over/instellingen` | repo, API-basis, docs- en coffee-link, prereleases |
| `GET /api/v1/over/update` | voortgang van de zelfupdate |
| `POST /api/v1/over/update` | zelfupdate starten (`tag`, `password`, `code`, `dry_run`) |

Alle routes: alleen Admin met een sessie, `404 plugin_uit` als de plugin uit staat. Audit:
`settings.over_updated`, `system.update_requested`.
