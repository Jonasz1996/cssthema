# Configuration

Settings are environment variables: in `.env` next to `compose.yaml` (Docker) or in
`/etc/cssthema/cssthema.env` (Debian). Restart after a change: `docker compose up -d` or
`systemctl restart cssthema-api cssthema-worker`. Many settings can also be changed in the
dashboard under **Admin**; an environment variable always wins over the dashboard.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PUBLIC_BASE_URL` | `http://localhost:8080` | Address your apps load the CSS from (https, no trailing slash). |
| `DASHBOARD_HOST` | `localhost` | Host name(s) of the dashboard. Other host names only get CSS and scripts. The dashboard is always reachable on the IP of the host. |
| `TRUSTED_PROXIES` | `172.16.0.0/12` | Networks that may use the dashboard and the API: your reverse proxy and/or the network of your PC. |
| `EXCLUDED_HOSTS` | empty | Hosts that never get a theme, such as your identity provider. |
| `AUTH_MODE` | `lokaal` (install scripts) | `lokaal` = accounts with password + MFA (Authentik can be added on top). `geen` = no login, for testing only. |
| `DEFAULT_LANGUAGE` | `en` | Language for new users and the login screen (`en`, `nl`). |
| `SECRET_KEY` | generated | Signs sessions. Keep it secret; changing it logs everyone out. |
| `ENCRYPTION_KEY` | empty | Encrypts secrets stored in the database. Empty = derived from `SECRET_KEY`. |
| `HTTP_PORT` | `8080` | Docker only: port on the host. |
| `UPDATE_REPO` | this repository | `owner/name` on GitHub for the release check. |
| `DOCS_URL`, `SPONSOR_URL`, `COFFEE_URL` | empty | Links on **About & updates**. Empty: the project defaults (GitHub Sponsors and Buy me a coffee). Switch the *About & updates* plugin off to hide them. |
| `NTFY_URL`, `NTFY_TOPIC`, `NTFY_TOKEN` | empty | Notifications via ntfy (plugin). Empty = off. |
| `ANTHROPIC_API_KEY` | empty | Optional AI suggestions in the editor. Empty = off. |
| `BUNDLED_THEMES` | `true` | On startup, publish every bundled theme (`alg-*`, `alg-var-*`, `eigen-*`, `eigen-var-*`, house style) and script (`algemeen.js`, `eigen-gloed.js`, `eff-*.js`) that does not exist yet, so they can be picked on **Hosts** right away. Each name only once: a deleted theme does not come back. `false` = off. |

The full list with comments is in
[`deploy/docker/env.example`](https://github.com/jbogaert-labs/cssthema/blob/main/deploy/docker/env.example).

## Authentik (optional)

Authentik is an extra way to log in, never a replacement: the local login always keeps working,
and an account is only linked when the user does so in **My account**. Set it up under
**Admin › Authentik**.
