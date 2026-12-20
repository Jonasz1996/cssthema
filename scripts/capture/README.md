# Capturing services

[Nederlands](README.nl.md)

`vastleggen.py` walks through all your services and stores, per service, everything needed to make
a CSS (and possibly JS) theme for it. The list of services comes from Nginx Proxy Manager.

Per service (folder `vastgelegd/<service>/start/`):

| file | contents |
|---|---|
| `snapshot.html` | the rendered page without scripts, including what is in shadow DOM (Home Assistant, Authentik). The CSS is in `vastgelegd/_css/` |
| `elementen.json` | which elements there are (tag, classes, role), how often, a selector and their style: color, background, border, radius, font |
| `kleuren.json` | the most used background, text and border colors |
| `info.json` | title, frameworks (Bootstrap, ExtJS, Vuetify ...), CSS variables on `:root`, CSP headers, whether `algemeen.css`/`.js` was loaded |
| `origineel.jpg` | desktop without your theme |
| `met-thema.jpg` | desktop with the theme NPM injects now |
| `mobiel.jpg` | 390 px wide, with theme |

`vastgelegd/overzicht.html` shows all services with their status and screenshots.

## Installing

On a computer with a screen (Windows, Linux or macOS), with Python 3.9 or newer:

```bash
pip install -U playwright
python -m playwright install chromium
```

Put `vastleggen.py` in an empty folder and open a terminal there. On Windows `py` also works where
it says `python` here.

## 1. Logging in (once)

```bash
python vastleggen.py login --npm http://IP-OF-NPM:81
```

- It asks for your NPM email address, password and, if you have two-step verification on, the code
  from your authenticator app. Then it fetches all proxy hosts. Password and code are not stored;
  the list is, in `diensten.json`.
- A browser opens with all your services as links. Log in to Authentik and to the apps with a
  login of their own (Proxmox, Home Assistant ...). **Not** to password vaults such as Vaultwarden.
- Done: press Enter in the terminal or close the browser. The logins stay in the folder
  `cssthema-profiel`. Share that folder with no one.

## 2. Capturing everything

```bash
python vastleggen.py alles
```

This runs without a window, three services at a time. If a service fails (time-out, empty page,
5xx from the proxy), the script tries it twice more, after 5 and 10 s (`--pogingen` sets the
number). Stopped (Ctrl+C)? Starting again continues where it was, and retries services that
failed last time. At the end there are zip parts of at most 24 MB next to the folder:
`vastgelegd-deel1.zip`, `vastgelegd-deel2.zip` ... If a part gets too big, the script starts a new
one by itself; every page is in one part with its CSS.

Do you see services with **authentik-login** or **inlogpagina** in `overzicht.html`? Then the
script only saw a login screen. Log in there with step 1 (without `--npm`) and repeat them:

```bash
python vastleggen.py login
python vastleggen.py alles --opnieuw --alleen proxmox,homeassistant
```

Capturing again (`--opnieuw`) never overwrites a good capture with a failed or empty one: if the
new one fails (status `fout`, `geen-html`, `authentik-login`, `http-5xx`) or the page is empty (no
text and no image, typically an app that had not loaded yet: status `leeg`), the previous folder
stays and the script reports "vorige behouden" (previous kept). The new capture goes to
`.start-nieuw/` first and is not included in the zips. cssthema itself also keeps the previous
snapshot on import when the new one failed or is empty.

Capturing one page also works without this script: **Services › Clone with your browser** in the
dashboard is a bookmark with the same capture script (`frontend/public/kloon/pagina.js`). That
script is copied into `vastleggen.py`: edit `pagina.js` and run `python3 scripts/capture/sync.py`.
Images and fonts the page uses are included in the snapshot; `--zonder-bestanden` leaves them out
(smaller zips).

## 3. Extra pages (optional)

The start page does not show everything: settings, dialogs, open menus. Capture those by hand:

```bash
python vastleggen.py handmatig
```

Open a page in the window, set it up the way you want (menu open, dialog open) and press Enter in
the terminal: the active tab is captured in `vastgelegd/<service>/<path>/`. `q` + Enter stops and
makes the zips again.

## 4. Sending

Upload the zip parts in the cssthema thread.

## What is and is not included

- No cookies, passwords or tokens: password fields and hidden fields are empty, CSRF tokens
  removed, filled-in fields replaced by `xxx`.
- Tokens in URLs are wiped before saving and once more when packing: the value of `token`,
  `api_key`, `X-Plex-Token`, `X-Emby-Token`, `access_token`, `sig`, `code` and the like becomes
  `xxx`, as does `user:password@` in a URL.
- Leak scan: after packing, the script checks every zip for tokens in URLs, JWTs, private keys,
  Bearer tokens and API keys (GitHub, AWS, Slack). If it finds something, it shows which file and
  what kind of secret (never the value), deletes the zip parts and stops with code 2. Check the
  file and make the zips again with `python vastleggen.py inpakken`; if it is a false alarm,
  `inpakken --lekscan-negeren`.
- The text on the pages is included, as in the screenshots. If you do not want that: `--anoniem`
  replaces all text by `xxx`, and structure and style stay. To skip a service entirely:
  `--overslaan vaultwarden,bitwarden`.
- Only the list comes from NPM: domain, whether Authentik is in front, and which theme files the
  `sub_filter` loads. The rest of your Advanced config is not stored.

## Useful options

| option | what |
|---|---|
| `--alleen a,b` / `--overslaan a,b` | only, or not, the services whose name contains that |
| `--opnieuw` | redo services that are already done |
| `--parallel 5` | more services at a time |
| `--pogingen 1` | no retries (default 3: once plus two retries) |
| `--deelgrootte 10` | smaller zip parts (default 24 MB) |
| `--zichtbaar` | `alles` with a window, to watch along |
| `--kleurschema donker` | the browser asks for a dark theme (prefers-color-scheme) |
| `--lijst diensten.txt` | instead of NPM: one URL per line |
| `--thema-host css.example.com` | if the script does not get your theme host from NPM |
| `python vastleggen.py inpakken` | only make the zip parts again (with leak scan) |
| `--lekscan-negeren` | keep the zip parts, even if the leak scan finds something |
