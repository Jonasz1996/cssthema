# Wijzigingen

Alle noemenswaardige wijzigingen aan cssthema. Versies volgen [SemVer](https://semver.org/lang/nl/):
een migratie die je niet zonder back-up terugdraait of een gewijzigde NPM-regel is een nieuwe
hoofdversie.

Een nieuwe versie uitbrengen: zet het nummer in `backend/pyproject.toml`,
`backend/src/cssthema/__init__.py`, `backend/uv.lock` (pakket `cssthema`) en
`frontend/package.json`, voeg hieronder een blok `## [x.y.z]` toe en merge naar `main`. Jonas
publiceert daarna de release `vx.y.z` zelf in de webinterface van GitHub; de workflow *Release*
bouwt dan de images (docs/ops/release.md).

## [Unreleased]

- Licentie: GNU AGPL-3.0 (`LICENSE`), ook voor scripts, extensies en clients.
- Nieuwe README (EN) en README.nl.md voor de publieke startpagina, met logo en screenshots
  uit de demodata in `docs/assets/screenshots/`; docs-pagina's *Reverse proxy* en *Themes*.
- Beheer › Over & updates: knoppen "Sponsor on GitHub" en "Buy me a coffee" met standaardlinks
  (`SPONSOR_URL`, `COFFEE_URL` of het scherm overschrijven ze).
- Beheer › Plugins: label *Experimental* bij Nieuwe app-versie, Contrastcheck en Gedeelde themaset.
- `cssthema-demo` maakt ook demodiensten (pagina Services), gekoppeld aan hun thema.

- Vereisten op metingen gebaseerd (verse Debian 13-installatie: ~90 MB RAM, 1,0–1,4 GB schijf).
  Tabel in README en Installeren gesplitst in *Zonder optionele onderdelen* en *Met alles*, per
  variant (Debian zonder Docker, Linux met Docker, Windows) met kanttekeningen. `docs/install.sh`
  controleert nu 512 MB / 3 GB (waarschuwt onder 1 GB / 5 GB), het Debian-script waarschuwt onder
  256 MB / 2 GB en bij minder dan 2 GB RAM+swap voor de build; Windows blijft 4/8 GB, 10/20 GB.
- Installeren in één regel vanaf de docs-site: `docs/install.sh` (Linux:
  `curl -fsSL https://docs.jbogaert.be/cssthema/install.sh | bash`) en `docs/install.ps1`
  (Windows: `irm https://docs.jbogaert.be/cssthema/install.ps1 | iex`). Ze controleren CPU, RAM
  en schijf, bieden Docker aan als het ontbreekt, zetten `compose.yaml` en een `.env` met
  geheimen klaar (nooit overschreven) en werken ook bij. Vervangt `deploy/docker/install.sh`;
  `deploy/docker/docker-compose.yml` is nu `compose.yaml` in de root.
- Vereistentabel (minimum en aanbevolen) in README, README.nl.md en de Install-pagina.
- Workflow *Release* draait nu op een gepubliceerde GitHub-release en maakt zelf geen tags of
  releases meer; *Images* niet meer op een losse tag-push.

### Gewijzigd
- Geen eigen domein of interne IP's meer in de code, de voorbeelden en de documentatie
  (`example.com`, 192.0.2.0/24, 198.51.100.0/24); een test bewaakt dat. Plugin ntfy heeft geen
  standaard-URL meer: zet `NTFY_URL` (ClusterForge doet dat) of vul de URL in Beheer › Meldingen in.
- Plugin ntfy volgt het centrale meldingsplan (8/12): alleen eigen functionele problemen (geen
  back-up meer: dat meldt ClusterForge), vaste prioriteitentabel 5–1, vaste probleem-ID per
  melding (`X-Sequence-ID`) met "Opgelost" op dezelfde ID (prioriteit 1), herhalingen geteld in
  de herinnering. Nieuw gemeld: een publicatie die de apps niet bereikt en een falende
  Authentik-koppeling.
- Aanmelden is verplicht, ook op het LAN: `AUTH_MODE=lokaal` is de standaard, en een installatie
  die nog op `AUTH_MODE=geen` stond, schakelt bij de update over. De installer maakt dan
  `admin@cssthema` met een tijdelijk wachtwoord. Open laten kan alleen nog met een expliciete
  `AUTH_MODE=geen`; het dashboard toont dan een rode waarschuwing.

### Toegevoegd
- `cssthema-demo`: verzonnen demothema's en -hosts (onder `demo.example.com`) voor screenshots,
  een demo-installatie of om rond te kijken; `--opnieuw` zet ze terug. De screenshots en de
  demo-GIF in de README en op de docs-site komen daaruit (`SCREENSHOTS=1`, e2e).
- Eerste publieke release klaargezet, niet getagd: releasenotities `docs/releases/v0.9.0.md`,
  `scripts/release/voorbereiden.sh <versie>` (versienummers en CHANGELOG), en de checklist
  `docs/releases/publiceren.md`. *Release* gebruikt `docs/releases/v<versie>.md` als die bestaat.
- Documentatiesite in `website/` (MkDocs, Engels en Nederlands): installeren, configuratie,
  back-up, bijwerken, privacy en FAQ. Workflow **Docs-site** bouwt hem bij elke wijziging;
  publiceren op GitHub Pages alleen met de hand. Nieuwe taal = map `website/docs/<code>` + één
  regel in `website/mkdocs.yml`.
- Docker zonder git clone: `deploy/docker/install.sh` (installeren en bijwerken in één regel,
  `.env` met willekeurige geheimen, eerste admin-account) en `deploy/docker/docker-compose.yml`
  met de images van GHCR. Workflow **Images** bouwt `cssthema-web`, `-api` en `-worker`
  (amd64/arm64) bij elke release; CI test de installatie met de net gebouwde images.
- Meertalig dashboard: Engels en Nederlands, taal per account (Beheer › Taal of de taalknop) en
  een standaardtaal per installatie (`DEFAULT_LANGUAGE` of Beheer › Taal). Nieuwe installaties
  starten in het Engels; bestaande blijven Nederlands (migratie 0008). Een taal toevoegen = een
  map in `frontend/src/locales/` (docs/ops/talen.md).
- Plugin **Over & updates** (`updates`, Beheer › Over & updates): versie, commit en builddatum,
  releases op GitHub met release-notes (repo en API instelbaar), link naar de documentatie en een
  bescheiden, instelbare Buy me a coffee-link. Zelfupdate voor installaties met install.sh zonder
  ClusterForge: back-up, update, gezondheidscontrole en automatisch terugzetten
  (`cssthema-update`, met proefdraaien). Onder ClusterForge geen knop maar de exacte stappen met
  de commit van de nieuwste release (docs/ops/over-en-updates.md).
- Analyse per versiewissel (V2): `GET /api/v1/snapshots/{id}/changes` noemt nu ook de klassen
  van de thema's van die dienst die in de nieuwe versie weg zijn (`theme_missing`) en de nieuwe
  regels van de app met een lichte achtergrond of donkere tekst die het thema niet dekt
  (`uncovered`), zoals de witte tabel na Zabbix 8.
- Eigen thema's voor eigen apps (`themes/eigen/`): `eigen-vaultx.css` en
  `eigen-clusterforge.css`, op zichzelf (zonder `algemeen.css`), met als JS-overlay het netwerk
  van `algemeen.js` en de nieuwe muisgloed `eigen-gloed.js`.
- Versiewissel herkennen (V1): levert een ClusterForge-agent een pagina met een andere
  `app_versie` dan de vorige, dan bewaart cssthema de wissel (van, naar, wanneer) op de snapshot
  (`version_change` in de API) met auditregel `service.version_changed`.
- **Plugins** (Beheer › Plugins): huisstijl, NPM, hostcontrole, AI-voorstellen,
  ClusterForge-koppeling, importer, paletten en lokale bestanden zijn plugins die je aan- of
  uitzet; de kern blijft altijd werken. `PLUGINS_UIT` zet ze vast uit. Zie docs/ops/plugins.md.
- Authentik afgewerkt: de tegel in Authentik meldt meteen aan (blueprint-*Launch URL*
  `/api/v1/auth/oidc/start`), Beheer › Authentik toont dat startadres met kopieerknop en hoeveel
  accounts gekoppeld zijn, en docs/ops/authentik-login.md heeft een stappenplan van nul.
- Pagina Gebruikers (Admin): rollen vastzetten of uit Authentik-groepen laten komen, toegang
  uitschakelen, recente aanmeldingen per gebruiker.

### Koppeling met ClusterForge
De agents van ClusterForge halen de pagina van hun eigen app op en leveren ze hier aan; bij
Services staan ze met het label ClusterForge en in de editor test je je thema op de echte,
actuele pagina (docs/ops/clusterforge-snapshots.md, uitrol stap 9).

- `POST /api/v1/agent-snapshots` met een eigen scope `snapshots:push` (kan enkel aanleveren),
  4 MB per pagina en hoogstens 600 pagina's per 5 minuten per key (#44, #65, #81).
- Services: "pagina veranderd", filter Van ClusterForge, zoekterm en filter in de URL, "niet
  meer gezien" na drie dagen en oude pagina's in één keer opruimen (#74, #83, #87, #165).
- De vorige versie blijft als `<pagina>-vorige`; "Wat veranderde" toont het CSS-verschil en
  de klassen die in de HTML bijkwamen of verdwenen (#77, #90, #161).
- Een veranderde pagina start meteen de drift-check van de hosts van die dienst (#91).
- Editor: melding als de app-pagina veranderde na de laatste publicatie; diensten van
  ClusterForge als eigen groep in de snapshotkeuze (#75, #167).
- Dashboard en Services melden als ClusterForge al een dag niets controleerde (#168).
- Een aangeleverde of geüploade pagina verliest ook `on*`-handlers en `javascript:`-links (#142).
- Contracttest met een vaste ClusterForge-zip, e2e-test en een Mermaid-schema van de stroom
  (#79, #94, #95).
- Wat veranderde: ETag en 304, knop in de editormelding, als `.diff` downloaden; filter
  "veranderd na publicatie" bij Services, tag op de themakaart en markering in de
  snapshotkeuze (#173-#176, #184, #186).
- Dashboard: tegel "Van ClusterForge"; Hosts: tag ClusterForge met link naar de dienst;
  Services sorteren op adres, naam of laatst veranderd (#183, #190, #191).
- Hoogstens 20 agent-pagina's per dienst (409 voor een nieuwe daarboven) (#192).
- Rechtentests voor push-keys, uitrol stap 9 en e2e voor rondes 4-6 (#178, #185, #188, #193).
- Aangeleverde en geüploade pagina's verliezen ook `<meta http-equiv="refresh">`, `<base>`,
  `<iframe>`, `<object>` en `<embed>` (#197).
- `GET /api/v1/services` met `source=clusterforge`, `changed_since=` en `node=` voor scripts
  en Zabbix; de lijst kost een vast aantal queries (#198, #203, #222).
- Editor: met één klik de preview op de vorige versie van de pagina (#201).
- Services: aantallen in de filterknoppen en zoeken op node, cluster en app (#218, #220).
- Docs "Thema nakijken na een app-update" en e2e voor ronde 8 (#204, #224).

## [Nog niet uitgebracht]

Klaar in open PR's na 1.0.0 (backlog in `BACKLOG.md`); wordt versie 1.1.0 zodra ze gemerged
zijn. Hernoem dan dit kopje naar `## [1.1.0] - <datum>` en zet het versienummer zoals hierboven.

### Nieuw
- Plugin `contrastcheck`: knop *Contrast* in de editor-preview toont tekst onder 4,5:1
  (WCAG AA) met selector, kleuren en een knop om het element op te lichten.
- Plugins `versiedetectie`, `stapelcontrole` en `ongetest` in Beheer › Plugins: de nieuwe
  app-versie (V1–V7), de lint op de themastapel (Z5) en de markering "NIET getest" (Z3) zijn
  uit te zetten; uit doet de kern er niets mee.
- Dashboard: thema's uit de repo (`themes/`) die anders zijn dan hun live versie, met "Alles
  bijwerken" of per thema; elk wordt een nieuwe versie (`/hosts/huisstijl/updates`) (#331).
- Hosts: lint op de stapel van elke host (scanlijnen, een laag over de hele pagina, twee
  basisthema's): status "Stapel nakijken" met uitleg, `lint` in `/hosts/health` (#330).
- Thema's waarvan de kop "NIET getest" zegt, krijgen het label "niet getest" en een melding op
  het dashboard (`untested` in de API) (#329).
- docs/functies.md bij met ronde 17, versiewissel, eigen thema's en plugins; e2e voor R17-10
  (#327).
- Hosts: een thema in de stapel van een host linkt naar zijn editor; losse bestanden blijven
  een label (#326).
- e2e van de hele keten van een app-update (melding en voorstel in de draft) en uitleg in
  docs/ops/clusterforge-snapshots.md; een leeg voorstel laat de draft ongemoeid (#325).
- Dashboard en Services melden "Zabbix 7.4.2 → 8.0.0" met een link naar het voorstel in de
  draft; de dienstkaart toont een label "update 7.4.2 → 8.0.0" (#324).
- Na een app-update (agent meldt een nieuwe versie) staat het voorstel meteen in de draft;
  het antwoord van de push geeft `version_changed` en `version_proposal` (#323).
- Versiewissel: `POST /api/v1/snapshots/{id}/version-proposal` schrijft voor de ongedekte
  lichte regels van een nieuwe app-versie een blok `/* cssthema: automatisch na <app> <versie> */`
  in de draft van het thema; een volgende versie vervangt dat blok (#322).
- Licht/donker volgens de systeeminstelling van het toestel, of altijd licht, voor het
  algemene thema en de huisstijl: keuze in "Huisstijl op alle hosts" (#69).
- Publiceervenster: "Eerst naast elkaar bekijken" toont draft en live naast elkaar (#70).
- Thema-controle herkent de app-versie en meldt "app-update 10.10.3 → 10.11.0 breekt het
  thema" (#71); een veranderde pagina van een ClusterForge-agent start de controle meteen (#82).
- Themapakket: e-mailtemplates voor Authentik in de huisstijl, de Authentik-CSS en de
  Stylus-stijl voor NPM in één zip (#72).
- Authentik-blueprint die groepen, OIDC-provider en applicatie in één keer aanmaakt (#73).
- Alle thema's in één zip exporteren en via Import terugzetten (#76).
- Licht/donker volgt ook de details van de huisstijl (selectie, kop van ClusterForge,
  Proxmox) (#86).
- E-mails van het themapakket bekijken met voorbeeldgegevens vóór je ze installeert (#88).
- Zabbix: per host een item met de app-versie en of het thema gebroken is (#89).
- De app-versie die een ClusterForge-agent meestuurt, gaat voor op de geraden versie (#93).
- Hosts: licht/donker per host in één klik (🌙 donker → 🌓 toestel → ☀ licht) (#96).
- Authentik-blueprint die de huisstijl in de Custom CSS van de brand zet, zodat het
  loginscherm meteen de huisstijl heeft; zit ook in het themapakket (#98).
- Hosts: één host opnieuw controleren (#101), filter "alleen problemen" (#102) en een
  kleurvariant (Nord, Dracula, …) per host in één klik (#103).
- Afmelden meldt een Authentik-gebruiker ook af bij Authentik (`OIDC_LOGOUT_AT_PROVIDER`) (#105).
- Beheer: de audit-log als CSV downloaden, met filter op actie en periode (#108).
- Hosts: alle koppelingen als JSON exporteren en terugzetten via Importeren (#112); zoekterm
  en "alleen problemen" staan in de URL, de dashboardtegel opent die lijst (#114).
- Thema's tonen op hoeveel hosts ze live staan, op de kaart en in de statusbalk van de
  editor (#113); zoeken in de CSS van alle thema's ("Ook in de CSS") (#118).
- Editor: knop Opmaken (Shift+Alt+F) (#115).
- Beheer: "Overal afmelden" maakt alle sessies van je account ongeldig (#116); kaart
  Systeem met PostgreSQL, Redis, migratie en vrije schijfruimte (#119).
- Editor: openen op een regel (`?regel=12`), ook vanuit "Ook in de CSS" (#121); overzicht van
  de sneltoetsen (knop `?`) (#128).
- Thema's: filter "Op geen enkele host" (#122).
- Beheer › Mijn account: je laatste aanmeldingen met IP (#123).
- Dashboard: waarschuwing als `storage` of `css-files` minder dan 10 % vrij heeft (#124);
  Zabbix-items voor databasegrootte en vrije ruimte (#129).
- Thema's: een selectie in één keer naar de prullenbak (#131).
- Paletten: contrastcontrole (WCAG AA) tussen tekst- en achtergrondkleuren (#132).
- Beheer: API-keys die 90 dagen niet gebruikt zijn, gemarkeerd (#133); Systeem en dashboard
  tonen de laatste back-up en waarschuwen na 36 uur (#135).
- Hosts: sorteren op naam, status en aan/uit (#136).
- Hosts: de (gefilterde) lijst als CSV downloaden (#141).
- Thema's: waarschuwing op de kaart vanaf 500 KB (#143).
- Editor: aantal `!important` in de statusbalk (#145).
- Paletten: een palet exporteren als JSON en weer importeren (#147).
- Beheer: het auditlog filteren op actie, met de filter in de adresbalk (#149).
- Thema's: klik op een tag om erop te filteren (`/themes?tag=media`) (#154); tags zet je in de
  thema-instellingen (#158).
- Editor: regelterugloop aan/uit met Alt+Z, onthouden per browser (#155).
- Thema's en editor: een kant-en-klare `<link>`-tag kopiëren (#156).
- Login: wachtwoord tonen/verbergen met 👁 (#157).
- Hosts: zoeken ook op thema- en scriptnaam (#159).
- Gebruikers: zoeken op naam of e-mail en filteren op rol, in de adresbalk (#160).
- Sneltoets `/` zet de cursor in het zoekveld van Thema's, Hosts, Gebruikers, Services en
  Paletten (#166).
- Thema's (#169) en Gebruikers (#170) als CSV downloaden, zoals Hosts.
- Paletten: zoeken op naam (#172).
- Thema-instellingen: bestaande tags als voorstel tijdens het typen (#180).
- Beheer: het auditlog filteren op wie het deed, met een klik op de naam; ook in de CSV (#181).
- Editor: "Ga naar regel" (Ctrl+G) in het commandopalet en het sneltoetsenoverzicht (#182).
- Editor: minimap aan/uit (#202) en lettergrootte groter/kleiner (#210) via Ctrl+K, onthouden
  per browser.
- Thema's: sorteren op grootte, grootste eerst (#205).
- Services als CSV downloaden (#206); Gebruikers sorteren op naam, rol of laatste aanmelding (#207).
- Beheer: een API-key hernoemen (#208); het auditlog filteren op periode, met één filterbalk
  voor de lijst en de CSV (#209).
- Overal: `g` + letter springt naar een pagina (`g t` Thema's, `g h` Hosts, …) (#215) en `?`
  toont alle sneltoetsen (#216).
- Editor: "Kleuren in dit thema" via Ctrl+K, met aantal en sprong naar de eerste plek (#217);
  stijlregels en selectors in de statusbalk (#223).
- Thema's: de kaart toont wie de draft het laatst wijzigde (#219).
- Hosts: een hostnaam met één klik kopiëren (#221).
- 404-pagina: knoppen naar de hoofdpagina's (#226).
- Editor: een kleur overal in één keer vervangen vanuit "Kleuren in dit thema" (#230); via
  Ctrl+K ook "Dubbele selectors" (#231), "Onbekende paletvariabelen" (#234) en
  "Commentaar aan/uit" (#236).
- Hosts: filter "Zonder thema" (`?zonder=1`) (#232). Thema's: filter "Door mij gewijzigd"
  (`?door=ik`, API `?mine=true`) (#233).
- Dashboard: de vijf laatst geopende thema's als snelkoppelingen (#235), te wissen met ✕ (#244).
- Editor via Ctrl+K: "Lege stijlregels opruimen" (#240) en "CSS kopiëren" (#245); bij
  "Onbekende paletvariabelen" ook de fallback met een staal (#243).
- Thema's: keuzelijst met alle tags en hun aantal (#241). Hosts: sorteren op aantal thema's en
  scripts (#242). Gebruikers: laatste aanmelding als "… geleden" (#246).
- Editor: Ctrl+K "Selector kopiëren" (#254); een klik op de `!important`-teller springt naar
  de volgende (#259). Versies: "CSS van vN kopiëren" (#256).
- Dashboard: melding als drafts al een week of langer niet gepubliceerd zijn, met filter
  "Draft ligt al een week" op Thema's (#255). Themakaart: "op N hosts" opent Hosts gefilterd (#252).
- Hosts: alle zichtbare hostnamen kopiëren, één per regel (#257). Services: adres van een dienst
  kopiëren (#261).
- Editor via Ctrl+K: "Naar selector…" springt naar een gekozen stijlregel (#272) en
  "Palet-tokens kopiëren (:root)" (#275). Statusbalk: "live vN, … geleden", klik opent Versies
  (#273). Versies: `j`/`k` voor de volgende/vorige versie (#278).
- Themakaart ⋯: slug kopiëren (#274). Services: sorteren op "Langst niet bijgewerkt" (#276).
  Logboek: snelfilters Aanmeldingen, Thema's en API-keys (#277).
- Services: per dienst "Thema …" (opent de editor) of "Thema maken" voor die dienst, naam vooraf
  ingevuld; de API geeft `themes` per dienst (#281). Dashboard: tegel "Hosts zonder thema" (#282).
  Hosts: filter "Uitgeschakeld" (`?uit=1`) (#283).
- Editor via Ctrl+K: "Vaste kleuren → palet-tokens" (#284). Versies: zoeken op bericht, nummer en
  naam (#289). Thema's: favorieten ★ in deze browser, als balk op Thema's en het Dashboard (#290).
- Logboek: de details (`changes`) van een regel als JSON (#287). Beheer › Systeem:
  "Systeeminfo kopiëren" voor een bugmelding (#288).

### Aanmelden: Authentik is een toevoeging (SSO-principe)
- Een Authentik-login maakt nooit een tweede account bij een bestaand e-mailadres en koppelt
  ook niet vanzelf (`oidc_fout=account_bestaat`); lokaal aanmelden is geen "noodweg" meer maar
  gelijkwaardig (#260).
- Loginscherm: de knop "Aanmelden met Authentik" en het lokale formulier staan er allebei meteen
  (#262).
- Instellingen › Account: je lokale account zelf aan Authentik koppelen of ontkoppelen, na
  wachtwoord en MFA-code; migratie 0007 (`users.sso_subject`) (#263).
- Een account dat via Authentik ontstond, kiest na een verse Authentik-aanmelding een eigen
  wachtwoord en MFA, zodat het binnen kan als Authentik plat ligt; ook met
  `cssthema-account lokaal <e-mail>` (#264).
- `AUTH_MODE=lokaal` met `OIDC_ISSUER`, `OIDC_CLIENT_ID` en `OIDC_CLIENT_SECRET` zet Authentik
  erbij; `AUTH_MODE=oidc` blijft werken als alias. Installer en ClusterForge-recept volgen (#265).
- Gebruikers: bron "Lokaal + Authentik" voor een gekoppeld lokaal account, ook in de CSV
  (`authentik_gekoppeld`) (#269); `cssthema-account lijst` toont de koppeling en de
  Authentik-accounts zonder eigen wachtwoord (#270).
- 🔐 Beheer › Systeem: is Authentik bereikbaar, met de tijd in ms (#271).
- Een admin haalt de Authentik-koppeling van een ander lokaal account weg (👥 Gebruikers, of
  `cssthema-account ontkoppel <e-mail>`); wachtwoord en MFA blijven, de sessies vervallen
  (#285, #286).

### Gewijzigd
- Zabbix-thema herschreven: donker en leesbaar op Blue en Dark, getest op 7.0 en 7.4 (#297).

### Opgelost
- Mijn account toont altijd **Koppel Authentik** (uitgegrijsd met de reden als Authentik nog uit
  staat), en een Authentik-login van een niet-gekoppeld account toont op het loginscherm
  "Authentik-account nog niet gekoppeld" in plaats van stil terug te gaan naar het loginscherm.
- Beheer › Authentik: uit- en weer aanvinken van "Authentik aanzetten" bewaarde issuer en
  client-ID leeg. Uitzetten houdt de velden nu, aanzetten met een lege issuer wordt geweigerd,
  en het formulier verliest getypte waarden niet meer als je even naar een ander venster gaat.
- Snel typen in een zoekveld dat in de adresbalk staat, verloor letters (#187).
- E2E: een losse Monaco-fout bij het sluiten van de editor liet tests soms falen (#251).
- In de editor slikte Monaco na Ctrl+K de volgende toets in (#189).
- Thema-controle: de bewaarde vorige pagina van een ClusterForge-agent kon de oude app-versie
  laten winnen (#199).

### Sneller
- Pagina's laden pas als je ze opent: de hoofdbundel van het dashboard is half zo groot (#104).

### Security
- Lokale accounts: bekende wachtwoorden (`wachtwoord`, `azertyuiop`, …) worden geweigerd (#134).
- Lokale accounts: een sterktemeter bij een nieuw wachtwoord; Opslaan blijft uit tot de server
  het zal aanvaarden (#144).
- CI wordt rood bij bekende lekken in afhankelijkheden (`pip-audit`, `pnpm audit`);
  `certifi`, `opentelemetry-api` en `dompurify` bijgewerkt (#92).

### Docs en tests
- `docs/functies.md`: alle functies op één pagina (#78).
- `docs/ops/snelstart.md`: je eerste thema in 5 minuten (#97).
- E2E-tests voor drafts in bulk en alles exporteren (#84) en voor de verplichte login, met een
  tweede api met `AUTH_MODE=lokaal` (#99).
- `docs/ops/na-de-merge.md`: de server bijwerken na de grote merge, en hoe terug (#111).
- CI meet de testdekking van de backend (#117) en de frontend (#126) en faalt onder de drempel.
- E2E voor Overal afmelden en zoeken in de CSS (#125); docs bij met ronde 4 en 5 (#127).
- Toegankelijkheidstest ook op de editor en de versiepagina; het preview-vlak is nu met het
  toetsenbord bereikbaar (#137). E2E voor de prullenbak in bulk en het contrast (#138).
- Toegankelijkheidstest ook met een open dialoog (#148); e2e voor CSV, palet-import en de
  wachtwoordmeter (#150).
- E2E voor tags zetten en erop filteren, en hosts zoeken op thema (#162).
- E2E voor `/`, CSV van thema's en gebruikers, paletten zoeken en Ga naar regel (#189), en
  voor snel typen in de zoekvelden (#187).
- E2E voor ronde 10: sorteren op grootte, services als CSV, gebruikers sorteren, key hernoemen,
  logboek op periode, minimap en lettergrootte (#211).
- E2E voor ronde 11: g-sneltoetsen en `?`, kleuren en statusbalk, hostnaam kopiëren,
  404-knoppen (#227).
- E2E voor ronde 12: kleur vervangen, dubbele selectors, onbekende paletvariabelen, commentaar,
  filters op Hosts en Thema's, laatst geopend (#237).
- E2E voor ronde 13 (#247).
- E2E voor ronde 14 en het loginscherm met beide aanmeldwegen (#254, #259, #267); tests dat
  lokaal aanmelden, API-keys en afmelden werken terwijl Authentik plat ligt (#266).
- E2E voor ronde 16, met een axe-test op de nieuwe onderdelen (#291). Een lintfout (RUF002) uit
  #271 rechtgezet (#281).
- E2E voor ronde 15 (#279). Runbook en docs/03 noemden de auditacties verkeerd (`apikey.`,
  `auth.login`); nu `api_key.` en `account.login` (#277).
- Docs: het VIP 192.0.2.160 en het env-bestand van ClusterForge (#250).
- Toegankelijkheidstest (axe) op de hoofdpagina's (#106); e2e voor licht/donker en kleur per
  host en het e-mailvoorbeeld (#107).

## [1.0.0] - 2026-12-01

Eerste stabiele versie (de MVP uit docs/07): één centraal platform voor de CSS-thema's van alle
apps achter Nginx Proxy Manager, geïnstalleerd zonder Docker op een Debian 13-LXC of via
ClusterForge.

### Thema's en editor
- Thema's maken, dupliceren, verwijderen, exporteren en importeren (ook als zip); draft en
  gepubliceerde versies, versiegeschiedenis met diff en rollback.
- Monaco-editor met CSS-lint, autosave met conflictdetectie, paletten als `--ct-*`-tokens.
- Live preview op een echte pagina: capture-zips van `vastleggen.py`, geüploade HTML-pagina's
  en (nieuw) import via URL, met DOM-analyse, "selector matcht niets" en de gepubliceerde
  versie ernaast (#20, #24, #32).
- Huisstijl in de stijl van de homepage, met afgeleide thema's voor Proxmox, PBS, OPNsense,
  Authentik, NPM, Uptime Kuma, Vault-X, het media-platform en ClusterForge, en de knop
  "Huisstijl op alle hosts" met dry-run (#33).

### Levering en injectie
- Publieke CSS op `/<slug>.css`, `/themes/<slug>.css` en `@<n>`, met ETag/304, microcache en
  `stale-if-error`; thema-scripts (`.js`) zoals het algemene netwerkthema.
- Eén identieke `sub_filter`-regel in elke proxy host; per host kies je op de pagina Hosts welke
  thema's en scripts hij krijgt. `scripts/npm/regel.py` zet de regel in alle proxy hosts.
- Controle per host: wordt het thema geladen, en meldt het wanneer een app-update het thema
  breekt (webhook, Zabbix-items, Uptime Kuma) (#30).

### Aanmelden en beveiliging
- Dashboard op het LAN zonder login (standaard), lokale accounts met wachtwoord en MFA
  (`cssthema-account`, #28) of aanmelden via Authentik OIDC met rollen uit groepen, de lokale
  accounts als noodweg (#31).
- API-keys `ct_…` met scopes voor scripts en monitoring (Beheer → API-keys); een key zonder
  schrijf-scope mag alleen lezen.
- Audit-log van elke wijziging, te bekijken in Beheer → Logboek of via `GET /api/v1/audit`.
- Geheimen (wachtwoorden, tokens, API-keys, wachtwoorden in database-URL's) worden in de logs
  gemaskeerd.
- nginx: hoogstens 10 aanmeldpogingen per minuut per IP (naast de blokkering per account),
  extra security headers (`Cross-Origin-Opener-Policy`, `X-Permitted-Cross-Domain-Policies`).

### Beheer
- `deploy/debian/install.sh`: installeren en bijwerken met één commando, back-up vooraf,
  dashboard op elk IP van de machine (#23, #27).
- `cssthema-backup controleren`: proefterugzetting van een back-up in een aparte database;
  draait ook elke nacht na de back-up.
- `/healthz` en `/readyz` geven het versienummer; het dashboard toont het in Beheer.
- Installatie via ClusterForge: het recept `deploy/clusterforge/cssthema.cfr` voor één node, en
  de HA-template `cssthema` 1.0.0 van ClusterForge met Versie `v1.0.0` (deploy/clusterforge).
- Afhankelijkheden bijgewerkt (Dependabot, #29).
