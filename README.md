<p align="center">
  <img src="docs/assets/logo.svg" alt="cssthema" width="96">
</p>

<h1 align="center">cssthema</h1>

<p align="center">
  <b>One look for all your self-hosted web apps: manage themes and colour palettes in one place and apply them to every service behind your reverse proxy.</b><br>
  English · <a href="README.nl.md">Nederlands</a>
</p>

<p align="center">
  <a href="https://github.com/jbogaert-labs/cssthema/releases"><img src="https://img.shields.io/github/v/release/jbogaert-labs/cssthema?include_prereleases" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/jbogaert-labs/cssthema" alt="License"></a>
  <!-- Activated after the security test round:
  <a href="https://scorecard.dev/viewer/?uri=github.com/jbogaert-labs/cssthema"><img src="https://api.scorecard.dev/projects/github.com/jbogaert-labs/cssthema/badge" alt="OpenSSF Scorecard"></a>
  <a href="https://github.com/jbogaert-labs/cssthema/actions/workflows/codeql.yml"><img src="https://github.com/jbogaert-labs/cssthema/actions/workflows/codeql.yml/badge.svg" alt="CodeQL"></a>
  <a href="https://www.bestpractices.dev/projects/PROJECT_ID"><img src="https://www.bestpractices.dev/projects/PROJECT_ID/badge" alt="OpenSSF Best Practices"></a>
  -->
</p>

<p align="center">
  <a href="https://docs.jbogaert.be/cssthema/"><b>📖 Documentation</b></a> ·
  <a href="https://github.com/orgs/jbogaert-labs/discussions">💬 Questions &amp; ideas</a> ·
  <a href="https://github.com/sponsors/Jonasz1996">💖 Sponsor</a> ·
  <a href="https://buymeacoffee.com/jbogaertlabs">☕ Buy me a coffee</a>
</p>

<p align="center">
  <img src="docs/assets/screenshots/dashboard.png" alt="cssthema dashboard" width="900">
</p>

<details>
<summary>More screenshots</summary>

| | |
|---|---|
| ![Themes](docs/assets/screenshots/themes.png) | ![Palettes](docs/assets/screenshots/palettes.png) |
| ![Hosts](docs/assets/screenshots/hosts.png) | ![Services](docs/assets/screenshots/services.png) |

</details>

> [!WARNING]
> **Early stage.** cssthema styles my own homelab every day, but themes for third-party apps can break when those apps update. Expect breaking changes before v1.0.

## Key features

- **Themes and palettes**: build a theme once, switch colours for all your apps at the same time.
- **Per host or service**: choose which apps get which theme, and keep exceptions.
- **Works with your reverse proxy**: the theme is injected via Nginx Proxy Manager (bulk script included), no changes to the apps themselves.
- **Import** existing themes and CSS.
- **Users and roles**, local login with MFA, SSO (OIDC) as an optional extra.
- **Lightweight**: cssthema itself uses about 90 MB RAM.
- English and Dutch interface, built-in **About &amp; updates**.

## Quick start

**Linux** (Debian, Ubuntu, Proxmox LXC, … with or without Docker installed):
```bash
curl -fsSL https://docs.jbogaert.be/cssthema/install.sh | bash
```

**Windows** (PowerShell, Docker Desktop):
```powershell
irm https://docs.jbogaert.be/cssthema/install.ps1 | iex
```

The script checks your system, offers to install Docker, creates a `.env` with random secrets and starts cssthema.
Running the same command again updates it; your `.env` is never overwritten.
Then open the URL it prints and sign in with the first admin account it shows (one-time password); you then choose your own password and set up MFA.

## Requirements

| | Minimum | Recommended |
|---|---|---|
| CPU | 1 core (amd64 or arm64) | 1 core |
| RAM | 512 MB (256 MB on Debian without Docker) | 1 GB (512 MB on Debian without Docker) |
| Disk | 3 GB (2 GB on Debian without Docker) | 5 GB |
| Software | Docker with Compose 2.20+ | a reverse proxy, e.g. Nginx Proxy Manager |

Without optional parts. With all plugins and real use, and on Windows (Docker Desktop needs 4 GB RAM), see [Installation](https://docs.jbogaert.be/cssthema/install/).

## Other ways to install

- **Docker Compose by hand**: download [`compose.yaml`](compose.yaml) and [`deploy/docker/env.example`](deploy/docker/env.example) (save it as `.env`), fill in the secrets, `docker compose up -d`. See [Installation](https://docs.jbogaert.be/cssthema/install/).
- **High availability with ClusterForge**: install cssthema as an app on a 3-node ClusterForge cluster. See [ClusterForge](https://github.com/jbogaert-labs/clusterforge).

## Documentation

[Installation](https://docs.jbogaert.be/cssthema/install/) ·
[Reverse proxy](https://docs.jbogaert.be/cssthema/reverse-proxy/) ·
[Themes](https://docs.jbogaert.be/cssthema/themes/) ·
[Updating](https://docs.jbogaert.be/cssthema/updating/) ·
[Security](https://docs.jbogaert.be/cssthema/security/)

## Security

Found a vulnerability? Please **do not** open a public issue. Report it privately as described in [SECURITY.md](SECURITY.md).

## Support the project

cssthema is free. If it helps you, you can [💖 sponsor me on GitHub](https://github.com/sponsors/Jonasz1996) or [☕ buy me a coffee](https://buymeacoffee.com/jbogaertlabs). It keeps the updates coming.

## About this project

Built by a sysadmin as a homelab hobby, developed with the help of AI (Claude) and tested daily on a multi-node Proxmox cluster.
The code is largely "vibe-coded" with Claude: I design, test and run it, the AI writes most of the code. Review it like you would any young project before trusting it with important data.

## License

[GNU AGPL-3.0](LICENSE). You may use, change and share it; if you offer a modified version as a service, you must share your changes too. This covers everything in this repository, including the scripts, extensions and clients.
