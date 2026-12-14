# cssthema — Central CSS Theme Builder

**[Documentation](https://docs.jbogaert.be/cssthema/)**

[Nederlands](README.nl.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)

One self-hosted place to create, version and distribute custom CSS themes for every web app
behind your reverse proxy (Nginx Proxy Manager): Proxmox, Nextcloud, Immich, Home Assistant,
Grafana, UniFi, Jellyfin, Authentik, Uptime Kuma, Portainer and anything else.

![cssthema demo: themes, live editor and hosts (demo data)](docs/img/demo.gif)

```
http://192.168.1.20/                          → dashboard and editor (LAN only)
https://css.example.com/proxmox.css           → published Proxmox theme (public)
https://css.example.com/host/pve.example.com.css → everything that host gets (Hosts page)
```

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

## Quick start

**Debian 13 (no Docker)**, as root in an empty container or VM:

```bash
apt update && apt install -y git
git clone https://github.com/Jonasz1996/cssthema.git /opt/cssthema
TRUSTED_PROXIES=192.168.0.0/16 PUBLIC_BASE_URL=https://css.example.com bash /opt/cssthema/deploy/debian/install.sh
```

Replace `192.168.0.0/16` with the network of your PC, and `https://css.example.com` with the
public CSS domain your apps will load themes from. The script prints the dashboard address and a
first admin account. Full guide: [docs/ops/installatie-debian.md](docs/ops/installatie-debian.md)
(Dutch for now).

**Docker Compose**, on a host with Docker and the compose plugin:

```bash
curl -fsSL https://raw.githubusercontent.com/Jonasz1996/cssthema/main/deploy/docker/install.sh | bash
```

The script puts `docker-compose.yml` and a `.env` with random secrets in `/opt/cssthema`
(`~/cssthema` without root), starts the latest release from GHCR and prints a first admin
account. Run it again to update; your data and `.env` stay. Prefer to read it first? Download
[`deploy/docker/install.sh`](deploy/docker/install.sh), or copy
[`deploy/docker/docker-compose.yml`](deploy/docker/docker-compose.yml) and
[`env.example`](deploy/docker/env.example) by hand. Building from source:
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
