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

Staat een plugin uit:

- verdwijnen zijn knoppen en navigatie-items in het dashboard;
- antwoorden zijn API-routes `404` met code `plugin_uit` (ook voor API-keys);
- slaat de worker zijn jobs over (bv. de hostcontrole elke 15 minuten).

Gegevens blijven staan: weer aanzetten en alles is terug. Op een cluster geldt een wijziging op
alle nodes binnen 5 seconden, zonder herstart. Elke wijziging komt in de audit
(`settings.plugin_updated`).

**Vast uit via de omgeving:** `PLUGINS_UIT=ai,npm` (komma-gescheiden sleutels) in de env zet die
plugins uit; het scherm toont ze dan grijs. In ClusterForge staat de env in
`/opt/cf-cssthema/files/.cf/cssthema.env`.

**Voor ontwikkelaars:** de registry staat in `backend/src/cssthema/plugins/__init__.py`. Een
plugin noemt de operation-id's van zijn routes en de namen van zijn worker-jobs; een dependency op
de beschermde API-router weigert ze als de plugin uit staat. Een nieuwe plugin = een regel in
`PLUGINS`, zijn sleutel in `PluginKey` (`frontend/src/api/queries/plugins.ts`) en `usePluginOn`
rond zijn knoppen. De test `test_every_plugin_operation_exists` vangt een tikfout in een
operation-id op.
