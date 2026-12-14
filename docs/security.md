# Security

## Reporting a vulnerability

Please **do not open a public issue** for a security problem. Use GitHub's private
vulnerability reporting: open the **Security** tab of the repository and choose
**Report a vulnerability**. Include the version (Admin › About & updates), how to reproduce it
and what an attacker could do. Only the latest release receives security fixes.

Every cssthema host also answers `/.well-known/security.txt` (RFC 9116). Set your own contact
with `SECURITY_CONTACT` (comma-separated `mailto:` or `https:` addresses) and an optional
`SECURITY_POLICY_URL`.

## What cssthema does itself

- **Sign-in** with email address, password and MFA (TOTP) for every account. Authentik (OIDC)
  can be added as an extra way to sign in; it never replaces the local login and never creates
  or links accounts by itself.
- **Roles**: Admin, Editor and Viewer. API keys have scopes and can never do more than the role
  of the person who made them.
- **The dashboard is not public**: it only answers on the host names in `DASHBOARD_HOST` and on
  the IP addresses of the machine. The API only accepts requests from `TRUSTED_PROXIES`;
  `HTTP_ALLOW_FROM` limits who may reach port 80 at all.
- **Requests from other sites are refused** (CSRF token, `Origin` and `Sec-Fetch-Site` checks).
- **Rate limits** on sign-in, the API and the public CSS.
- **Content-Security-Policy without `'unsafe-inline'`** for scripts and style blocks: nginx
  sets a fresh nonce per request. Only `style` attributes stay allowed, because the code
  editor (Monaco) draws its lines with them. The dashboard may not be framed by other sites.
- **Other headers**: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`,
  `Permissions-Policy` and `Cross-Origin-Opener-Policy`.
- **Secrets** (Authentik client secret, notification token) are stored encrypted.
- **No telemetry.** cssthema only contacts GitHub to check for new releases, and you can turn
  that off.

## What belongs to your reverse proxy

TLS, HSTS, open ports and the firewall are the same for all your apps, so they are set up once
at the reverse proxy or on the host, not in each app. cssthema does not send HSTS itself: turn
on *HSTS* for the host in Nginx Proxy Manager (SSL tab), or in the proxy you use.

## Themes and scripts

Themes and scripts that an admin publishes run inside your apps on purpose. Only give the
Admin and Editor roles to people you trust, and do not load scripts into sensitive apps such as
a password manager.
