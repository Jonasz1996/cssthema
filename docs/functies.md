# Wat kan cssthema

Alle functies op één pagina: wat het doet, waar je het vindt en wat het nodig heeft. Uitleg per
onderdeel staat in de gelinkte docs. Stand: 30 november 2026 (met alle open PR's tot en met de
backlog in [BACKLOG.md](../BACKLOG.md)).

## Thema's maken en bewerken

| Functie | Waar | Nodig | Meer |
|---|---|---|---|
| Thema's maken, dupliceren, verwijderen (prullenbak) en terugzetten; tags zetten (Instellingen, met voorstellen van bestaande tags) en erop filteren (klik op een tag, `/themes?tag=media`) | 🎨 Thema's, Editor › Instellingen | — | [04-ui-wireframes](04-ui-wireframes.md) |
| Editor met Monaco: autocomplete, lint, autosave, undo/redo, Ctrl+K commando's, Ctrl+P snel openen | Thema › Bewerken | — | [preview-en-editor](ops/preview-en-editor.md) |
| Live preview op de demo-pagina of een snapshot van je app, desktop/tablet/mobiel | Editor, rechts | snapshot: zie Services | [preview-en-editor](ops/preview-en-editor.md) |
| Element kiezen in de preview, regel onder de cursor licht op | Editor › preview | — | [preview-en-editor](ops/preview-en-editor.md) |
| Draft en live naast elkaar vergelijken, ook vanuit het publiceervenster | Preview › Vergelijken, of Publiceren › Eerst naast elkaar bekijken | een live versie | [preview-en-editor](ops/preview-en-editor.md) |
| Publiceren met versies, diff, terugzetten (rollback); CSS van een versie kopiëren | Editor › Publiceren, Versies | — | — |
| Drafts in bulk publiceren of opruimen (met droge run) | Thema's › Drafts in bulk | — | — |
| Zoeken in de CSS van alle thema's ("Ook in de CSS"), klik opent de editor op die regel | 🎨 Thema's › zoekveld | — | — |
| Zien op welke hosts een thema live staat (klik opent Hosts gefilterd); filter "Op geen enkele host" | 🎨 Thema's (kaart, status), editor › statusbalk | — | — |
| Melding voor drafts die al een week liggen; filter "Draft ligt al een week" | 📊 Dashboard, 🎨 Thema's › Status | — | — |
| Een selectie thema's in één keer naar de prullenbak (terug via "Verwijderd") | 🎨 Thema's › ☑ Selecteren | — | — |
| Overzicht van de sneltoetsen | Editor › `?` of Ctrl+K › Sneltoetsen | — | — |
| Ga naar regel | Editor › Ctrl+G of Ctrl+K › Ga naar regel | — | — |
| Naar een stijlregel springen (lijst met zoekveld) | Editor › Ctrl+K › Naar selector… | — | — |
| Live versie en hoe lang geleden, klik opent Versies | Editor › statusbalk | — | — |
| Door de versies lopen met `j`/`k` | Versies | — | — |
| Palet-tokens van het gekoppelde palet kopiëren als `:root { … }` | Editor › Ctrl+K, 🖌️ Paletten › CSS | — | — |
| Slug van een thema kopiëren | 🎨 Thema's › kaart › ⋯ | — | — |
| Vaste kleuren die in het palet staan vervangen door `var(--ct-…)` | Editor › Ctrl+K › Vaste kleuren → palet-tokens | gekoppeld palet | — |
| Versies zoeken op bericht, nummer (`v12`) of naam | Versies › zoekveld | — | — |
| Favoriete thema's (★, in deze browser) als balk met links | 🎨 Thema's (kaart), 📊 Dashboard | — | — |
| Zoekveld van een lijst (Thema's, Hosts, Gebruikers, Services, Paletten) met `/` | overal | — | — |
| Naar een pagina met `g` + letter (`g d`, `g t`, `g p`, `g h`, `g s`, `g i`, `g b`, `g u`); `?` toont alle sneltoetsen | overal | — | — |
| Kleuren in dit thema (aantal, klik springt naar de eerste plek) | Editor › Ctrl+K › Kleuren in dit thema | — | — |
| Stijlregels en selectors tellen | Editor › statusbalk | — | — |
| Hostnaam kopiëren, of alle zichtbare hostnamen (één per regel) | 🌐 Hosts › ⧉ naast de naam, ⧉ Hostnamen kopiëren | — | — |
| Adres van een dienst kopiëren | 📸 Services › ⧉ naast het adres | — | — |
| Services sorteren op adres, naam, laatst veranderd of langst niet bijgewerkt (`?sort=stale`) | 📸 Services › Sorteren | — | — |
| Thema van een dienst openen, of er een maken voor die dienst | 📸 Services › kaart | — | — |
| Diensten zonder thema (filter `/services?filter=notheme`, tegel op het dashboard); een `alg-<app>` telt mee als de naam klopt | 📸 Services, 📊 Dashboard | — | — |
| Themakaart toont de app (dienst) van het thema | 🎨 Thema's | — | — |
| Waarschuwing bij te laag contrast tussen `color` en `background` in één regel | Editor › lint | — | — |
| Tag toevoegen aan een selectie thema's | 🎨 Thema's › ☑ Selecteren | — | — |
| Verschil tussen versies downloaden als `.diff` | Versies | — | — |
| Dienst linkt naar zijn host; een thema in de stapel van een host linkt naar zijn editor | 📸 Services, 🌐 Hosts | — | — |
| Hosts zonder thema tellen (tegel) en uitgeschakelde hosts filteren (`/hosts?uit=1`) | 📊 Dashboard, 🌐 Hosts | — | — |
| Een kleur overal vervangen | Editor › Ctrl+K › Kleuren in dit thema › ✎ | — | — |
| Dubbele selectors en onbekende `var(--ct-…)` vinden | Editor › Ctrl+K | — | — |
| Commentaar aan/uit | Editor › Ctrl+/ of Ctrl+K | — | — |
| Hosts zonder thema (`/hosts?zonder=1`), thema's door mij gewijzigd (`/themes?door=ik`) | 🌐 Hosts, 🎨 Thema's | — | — |
| Laatst geopende thema's (te wissen met ✕) | 📊 Dashboard, bovenaan | — | — |
| Lege stijlregels opruimen, CSS kopiëren, selector van de regel onder de cursor kopiëren | Editor › Ctrl+K | — | — |
| Filteren op tag met aantallen | 🎨 Thema's › Alle tags | — | — |
| Lijst als CSV: thema's, hosts, services, gebruikers | 🎨 Thema's, 🌐 Hosts, 📸 Services, 👥 Gebruikers › ⬇ CSV | — | — |
| Thema's sorteren (gewijzigd, naam, aangemaakt, grootte) | 🎨 Thema's › Sorteren | — | — |
| Regelterugloop, minimap en lettergrootte, onthouden per browser | Editor › Alt+Z of Ctrl+K | — | — |
| Kant-en-klare `<link>`-tag kopiëren voor apps waar je de HTML zelf aanpast | Thema-kaart › ⋯, Editor › ⤓ | — | — |
| CSS opmaken (inspringen) | Editor › Opmaken, Shift+Alt+F | — | — |
| Aantal `!important` (oranje vanaf 50; klik springt naar de volgende) en waarschuwing voor thema's vanaf 500 KB | Editor › statusbalk, 🎨 Thema's (kaart) | — | — |
| Editor op een regel openen | `/editor/<id>?regel=12` | — | — |
| Paletten (`--ct-*`-tokens) maken, dupliceren, bewerken, met contrastcontrole (WCAG AA); als JSON exporteren en importeren; zoeken op naam | 🖌️ Paletten | — | — |
| CSS-template maken uit een geüploade pagina | Preview › CSS-template | snapshot | [preview-en-editor](ops/preview-en-editor.md) |
| AI-voorstellen (Claude schrijft CSS voor de app in de preview) | Preview › AI-voorstel, 🤖 AI-studio | `ANTHROPIC_API_KEY` | [preview-en-editor](ops/preview-en-editor.md) |

## Importeren en exporteren

| Functie | Waar | Nodig | Meer |
|---|---|---|---|
| `.css`, `.cssthema.zip` of een zip met losse bestanden importeren | 📥 Import › Uploaden | — | — |
| Handgemaakte CSS uit `CSS_FILES_DIR` overnemen | 📥 Import | — | — |
| Eén thema exporteren als `.css`, bundel of Stylus-userstyle | Thema › Exporteren | — | [huisstijl](ops/huisstijl.md) |
| Alle host-koppelingen als JSON exporteren en terugzetten | Hosts › Exporteren; terug via Hosts › Importeren | — | — |
| Alle thema's in één zip exporteren en terugzetten | Thema's › Alles exporteren; terug via Import › Uploaden | — | [runbook § 6](ops/runbook.md) |

## Apps en pagina's van apps

| Functie | Waar | Nodig | Meer |
|---|---|---|---|
| Pagina van een app vastleggen (HTML + screenshots) op je pc | `scripts/capture/vastleggen.py` | Python + Playwright op je pc | [scripts/capture](../scripts/capture/README.md) |
| Pagina importeren via URL of upload, opnieuw ophalen | 🧩 Services | — | [preview-en-editor](ops/preview-en-editor.md) |
| App herkennen, lijst URL's ontdekken | 🔎 Ontdekken, `cssthema-ontdek` | — | — |
| ClusterForge-agents leveren de pagina van hun app aan | 🧩 Services (filter Van ClusterForge) | API-key met scope `snapshots:push` | [clusterforge-snapshots](ops/clusterforge-snapshots.md) |
| Nieuwe app-versie: analyse (verdwenen klassen, nieuwe lichte regels), voorstel in de draft, melding op Dashboard en Services | 📸 Services › Wat veranderde, 📊 Dashboard | ClusterForge-agent | [clusterforge-snapshots](ops/clusterforge-snapshots.md) |

## Thema's bij je apps krijgen

| Functie | Waar | Nodig | Meer |
|---|---|---|---|
| Eén NPM-regel met `$host` voor alle proxy hosts; per host kiezen welke thema's en scripts; zoeken op host, thema of script | 🌐 Hosts | de regel in NPM | [uitrol](ops/uitrol.md), [10-theme-injectie](10-theme-injectie.md) |
| De regel in alle proxy hosts zetten (droge run, back-up, terugdraaien) | `scripts/npm/regel.py` | NPM-login met MFA-code | [scripts/npm](../scripts/npm/README.md) |
| Vast NPM-blok per app (alternatief voor de regel) | Hosts › NPM-config | — | [huisstijl](ops/huisstijl.md) |
| Proxy hosts uit NPM lezen | Hosts › Uit NPM | NPM-login met MFA-code | [huisstijl](ops/huisstijl.md) |
| Huisstijl (stijl van de homepage) op alle hosts, per app een eigen thema | Hosts › Huisstijl op alle hosts | — | [huisstijl](ops/huisstijl.md) |
| Licht/donker volgens de systeeminstelling (of altijd licht) | Hosts › Huisstijl › Licht of donker, of per host de knop Licht/donker | — | [huisstijl](ops/huisstijl.md) |
| Kleurvarianten Nord, Dracula, Catppuccin, Gruvbox, Oceaan | Hosts › kolom Kleur (of `alg-var-*` bij een host) | — | [themes/README](../themes/README.md) |
| Eigen thema's voor eigen apps (Vault-X, ClusterForge): CSS + gloed-script | `themes/eigen/` | — | [themes/eigen](../themes/eigen/README.md) |
| Themapakket voor Authentik-login, e-mails van Authentik en NPM (Stylus) | Hosts › Huisstijl › Pakket | — | [huisstijl](ops/huisstijl.md) |
| Publieke CSS met ETag, cache en versies (`/<slug>.css`, `/<slug>@<n>.css`) | CSS-domein | `PUBLIC_BASE_URL` | [05-api-specificatie](05-api-specificatie.md) |

## Controleren en melden

| Functie | Waar | Nodig | Meer |
|---|---|---|---|
| Gezondheidscontrole per host: laadt de regel, staat de CSS er; ook één host opnieuw; filter "alleen problemen" (ook in de URL: `/hosts?problemen=1`); sorteren op status; lijst als CSV | Hosts › Controleren, of status › Opnieuw controleren | — | [runbook-thema-gebroken](ops/runbook-thema-gebroken.md) |
| Breekt een app-update het thema? Elke 6 uur, met app-versie en geschiedenis | Hosts, `/api/v1/hosts/drift` | — | [runbook-thema-gebroken](ops/runbook-thema-gebroken.md) |
| Webhook bij een gebroken thema | `HOST_CHECK_WEBHOOK_URL` | — | [monitoring](ops/monitoring.md) |
| Plugins vast uitzetten | `PLUGINS_UIT` | — (alles aan) | [plugins](ops/plugins.md) |
| Zabbix-items (werking, versie, back-ups, gebroken thema's, databasegrootte, vrije ruimte) | Zabbix-agent | API-key | [monitoring](ops/monitoring.md) |

## Aanmelden en beheer

| Functie | Waar | Nodig | Meer |
|---|---|---|---|
| Lokale accounts met MFA (werken altijd, ook naast Authentik); Authentik maakt nooit een tweede account bij een bestaand e-mailadres; sterktemeter, bekende wachtwoorden worden geweigerd, wachtwoord tonen met 👁 | Login, `cssthema-account` | — | [accounts](ops/accounts.md) |
| Aanmelden via Authentik (OIDC), rol uit groepen; blueprint maakt alles aan; je lokale account zelf koppelen, of een Authentik-account een eigen wachtwoord + MFA geven | Login › Aanmelden met Authentik, Instellingen › Account | `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` (AUTH_MODE blijft `lokaal`) | [authentik-login](ops/authentik-login.md) |
| Login verplicht, ook op het LAN | — | standaard | [accounts](ops/accounts.md) |
| Gebruikers: rol, uitschakelen, aanmeldlog; bron (Lokaal, Authentik, Lokaal + Authentik); Authentik ontkoppelen voor een ander (ook `cssthema-account ontkoppel`); zoeken, filteren op rol (`/users?rol=editor`) en sorteren | 👥 Gebruikers | Admin | [authentik-login](ops/authentik-login.md) |
| Mijn account: je laatste aanmeldingen (met IP) en Overal afmelden | 🔐 Beheer › Mijn account | aangemeld | [runbook § 5](ops/runbook.md) |
| Systeem: versies, database, Redis, Authentik bereikbaar, vrije schijfruimte, laatste back-up; als tekst kopiëren voor een bugmelding; waarschuwing op het dashboard onder 10 % vrij of zonder back-up in 36 uur | 🔐 Beheer › Systeem | Admin | [runbook § 7](ops/runbook.md) |
| API-keys met scopes (hernoemen; ongebruikt na 90 dagen gemarkeerd), auditlog (2 jaar, filter op actie via `/settings?audit=theme.` of de snelfilters Aanmeldingen, Thema's, API-keys, details per regel, periode of wie (klik op een naam), als CSV met dezelfde filters), versie | 🔐 Beheer | Admin | [runbook](ops/runbook.md) |
| API-key met vervaldatum (snelkeuze 30, 90, 365 dagen); gebruikers zonder MFA filteren (`/users?mfa=nee`) | 🔐 Beheer › API-keys, 👥 Gebruikers | Admin | — |
| Onderdelen (plugins) aan- of uitzetten | 🔐 Beheer › Plugins | Admin | [plugins](ops/plugins.md) |
| Rate limit op login en API | nginx | — | — |
| Content-Security-Policy op het dashboard | nginx | — | — |

## Installeren, bijwerken, back-up

| Functie | Waar | Meer |
|---|---|---|
| Installatie op Debian 13 zonder Docker, bijwerken met dezelfde installer | `deploy/debian/install.sh` | [installatie-debian](ops/installatie-debian.md) |
| Back-up elke nacht, controleren en terugzetten | `cssthema-backup` | [runbook](ops/runbook.md) |
| Installatie via ClusterForge (recept of HA-template) | `deploy/clusterforge/` | [release](ops/release.md) |
| Docker Compose | `make up` | [README](../README.md) |
| Release met tag en changelog bij een merge in `main` | GitHub Actions | [release](ops/release.md) |
| Wat te doen als iets misgaat | — | [runbook](ops/runbook.md) |
