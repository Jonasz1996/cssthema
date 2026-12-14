# Changelog

All notable changes to cssthema. Versions follow [Semantic Versioning](https://semver.org/):
a database migration you cannot roll back without a backup, or a changed reverse-proxy rule, is
a new major version. Release notes of each version are the section below with its number.

## [Unreleased]

## [0.9.1] - 2026-12-14

A small release that makes the **shared theme set** easy to try: one set of `--ct-*` colour
tokens and six built-in themes that you inject into your own apps with a single reverse-proxy
block, so the user picks a theme once and every app follows. The plugin is marked
*Experimental*: names and tokens may still change before 1.0.

![Shared theme set](https://raw.githubusercontent.com/jbogaert-labs/cssthema/v0.9.1/docs/assets/screenshots/theme-set.png)

### Added

- **Demo page** at `/ct/demo.html`: a sample app built only on the `--ct-*` tokens and the
  optional `.ct-*` classes, with a theme picker. Open it from **Shared theme set › Try the demo
  page**, or proxy it into any host to see the set at work before you touch your own CSS.
- **Documentation**: a new [Shared theme set](https://docs.jbogaert.be/cssthema/theme-set/) page
  (English and Dutch): what is in the set, how to inject it with Nginx Proxy Manager or plain
  nginx `sub_filter`, the precedence rules and how to bundle the set in your own app.

### Changed

- The NPM block on the Shared theme set page now has its comments in the language of the
  dashboard (English or Dutch).
- Missing files under `/ct/` answer with an English comment.

### Upgrading

No database migration and no configuration change. Turn on the plugin under
**Admin › Plugins › Shared theme set** if it is off.

## [0.9.0] - 2026-12-14

First public release: one self-hosted place to design, version and distribute CSS themes for
every web app behind your reverse proxy. It is feature complete and runs daily on a three-node
homelab cluster; 0.9 leaves room to settle the public API and the configuration names based on
your feedback before 1.0.

![Demo](https://raw.githubusercontent.com/jbogaert-labs/cssthema/v0.9.0/docs/assets/screenshots/demo.gif)

### Highlights

- **Live editor** with a preview on a snapshot of the real app page, drafts and published
  versions, diff and rollback.
- **One reverse-proxy rule for all hosts** (Nginx Proxy Manager or plain nginx `sub_filter`);
  per host you pick the theme stack in the dashboard.
- **House style** for all apps at once, light/dark following the device, plus a theme per app.
- **Shared theme set** (`--ct-*` tokens, six built-in themes) that your own apps can use too.
- **Drift check**: a notification when an app update breaks a theme.
- **Accounts with password and MFA**; Authentik (OIDC) as an optional extra login, never a
  replacement. Roles admin, editor and viewer, API keys with scopes, audit log.
- **Plugins** you switch on or off: NPM integration, importer, palettes, contrast check, version
  detection, AI proposals, ntfy notifications, About & updates. Plugins marked *Experimental*
  may still change.
- **About & updates**: version, new releases with notes, and a one-click self-update with
  backup, health check and automatic rollback (Debian installs).
- **English and Dutch**, per user with a default per installation; a new language is one folder
  of translation files.
- **No telemetry.** The only outgoing call you did not configure yourself is the release check
  to GitHub when an admin opens About & updates.

### Install

Linux (installs Docker if needed; run again to update):

```bash
curl -fsSL https://docs.jbogaert.be/cssthema/install.sh | bash
```

Windows (PowerShell, with Docker Desktop):

```powershell
irm https://docs.jbogaert.be/cssthema/install.ps1 | iex
```

Requirements, Debian without Docker and Docker Compose by hand: see the
[installation guide](https://docs.jbogaert.be/cssthema/install/). Images:
`ghcr.io/jbogaert-labs/cssthema-web`, `-api` and `-worker`, tag `v0.9.0` (amd64 and arm64).
Want to look around first? Run `docker compose exec api cssthema-demo` for made-up themes and
hosts.

### Good to know

- The dashboard is meant for your LAN or behind your identity provider; the public CSS domain
  only serves CSS and scripts.
- Database migrations run automatically when the api starts. Make a backup before updating.
- Messages from the server (logs, CLI output) are still in Dutch; the dashboard, API errors and
  the documentation are in English and Dutch.
- Licensed under the GNU AGPL-3.0.
