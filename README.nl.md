# cssthema — Central CSS Theme Builder

**[Documentation](https://docs.jbogaert.be/cssthema/)**

[English](README.md) · [Wijzigingen](CHANGELOG.md) · [Beveiliging](SECURITY.md)

![cssthema-demo: thema's, live editor en hosts (demodata)](docs/img/demo.gif)

Eén self-hosted platform om custom CSS-thema's te maken, versioneren en distribueren voor alle webapplicaties achter Nginx Proxy Manager (Proxmox, Nextcloud, Immich, Home Assistant, Grafana, UniFi, Jellyfin, Authentik, Uptime Kuma, Portainer, …).

```
http://192.168.1.20/                             → dashboard en editor (alleen op het LAN)
https://cssthema.domain.be/                      → of: dashboard en editor in NPM achter Authentik
https://css.domain.be/proxmox.css                → gepubliceerd Proxmox-thema (publiek)
https://css.domain.be/host/pve.domain.be.css     → alles wat die host krijgt (pagina Hosts)
```

**Wat het kan:** thema's maken met live preview op de echte pagina van je app, publiceren met versies, één NPM-regel voor al je proxy hosts met per host de thema's in het dashboard, een huisstijl voor alle apps (ook licht/donker volgens het toestel), meldingen als een app-update het thema breekt, login via Authentik (OIDC) of lokale accounts met MFA, en back-ups. Het volledige overzicht met waar je alles vindt: [`docs/functies.md`](docs/functies.md). Wat nog komt: [`BACKLOG.md`](BACKLOG.md).

## Installeren

Nieuw? Volg de [snelstart: je eerste thema in 5 minuten](docs/ops/snelstart.md).

Op een lege Debian 13-container, zonder Docker (volledige uitleg en NPM-config in [`docs/ops/installatie-debian.md`](docs/ops/installatie-debian.md)):

```bash
apt update && apt install -y git
git clone https://github.com/Jonasz1996/cssthema.git /opt/cssthema
TRUSTED_PROXIES=192.168.0.0/16 \
  PUBLIC_BASE_URL=https://css.domain.be bash /opt/cssthema/deploy/debian/install.sh
```

Het dashboard staat op `http://<elk IP van de container>/`, alleen op het LAN, ook na een nieuw IP; via NPM geeft het onder elke naam een `404`. Wil je het (ook) via een naam in NPM achter Authentik openen, zet die naam dan in `DASHBOARD_HOST`. `TRUSTED_PROXIES` zegt wie de api mag gebruiken: het netwerk van je pc, of via NPM alleen het IP van NPM. `PUBLIC_BASE_URL` is het publieke CSS-domein (https) waar je apps de thema's vandaan halen. Bijwerken: `git -C /opt/cssthema pull && bash /opt/cssthema/deploy/debian/install.sh` (met eerst een back-up). Overstappen van een oude CSS-server of een oudere versie: volg [`docs/ops/uitrol.md`](docs/ops/uitrol.md), stap voor stap met controle en weg terug.

Met ClusterForge: het recept [`deploy/clusterforge/cssthema.cfr`](deploy/clusterforge/README.md) voor één node, of de HA-template van ClusterForge met Versie `v1.0.0`. Versies, wat er veranderde en hoe een release uitkomt: [`CHANGELOG.md`](CHANGELOG.md) en [`docs/ops/release.md`](docs/ops/release.md).

Met Docker, in één regel op een host met Docker en de compose-plugin:

```bash
curl -fsSL https://raw.githubusercontent.com/Jonasz1996/cssthema/main/deploy/docker/install.sh | bash
```

Het script zet `docker-compose.yml` en een `.env` met willekeurige geheimen in `/opt/cssthema`
(`~/cssthema` zonder root), start de laatste release van GHCR en toont een eerste admin-account.
Opnieuw draaien = bijwerken; je gegevens en `.env` blijven. Zelf bouwen uit de repo:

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

