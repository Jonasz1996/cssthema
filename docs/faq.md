# FAQ

**Does my app need to be changed?**
No. The reverse proxy adds one `<link>` (and optionally a script) to the page.

**Which reverse proxies work?**
Anything that can rewrite the response body, such as nginx with `sub_filter`. Nginx Proxy
Manager is documented best: paste the line from the **Hosts** page in the *Advanced* tab.

**An app looks broken after its update. What now?**
Open **Hosts › Check all**: it says per host what is wrong. Switch the host to the general theme
only, or fix the app theme in the editor.

**I lost my password.**
Debian: `cssthema-account reset <email>`. Docker:
`docker compose exec api cssthema-account reset <email>`. You get a temporary password and set
up MFA again.

**Can I add a language?**
Yes. Copy `frontend/src/locales/en` to a folder with the new language code and translate the
files. For this site, copy `website/docs/en`. See
[docs/ops/talen.md](https://github.com/jbogaert-labs/cssthema/blob/main/docs/ops/talen.md).

**Where do I report a security issue?**
Privately, as described in
[SECURITY.md](https://github.com/jbogaert-labs/cssthema/blob/main/SECURITY.md).
