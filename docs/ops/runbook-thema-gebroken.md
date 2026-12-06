# Runbook: een app-update breekt het thema

Wanneer gebruiken: de pagina **Hosts** toont een host in rood met *Thema gebroken door app-update*, Zabbix meldt `cssthema.thema.gebroken > 0`, of er kwam een webhookmelding binnen.

## 1. Kijken wat er brak

Open http://192.168.114.160/hosts en klap de statuscel van de rode host open. Je ziet:

- de klassen en id's van het thema die vóór de update in de pagina (of in de scripts van de app) stonden en nu niet meer;
- de versie van de app vóór en na de update, als de app die in `<meta name="generator">` zet.

Hetzelfde staat in de api. Op de container zelf:

```
curl -s http://127.0.0.1:8000/api/v1/hosts/drift | python3 -m json.tool
```

`broken` zijn de rode hosts, `history` de laatste 50 meldingen. Staat login aan (lokale accounts of Authentik), zet dan `-H @/etc/zabbix/cssthema-api.header` achter `curl -s` (het bestand met de API-key, zie monitoring.md).

## 2. Beslissen

- **Het thema ziet er nog goed uit** (de app hernoemde alleen iets wat het thema niet merkbaar raakte): ga naar stap 4.
- **Het thema is echt kapot**: ga naar stap 3.

Open de app daarvoor gewoon in je browser. Wie niets ziet, kan met *Pagina uploaden* in de editor een opgeslagen pagina van de nieuwe versie als preview gebruiken.

## 3. Het thema aanpassen

1. Open in het dashboard het thema van die host (Hosts → de koppeling → het thema in de lijst).
2. Zoek in de editor (Ctrl+F) op de namen uit stap 1 en vervang ze door de nieuwe namen uit de app (in je browser: rechtsklik → *Inspecteren*).
3. Publiceer. De nieuwe versie staat binnen een minuut op elke paginalaad.
4. Ga terug naar Hosts en klik **Alles controleren**: de host blijft rood tot stap 4, maar de lijst moet korter worden.

Terug naar de vorige versie: Versies → *Terugzetten naar v…* bij de vorige versie (maakt een nieuwe versie, niets gaat verloren).

## 4. De nieuwe pagina aanvaarden

Klik in de statuscel op **Aanvaarden als nieuwe basis**, of boven de tabel op **Alle aanvaarden als nieuwe basis**. De volgende controle vergelijkt dan met de huidige versie van de app. In `history` staat een regel `accepted`.

Via de api, voor één host:

```
curl -s -X POST -H 'Content-Type: application/json' -d '{"hostnames":["proxmox100.jbogaert.be"]}' http://127.0.0.1:8000/api/v1/hosts/drift/accept
```

Vervang `proxmox100.jbogaert.be` door de naam van de host uit stap 1.

## Vals alarm

| Wat je ziet | Waarom | Wat doen |
|---|---|---|
| Na elke update rood, met namen als `.css-1x2y3z` | De app maakt klassennamen bij elke build opnieuw aan (CSS-modules) | Schrijf het thema op stabiele selectors (`[data-testid]`, rollen, tags), dan aanvaarden |
| Elke controle *App bijgewerkt* | De app zet een tijdstempel of willekeurige waarde in haar script-URL's | Niets: oranje is alleen informatie |
| Host altijd *achter login* | Authentik forward-auth: de controle ziet de app niet | Kijk naar *laatst geladen*; de check kan daar niet meer doen |
| Kaart (Zabbix Geomap, andere OSM-kaarten) grijs met 403 "Access blocked" | Geen themafout: de tegelserver van OpenStreetMap weigert verzoeken zonder Referer, en NPM zet `Referrer-Policy: no-referrer` | Zet in de proxy host `Referrer-Policy: strict-origin-when-cross-origin`, of gebruik de donkere CARTO-tegels; zie [zabbix-thema § Kaartwidget](zabbix-thema.md#kaartwidget-geomap-geeft-403-access-blocked) |
