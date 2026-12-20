# House style

[Nederlands](README.nl.md)

One house style for all hosts, in the style of the homepage (www.example.com): a dark radial
gradient with the network of `algemeen.js`, #242424 cards with rounded corners, lighter tiles,
headings in CAPITALS, light grey buttons with a glow, Courier New.

| File | For | Stack on the host |
|---|---|---|
| `huisstijl.css` | base, tokens only: every module draws with them | right after `alg-kern` |
| `hs-proxmox.css` | Proxmox VE (proxmox100/150/200) | `alg-kern`, `huisstijl`, `alg-fw-extjs`, `alg-proxmox`, `hs-proxmox` |
| `hs-proxmox-backup.css` | Proxmox Backup Server | ... `alg-proxmox-backup`, `hs-proxmox`, `hs-proxmox-backup` |
| `hs-opnsense.css` | OPNsense (firewall) | ... `alg-opnsense`, `hs-opnsense` |
| `hs-authentik.css` | Authentik | **not through the rule**: paste it in Authentik under *System > Brands > Custom CSS* |
| `hs-nginx-proxy-manager.css` | NPM admin (nginx, nginx01) | **not through the rule**: with Stylus in your browser (explained in the file) |
| `hs-uptime-kuma.css` | Uptime Kuma | ... `alg-uptime-kuma`, `hs-uptime-kuma` |
| `hs-vaultx.css` | Vault-X | ... `alg-vaultx`, `hs-vaultx`, **no script** |
| `hs-media.css` | Plex, Jellyfin, Emby, Tautulli, Jellyseerr, Overseerr | ... `alg-<app>`, `hs-media` |
| `hs-clusterforge.css` | ClusterForge (not captured yet: broad rules) | stack of `*`, `hs-clusterforge` |
| `hs-www.css` | the homepage itself | `alg-kern`, `huisstijl`, `alg-www`, `hs-www` |

## Putting it on every host

More: [docs/themes.md](../../docs/themes.md).

Dashboard, *Hosts* page, **House style on all hosts** button. It first does a dry run: per host
what changes (`+name` new, `−name` removed, scripts), which themes will still be published from
this folder and what is missing. Nothing changes until **Apply**. Clicking again changes
nothing more (the button first removes `huisstijl` and `hs-*` and then puts them in place).

**All hosts from NPM:** *Hosts* → **From NPM**: log in with your NPM account (address of the
admin page, email, password, then the code from your authenticator app). You see every proxy
host and whether the cssthema rule is in it (*rule*, *old rule*, *no rule*). With **House style
dry run with these hosts** the button includes those hosts too: that way, for example, a
Jellyfin that was not in cssthema yet gets a link right away. Read only: nothing changes in NPM,
and cssthema does not store your password, code or token (not in the logs either).

What the button does (`backend/src/cssthema/domain/huisstijl.py`):

- Hosts: every link of its own, every host from `themes/hosts-modules.conf` (those without a
  link get one) and every service on the *Services* page with a house-style app (for example
  jellyfin).
- `huisstijl` comes after `alg-kern` (or after `algemeen`); without both, `alg-kern` and
  `huisstijl` go first. `algemeen` (the full, slow stylesheet) is never added, not on `*` either.
- A recognised app gets its `hs-*` at the end, Proxmox and PBS also `alg-fw-extjs`.
- Vaultwarden and Vault-X get no script.
- Skipped, with a reason: Authentik, NPM admin, allow/aiverslag/cssthema, hosts in
  `EXCLUDED_HOSTS` or `DASHBOARD_HOST`, a link that is off or deliberately empty.
- If a theme is missing on the server (no file in css-files and not published), the button
  publishes it from `themes/huisstijl`, `themes/modules`, `themes/apps`, `themes/varianten`,
  `themes/eigen` or `themes/eigen/varianten`, and a script (`algemeen.js`, `eigen-gloed.js`, an
  effect from `themes/effecten`) to css-files. A theme that already exists is left alone (also
  if you changed it in the editor).

To change a color or shape for all apps at once: open the `huisstijl` theme in the editor and
change the tokens at the top (`--hs-kaart`, `--hs-knop`, `--hs-kop` ...).

Tested on the captured login pages (Proxmox, PBS, OPNsense, Uptime Kuma, Vault-X, Tautulli, NPM,
homepage), without network or icons. Authentik, Jellyfin and ClusterForge were not tested on
screen (shadow DOM, offline, not captured).
