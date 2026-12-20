# Huisstijl

[English](README.md)

Eén huisstijl voor alle hosts, in de stijl van de homepage (www.example.com): donker radiaal
verloop met het netwerk van `algemeen.js`, kaarten #242424 met ronde hoeken, lichtere tegels,
koppen in HOOFDLETTERS, lichtgrijze knoppen met gloed, Courier New.

| Bestand | Voor | Stapel op de host |
|---|---|---|
| `huisstijl.css` | basis, alleen tokens: elke module tekent ermee | direct na `alg-kern` |
| `hs-proxmox.css` | Proxmox VE (proxmox100/150/200) | `alg-kern`, `huisstijl`, `alg-fw-extjs`, `alg-proxmox`, `hs-proxmox` |
| `hs-proxmox-backup.css` | Proxmox Backup Server | ... `alg-proxmox-backup`, `hs-proxmox`, `hs-proxmox-backup` |
| `hs-opnsense.css` | OPNsense (firewall) | ... `alg-opnsense`, `hs-opnsense` |
| `hs-authentik.css` | Authentik | **niet via de regel**: plakken in Authentik bij *System > Brands > Custom CSS* |
| `hs-nginx-proxy-manager.css` | NPM-beheer (nginx, nginx01) | **niet via de regel**: met Stylus in je browser (uitleg in het bestand) |
| `hs-uptime-kuma.css` | Uptime Kuma | ... `alg-uptime-kuma`, `hs-uptime-kuma` |
| `hs-vaultx.css` | Vault-X | ... `alg-vaultx`, `hs-vaultx`, **geen script** |
| `hs-media.css` | Plex, Jellyfin, Emby, Tautulli, Jellyseerr, Overseerr | ... `alg-<app>`, `hs-media` |
| `hs-clusterforge.css` | ClusterForge (nog niet vastgelegd: brede regels) | stapel van `*`, `hs-clusterforge` |
| `hs-www.css` | de homepage zelf | `alg-kern`, `huisstijl`, `alg-www`, `hs-www` |

## Op alle hosts zetten

Uitleg: [docs/themes.nl.md](../../docs/themes.nl.md).

Dashboard, pagina *Hosts*, knop **Huisstijl op alle hosts**. Die doet eerst een droge run: per host
wat er verandert (`+naam` nieuw, `−naam` weg, scripts), welke thema's nog gepubliceerd worden uit
deze map en wat ontbreekt. Pas na **Toepassen** verandert er iets. Opnieuw klikken verandert niets
meer (de knop haalt `huisstijl` en `hs-*` eerst weg en zet ze dan op hun plaats).

**Alle hosts uit NPM:** *Hosts* → **Uit NPM**: log in met je NPM-account (adres van de beheerpagina,
e-mail, wachtwoord, dan de code uit je authenticator-app). Je ziet elke proxy host met of de
cssthema-regel erin staat (*regel*, *oude regel*, *geen regel*). Met **Huisstijl-droge run met deze
hosts** neemt de knop ook die hosts mee: zo krijgt bv. een Jellyfin die nog nergens in cssthema
stond meteen een koppeling. Alleen lezen: in NPM verandert niets, en cssthema bewaart je
wachtwoord, code en token niet (ook niet in de logs).

Wat de knop doet (`backend/src/cssthema/domain/huisstijl.py`):

- Hosts: elke eigen koppeling, elke host uit `themes/hosts-modules.conf` (die zonder koppeling
  krijgen er een) en elke dienst van de pagina *Diensten* met een huisstijl-app (bv. jellyfin).
- `huisstijl` komt na `alg-kern` (of na `algemeen`); zonder beide komen `alg-kern` en
  `huisstijl` vooraan. `algemeen` (de volledige, trage stylesheet) komt er nooit bij, ook niet op `*`.
- Een herkende app krijgt haar `hs-*` achteraan, Proxmox en PBS ook `alg-fw-extjs`.
- Vaultwarden en Vault-X krijgen geen script.
- Overgeslagen, met reden: Authentik, NPM-beheer, allow/aiverslag/cssthema, hosts in
  `EXCLUDED_HOSTS` of `DASHBOARD_HOST`, een koppeling die uit staat of bewust leeg is.
- Ontbreekt een thema op de server (geen bestand in css-files en niet gepubliceerd), dan publiceert
  de knop het uit `themes/huisstijl`, `themes/modules`, `themes/apps`, `themes/varianten`,
  `themes/eigen` of `themes/eigen/varianten`, en een script (`algemeen.js`, `eigen-gloed.js`,
  een effect uit `themes/effecten`) naar css-files. Een thema dat al bestaat, laat hij met rust (ook als je het in de
  editor aanpaste).

Een kleur of vorm voor alle apps tegelijk aanpassen: in de editor het thema `huisstijl` openen en de
tokens bovenaan veranderen (`--hs-kaart`, `--hs-knop`, `--hs-kop` ...).

Getest op de vastgelegde loginpagina's (Proxmox, PBS, OPNsense, Uptime Kuma, Vault-X, Tautulli,
NPM, homepage), zonder netwerk of iconen. Authentik, Jellyfin en ClusterForge zijn niet in beeld
getest (shadow DOM, offline, niet vastgelegd).
