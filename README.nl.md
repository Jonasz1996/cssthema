# cssthema — Central CSS Theme Builder

cssthema geeft elke self-hosted webapp achter je reverse proxy één uitstraling: je ontwerpt een
thema één keer, met live preview van de echte app, en de proxy zet het in elke app.

**[Documentatie](https://docs.jbogaert.be/cssthema/nl/)** · [💬 Vragen & ideeën](https://github.com/orgs/jbogaert-labs/discussions) · [☕ Trakteer op een koffie][bmc]

<!-- Vul op de volgende regel de Buy Me a Coffee-pagina in (één URL, verder niets). -->
[bmc]: https://buymeacoffee.com/BMC_LINK

**Linux met Docker** (installeert Docker als dat nodig is, zet alles in `/opt/cssthema`; opnieuw draaien = bijwerken):

```bash
curl -fsSL https://docs.jbogaert.be/cssthema/install.sh | bash
```

**Windows** (PowerShell, met Docker Desktop; installeert in `%USERPROFILE%\cssthema`):

```powershell
irm https://docs.jbogaert.be/cssthema/install.ps1 | iex
```

## Vereisten

Gemeten op verse testinstallaties (Debian 13-container, in rust na installatie en inrichting):
cssthema zelf gebruikt ongeveer 90 MB RAM en 1,0–1,4 GB schijf. Het minimum is dat plus marge;
aanbevolen is comfortabel met echte data en gebruikers.

### Zonder optionele onderdelen

Thema's, editor, publiceren en de pagina Hosts; plugins uit, geen demodata.

|  | Minimum | Aanbevolen |
|---|---|---|
| CPU | 1 kern, 64-bit (amd64 of arm64) | 1 kern |
| RAM, Debian zonder Docker (gemeten) | 256 MB | 512 MB |
| RAM, Linux met Docker (geschat) | 512 MB | 1 GB |
| RAM, Windows met Docker Desktop | 4 GB | 8 GB |
| Schijf (vrij), Debian zonder Docker (gemeten) | 2 GB | 5 GB |
| Schijf (vrij), Linux met Docker (geschat) | 3 GB | 5 GB |
| Schijf (vrij), Windows met Docker Desktop | 10 GB | 20 GB |
| Software | Linux met Docker Engine en Docker Compose 2.20, Debian 12/13 zonder Docker, of Windows 10/11 (64-bit) met Docker Desktop | Actuele Docker-release op Debian 12/13 of Ubuntu 24.04 LTS |

### Met alles

Alle plugins aan (NPM-koppeling, importer, paletten, AI-voorstellen, themaset,
ntfy-meldingen, Over & updates), demodata, en echt gebruik: tientallen apps met snapshots,
screenshots, versies en back-ups.

|  | Minimum | Aanbevolen |
|---|---|---|
| CPU | 1 kern | 2 kernen |
| RAM, Debian zonder Docker | 512 MB | 1 GB |
| RAM, Linux met Docker (geschat) | 1 GB | 2 GB |
| RAM, Windows met Docker Desktop | 4 GB | 8 GB |
| Schijf (vrij), Debian zonder Docker | 5 GB | 10 GB |
| Schijf (vrij), Linux met Docker (geschat) | 5 GB | 10 GB |
| Schijf (vrij), Windows met Docker Desktop | 10 GB | 20 GB |

Kanttekeningen:

- **Docker is geschat, niet gemeten.** Onder Docker draaien PostgreSQL, Redis en nginx als eigen
  containers naast api en worker, plus de Docker-engine zelf: reken op ongeveer 200–300 MB meer
  RAM en 1 GB meer schijf (images) dan zonder Docker.
- **Windows**: Docker Desktop draait een Linux-VM (WSL 2) en heeft een eigen minimum van 4 GB RAM,
  los van wat cssthema nodig heeft.
- **Eerste installatie en updates op Debian zonder Docker** bouwen het dashboard op de host:
  dat vraagt een paar minuten ongeveer 2 GB vrij RAM (RAM plus swap). De Docker-installaties
  halen kant-en-klare images en bouwen niets.
- **ClusterForge (3 nodes)**: per node hetzelfde als Debian zonder Docker, plus PostgreSQL met
  Patroni (ongeveer 150–250 MB; 210 MB gemeten per node).
- **Vastlegtooling** (`vastleggen.py` met Playwright en Chromium) draait op je eigen pc, niet op
  de server: ongeveer 1 GB schijf en 0,5 GB RAM tijdens het vastleggen.
- **Lokale AI** voor de AI-voorstellen zit er niet in: het model bepaalt het RAM/VRAM (bijvoorbeeld
  qwen3:0.6b ongeveer 0,5 GB, 8B-modellen ongeveer 5–6 GB).

De installatiescripts controleren eerst de waarden van *Zonder optionele onderdelen*: onder het
minimum stoppen ze, tussen minimum en aanbevolen waarschuwen ze. Lees ze gerust vooraf:
[`docs/install.sh`](docs/install.sh), [`docs/install.ps1`](docs/install.ps1).

[English](README.md) · [Wijzigingen](CHANGELOG.md) · [Beveiliging](SECURITY.md)

![cssthema-demo: thema's, live editor en hosts (demodata)](docs/img/demo.gif)

```
http://192.0.2.20:8080/                          → dashboard en editor (alleen op het LAN)
https://css.example.com/proxmox.css              → gepubliceerd Proxmox-thema (publiek)
https://css.example.com/host/pve.example.com.css → alles wat die host krijgt (pagina Hosts)
```

Werkt met Nginx Proxy Manager en elke app erachter: Proxmox, Nextcloud, Immich, Home Assistant,
Grafana, UniFi, Jellyfin, Authentik, Uptime Kuma, Portainer, …

## Wat het kan

thema's maken met live preview op de echte pagina van je app, publiceren met versies, één NPM-regel voor al je proxy hosts met per host de thema's in het dashboard, een huisstijl voor alle apps (ook licht/donker volgens het toestel), meldingen als een app-update het thema breekt, login via Authentik (OIDC) of lokale accounts met MFA, en back-ups. Het volledige overzicht met waar je alles vindt: [`docs/functies.md`](docs/functies.md). Wat nog komt: [`BACKLOG.md`](BACKLOG.md).

## Andere manieren om te installeren

Nieuw? Volg de [snelstart: je eerste thema in 5 minuten](docs/ops/snelstart.md).

**Debian 13 zonder Docker** (nginx, PostgreSQL en Redis rechtstreeks op de host, geen containers),
als root in een lege LXC-container of VM. Dit is een ander script dan de Docker-regel bovenaan: het
installeert git, haalt cssthema binnen in `/opt/cssthema` (branch `main`) en zet alles op.
Dezelfde regel opnieuw draaien = bijwerken (met eerst een back-up). Volledige uitleg en NPM-config in
[`docs/ops/installatie-debian.md`](docs/ops/installatie-debian.md).

```bash
curl -fsSL https://raw.githubusercontent.com/Jonasz1996/cssthema/main/deploy/debian/install.sh | TRUSTED_PROXIES=192.0.2.0/24 PUBLIC_BASE_URL=https://css.example.com bash
```

Vervang `192.0.2.0/24` door het netwerk van je pc (wie het dashboard mag gebruiken) en
`https://css.example.com` door het publieke CSS-domein waar je apps de thema's vandaan halen.

- Het dashboard staat op `http://<IP van de container>/`, alleen op het LAN, zonder reverse proxy.
  `DASHBOARD_HOST=cssthema.example.com` is alleen nodig als je het ook via een naam in je reverse
  proxy opent. Het publieke CSS-domein toont het dashboard nooit.
- Op het einde toont het script een eerste admin-account (`admin@cssthema`, of
  `ADMIN_EMAIL=jij@example.com` vóór `bash`) met een eenmalig wachtwoord. Bij de eerste aanmelding
  kies je een eigen wachtwoord en stel je MFA in.
- Overstappen van een oude CSS-server of een oudere versie: volg [`docs/ops/uitrol.md`](docs/ops/uitrol.md).

**Met ClusterForge:** het recept [`deploy/clusterforge/cssthema.cfr`](deploy/clusterforge/README.md) voor één node, of de HA-template van ClusterForge. Updates lopen dan via ClusterForge, nooit via de zelfupdate. Versies en hoe een release uitkomt: [`CHANGELOG.md`](CHANGELOG.md) en [`docs/ops/release.md`](docs/ops/release.md).

**Docker Compose met de hand:** zet [`compose.yaml`](compose.yaml) en een `.env` (zie
[`deploy/docker/env.example`](deploy/docker/env.example)) in één map en draai
`docker compose up -d`. Zelf bouwen uit de repo:

```bash
cp .env.example .env        # vul minstens POSTGRES_PASSWORD en SECRET_KEY in (DASHBOARD_HOST: standaard localhost)
make up                     # docker compose: nginx, api, worker, postgres, redis
curl http://localhost:8080/readyz
```

Ontwikkelen:

```bash
make install                # backend (uv) en frontend (pnpm)
make dev                    # dev-stack met hot reload; frontend: cd frontend && pnpm dev
make lint typecheck test
make test-e2e               # Playwright tegen de productiebuild (frontend/README.md)
```

## Documentatie

De handleiding (installeren, configuratie, bijwerken, back-up, beveiliging, privacy, FAQ) staat
online op **[docs.jbogaert.be/cssthema](https://docs.jbogaert.be/cssthema/nl/)**. De bron staat in
[`docs/`](docs/index.nl.md): `pagina.md` in het Engels, `pagina.nl.md` in het Nederlands,
gebouwd met MkDocs (`pip install -r requirements-docs.txt && mkdocs serve`). De technische en
interne beheerdocumentatie in `docs/` (ontwerp, `ops/`, `releases/`) komt niet op de site.

## Structuur

| Map | Inhoud |
|---|---|
| `backend/` | FastAPI-api en arq-worker (Python 3.12 of 3.13, SQLAlchemy 2, Alembic) |
| `frontend/` | React 19 + TypeScript SPA (Vite, Tailwind, TanStack Query) |
| `docker/` | Dockerfiles, nginx-configuratie, compose-bestanden |
| `deploy/` | Installatie zonder Docker (`deploy/debian/`: script en systemd-units) |
| `scripts/` | Hulpscripts en spike-prototypes |
| `docs/` | Ontwerp, spikes en operationele handleidingen (`docs/ops/`) |

## Privacy

cssthema heeft **geen telemetrie**. De enige uitgaande vraag uit zichzelf is de releasecontrole
van de plugin *Over & updates* (naar de GitHub-API van de ingestelde repo, zonder gegevens over je
installatie), en alleen als een admin die pagina opent. Zet de plugin uit om dat te stoppen.

## Licentie

De licentie moet nog gekozen worden; tot dan zijn alle rechten voorbehouden.

## Over dit project

Gebouwd door een sysadmin als homelab-hobby, ontwikkeld met hulp van AI (Claude) en dagelijks getest op een Proxmox-cluster met meerdere nodes.
