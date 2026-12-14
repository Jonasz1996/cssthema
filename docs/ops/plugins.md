# Plugins

cssthema bestaat uit een **kern** die altijd werkt (thema's en hun versies, de editor, hosts,
scripts, diensten en snapshots bekijken, aanmelden, API-keys en audit) en **plugins** die je in
**Beheer › Plugins** aan- of uitzet. Alles staat standaard aan; een update zet nooit iets uit.

| Plugin | Sleutel | Wat |
|---|---|---|
| Huisstijl | `huisstijl` | Huisstijl op alle hosts, themapakket voor Authentik, e-mails |
| Nginx Proxy Manager | `npm` | Proxy hosts uit NPM lezen, vast Advanced-blok per app |
| Hostcontrole en thema-drift | `hostcontrole` | Controle op de achtergrond, melding als een app-update het thema breekt |
| AI-voorstellen | `ai` | CSS-voorstel van Claude (vraagt `ANTHROPIC_API_KEY`) |
| ClusterForge-koppeling | `clusterforge` | Agents leveren de pagina's van hun app aan |
| Importer | `importer` | Capture-zips, opgeslagen webpagina's, URL, opnieuw ophalen |
| Paletten | `paletten` | Kleurpaletten als tokens |
| Lokale CSS-bestanden | `lokale-bestanden` | Thema's importeren uit de map op de server |
| Nieuwe app-versie | `versiedetectie` | Versiewissel in agent-snapshots, nieuwe regels die het thema niet dekt, automatisch voorstel in de draft |
| Stapelcontrole | `stapelcontrole` | Waarschuwing op Hosts voor scanlijnen, een tweede overlay of twee basisthema's |
| Contrastcheck | `contrastcheck` | Knop *Contrast* in de editor-preview: tekst onder 4,5:1 (WCAG AA) met selector en kleuren |
| Meldingen (ntfy) | `ntfy` | Eigen functionele problemen (thema breekt, publicatie bereikt de apps niet, Authentik-koppeling faalt, fout in worker/api) met vaste probleem-ID en "Opgelost"; infra meldt ClusterForge ([meldingen-ntfy.md](meldingen-ntfy.md)) |
| Over & updates | `updates` | Versie/commit/builddatum, GitHub-releases met release-notes, docs- en coffee-link, zelfupdate zonder ClusterForge ([over-en-updates.md](over-en-updates.md)) |
| Markering "NIET getest" | `ongetest` | Label en dashboardmelding voor thema's met "NIET getest" in de kop |
| Gedeelde themaset | `themaset` | ct-tokens en ct-thema's voor al je eigen apps op `/ct/`, per host standaardthema/vast thema/adapter/extra's en het NPM-blok ([themaset.md](themaset.md)) |

Staat een plugin uit:

- verdwijnen zijn knoppen en navigatie-items in het dashboard;
- antwoorden zijn API-routes `404` met code `plugin_uit` (ook voor API-keys);
- slaat de worker zijn jobs over (bv. de hostcontrole elke 15 minuten);
- slaat de kern de stappen van de plugin over (bv. geen versiewissel bewaren bij een push).

Gegevens blijven staan: weer aanzetten en alles is terug. Op een cluster geldt een wijziging op
alle nodes binnen 5 seconden, zonder herstart. Elke wijziging komt in de audit
(`settings.plugin_updated`).

**Vast uit via de omgeving:** `PLUGINS_UIT=ai,npm` (komma-gescheiden sleutels) in de env zet die
plugins uit; het scherm toont ze dan grijs. In ClusterForge staat de env in
`/opt/cf-cssthema/files/.cf/cssthema.env`.

**Regel (6/12):** elke nieuwe functie is meteen een plugin. Staat hij uit, dan doet de kern er
niets mee: geen routes, geen jobs, geen berekening, geen knoppen.

**Voor ontwikkelaars:** de registry staat in `backend/src/cssthema/plugins/__init__.py`. Een
plugin noemt de operation-id's van zijn routes en de namen van zijn worker-jobs; een dependency op
de beschermde API-router weigert ze als de plugin uit staat. Een nieuwe plugin = een regel in
`PLUGINS`, zijn sleutel in `PluginKey` (`frontend/src/api/queries/plugins.ts`) en `usePluginOn`
rond zijn knoppen. Kerncode die een stap van een plugin uitvoert, vraagt eerst
`await plugins.enabled(session, settings, "<sleutel>")`. De test `test_every_plugin_operation_exists` vangt een tikfout in een
operation-id op.
