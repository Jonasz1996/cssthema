# Pagina's van apps automatisch uit ClusterForge

ClusterForge beheert de LXC's van de apps (NPM, Authentik, Home Assistant, …). Zijn
agent op elke node haalt de pagina van zijn eigen app op (via `127.0.0.1`, dus zonder
Authentik ervoor) en de ClusterForge-server levert die aan cssthema. Op **Services** staat
de app dan met het label **ClusterForge · &lt;app&gt; &lt;versie&gt;** en "ClusterForge
controleerde … geleden". Na een update van de app komt er vanzelf een nieuwe snapshot, en
het thema kan in de editor-preview meteen op de nieuwe pagina getest worden.

## Stroom

```mermaid
sequenceDiagram
    autonumber
    participant App as App op de node
    participant Agent as ClusterForge-agent
    participant CF as ClusterForge-server
    participant CT as cssthema
    loop elke 5 minuten (20 hosts, 4 tegelijk)
        CF->>CF: hosts aan de beurt? (nieuw, nieuwe versie of node, fout > 30 min, anders 6 u)
        CF->>Agent: WebOpPage (poort, publieke Host, pad)
        Agent->>App: GET 127.0.0.1:poort, zonder Authentik
        App-->>Agent: HTML + gelinkte CSS, afbeeldingen, fonts
        Agent-->>CF: zip (≤ 640 kB) + sha256 van HTML en CSS
        alt zelfde sha en < 24 u geleden verstuurd
            CF->>CF: stand "ongewijzigd", niets versturen
        else veranderd
            CF->>CT: POST /api/v1/agent-snapshots (key snapshots:push)
            CT->>CT: vorige versie bewaren als <pagina>-vorige, snapshot bijwerken
            CT->>CT: drift-check van de hosts starten
            CT-->>CF: snapshot_id, unchanged
        end
    end
    Note over CF: 24 u fout → Aandacht nodig
    Note over CT: Services: label ClusterForge, "Wat veranderde"<br/>Editor: melding als de pagina na de publicatie veranderde
```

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
- De thema-controle op **Hosts** toont en meldt de `app_version` van de agent in plaats van de
  versie die ze uit de pagina raadt ("Jellyfin 10.10.3 → 10.11.0 brak het thema"): de agent
  kent de versie exact.

## Vorige versie

Verandert de pagina (bv. na een app-update), dan bewaart cssthema de vorige
versie als pagina `<pagina>-vorige` (zoals `start-vorige`) bij dezelfde dienst.
In de editor wissel je met **◐ Vorige versie van de pagina** en **↺ Terug naar de huidige
versie** tussen voor en na. Er is hoogstens één vorige versie per pagina; de volgende wijziging
vervangt hem.

## Instellen (eenmalig)

1. Dashboard → **Beheer** → **API-keys** → nieuwe key, naam `clusterforge`, alleen scope
   `snapshots:push`. Kopieer het geheim (`ct_…`): je ziet het één keer. Zo'n key kan enkel
   pagina's aanleveren; met een gelekte key kan niemand thema's lezen of wijzigen.
2. ClusterForge → **Publicatie** → **Pagina's naar cssthema**: adres `http://192.168.114.160`
   en de key plakken, **Bewaren**, dan **Verbinding testen**. Een blauwe melding "de key mag
   ook meer" betekent dat de key meer scopes heeft dan `snapshots:push`: maak een nieuwe en
   trek de oude in.
3. Een app die niet op `/` staat (Plex op `/web`): vul bij **Startpad per host**
   `plex.jbogaert.be=/web` in. Extra pagina's (`/login`) staan bij **Extra pagina's per host**.

