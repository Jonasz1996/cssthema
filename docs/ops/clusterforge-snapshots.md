# Pagina's van apps automatisch uit ClusterForge

ClusterForge beheert de LXC's van de apps (NPM, Authentik, Home Assistant, …). Zijn
agent op elke node haalt de pagina van zijn eigen app op (via `127.0.0.1`, dus zonder
Authentik ervoor) en de ClusterForge-server levert die aan cssthema. Op **Services** staat
de app dan met het label **ClusterForge · &lt;app&gt; &lt;versie&gt;** en "ClusterForge
controleerde … geleden". Na een update van de app komt er vanzelf een nieuwe snapshot, en
het thema kan in de editor-preview meteen op de nieuwe pagina getest worden.

## Wat cssthema ontvangt

`POST /api/v1/agent-snapshots` (multipart):

| Veld | Inhoud |
| --- | --- |
| `file` | zip met `index.html` en `index_files/` (gelinkte CSS, afbeeldingen, fonts) |
| `hostname` | publieke host van de app, bv. `nginx.jbogaert.be` (verplicht) |
| `page` | naam van de pagina, standaard `start` |
| `app`, `app_version`, `node`, `cluster`, `path` | waar het vandaan komt (alleen getoond) |

- Zelfde verwerking als **Pagina uploaden**: scripts weg, CSS als snapshot-CSS, beelden
  en fonts als `data:`-URL.
- Dezelfde HTML en CSS als de vorige keer: de snapshot blijft staan (`unchanged: true`),
  alleen het controlemoment schuift op. De editor-preview springt dus niet bij elke ronde.
- Elke aanlevering staat in de audit-log als `page.agent`.

## Instellen (eenmalig)

1. Dashboard → **Beheer** → **API-keys** → nieuwe key, naam `clusterforge`, scopes
   `services:read` en `services:write`. Kopieer het geheim (`ct_…`): je ziet het één keer.
2. ClusterForge → **Publicatie** → **cssthema**: adres `http://192.168.114.154` en de key
   plakken, opslaan. Zie de ClusterForge-PR voor de rest.

De ClusterForge-server moet cssthema rechtstreeks bereiken op het LAN. De nginx van
cssthema laat schrijven naar `/api/` alleen toe van adressen in `TRUSTED_PROXIES`; met
`TRUSTED_PROXIES=192.168.0.0/16` hoort de ClusterForge-server daar al bij. Controleren
vanaf de ClusterForge-server:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://192.168.114.154/api/v1/meta
```

`200` = in orde.

## Uitschakelen

Key intrekken in **Beheer** → **API-keys**: ClusterForge krijgt dan 401 en toont dat bij
de app. De snapshots blijven op Services staan.
