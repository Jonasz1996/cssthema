# Zabbix-thema (`alg-zabbix`)

Het thema voor zabbix.jbogaert.be (Zabbix 8.0, ook 7.0 LTS en 7.4), in de stijl van aiverslag en de
Proxmox-template: donker, glazen kaarten op de netwerkachtergrond, grijze knoppen, geen
scanlijnen, leesbaar lettertype (geen monospace) op 13px. De ernstkleuren en de tegels van
*Host availability* en *Problems by severity* blijven Zabbix' eigen kleuren.

## Waarom het vorige thema zo slecht uitpakte

- Het ging ervan uit dat Zabbix op het thema **Dark** staat. Met **Blue** (de standaard per
  gebruiker) bleven de widgets wit, terwijl de kaders donker werden en de tekst lichtgrijs:
  een mengsel van licht en donker met onleesbare waarden.
- Alleen de loginpagina was ooit getest; de regels voor het hoofdscherm stonden in de kop
  als "NIET getest", maar niets in het dashboard waarschuwde daarvoor.
- Niets mat het contrast. De nieuwe testopstelling hieronder doet dat wel (0 tekstelementen
  onder 4.5:1 op 10 van de 11 pagina's; de uitzondering zijn uitgeschakelde keuzes).
- De strepen (scanlijnen) zitten in geen enkel bestand van de repo. Ze komen dus van een
  ouder thema dat op de server nog aan de host hangt (bijvoorbeeld `algemeen` uit oktober
  of een geïmporteerd concept). Het nieuwe thema haalt achtergrondpatronen op
  `html`/`body::before/::after` weg, maar kijk ook de stapel na (stap 2 hieronder).

## Zabbix 8.0

8.0 toont Monitoring › Hosts, Problems en de lijsten in Data collection als nieuwe *datatable*
(divs in plaats van een tabel). Met het thema van b90c67a (alleen 7.0/7.4) was die wit met
lichte hostnamen. Sinds deze versie zit 8.0 in het kleurenblok (ook de kleurvariabelen die 8.0
in `:root` zet), plus een vangnet onder *Zabbix 8.0: nieuwe datatable* (de hotfix van 1/12) en
donkere paginering (`.pager`). 8.0 heeft ook *Blue classic*, *Dark classic* en *Dark blue*;
die gebruiken dezelfde klassen en worden ook donker (niet apart getest).

## Live zetten (na de uitrol via ClusterForge)

Een thema uit de repo komt niet vanzelf in de database: de server heeft al een `alg-zabbix`
en die blijft staan. Dus:

1. Dashboard › *Import* › *Uploaden*: `themes/apps/alg-zabbix.css` (ook in de projectmap
   `themes/apps/`), *Als de slug al bestaat* = **Nieuwe versie van het bestaande thema**,
   *Publiceren* = **Ja, publiceren**.
2. Dashboard › *Hosts* › `zabbix.jbogaert.be`: de stapel moet `alg-kern` (eventueel
   `huisstijl`), daarna `alg-zabbix` zijn, met script `algemeen.js`. Haal alles anders weg
   (`algemeen`, oude concepten, `alg-fw-*`).
3. In Zabbix maakt het niet meer uit of je *User settings › Profile › Theme* op Blue, Dark of
   *System default* zet: alle drie worden donker.

## Kaartwidget (Geomap) geeft 403 "Access blocked"

Dat staat los van het thema. De tegelserver van OpenStreetMap weigert verzoeken zonder geldige
`Referer` (tile usage policy). Vermoedelijk stuurt de browser er geen mee door de strikte
security headers in NPM (`Referrer-Policy: no-referrer`; niet nagekeken). Twee oplossingen:

- In de proxy host van Zabbix `Referrer-Policy: strict-origin-when-cross-origin` zetten
  (alleen voor die host); dan werkt de standaardkaart weer.
- Of een andere tegelbron, die past ook beter bij het donkere thema: *Administration ›
  General › Geographical maps*, *Tile provider* = **Other**:
  - Tile URL: `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png`
  - Attribution: `&copy; OpenStreetMap contributors &copy; CARTO`
  - Max zoom level: `20`

  (CARTO-basiskaarten zijn gratis voor kleinschalig, niet-commercieel gebruik; niet live
  getest, deze testomgeving heeft geen internet.) Sta in de CSP van die host, als die
  `img-src` beperkt, `https://*.basemaps.cartocdn.com` toe.

## Testopstelling

```bash
docker compose -f scripts/themes/zabbix/compose.yml up -d      # Zabbix 8.0 op :8089 (Admin/zabbix)
python3 scripts/themes/zabbix/demo.py                           # 3 hosts, een probleem per ernst
node scripts/themes/zabbix/testen.cjs nieuw blue themes/modules/alg-kern.css,themes/apps/alg-zabbix.css,themes/algemeen.js
```

`testen.cjs` voegt de stylesheets net voor `</head>` in (zoals de NPM-regel), zet het
Zabbix-thema van Admin (blue of dark) en maakt per pagina een schermafdruk plus een
contrastrapport (`zabbix-test/`): dashboard, problemen (ook met *Highlight whole row* en
*Compact view*), monitoring-hosts, latest data, host bewerken, Data collection › hosts, items,
triggers, templates en Alerts › media types; bij lange lijsten ook de onderkant met de
paginering (`-onder.png`). Voor 7.0 of 7.4: zet in `compose.yml` de tag op `7.0`/`7.4` en geef
`BASE=http://localhost:8090/` mee als je een tweede stapel naast de eerste draait. Weigert
Docker Hub (429 Too Many Requests), zet dan `mirror.gcr.io/` voor elke image.

Getest op 7.0.32, 7.4.16 en 8.0.0, met Blue en Dark, en met de stapels `alg-kern` + `alg-zabbix`,
`alg-kern` + `huisstijl` + `alg-zabbix` en `algemeen` + `alg-zabbix`.

## Het kleurenblok opnieuw maken (nieuwe Zabbix-versie)

Het grootste deel van `alg-zabbix.css` is gegenereerd: alle kleuren waarin Zabbix' thema Dark
van Blue verschilt, omgezet naar grijs (blauwe accenten worden grijs, statuskleuren blijven).
Na een Zabbix-update met andere klassen:

```bash
docker cp <web-container>:/usr/share/zabbix/assets/styles/blue-theme.css 7.4/
docker cp <web-container>:/usr/share/zabbix/assets/styles/dark-theme.css 7.4/
python3 scripts/themes/zabbix_donker.py 7.0/blue-theme.css 7.0/dark-theme.css \
    7.4/blue-theme.css 7.4/dark-theme.css 8.0/blue-theme.css 8.0/dark-theme.css
```

Het handwerk (lettertype, kaarten, tijdfilter, probleemrijen, tags) staat onder het blok en
pas je met de hand aan.