De ClusterForge-server moet cssthema rechtstreeks bereiken op het LAN. De nginx van
cssthema laat schrijven naar `/api/` alleen toe van adressen in `TRUSTED_PROXIES`; met
`TRUSTED_PROXIES=192.168.0.0/16` hoort de ClusterForge-server daar al bij. Controleren
vanaf de ClusterForge-server:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://192.168.114.160/api/v1/meta
```

`200` = in orde.

## In cssthema volgen

- **Dashboard**: tegel **Van ClusterForge** met het aantal diensten en hoeveel er veranderden
  na de publicatie van hun thema; een oranje melding als ClusterForge al een dag niets meer
  controleerde.
- **Services**: filters **Van ClusterForge** en **Veranderd na publicatie** (ook als link:
  `/services?filter=changed`), per dienst "pagina veranderd", "niet meer gezien" na drie dagen,
  **± Wat veranderde** (CSS-verschil en klassen in de HTML, ook als `.diff`) en **🧹 Opruimen**
  voor pagina's die 30 dagen niet meer gezien zijn.
- **Thema's**: tag **pagina veranderd** op de kaart.
- **Editor**: melding met knop **Wat veranderde**, en in de keuzelijst
  "· veranderd na publicatie" en een eigen groep "· van ClusterForge".

## Thema nakijken na een app-update

Zo zie je binnen vijf minuten of een update je thema brak:

1. **Dashboard**: staat er bij **Van ClusterForge** "N veranderd na publicatie", klik erop. Je
   komt op Services met het filter **Veranderd na publicatie**.
2. **Services**: klik bij de dienst op **± Wat veranderde**. Kijk vooral naar **klassen die
   verdwenen** uit de HTML: selectors in je thema met die klassen raken niets meer.
3. Klik bij het thema van die dienst (Thema's, tag **pagina veranderd**) op **Bewerken**. De
   preview toont de nieuwe pagina met je thema. Wissel met **◐ Vorige versie van de pagina**
   om te zien hoe het er vóór de update uitzag.
4. Pas de CSS aan (zoek in de editor met Ctrl+F op een verdwenen klasse) tot de nieuwe
   pagina er weer goed uitziet, en **Publiceer**. De melding "pagina veranderd" verdwijnt,
   want de publicatie is nu nieuwer dan de verandering.
5. Was er niets te doen (alleen een andere versie, zelfde opmaak), laat het zo: de melding is
   alleen ter info en verdwijnt bij de volgende publicatie van dat thema.

Voor scripts of Zabbix: `GET /api/v1/services?source=clusterforge&changed_since=<ISO-tijd>`
geeft de diensten waarvan ClusterForge sinds dat moment een verandering zag. Met `node=pve2`
erbij alleen de diensten waarvan de agent op die node draait (hoofdletters tellen niet).

Op Services zoekt het zoekveld ook op node, cluster en app: tik de naam van een node in om
alle diensten te zien die daarop draaien. De filterknoppen tonen hoeveel diensten ze tonen.

## Nieuwe app-versie: voorstel in de draft (V1–V6)

Meldt de agent een andere `app_versie` dan de vorige keer (bv. Zabbix 7.4.2 → 8.0.0), dan
doet cssthema bij diezelfde push alles wat je anders met de hand deed:

1. **Analyse**: welke klassen uit je thema verdwenen uit de pagina, en welke **nieuwe regels**
   van de app een lichte achtergrond of donkere tekst zetten op klassen die je thema niet
   kent (de witte tabel van Zabbix 8). Te zien in **± Wat veranderde**.
2. **Voorstel**: voor die regels komt achteraan in de **draft** van het thema van de dienst
   een blok `/* cssthema: automatisch na <app> <versie> */` met de kleuren van het palet
   (`--alg-vlak`, `--alg-tekst`). Een volgende versie vervangt dat blok; je eigen CSS blijft
   staan. Er wordt **niets gepubliceerd**.
3. **Melding**: Dashboard en Services tonen 14 dagen "Zabbix 7.4.2 → 8.0.0" met een link
   **voorstel in … openen**; de dienstkaart krijgt het label **update 7.4.2 → 8.0.0**.
4. **Nakijken en publiceren**: open het voorstel, kijk de preview na, verplaats wat je wilt
   houden naar je eigen CSS (anders vervangt de volgende versie het) en klik **Publiceren**:
   daar zie je draft en live naast elkaar.

Opnieuw berekenen voor één dienst: `POST /api/v1/snapshots/<snapshot-id>/version-proposal`.
De agent neemt sinds ClusterForge #658 ook CSS mee die de app pas later laadt (routes,
dialogen) en `<link rel="preload" as="style">`, zodat de analyse die regels ook ziet.

## Problemen oplossen

| Wat ClusterForge toont | Oorzaak | Oplossing |
| --- | --- | --- |
| `fout` · http 401, "API-key is ongeldig" | Key ingetrokken, verlopen of verkeerd geplakt | Nieuwe key met scope `snapshots:push` maken en in ClusterForge plakken |
| `fout` · http 403, "geweigerd" | Key zonder `snapshots:push`, of ClusterForge staat niet in `TRUSTED_PROXIES` | Scope nakijken; `TRUSTED_PROXIES=192.168.0.0/16` meegeven aan `install.sh` |
| Blauwe melding bij **Verbinding testen**: "de key mag ook meer" | De key heeft meer scopes dan `snapshots:push` | Nieuwe key met alleen `snapshots:push`, de oude intrekken |
| `fout` · http 429 | Meer dan 600 pagina's per 5 minuten van dezelfde key (een lus?) | ClusterForge probeert later vanzelf opnieuw; blijft het, kijk de extra pagina's en het aantal hosts na |
| `fout` · "te groot voor cssthema" (http 413) | Zip groter dan 4 MB | Dat pad uitzetten of de pagina met `vastleggen.py` vastleggen |
| `fout` · "cssthema kon de pagina niet lezen" (http 422) | Kapotte zip, of een agent die een ander formaat stuurt | Agent op die node bijwerken; blijft het, de foutmelding melden |
| `fout` · http 404/405 bij **Verbinding testen** | cssthema is te oud | `git -C /opt/cssthema pull && bash /opt/cssthema/deploy/debian/install.sh` |
| `fout` · "niet bereikbaar" | Adres verkeerd of firewall tussen ClusterForge en de LXC | `curl -s -o /dev/null -w '%{http_code}\n' http://192.168.114.160/api/v1/meta` vanaf de ClusterForge-server moet `200` geven |
| `overgeslagen` · "stuurt door naar … (een login op een andere host)" | De app zelf stuurt naar Authentik of een andere host | Die pagina met `vastleggen.py` vastleggen |
| `verstuurd` · "alleen een lege shell" | De app bouwt alles met JavaScript (React, Vue, Angular) | Snapshot is bruikbaar voor de CSS, maar toont weinig; leg de pagina vast met `vastleggen.py` |
| Host ontbreekt in de tabel | Agent ouder dan protocol 58, host uit, of het woord staat bij "Niet ophalen" | Agent bijwerken (Nodes → Agents bijwerken, bij prod met "Ook productie"); host aanzetten; woord weghalen |
| Melding in **Aandacht nodig** | Een pagina geeft al een dag `fout` | Volg de regel hierboven die bij de fout past |
| `overgeslagen` of doorverwijzing op de startpagina | De app staat niet op `/` (Plex: `/web`) | **Startpad per host**: `domein=/pad` |
| Oranje melding in cssthema: "ClusterForge levert al een dag niets" | Koppeling uit, key ingetrokken of ClusterForge bereikt cssthema niet | In ClusterForge **Verbinding testen**; de activiteit toont `publish.cssthema_failed` met de reden |

## Uitschakelen

Key intrekken in **Beheer** → **API-keys**: ClusterForge krijgt dan 401 en toont dat bij
de app. De snapshots blijven op Services staan.

## Thema-controle meteen na een app-update

Levert een agent een pagina aan die anders is dan de vorige keer (bv. na een update van de app
via ClusterForge), dan start cssthema meteen de thema-controle van alle hosts, in plaats van te
wachten op de volgende ronde (standaard elke 6 uur). Breekt de update het thema, dan zie je dat
dus binnen enkele minuten op de pagina Hosts, en in je webhook of Zabbix. Het antwoord aan de
agent zegt het in `host_check_started`. Loopt er al een controle, dan start er geen tweede.

