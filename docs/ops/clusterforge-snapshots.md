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
| `app`, `app_version`, `node`, `cluster`, `path` | waar het vandaan komt; `app_version` gaat ook naar de thema-controle |

- Zelfde verwerking als **Pagina uploaden**: scripts weg, CSS als snapshot-CSS, beelden
  en fonts als `data:`-URL.
- Dezelfde HTML en CSS als de vorige keer: de snapshot blijft staan (`unchanged: true`),
  alleen het controlemoment schuift op. De editor-preview springt dus niet bij elke ronde.
- Hoogstens 4 MB per aanlevering (de zip van de agent is hoogstens 640 kB).
- Een key met scope `snapshots:push` of `services:write` mag aanleveren; een key met alleen
  `snapshots:push` krijgt op elk ander endpoint 403 `forbidden_scope`.
- Elke aanlevering staat in de audit-log als `page.agent`.
- Leverde de agent een pagina al meer dan een dag niet meer aan, dan toont Services bij die app
  **⚠ agent stil**: kijk of de agent op die node nog draait en of zijn API-key nog geldig is.
- De thema-controle op **Hosts** toont en meldt de `app_version` van de agent in plaats van de
  versie die ze uit de pagina raadt ("Jellyfin 10.10.3 → 10.11.0 brak het thema"): de agent
  kent de versie exact.

## Instellen (eenmalig)

1. Dashboard → **Beheer** → **API-keys** → nieuwe key, naam `clusterforge`, alleen scope
   `snapshots:push`. Kopieer het geheim (`ct_…`): je ziet het één keer. Zo'n key kan enkel
   pagina's aanleveren; met een gelekte key kan niemand thema's lezen of wijzigen.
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

## Thema-controle meteen na een app-update

Levert een agent een pagina aan die anders is dan de vorige keer (bv. na een update van de app
via ClusterForge), dan start cssthema meteen de thema-controle van alle hosts, in plaats van te
wachten op de volgende ronde (standaard elke 6 uur). Breekt de update het thema, dan zie je dat
dus binnen enkele minuten op de pagina Hosts, en in je webhook of Zabbix. Het antwoord aan de
agent zegt het in `host_check_started`. Loopt er al een controle, dan start er geen tweede.

