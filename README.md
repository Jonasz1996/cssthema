# cssthema — Central CSS Theme Builder

cssthema gives every self-hosted web app behind your reverse proxy one look: design a theme once,
with a live preview of the real app, and the proxy injects it into every app.

**[Documentation](https://docs.jbogaert.be/cssthema/)** · [💬 Questions & ideas](https://github.com/orgs/jbogaert-labs/discussions) · [☕ Buy me a coffee][bmc]

<!-- Fill in the Buy Me a Coffee page on the next line (one URL, nothing else). -->
[bmc]: https://buymeacoffee.com/BMC_LINK

**Linux with Docker** (installs Docker if needed, sets up `/opt/cssthema`; run again to update):

```bash
curl -fsSL https://docs.jbogaert.be/cssthema/install.sh | bash
```

**Windows** (PowerShell, with Docker Desktop; installs in `%USERPROFILE%\cssthema`):

```powershell
irm https://docs.jbogaert.be/cssthema/install.ps1 | iex
```

## Requirements

Measured on fresh test installs (Debian 13 container, at rest after install and setup):
cssthema itself uses about 90 MB RAM and 1.0–1.4 GB disk. Minimum is that plus a margin;
recommended is comfortable with real data and users.

### Without optional parts

Themes, editor, publishing and the Hosts page; plugins off, no demo data.

|  | Minimum | Recommended |
|---|---|---|
| CPU | 1 core, 64-bit (amd64 or arm64) | 1 core |
| RAM, Debian without Docker (measured) | 256 MB | 512 MB |
| RAM, Linux with Docker (estimated) | 512 MB | 1 GB |
| RAM, Windows with Docker Desktop | 4 GB | 8 GB |
| Disk (free), Debian without Docker (measured) | 2 GB | 5 GB |
| Disk (free), Linux with Docker (estimated) | 3 GB | 5 GB |
| Disk (free), Windows with Docker Desktop | 10 GB | 20 GB |
| Software | Linux with Docker Engine and Docker Compose 2.20, Debian 12/13 without Docker, or Windows 10/11 (64-bit) with Docker Desktop | Current Docker release on Debian 12/13 or Ubuntu 24.04 LTS |

### With everything

All plugins on (NPM integration, importer, palettes, AI proposals, theme set, ntfy
notifications, About & updates), demo data, and real use: dozens of apps with snapshots,
screenshots, versions and backups.

|  | Minimum | Recommended |
|---|---|---|
| CPU | 1 core | 2 cores |
| RAM, Debian without Docker | 512 MB | 1 GB |
| RAM, Linux with Docker (estimated) | 1 GB | 2 GB |
| RAM, Windows with Docker Desktop | 4 GB | 8 GB |
| Disk (free), Debian without Docker | 5 GB | 10 GB |
| Disk (free), Linux with Docker (estimated) | 5 GB | 10 GB |
| Disk (free), Windows with Docker Desktop | 10 GB | 20 GB |

Notes:

- **Docker is estimated, not measured.** Under Docker, PostgreSQL, Redis and nginx run as their
  own containers next to the api and worker, plus the Docker engine itself: count on roughly
  200–300 MB more RAM and 1 GB more disk (images) than without Docker.
- **Windows**: Docker Desktop runs a Linux VM (WSL 2) and has its own minimum of 4 GB RAM,
  whatever cssthema needs.
- **First install and updates on Debian without Docker** build the dashboard on the host:
  that needs about 2 GB free RAM (RAM plus swap) for a few minutes. The Docker installs download
  ready-made images and build nothing.
- **ClusterForge (3 nodes)**: per node the same as Debian without Docker, plus PostgreSQL with
  Patroni (about 150–250 MB; 210 MB measured per node).
- **Capture tooling** (`vastleggen.py` with Playwright and Chromium) runs on your own PC, not on
  the server: about 1 GB disk and 0.5 GB RAM while capturing.
- **Local AI** for the AI proposals is not included: the model decides the RAM/VRAM (for example
  qwen3:0.6b about 0.5 GB, 8B models about 5–6 GB).

The install scripts check the values of *Without optional parts* first: below the minimum they
stop, between minimum and recommended they warn. Read them before running:
[`docs/install.sh`](docs/install.sh), [`docs/install.ps1`](docs/install.ps1).

[Nederlands](README.nl.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)

![cssthema demo: themes, live editor and hosts (demo data)](docs/img/demo.gif)

```
http://192.0.2.20:8080/                       → dashboard and editor (LAN only)
https://css.example.com/proxmox.css           → published Proxmox theme (public)
https://css.example.com/host/pve.example.com.css → everything that host gets (Hosts page)
```

Works with Nginx Proxy Manager and any app behind it: Proxmox, Nextcloud, Immich, Home Assistant,
Grafana, UniFi, Jellyfin, Authentik, Uptime Kuma, Portainer and anything else.

## Features

- **Live editor** (Monaco) with a preview on a snapshot of the real app page, versions, diff and rollback.
- **Publishing** with ETag/caching, a draft/published split and an audit log.
- **One reverse-proxy rule for all hosts**: per host you pick the theme stack in the dashboard.
- **House style** for all apps at once, light/dark following the device.
- **Drift check**: a notification when an app update breaks a theme.
- **Sign-in** with local accounts + MFA, optionally Authentik (OIDC) as an extra way in; RBAC (admin, editor, viewer), API keys.
- **Plugins** you switch on or off in *Admin › Plugins*: NPM integration, importer, palettes, AI proposals, ntfy notifications, *About & updates*, …
- **About & updates**: version, releases with notes, and a one-click self-update with backup, health check and automatic rollback (installations without ClusterForge).
- **English and Dutch**, per user and per installation; adding a language is adding a folder.
- **Backups** with a restore test.

| | |
|---|---|
| ![Dashboard](docs/img/dashboard.jpg) | ![Hosts](docs/img/hosts.jpg) |
| ![Themes](docs/img/themes.jpg) | ![Editor](docs/img/editor.jpg) |
| ![About & updates](docs/img/about-updates.jpg) | |

## Other ways to install

**Debian 13 without Docker** (nginx, PostgreSQL and Redis directly on the host, no containers),
as root in an empty LXC container or VM. This is a different script from the Docker one-liner
above: it installs git, downloads cssthema into `/opt/cssthema` (branch `main`) and sets
everything up. Run the same line again to update.

```bash
curl -fsSL https://raw.githubusercontent.com/Jonasz1996/cssthema/main/deploy/debian/install.sh | TRUSTED_PROXIES=192.0.2.0/24 PUBLIC_BASE_URL=https://css.example.com bash
```

Replace `192.0.2.0/24` with the network of your PC (who may use the dashboard), and
`https://css.example.com` with the public CSS domain your apps will load themes from.

- The dashboard is on `http://<IP of the container>/`, LAN only, without a reverse proxy.
  `DASHBOARD_HOST=cssthema.example.com` is only needed when you also open it through a name in
  your reverse proxy. The public CSS domain never serves the dashboard.
- At the end the script prints a first admin account (`admin@cssthema`, or `ADMIN_EMAIL=you@example.com`
  in front of `bash`) with a one-time password. At the first sign-in you choose your own password
  and set up MFA.
- Prefer to read the script first: [`deploy/debian/install.sh`](deploy/debian/install.sh).

**Docker Compose by hand:** put [`compose.yaml`](compose.yaml) and a `.env` (see
[`deploy/docker/env.example`](deploy/docker/env.example)) in one folder and run
`docker compose up -d`. Building from source:
`docker compose -f docker/compose/docker-compose.yml --env-file .env up -d --build`.

**ClusterForge:** use the cssthema template (high availability on three nodes); updates go
through ClusterForge, never through the self-update.

## Documentation

The user guide (install, configuration, updating, backup, security, privacy, FAQ) is online at
**[docs.jbogaert.be/cssthema](https://docs.jbogaert.be/cssthema/)**. The source is in
[`docs/`](docs/index.md): `page.md` in English, `page.nl.md` in Dutch, built with MkDocs
(`pip install -r requirements-docs.txt && mkdocs serve`).

## Updating

*Admin › About & updates* shows new releases and how this installation is updated:
the self-update button (install.sh), the exact ClusterForge steps, or the Docker command.
Details: [docs/ops/over-en-updates.md](docs/ops/over-en-updates.md).

## Configuration

Everything is set with environment variables (see [.env.example](.env.example)) or in the
dashboard. Commonly used: `PUBLIC_BASE_URL`, `TRUSTED_PROXIES`, `DASHBOARD_HOST`, `AUTH_MODE`,
`DEFAULT_LANGUAGE`, `UPDATE_REPO`, `DOCS_URL`, `COFFEE_URL`, `NTFY_URL`.

## Privacy

cssthema has **no telemetry**. The only outgoing request it makes on its own is the release
check of the *About & updates* plugin (to the GitHub API of the configured repository, without
any data about your installation), and only when an admin opens that page. Switch the plugin off
to stop it. Optional integrations (Authentik, ntfy, AI proposals) only talk to the addresses you
configure.

## Development

```bash
make install            # backend (uv) and frontend (pnpm)
make dev                # dev stack with hot reload
make lint typecheck test
make test-e2e           # Playwright against the production build
```

| Folder | Contents |
|---|---|
| `backend/` | FastAPI API and arq worker (Python 3.12/3.13, SQLAlchemy 2, Alembic) |
| `frontend/` | React 19 + TypeScript SPA (Vite, Tailwind, TanStack Query) |
| `docker/` | Dockerfiles, nginx configuration, compose files |
| `deploy/` | Installation without Docker (`deploy/debian/`), Authentik blueprint |
| `themes/` | House style, modules and per-app themes |
| `docs/` | Design and operations guides |

See [CONTRIBUTING.md](CONTRIBUTING.md). Screenshots are made with demo data:
`SCREENSHOTS=1 pnpm e2e tests/e2e/screenshots.spec.ts` (in `frontend/`).

## License

The license is still to be chosen; until then all rights are reserved.

## About this project

Built by a sysadmin as a homelab hobby, developed with the help of AI (Claude) and tested daily on a multi-node Proxmox cluster.
