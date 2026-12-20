# Themes of example.com

[Nederlands](README.nl.md)

This folder holds the themes that cssthema serves on css.example.com. Upload them in the
dashboard (*Import* > *Upload*, a zip of the folder works too) and choose:

- *Publish*: **Yes, publish**. With *Default* a `.css` only becomes a draft, and a draft is given
  to no host at all: the bundle on *Hosts* then reports `"alg-kern" not found`.
- *If the slug already exists*: **New version of the existing theme**. Otherwise a second upload
  makes copies (`alg-kern-2` ...) and the hosts stay on the old version.

Every `.css` becomes a theme in the database (with versions), every `.js` a script. On the
**Hosts** page you link both to a host separately: themes (CSS) set the look and colors,
scripts (JS) add the effects.

| Path | What |
|---|---|
| `algemeen.css`, `algemeen.js` | The general theme (style of allow and aiverslag) with the network background that follows the mouse. Works on any app, but is large (about 470 KB) and slow in big apps (see *Modules*). |
| `apps/alg-<app>.css` | Per-app additions; load after the general theme or the modules. |
| `modules/alg-*.css` | `algemeen.css` in pieces, so an app only loads what it needs (30 to 130 KB, usually about 50 KB, instead of 470 KB). |
| `varianten/alg-var-*.css` | 46 dark color variants (Nord, Dracula, Catppuccin, Gruvbox, Ocean, Tokyo Night, Solarized, One Dark, Monokai, Rosé Pine, Everforest, Kanagawa, Ayu, GitHub, Material, Night Owl, Palenight, Horizon, Cobalt2, Zenburn, Oxocarbon, Poimandres, Flexoki, Synthwave, Cyberpunk, Matrix, Amber, Forest, Sunset, Sakura, Volcano, Amethyst, Ice, OLED, Cosmos, Northern lights, Christmas, Desert, Storm, Coffee, Midnight, Coral, Ruby, Lime, Circuit board, Halloween): only the `--alg-*` tokens. `alg-var-auto` is light when the device is set to light (dark otherwise), `alg-var-licht` is always light; they also make the house style light. |
| `huisstijl/` | The house style (style of the homepage): base `huisstijl.css` plus `hs-<app>.css` for Proxmox, PBS, OPNsense, Authentik, NPM, Uptime Kuma, Vault-X, media and ClusterForge. Put it on every host with the *House style on all hosts* button on the *Hosts* page; explained in [huisstijl/README.md](huisstijl/README.md). |
| `eigen/` | Own themes for my own apps (Vault-X, ClusterForge, media, Lokale AI, ModLab, pentest), with the same palettes as `eigen-var-*` in `eigen/varianten/`: standalone, without `algemeen.css`, with `eigen-gloed.js` and `algemeen.js` as JS overlay; explained in [eigen/README.md](eigen/README.md). |
| `effecten/eff-*.js` | 22 JS effects that follow the mouse (snow, stars, matrix rain, fireflies, bubbles, blossom, northern lights, synthwave grid, hexagons, sparks, rain, cursor trail, tilting cards, spotlight, fireworks, fish, waves, circuit traces, radar, flow, fog, compass needles), one script each, next to the network; explained in [effecten/README.md](effecten/README.md). |
| `hosts-modules.conf` | The light stack of modules per host, to import on the *Hosts* page. |

## Modules

`algemeen.css` stays the source. Change that file and rebuild the modules with
`python scripts/themes/modules.py`. CI checks with `--check` that they match and that every name
in `hosts-modules.conf` exists.

- `alg-kern`: tokens, base, forms, tables, helper classes. Always first.
- `alg-fw-<framework>`: `bootstrap`, `tabler`, `adminlte`, `material`, `vue`, `bulma`, `overig`
  (Fomantic/Semantic UI, PatternFly, Ant Design) or `extjs` (Proxmox). Tabler and AdminLTE go on
  top of `bootstrap`.
- `alg-app-<app>`: the block of one app from `algemeen.css` (for example `alg-app-nextcloud`).

Order for a host: `alg-kern`, frameworks, `alg-app-*`, then `alg-<app>` from `apps/`.

Why not simply `algemeen.css` everywhere: it recognises each app by its `<head>`
(`html:has(> head > meta[...])`) and Bulma by the page (`body:has(...)`). With such a `:has()`
over the whole document the browser recalculates the whole page on every DOM change: 75 to
200 ms per new line in a log window or list of 6000 elements (Dozzle, Proxmox, Uptime Kuma). An
`alg-app-*` module only goes to the host of that app and `alg-fw-bulma` only to Bulma apps; there
the recognition is unnecessary and `modules.py` replaces it with `:not(...)`, with the same
specificity. With the modules the same change costs 0.1 to 2 ms.

## One rule for all hosts

On the *Hosts* page you link, per host name, which themes and scripts it gets; `*` applies to
every host without a link of its own. Every proxy host in NPM gets the same rule under
**Advanced** (the page shows it with your `PUBLIC_BASE_URL`; see
[docs/reverse-proxy.md](../docs/reverse-proxy.md)):

```nginx
# cssthema: same rule in every proxy host
sub_filter '</head>' '<link rel="stylesheet" href="https://css.example.com/host/$host.css"><script src="https://css.example.com/host/$host.js" defer></script></head>';
sub_filter_once on;
set $ct_ae $http_accept_encoding;
if ($http_accept ~* "text/html") { set $ct_ae ""; }
more_set_input_headers "Accept-Encoding: $ct_ae";
# /cssthema
```

