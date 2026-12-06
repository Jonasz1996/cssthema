# Backlog

Eén overzicht van wat er nog moet gebeuren en wat er al klaarstaat. Bovenaan de nieuwe
backlog (elk punt = één eigen PR met groene CI en een testlijst van max. 5 stappen),
daaronder wat alleen Jonas kan doen. Laatst bijgewerkt: 1 december 2026 (ronde 15 toegevoegd; ronde 14 en SSO-principe S1–S7 klaar).

Stand 1 december 2026: alles tot en met ronde 13 zit in `main` (#67 en #69 tot #248, plus de
stapels van de andere werkstromen). Vanaf ronde 14 is elke PR gebaseerd op `main` en wordt hij
na een volledige lokale testrun meteen gemerged.

Legende: ✅ klaar (gemerged) · 🔨 bezig · ⏳ nog niet begonnen · 🟰 bestond al

## Nieuwe backlog

Volgorde = volgorde van uitvoeren. Elke PR stapelt op de vorige, zodat alles samen getest
kan worden. De basis is de integratie-PR (B0) met alle open stapels samen.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| B0 | Alle open stapels samen op één branch: conflicten opgelost, één migratieketen, CI groen. Daarmee kan alles in één keer gemerged worden. | tests / release | ✅ | #67 |
| B1 | **Licht/donker volgens de systeeminstelling, op alle apps** (idee Jonas): een automatische variant die het algemene thema en de huisstijl licht maakt als het toestel op licht staat (`prefers-color-scheme`), aan te zetten per host of voor `*`. | feature | ✅ | #69 |
| B2 | **Thema-preview naast elkaar vóór je publiceert** (idee Jonas): 🟰 de preview had al een knop *Vergelijken* (draft en live naast elkaar op dezelfde pagina, sinds fase 2). Nieuw: het publiceervenster biedt *Eerst naast elkaar bekijken*, dat de preview opent in die stand. | feature / UX | ✅ | #70 |
| B3 | **Versie-check per app** (idee Jonas): 🟰 grotendeels al gebouwd in #30 (gemerged, controle elke 6 uur, Zabbix/Uptime Kuma) en #40 (single-page apps, geschiedenis). Wat ontbreekt: de herkende **app-versie** per host tonen en in de melding zetten ("Jellyfin 10.10 → 10.11 brak het thema"). | feature | ✅ | #71 |
| B4 | **Themapakket voor e-mails en loginschermen** (idee Jonas): het Authentik-loginscherm krijgt al CSS via Brands › Custom CSS (huisstijl-stapel #41 → #58). Nieuw: e-mailtemplates voor Authentik (wachtwoord vergeten, uitnodiging, …) in de huisstijl, plus één downloadbaar pakket met CSS + templates + uitleg. | feature | ✅ | #72 |
| B5 | SSO via Authentik zonder klikwerk: een Authentik-**blueprint** die de OIDC-provider, de applicatie en de groepen `cssthema-admins/-editors/-viewers` in één keer aanmaakt. | SSO / docs | ✅ | #73 |
| B6 | Security: Content-Security-Policy voor het dashboard (de andere headers staan er al), getest met de preview-iframe en Monaco. | security | 🟰 | #64 (andere werkstroom) |
| B7 | Export als **userstyle** (`.user.css` voor Stylus) per host, voor apps waar proxy-injectie niet kan (CSP, Shadow DOM). Vergelijkbare tools (Stylus, theme.park) bieden dat ook. | feature | 🟰 | #68 (andere werkstroom) |
| B8 | Performance: gzip van de publieke CSS. Gemeten: het grootste thema (algemeen.css, 463 KB) comprimeren kost 10 ms, en browsers krijgen daarna een 304 dankzij de ETag. Geen winst te halen; niet gebouwd. | performance | 🟰 | gemeten 30/11 |
| B9 | ClusterForge: levert een agent een veranderde pagina aan (bv. na een app-update), dan start de thema-controle meteen in plaats van pas na 6 uur. | integratie | ✅ | #82 |
| B10 | Docs: één pagina "Wat kan cssthema" met alle functies, waar je ze vindt en welke instelling ze nodig hebben; README verwijst ernaar. | docs | ✅ | #78 |
| B11 | Tests: e2e voor drafts in bulk publiceren (#61, op een selectie) en alle thema's exporteren (B13). De verplichte login (#60) kreeg zijn e2e in R2-7. | tests | ✅ | #84 |
| B12 | Integratie-PR #67 bijwerken met de PR's die andere werkstromen intussen openden (#62 t/m #66, #68), zodat één merge nog altijd alles is. | release | ✅ | #67 (bijgewerkt 30/11) |
| B13 | Alle thema's in één keer exporteren en terugzetten vanuit het dashboard (nu kan dat per thema of met `cssthema-backup` op de server). | feature | ✅ | #76 |

## SSO-principe (1 december 2026)

Principe van Jonas (1/12, voor alle projecten): Authentik/LDAP is een **toevoeging**, geen
omzetting. Lokale aanmelding (gebruiker + wachtwoord + MFA) blijft altijd werken, ook voor
extensies/API-clients en als Authentik of nginx plat ligt. Een SSO-login maakt nooit een nieuw
leeg account voor iemand die al bestaat; koppelen gebeurt expliciet in de eigen instellingen,
met bevestiging. Deze punten gaan vóór de rest van ronde 14, in deze volgorde.

Doorlichting van main (2a74da8):
- ✅ Met `AUTH_MODE=oidc` blijft `POST /auth/login` (wachtwoord + verplichte MFA) werken, API-keys
  werken in elke modus, de installer maakt ook in oidc-modus `admin@cssthema` aan, en een
  onbereikbare Authentik raakt alleen `/auth/oidc/*`.
- ❌ Een Authentik-login zoekt alleen op `sub`. Bestaat er al een (lokaal) account met hetzelfde
  e-mailadres, dan maakt cssthema er stil een **tweede** account bij (rol uit de groepen).
- ❌ Een account dat via Authentik ontstond heeft geen wachtwoord: ligt Authentik plat, dan kan die
  gebruiker niet binnen. Er is geen manier om een lokaal account aan Authentik te koppelen.
- ❌ `AUTH_MODE=oidc` klinkt als een omschakeling; docs, installer en UI noemen lokaal inloggen een
  "noodweg" en het loginscherm verstopt het achter een link.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| S1 | **Geen tweede account bij SSO**: vindt een Authentik-login geen gekoppeld account maar wel een gebruiker met hetzelfde e-mailadres (hoofdletterongevoelig), dan weigert cssthema met `?oidc_fout=account_bestaat` ("meld je lokaal aan en koppel Authentik in Instellingen"), auditregel `account.oidc_denied` met reden. Nooit automatisch koppelen. | security / SSO | ✅ | #260 |
| S2 | **Docs en teksten: SSO is een toevoeging**: authentik-login.md, accounts.md, runbook.md, install.sh-meldingen, loginscherm en Gebruikers-pagina ("Lokaal (noodweg)" → "Lokaal") beschrijven Authentik als extra aanmeldweg naast lokaal, niet als vervanging. | docs / UX | ✅ | #260 |
| S3 | **Loginscherm: beide wegen even zichtbaar** met `AUTH_MODE=oidc`: het lokale formulier (e-mail, wachtwoord, MFA) staat meteen open, met daarboven de knop "Aanmelden met Authentik"; geen verborgen link meer. e2e: lokaal inloggen met oidc-modus zonder klik op een link. | UX | ✅ | #262 |
| S4 | **Authentik koppelen in Instellingen** (expliciet, met bevestiging): migratie met kolom `users.sso_subject` (nullable, uniek); knop *Authentik koppelen* in de eigen instellingen vraagt wachtwoord + MFA-code, start de OIDC-flow met `link=1` en de callback zet `sso_subject` op het **aangemelde** account (nooit op een ander). *Ontkoppelen* idem. Een Authentik-login zoekt eerst op `sso_subject`, dan op het oude `oidc_subject`. Audit `account.sso_linked` / `account.sso_unlinked`. | feature / SSO | ✅ | #263 |
| S5 | **Lokaal wachtwoord + MFA voor SSO-accounts**: een account dat via Authentik ontstond kan in Instellingen een wachtwoord en MFA instellen (eerst bevestigen met een verse Authentik-login), zodat het ook binnen kan als Authentik plat ligt. `cssthema-account` kan dat ook voor een admin. Het account blijft gekoppeld. | feature / SSO | ✅ | #264 |
| S6 | **Config: SSO aanzetten zonder lokale modus te verlaten**: `AUTH_MODE=lokaal` + ingevulde `OIDC_ISSUER/CLIENT_ID/SECRET` zet Authentik erbij (gelijk aan `oidc`, dat als alias blijft werken). Installer, ClusterForge-recept en docs gebruiken die vorm. `AUTH_MODE=lokaal` met lege OIDC-velden blijft puur lokaal. | config / SSO | ✅ | #265 |
| S7 | **Tests voor het principe**: integratietests dat lokale login en API-keys werken terwijl de OIDC-provider onbereikbaar is (discovery faalt), dat SSO nooit een account bijmaakt bij een bestaand e-mailadres, en dat koppelen alleen het aangemelde account raakt. | tests | ✅ | #266 |

## Plugin-regel (6 december 2026)

Jonas: elke nieuwe functie wordt meteen als plugin gebouwd (aan/uit, eigen afhankelijkheden,
niets in de kern als hij uit staat). De bestaande features opsplitsen start na de bugfixronde.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| P1 | De functies die sinds 6/12 gemerged zijn als plugin: `versiedetectie` (V1–V7), `stapelcontrole` (Z5) en `ongetest` (Z3). Uit = geen wissel, analyse, voorstel, lint of markering, en geen meldingen in het dashboard. Z4 zat al in `huisstijl`. | plugins | ✅ | #332 |

## Ronde V: versiedetectie per app (hoge prioriteit)

Idee van Jonas (1/12): krijgt een app een nieuwe versie (bv. Zabbix 7 naar 8), dan merkt
cssthema dat zelf, meldt nieuwe of verdwenen klassen en past het thema automatisch aan, zodat er
na een update niets wit blijft. Principe: wat met de hand gefixt wordt, moet automatisch gebeuren.
De basis bestaat al: de ClusterForge-agent stuurt `app_versie` en de stylesheets mee, en
"Wat veranderde" (`snapshot_changes`) vergelijkt een pagina met `<pagina>-vorige`. Wat ontbreekt
is dat het vanzelf gebeurt en dat het thema volgt.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| V1 | Versiewissel herkennen: komt er een agent-snapshot binnen met een andere `app_versie` dan de vorige van die pagina, dan bewaart cssthema een versiewissel (dienst, van, naar, wanneer) met auditregel `service.version_changed`. | feature | ✅ | #319 |
| V2 | Analyse per versiewissel (puur, getest): klassen/id's uit het thema die in de nieuwe versie weg zijn, en **ongedekte nieuwe regels**: regels uit de CSS van de app die nieuw zijn in deze versie, een lichte achtergrond (of donkere tekst) zetten en waarvan het thema de klassen niet kent. Dat is precies de witte datatable van Zabbix 8. | feature | ✅ | #321 |
| V3 | Automatisch voorstel: voor de ongedekte regels schrijft cssthema een blok `/* cssthema: automatisch na <app> <versie> */` met palet-tokens (achtergrond, tekst, rand) in de draft van het thema van die app. Per thema een instelling "Na een app-update automatisch publiceren" (standaard uit: dan staat het voorstel klaar als draft). | feature | ✅ (voorstel; auto-publiceren volgt) | #322 |
| V4 | Dit loopt vanzelf in de worker na elke agent-snapshot (en opnieuw te starten per dienst). | feature | ✅ (meteen bij de push; opnieuw via `POST /snapshots/{id}/version-proposal`) | #323 |
| V5 | Zichtbaar: melding op Dashboard en Services ("Zabbix 7.4 → 8.0: 2 klassen weg, 5 nieuwe lichte regels, voorstel in de draft") met link naar de editor en het verschil draft ⟷ live. | UX | ✅ (versie en link naar het voorstel; aantallen staan in /changes) | #324 |
| V6 | ClusterForge-kant nakijken: stuurt de agent bij elke push de versie en alle stylesheets van de app mee (ook wat pas later laadt)? Zo niet: PR op ClusterForge vanaf een eigen branch. | ClusterForge | ✅ | CF #658 |
| V7 | e2e van de hele keten (snapshot v1, snapshot v2 met nieuwe witte tabel → melding en voorstel in de draft), docs en CHANGELOG. | tests/docs | ✅ | #325 |

## Ronde 18: waarom een thema slecht uitpakt zonder dat iets het merkt

Punten uit de thread "Zabbix-thema verbeteren" (#297). Elke PR op `main`, lokaal volledig
getest en daarna gemerged; de CI moet nog lopen.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| Z1 | Contrastcheck per app: Playwright rendert de vastgelegde (ingelogde) pagina's met de stapel van de host en meldt tekst onder 4,5:1; resultaat op Hosts en in de drift-check. Basis: `scripts/themes/zabbix/testen.cjs` (functie `CONTRAST`). Eerste versie als plugin `contrastcheck`: knop *Contrast* in de editor-preview meet de snapshot met stapel en draft in de browser (geen Playwright op de server nodig). Resultaat op Hosts/drift-check volgt later. | kwaliteit | ✅ (deel 1) | #333 |
| Z2 | Schermafdruk voor/na bij publiceren van een app-thema, op de snapshot van die app, naast elkaar vóór het publiceren. 🟰 Bestaat al sinds B2: het publiceervenster biedt *Eerst naast elkaar bekijken* (draft en live naast elkaar op de snapshot in de preview), en *Zonder thema* toont de pagina zonder thema. Niet opnieuw gebouwd. | UX | 🟰 | #70 (B2) |
| Z3 | "Getest op"-status per app-thema: `alg-<app>.css` met kopcommentaar "NIET getest" (alleen loginpagina) als waarschuwing op het dashboard. | kwaliteit | ✅ | #329 |
| Z4 | Repo-thema nieuwer dan de versie op de server: melden en met één klik als nieuwe versie publiceren (nu blijft een bestaand thema staan). | feature | ✅ | #331 |
| Z5 | Lint op de volledige bundel per host: verboden patronen (scanlijnen via `repeating-linear-gradient`, `body::after`-overlays, het oude algemeen-concept) en dubbele basisthema's (`algemeen` + `alg-kern`) melden. | kwaliteit | ✅ | #330 |
| Z6 | Rekening houden met de eigen licht/donker-keuze van een app (Zabbix Blue/Dark, Grafana licht): per app-thema testen in beide. | kwaliteit | ⏳ | |
| Z7 | Geomap-tip in de docs: OSM-tegels geven 403 door `Referrer-Policy: no-referrer`; Referrer-Policy per host of tegelbron CARTO `dark_all` (staat al in `docs/ops/zabbix-thema.md`, ook in de runbook vermelden). | docs | ✅ | #328 |

## Ronde 17

Elke PR op `main`, lokaal volledig getest en daarna gemerged; de CI moet nog lopen. Welke apps
nog geen thema hebben, en wat breekt na een app-update.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R17-1 | Services: filter "Zonder thema"; een niet-gekoppeld thema `alg-<app>` telt mee als het aan de naam herkend wordt (`by_name`). | UX | ✅ | #293 |
| R17-2 | Dashboard: tegel "Diensten zonder thema" met link naar het filter. | UX | ✅ | #294 |
| R17-3 | Themakaart: toont de app (dienst) van het thema, met link naar Services ("selector matcht niets" bestond al als lint-waarschuwing). | UX | ✅ | #295 |
| R17-4 | Editor-lint: waarschuwing bij te laag contrast tussen `color` en `background(-color)` in één regel. | editor | ✅ | #296 |
| R17-5 | Thema's: tag toevoegen aan een selectie thema's. | UX | ✅ | #299 |
| R17-6 | Versies: het verschil downloaden als `.diff`. | UX | ✅ | #301 |
| R17-7 | Services: de kaart linkt naar die host op Hosts. | UX | ✅ | #302 |
| R17-8 | API-keys: vervaldatum met snelkeuze 30, 90 of 365 dagen. | beheer | ✅ | #303 |
| R17-9 | Gebruikers: filter "Zonder MFA" (`/users?mfa=nee`). | beheer | ✅ | #305 |
| R17-10 | Hosts: de thema's in de lijst linken naar hun editor. | UX | ✅ | #326 |
| R17-11 | e2e ronde 17. | tests | ✅ | #327 |
| R17-12 | `docs/functies.md` en CHANGELOG bij met ronde 17. | docs | ✅ | #327 |

## Ronde 16

Elke PR op `main`, lokaal volledig getest en daarna gemerged; de CI moet nog lopen. Thema bij
de app, beheer van gekoppelde accounts, en wat bij een bugmelding helpt.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R16-1 | Services: per dienst "Thema {naam}" (opent de editor) of "Thema maken" (nieuw thema voor die dienst, naam vooraf ingevuld); `ServiceSummary.themes`. | feature | ✅ | #281 |
| R16-2 | Dashboard: tegel "Hosts zonder thema" (aantal) met link naar `/hosts?zonder=1`. | UX | ✅ | #282 |
| R16-3 | Hosts: filter "Uitgeschakeld" (`/hosts?uit=1`). | UX | ✅ | #283 |
| R16-4 | Editor: Ctrl+K "Vaste kleuren → palet-tokens": kleuren die exact een token van het gekoppelde palet zijn, vervangen door `var(--ct-…)` (met aantal; Ctrl+Z maakt ongedaan). | editor | ✅ | #284 |
| R16-5 | Gebruikers (Admin): Authentik ontkoppelen voor een ander account, met audit. | SSO / beheer | ✅ | #285 |
| R16-6 | `cssthema-account ontkoppel <e-mail>`. | SSO / ops | ✅ | #286 |
| R16-7 | Logboek: klik op een regel toont de details (`changes`) als JSON. | UX | ✅ | #287 |
| R16-8 | Beheer › Systeem: "Systeeminfo kopiëren" (versies, database, Redis, Authentik, schijf) voor een bugmelding. | ops | ✅ | #288 |
| R16-9 | Versies: zoeken in de versieberichten. | UX | ✅ | #289 |
| R16-10 | Thema's: favorieten ★ (per browser) als balk met links op Thema's en het Dashboard. | UX | ✅ | #290 |
| R16-11 | e2e ronde 16. | tests | ✅ | #291 |
| R16-12 | `docs/functies.md` en CHANGELOG bij met ronde 16. | docs | ✅ | #292 |

## Ronde 15

Elke PR op `main`, lokaal volledig getest en daarna gemerged; de CI moet nog lopen. Eerst wat
het SSO-principe zichtbaar maakt voor de beheerder, dan kleine gemakken.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R15-1 | Gebruikers: bron "Lokaal + Authentik" voor een gekoppeld lokaal account (ook in de CSV). | SSO / UX | ✅ | #269 |
| R15-2 | `cssthema-account lijst` toont ook "Authentik gekoppeld" en de Authentik-accounts zonder eigen wachtwoord. | SSO / ops | ✅ | #270 |
| R15-3 | Instellingen › Systeem: is Authentik bereikbaar (discovery, met tijd in ms)? | SSO / ops | ✅ | #271 |
| R15-4 | Editor: Ctrl+K "Naar selector…" kiest een stijlregel uit de lijst en springt erheen. | editor | ✅ | #272 |
| R15-5 | Editor-statusbalk: "live vN, … geleden" met link naar Versies. | editor | ✅ | #273 |
| R15-6 | Themakaart ⋯: slug kopiëren. | UX | ✅ | #274 |
| R15-7 | Editor: Ctrl+K "Palet-tokens kopiëren (:root)" voor het gekoppelde palet (op Paletten bestond dit al). | editor | ✅ | #275 |
| R15-8 | Services: sorteren op laatste snapshot (nieuwste of oudste eerst). | UX | ✅ | #276 |
| R15-9 | Logboek: snelfilter "Aanmeldingen" (alle `account.*`-acties). | UX | ✅ | #277 |
| R15-10 | Versies: `j`/`k` voor de volgende/vorige versie in de lijst. | UX | ✅ | #278 |
| R15-11 | e2e ronde 15. | tests | ✅ | #279 |
| R15-12 | `docs/functies.md` en CHANGELOG bij met ronde 15. | docs | ✅ | #280 |

## Ronde 14

Elke PR op `main`, lokaal volledig getest en daarna gemerged; de CI moet nog lopen.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R14-1 | BACKLOG ronde 14; docs: dashboard op het VIP 192.168.114.160 en de instellingen in `/opt/cf-cssthema/files/.cf/cssthema.env` als cssthema via ClusterForge draait. | docs | ✅ | #250 |
| R14-2 | Thema's: "Gebruikt door 3 hosts" op de kaart opent Hosts, gefilterd op dat thema. | UX | ✅ | #252 |
| R14-3 | Editor: Ctrl+K "Kopieer selector" kopieert de selector van de regel onder de cursor. | editor | ✅ | #254 |
| R14-4 | Dashboard: melding als drafts al 7 dagen of langer niet gepubliceerd zijn, met link naar die drafts. | UX | ✅ | #255 |
| R14-5 | Versies: "Kopieer CSS" naast Download bij een versie. | UX | ✅ | #256 |
| R14-6 | Hosts: "Kopieer hostnamen" kopieert alle hostnamen in de (gefilterde) lijst, één per regel. | UX | ✅ | #257 |
| R14-7 | Editor: klik op de !important-teller in de statusbalk springt naar het volgende `!important`. | editor | ✅ | #259 |
| R14-8 | Services: knop om het adres van een dienst te kopiëren. | UX | ✅ | #261 |
| R14-9 | Tests: e2e voor ronde 14. | tests | ✅ | #267 |
| R14-10 | Docs: `docs/functies.md` en CHANGELOG bij met ronde 14. | docs | ✅ | #268 |
| R14-11 | Bug: Monaco gooit soms "AbstractContextKeyService has been disposed" als een diff-editor sluit (publiceervenster, Versies); die ene opruimmelding stilleggen (maakte de acceptatietest wisselvallig). | bug / tests | ✅ | #251 |

## Ronde 13

Ronde 12 is af (#229 → #238). Volgende punten, elk een eigen PR, gestapeld op R12-10 (#238).
Elke PR is lokaal getest; de CI moet nog lopen.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R13-1 | BACKLOG ronde 13. | docs | ✅ | #239 |
| R13-2 | Editor: "Lege stijlregels opruimen" via Ctrl+K (regels zonder declaraties weg). | editor | ✅ | #240 |
| R13-3 | Thema's: aantal per tag zichtbaar in de tagfilter ("#media (4)"). | UX | ✅ | #241 |
| R13-4 | Hosts: de kolommen Thema's en Scripts sorteerbaar op aantal. | UX | ✅ | #242 |
| R13-5 | Editor: kleurstaal in "Onbekende paletvariabelen" voor de fallback-waarde als die er is. | editor | ✅ | #243 |
| R13-6 | Dashboard: "Laatst geopend" kan je wissen. | UX | ✅ | #244 |
| R13-7 | Editor: Ctrl+K "Kopieer CSS" kopieert de hele draft naar het klembord. | editor | ✅ | #245 |
| R13-8 | Gebruikers: laatste aanmelding relatief ("3 dagen geleden") met de datum als tooltip. | UX | ✅ | #246 |
| R13-9 | Tests: e2e voor ronde 13. | tests | ✅ | #247 |
| R13-10 | Docs: `docs/functies.md` en CHANGELOG bij met ronde 13. | docs | ✅ | #248 |

## Ronde 12

Ronde 11 is af (#214 → #228). Volgende punten, elk een eigen PR, gestapeld op R11-10 (#228).
Elke PR is lokaal getest; de CI moet nog lopen.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R12-1 | BACKLOG ronde 12. | docs | ✅ | #229 |
| R12-2 | Kleuren in dit thema: een kleur overal in één keer vervangen door een andere. | editor | ✅ | #230 |
| R12-3 | Editor: "Dubbele selectors" via Ctrl+K: selectors die in meer dan één regel staan, klik springt erheen. | editor | ✅ | #231 |
| R12-4 | Hosts: filter "zonder thema" (hosts met een lege lijst stijlen). | UX | ✅ | #232 |
| R12-5 | Thema's: filter "door mij gewijzigd" (`?door=ik`). | UX | ✅ | #233 |
| R12-6 | Editor: "Onbekende paletvariabelen" via Ctrl+K: `var(--ct-…)` die niet in het palet staan en die het thema niet zelf declareert (dupliceren bestond al). | editor | ✅ | #234 |
| R12-7 | Dashboard: "Laatst geopend" met de vijf thema's die je het laatst in de editor had. | UX | ✅ | #235 |
| R12-8 | Editor: commentaar aan/uit voor de selectie ook in het commandopalet. | editor | ✅ | #236 |
| R12-9 | Tests: e2e voor ronde 12. | tests | ✅ | #237 |
| R12-10 | Docs: `docs/functies.md` en CHANGELOG bij met ronde 12. | docs | ✅ | #238 |

## Ronde 11

Ronde 10 is af (#200 → #213, inclusief de ClusterForge-PR's tot #204 via #67). Volgende punten,
elk een eigen PR, gestapeld op R10-10b (#213). Elke PR is lokaal getest; de CI moet nog lopen.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R11-1 | BACKLOG ronde 11. | docs | ✅ | #214 |
| R11-2 | Sneltoetsen om te navigeren: `g` en dan `d` (dashboard), `t` (thema's), `p` (paletten), `h` (hosts), `s` (services), `u` (gebruikers), `b` (beheer). | UX | ✅ | #215 |
| R11-3 | `?` buiten de editor toont de sneltoetsen van de app. | UX | ✅ | #216 |
| R11-4 | Editor: "Kleuren in dit thema" (Ctrl+K): alle kleuren met een staal, klik springt naar het eerste gebruik. | editor | ✅ | #217 |
| R11-5 | Themakaart: wie de draft het laatst wijzigde, en wanneer. | UX | ✅ | #219 |
| R11-6 | Hosts: een hostnaam met één klik kopiëren. | UX | ✅ | #221 |
| R11-7 | Editor: aantal regels en selectors in de statusbalk. | editor | ✅ | #223 |
| R11-8 | 404-pagina: knoppen naar de hoofdpagina's in plaats van alleen "terug". | UX | ✅ | #226 |
| R11-9 | Tests: e2e voor ronde 11. | tests | ✅ | #227 |
| R11-10 | Docs: `docs/functies.md` en CHANGELOG bij met ronde 11. | docs | ✅ | #228 |

## Ronde 10

Ronde 9 is af (#164 → #199, inclusief drie keer de nieuwe ClusterForge-PR's via #67). Volgende
punten, elk een eigen PR, gestapeld op R9-10b (#199). GitHub Actions heeft een lange wachtrij;
elke PR is lokaal getest, de CI moet nog lopen.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R10-1 | BACKLOG ronde 10. | docs | ✅ | #200 |
| R10-2 | Editor: minimap aan/uit (Ctrl+K), onthouden per browser. | editor | ✅ | #202 |
| R10-3 | Thema's: sorteren op grootte (grootste eerst). | UX | ✅ | #205 |
| R10-4 | Services: de (gefilterde) lijst als CSV downloaden. | feature | ✅ | #206 |
| R10-5 | Gebruikers: sorteren op naam, rol of laatste aanmelding. | UX | ✅ | #207 |
| R10-6 | Beheer: een API-key hernoemen. | feature | ✅ | #208 |
| R10-7 | Auditlog: ook in de lijst filteren op periode (vanaf/tot), niet alleen in de CSV. | feature | ✅ | #209 |
| R10-8 | Editor: lettergrootte groter/kleiner (Ctrl+K), onthouden per browser. | editor | ✅ | #210 |
| R10-9 | Tests: e2e voor ronde 10. | tests | ✅ | #211 |
| R10-10 | Docs: `docs/functies.md` en CHANGELOG bij met ronde 10. | docs | ✅ | #212 |
| R10-10b | Tussendoor: de ClusterForge-PR's tot #204 via #67 in de keten. | release | ✅ | #213 |

## Ronde 9

Ronde 8 is af (#153 → #163). Volgende punten, elk een eigen PR, gestapeld op R8-10 (#163).
GitHub Actions heeft een lange wachtrij (gratis plan: max. 20 gelijktijdige jobs voor alle
projecten samen). Elke PR is lokaal getest; de CI moet nog lopen.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R9-1 | BACKLOG ronde 9. | docs | ✅ | #164 |
| R9-2 | Sneltoets `/` zet de cursor in het zoekveld (Thema's, Hosts, Gebruikers, Services). | UX | ✅ | #166 |
| R9-3 | Thema's: de (gefilterde) lijst als CSV downloaden (naam, slug, tags, grootte, live-versie). | feature | ✅ | #169 |
| R9-4 | Gebruikers: de (gefilterde) lijst als CSV downloaden. | feature | ✅ | #170 |
| R9-5 | Paletten: zoeken op naam. | UX | ✅ | #172 |
| R9-5b | Tussendoor: de nieuwe ClusterForge-PR's (#142, #161, #165, #167, #168, #171) via #67 in de keten opnemen. | release | ✅ | #177 |
| R9-6 | Thema-instellingen: bestaande tags voorstellen tijdens het typen. | UX | ✅ | #180 |
| R9-7 | Auditlog: filteren op wie het deed (klik op een naam). | feature | ✅ | #181 |
| R9-8 | Editor: "Ga naar regel" (Ctrl+G) in het commandopalet en het sneltoetsenoverzicht. | editor | ✅ | #182 |
| R9-8b | Bug (gevonden bij de e2e van R9-9): snel typen in een zoekveld dat in de adresbalk staat (Hosts, Thema's, Services, Gebruikers, auditlog) verloor letters. | bug | ✅ | #187 |
| R9-9 | Tests: e2e voor `/`, CSV van thema's en gebruikers, en paletten zoeken. | tests | ✅ | #189 |
| R9-9b | Tussendoor: de ClusterForge-PR's tot #179 via #67 in de keten opnemen. | release | ✅ | #195 |
| R9-10 | Docs: `docs/functies.md` en CHANGELOG bij met ronde 9. | docs | ✅ | #196 |
| R9-10b | Tussendoor: de ClusterForge-PR's tot #194 via #67 in de keten, plus fix: de bewaarde vorige pagina kon in de thema-controle de oude app-versie laten winnen. | release / bug | ✅ | #199 |

## Ronde 8

Ronde 7 is af (#140 → #151). Volgende punten, elk een eigen PR, gestapeld op R7-10 (#151).
GitHub Actions heeft een lange wachtrij (gratis plan: max. 20 gelijktijdige jobs voor alle
projecten samen). Elke PR is lokaal getest; de CI moet nog lopen.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R8-1 | BACKLOG ronde 8. | docs | ✅ | #153 |
| R8-2 | Thema's: klik op een tag om de lijst op die tag te filteren (`/themes?tag=media`). | UX | ✅ | #154 |
| R8-3 | Editor: regelterugloop aan/uit (Alt+Z), onthouden per browser. | editor | ✅ | #155 |
| R8-4 | Thema's: een kant-en-klare `<link>`-tag kopiëren (voor apps waar je de HTML zelf aanpast). | feature | ✅ | #156 |
| R8-5 | Login: wachtwoord tonen/verbergen met een knop (👁). | UX / toegankelijkheid | ✅ | #157 |
| R8-6 | Thema-instellingen: tags bewerken. 🟰 Een versie als `.css` downloaden kon al (Versies › ⤓); bij het nakijken bleek dat tags nergens in het dashboard te zetten waren, dus dat werd dit punt. | feature | ✅ | #158 |
| R8-7 | Hosts: zoeken ook op thema- en scriptnaam ("welke hosts krijgen `alg-jellyfin`?"). | UX | ✅ | #159 |
| R8-8 | Gebruikers: zoeken op naam of e-mail en filteren op rol. | UX | ✅ | #160 |
| R8-9 | Tests: e2e voor tags zetten en erop filteren, en zoeken op thema bij Hosts. | tests | ✅ | #162 |
| R8-10 | Docs: `docs/functies.md` en CHANGELOG bij met ronde 8. | docs | ✅ | #163 |

## Ronde 7

Ronde 6 is af (#130 → #139). Volgende punten, elk een eigen PR, gestapeld op R6-10 (#139).
GitHub Actions draait sinds 30/11 ~16:20 niets (alle runs blijven in de wachtrij). Elke PR is
lokaal getest (backend pytest, vitest, e2e waar relevant); de CI moet nog lopen zodra Actions weer werkt.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R7-1 | BACKLOG ronde 7; vermelding dat de CI van rondes 1-7 nog moet lopen. | docs | ✅ | #140 |
| R7-2 | Hosts: de (gefilterde) lijst als CSV downloaden, bv. om in een spreadsheet na te kijken. | feature | ✅ | #141 |
| R7-3 | Thema's: waarschuwing op de kaart voor thema's groter dan 500 KB (trager laden in elke app). | UX / performance | ✅ | #143 |
| R7-4 | Lokale accounts: wachtwoordsterkte tonen terwijl je typt (lengte, variatie, veelgebruikt). | security / UX | ✅ | #144 |
| R7-5 | Editor: aantal `!important`-regels in de statusbalk, als hint voor CSS die moeilijk te overschrijven is. | editor | ✅ | #145 |
| R7-6 | Paletten: een palet exporteren als JSON en weer importeren (delen tussen installaties). | feature | ✅ | #147 |
| R7-7 | Toegankelijkheid: 🟰 Hosts, Paletten en Beheer hadden al een axe-test (R3-8). Nieuw: axe ook met een open dialoog (Nieuwe host, Nieuw thema). | tests | ✅ | #148 |
| R7-8 | Beheer: het audit log filteren op actie (bv. `theme.`), met de filter in de adresbalk zodat een gefilterde lijst te delen is. | UX | ✅ | #149 |
| R7-9 | Tests: e2e voor CSV-download, palet exporteren/importeren en de wachtwoordmeter. | tests | ✅ | #150 |
| R7-10 | Docs: `docs/functies.md`, runbook en CHANGELOG bij met ronde 7. | docs | ✅ | #151 |

## Ronde 6

Ronde 5 is af (#120 → #129). Volgende punten, elk een eigen PR, gestapeld op R5-10 (#129).

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R6-1 | CHANGELOG: ronde 5 in "Nog niet uitgebracht"; BACKLOG ronde 6. | docs | ✅ | #130 |
| R6-2 | Thema's: een selectie in één keer naar de prullenbak (met bevestiging; terug via "Verwijderd"). Handig samen met het filter "Op geen enkele host". | feature | ✅ | #131 |
| R6-3 | Paletten: contrastcontrole (WCAG AA) tussen tekst- en achtergrondkleuren in de paletbewerker. | toegankelijkheid | ✅ | #132 |
| R6-4 | Beheer: API-keys die 90 dagen niet gebruikt zijn, markeren (kandidaat om in te trekken). | security | ✅ | #133 |
| R6-5 | Security: veelgebruikte wachtwoorden weigeren bij lokale accounts. | security | ✅ | #134 |
| R6-6 | Systeem: leeftijd van de laatste back-up en proefterugzetting; het dashboard waarschuwt na 36 uur. | beheer | ✅ | #135 |
| R6-7 | Hosts: kolommen sorteren (naam, status, aan/uit). | UX | ✅ | #136 |
| R6-8 | Tests: toegankelijkheidstest (axe) ook op de editor en de versiepagina. | tests | ✅ | #137 |
| R6-9 | Tests: e2e voor de prullenbak in bulk en de contrastcontrole. | tests | ✅ | #138 |
| R6-10 | Docs: `docs/functies.md` en het runbook bij met ronde 6. | docs | ✅ | #139 |

## Ronde 5

Ronde 4 is af (#110 → #119). Volgende punten, elk een eigen PR, gestapeld op R4-10 (#119).

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R5-1 | CHANGELOG: ronde 4 in "Nog niet uitgebracht"; BACKLOG ronde 5. | docs | ✅ | #120 |
| R5-2 | Editor: openen op een regel (`/editor/<id>?regel=12`); de resultaten van "Ook in de CSS" (R4-9) springen naar die regel. | UX | ✅ | #121 |
| R5-3 | Thema's: filter "op geen enkele host" om ongebruikte thema's op te ruimen. | UX | ✅ | #122 |
| R5-4 | Beheer › Mijn account: laatste aanmelding (tijd en IP) tonen. | security | ✅ | #123 |
| R5-5 | Dashboard: waarschuwing als `storage` of `css-files` minder dan 10 % vrij heeft (uit R4-10). | beheer | ✅ | #124 |
| R5-6 | Tests: e2e voor Overal afmelden (login-project) en voor zoeken in de CSS. | tests | ✅ | #125 |
| R5-7 | Tests: testdekking voor de frontend in CI, met een drempel (zoals R4-8 voor de backend). | tests | ✅ | #126 |
| R5-8 | Docs: `docs/functies.md` en het runbook bijwerken met ronde 3 en 4 (Overal afmelden, Systeem, CSS zoeken, hosts exporteren). | docs | ✅ | #127 |
| R5-9 | Editor: overzicht van de sneltoetsen (knop `?` en in het commandopalet). | UX | ✅ | #128 |
| R5-10 | Zabbix: items voor databasegrootte en vrije ruimte van `storage`, uit `GET /api/v1/system`. | monitoring | ✅ | #129 |

## Ronde 4

Ronde 3 is af. Volgende punten, weer elk een eigen PR, gestapeld op R3-10 (#108). ClusterForge-
integratie laat ik aan de ClusterForge-werkstroom (stapel #74 → #95, zit in #67).

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R4-1 | CHANGELOG: ronde 3 in "Nog niet uitgebracht"; BACKLOG ronde 4. | docs | ✅ | #110 |
| R4-2 | Docs: "Bijwerken naar 1.1" voor na de merge: wat verandert er (login verplicht, nieuwe instellingen, Authentik-blueprints), in welke volgorde, en hoe terug. Werd `docs/ops/na-de-merge.md` (de versie komt uit de release-workflow). | docs / release | ✅ | #111 |
| R4-3 | Hosts: alle koppelingen als JSON exporteren (terugzetten via de bestaande import). | feature | ✅ | #112 |
| R4-4 | Thema's: op de kaart en in de editor tonen welke hosts het thema gebruiken. | UX | ✅ | #113 |
| R4-5 | Hosts: zoekterm en "alleen problemen" in de URL; de dashboard-tegel met hostfouten opent die lijst. | UX | ✅ | #114 |
| R4-6 | Editor: CSS opmaken (knop en Shift+Alt+F). | feature | ✅ | #115 |
| R4-7 | Security: "Overal afmelden" voor je eigen account (alle sessies ongeldig). | security | ✅ | #116 |
| R4-8 | Tests: minimale testdekking (coverage) voor de backend in CI. | tests | ✅ | #117 |
| R4-9 | Thema's: zoeken in de CSS van alle thema's (bv. welk thema `.x-panel` gebruikt). | feature | ✅ | #118 |
| R4-10 | Beheer: systeeminfo (PostgreSQL, Redis, vrije schijfruimte voor CSS en snapshots). | beheer | ✅ | #119 |

## Ronde 3

Ronde 2 is af. Volgende punten, weer elk een eigen PR, gestapeld op R2-7 (#99).

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R3-1 | CHANGELOG: ronde 2 in "Nog niet uitgebracht" (agent-versie, licht/donker per host, snelstart, Authentik-brand, audits in CI, e2e login). | docs | ✅ | #100 |
| R3-2 | Hosts: per host **opnieuw controleren** (alleen die host) in plaats van altijd alle hosts. | UX | ✅ | #101 |
| R3-3 | Hosts: filter "alleen problemen" (gebroken thema, regel laadt niet, host onbereikbaar). | UX | ✅ | #102 |
| R3-4 | Hosts: **kleurvariant** (Nord, Dracula, Catppuccin, Gruvbox, Oceaan) per host in één klik kiezen, zoals licht/donker. | feature | ✅ | #103 |
| R3-5 | Performance: de editor (Monaco) pas laden als je hem opent, zodat het dashboard sneller start (bundel nu > 500 kB). Monaco was al lazy; nu ook alle andere pagina's: hoofdbundel 620 → 304 kB. | performance | ✅ | #104 |
| R3-6 | Authentik: **Afmelden** meldt ook af bij Authentik (OIDC end-session), met een instelling om dat uit te zetten. | SSO | ✅ | #105 |
| R3-7 | Security: aanmelden blokkeert een account na te veel foute pogingen (bovenop de rate limit van nginx), met melding in de audit-log. 🟰 Bestond al sinds #28: na 10 foute pogingen 15 minuten geblokkeerd, `account.login_denied` in de audit-log (docs/ops/accounts.md). | security | 🟰 | #28 |
| R3-8 | Tests: toegankelijkheidscontrole (axe) in de e2e op de hoofdpagina's. | tests | ✅ | #106 |
| R3-9 | Tests: e2e voor licht/donker per host (R2-9) en het e-mailvoorbeeld (R2-4). Ook de kleurvariant (R3-4). | tests | ✅ | #107 |
| R3-10 | Beheer: de audit-log als CSV downloaden (filter op actie en periode). | feature | ✅ | #108 |
| R3-11 | ClusterForge: op Services per app zien wanneer de agent laatst aanleverde en een waarschuwing als dat > 1 dag geleden is. 🟰 Gebouwd door de ClusterForge-werkstroom als #87 ("niet meer gezien" na 3 dagen); #109 gesloten als dubbel. | integratie | 🟰 | #87 |

## Ronde 2

De eerste backlog is af. Volgende punten, op dezelfde manier: elk een eigen PR, gestapeld.

| # | Punt | Soort | Status | PR |
|---|---|---|---|---|
| R2-1 | CHANGELOG: een sectie "Nog niet uitgebracht" met alles uit deze backlog, klaar voor versie 1.1.0. | docs | ✅ | #85 |
| R2-2 | Versie-check: de app-versie die een ClusterForge-agent meestuurt (die kent hij exact) gaat voor op de geraden versie. | integratie | ✅ | #93 |
| R2-3 | Licht/donker: ook hs-clusterforge en de kleine details van de huisstijl (selectie, schaduwen) volgen de lichte variant. | bug / UX | ✅ | #86 |
| R2-4 | E-mailvoorbeeld in het dashboard: de drie Authentik-mails bekijken met voorbeeldgegevens vóór je ze installeert. | UX | ✅ | #88 |
| R2-5 | Zabbix: item per host met de app-versie en of het thema gebroken is (sjabloon + docs). | monitoring | ✅ | #89 |
| R2-6 | Security: `pip-audit` en `pnpm audit` in CI, zodat bekende lekken in afhankelijkheden de build rood maken. | security | ✅ | #92 |
| R2-7 | Tests: e2e voor de verplichte login op het LAN (#60), met een tweede api met `AUTH_MODE=lokaal`. | tests | ✅ | #99 |
| R2-8 | Docs: snelstart "je eerste thema in 5 minuten", van installatie tot een app met de huisstijl. | docs | ✅ | #97 |
| R2-9 | UX: op de Hosts-pagina per host in één klik licht/donker kiezen, zonder het huisstijlvenster. | UX | ✅ | #96 |
| R2-10 | Authentik: de blueprint bindt ook het themapakket (brand met Custom CSS), zodat het loginscherm meteen de huisstijl heeft. | SSO | ✅ | #98 |

## Wat alleen Jonas kan doen

- `main` uitrollen op de drie cssthema-nodes via ClusterForge (uitrolstappen en testlijst in PR #249).
- In GitHub › Settings › General de standaardbranch op `main` zetten.
- Authentik: de blueprint importeren (`deploy/authentik/cssthema-blueprint.yaml`, of de stappen in docs/ops/authentik-login.md).