If an app refuses stylesheets from another domain (CSP with `style-src 'self'`, for example
Vaultwarden, qBittorrent, Pi-hole), use the own-domain variant in that proxy host. It passes the
theme files through under `/alg-thema/`, GET only and without cookies, and by default **without
script**: that way a password vault never gets JavaScript from cssthema on its own domain.

```nginx
# cssthema: same rule in every proxy host (own domain, CSS only)
sub_filter '</head>' '<link rel="stylesheet" href="/alg-thema/host/$host.css"></head>';
sub_filter_once on;
set $ct_ae $http_accept_encoding;
if ($http_accept ~* "text/html") { set $ct_ae ""; }
more_set_input_headers "Accept-Encoding: $ct_ae";
location ^~ /alg-thema/ {
    limit_except GET HEAD { deny all; }
    proxy_set_header Cookie "";
    proxy_set_header Authorization "";
    proxy_connect_timeout 2s;
    proxy_read_timeout 5s;
    proxy_ssl_server_name on;
    proxy_pass https://css.example.com/;
}
# /cssthema
```

If you still want the network (or an effect) on an app that refuses scripts from another domain
(Portainer, which only refuses the script; also qBittorrent and Pi-hole, which refuse the
stylesheet too), use the variant *(own domain, CSS and script)* from the *Hosts* page: the same
rules, with `<script src="/alg-thema/host/$host.js" defer></script>` in the `sub_filter` as
well. Never on a password vault or another app where you type secrets.

### Never the rule

| Host | Why |
|---|---|
| the dashboard (`cssthema.example.com`, `DASHBOARD_HOST`) | a theme or script can break or take over the dashboard itself |
| `css.example.com` (the host of `PUBLIC_BASE_URL`) | serves the files itself |
| Authentik (`authentik.example.com`) and the NPM admin pages (`nginx.example.com`, `nginx01.example.com`) | the login of all your apps and the management of all hosts; put them in `EXCLUDED_HOSTS` |
| `allow.example.com`, `aiverslag.example.com` | draw their own network and have their own style; if they get the rule anyway, turn their link off on *Hosts* |

For the dashboard, the host of `PUBLIC_BASE_URL` and `EXCLUDED_HOSTS` cssthema also returns an
empty bundle itself (*off*), even if the rule is there by mistake.

### The `*` link

`*` applies to every host without a link of its own (at example.com about 35 hosts, among them
photoprism, guacamole, stirlingpdf and sftpgo). On import `hosts-modules.conf` sets it (the first
link in the file) to this stack, in this order, with script `algemeen`:

`alg-kern`, `alg-fw-bootstrap`, `alg-fw-tabler`, `alg-fw-adminlte`, `alg-fw-material`, `alg-fw-vue`,
`alg-fw-overig`

That is `algemeen.css` without the app blocks, without Bulma (which without recognition would also
hit ordinary `.box` and `.button` classes) and without ExtJS (Proxmox only, and those hosts have a
rule of their own). About 210 KB instead of 470 KB, and no `:has()` over the whole document. Do
not set `*` to `algemeen`: every app without a link of its own would become slow. Give a Bulma
app its own link with `alg-fw-bulma` added.

You import `hosts-modules.conf` on the *Hosts* page (*Import*). The stacks were checked by
rendering the captured pages (`vastleggen.py`) with the modules and with the full `algemeen.css`:
pixel-identical. Usually that was only the login page. If an app looks different after logging
in, add the missing `alg-fw-*` (or put that host on the stack of `*` plus its `alg-app-*` and
`alg-<app>`). Grafana and Gitea were not captured (the app was down or behind Authentik) and are
therefore listed as they are.

## Color variants

A variant only changes the colors (the `--alg-*` tokens) and loads **last**. On the *Hosts* page
you put it at the bottom of a host's list, or on `*` for every host without a link of its own,
or simply pick it in the **Color** column. For example `alg-kern`, `alg-fw-bootstrap`,
`alg-portainer`, `alg-var-nord`.

The files come from `scripts/themes/varianten.py` (change the colors there and run the script; CI
checks with `--check`). The same script makes the `eigen-var-*` for the own themes from the same
palettes (`eigen/varianten/`). The script keeps text, links, buttons and status areas at a
contrast of at least 4.5:1. The network of `algemeen.js` stays grey with every variant; to color
it anyway: `:root { --alg-netwerk-kleur: 136, 192, 208; }` (r, g, b). Fonts and other files in a
theme: use an absolute URL (`https://css.example.com/inter.woff2`), because in
`/host/<host>.css` a relative URL points to `/host/`.

## Effects

Effects are scripts, separate from the color: pick the look with a theme or variant, and add
an effect on *Hosts* as a script (for example `eff-sneeuw`, snow). They come on top of the
network of `algemeen.js`, which stays. Which ones there are, what they do with the mouse and
how to adjust them: [effecten/README.md](effecten/README.md).

## Test

`cd frontend && pnpm e2e:themes` loads `algemeen.css`, every `apps/alg-*.css`, `algemeen.js` and
every `effecten/eff-*.js` on a test page (like NPM's sub_filter) and fails on a console error, a
JavaScript error, a missing network canvas (except where the app theme sets `--alg-netwerk: 0`)
or an effect that does not draw. A new `alg-<app>.css` or effect is tested automatically.
