# Backlog: integratie met ClusterForge

Werkt de thread "ClusterForge-agents laden app-HTML in cssthema" af, punt voor punt, elk
als eigen PR (gestapeld) met groene CI. Status: ☐ open, ◐ bezig, ☑ PR klaar.
Basis: cssthema #44 (agent-snapshots) en ClusterForge #191 (agent haalt pagina's op).

## Ronde 8 (1/12 nacht)

| # | Punt | Repo | Soort | Status |
| --- | --- | --- | --- | --- |
| 75 | Services: aantallen in de filterknoppen ("Van ClusterForge 12") | cssthema | UX | ☑ #218 |
| 76 | Services: zoeken op node, cluster en app die ClusterForge meegaf | cssthema | feature | ☑ #220 |
| 77 | `GET /api/v1/services?node=pve2` voor scripts | cssthema | feature | ☑ #222 |
| 78 | E2E: sorteren van de diensten en de vorige versie in de editor | cssthema | tests | ☑ #224 |
| 79 | CHANGELOG en API-docs bijwerken voor rondes 7-8 | cssthema | docs | ☑ #225 |
| 80 | Zoekveld boven de paginatabel (host, pad, status) | ClusterForge | UX | ☑ CF #379 |
| 81 | Melding als de laatste ronde langer dan 10 minuten duurde | ClusterForge | ops | ☑ CF #380 |
| 82 | Geen doorverwijzing volgen bij het versturen naar cssthema; duidelijke fout met het nieuwe adres | ClusterForge | security | ☑ CF #381 |
| 83 | Tests voor `cssHostDomain` (overslaan, alleen, wildcard) | ClusterForge | tests | ☑ CF #382 |
| 84 | Docs: cssthema-paginas.md bijwerken voor ronde 8 | ClusterForge | docs | ☑ CF #383 |

## Ronde 7 (1/12 nacht)

| # | Punt | Repo | Soort | Status |
| --- | --- | --- | --- | --- |
| 65 | `<meta http-equiv="refresh">`, `<base>`, `<iframe>`, `<object>` en `<embed>` uit aangeleverde en geüploade pagina's | cssthema | security | ☑ #197 |
| 66 | `GET /api/v1/services?source=clusterforge&changed_since=…` voor scripts en Zabbix | cssthema | feature | ☑ #198 |
| 67 | Editor: preview op de vorige versie van de pagina (`<pagina>-vorige`) met één klik | cssthema | feature | ☑ #201 |
| 68 | Lijst van de diensten met een vast aantal queries, ook met honderden snapshots (test) | cssthema | performance | ☑ #203 |
| 69 | Docs: "Thema nakijken na een app-update" stap voor stap | cssthema | docs | ☑ #204 |
| 70 | Een pagina die blijft falen trager opnieuw proberen (30 min, 1 u, 2 u … tot 6 u) | ClusterForge | performance | ☑ CF #362 |
| 71 | Tonen welke hosts wachten op een nieuwere agent (onder protocol 58) | ClusterForge | ops | ☑ CF #364 |
| 72 | Waarschuwen als de key over gewoon http naar een publiek adres zou gaan | ClusterForge | security | ☑ CF #365 |
| 73 | Test: een volledige ronde (`runCssJobs`) met nep-agent en nep-cssthema | ClusterForge | tests | ☑ CF #368 |
| 74 | Docs: cssthema-paginas.md bijwerken voor rondes 6-7 | ClusterForge | docs | ☑ CF #370 |

## Ronde 6 (1/12 nacht)

| # | Punt | Repo | Soort | Status |
| --- | --- | --- | --- | --- |
| 55 | Hosts: tag "ClusterForge" bij hosts waarvan ClusterForge de pagina aanlevert, met link naar de dienst | cssthema | UX | ☑ #190 |
| 56 | Services: sorteren op naam of "laatst veranderd" | cssthema | UX | ☑ #191 |
| 57 | Push: hoogstens 20 agent-pagina's per dienst, zodat een verkeerd ingestelde agent cssthema niet volzet | cssthema | security | ☑ #192 |
| 58 | E2E: dashboardtegel, markering in de snapshotkeuze en diff-download (ronde 5) | cssthema | tests | ☑ #193 |
| 59 | CHANGELOG en API-docs bijwerken voor rondes 5-6 | cssthema | docs | ☑ #194 |
| 60 | "Volgende ronde": welke pagina's ClusterForge als volgende verstuurt en wanneer | ClusterForge | feature | ☑ CF #357 |
| 61 | Ongeldige regels bij startpad en host-pagina's tonen bij opslaan in plaats van stil weglaten | ClusterForge | UX | ☑ CF #351 |
| 62 | Duur en tellers van de laatste ronde bewaren en tonen | ClusterForge | ops | ☑ CF #354 |
| 63 | Paginatabel downloaden als CSV | ClusterForge | UX | ☑ CF #358 |
| 64 | Tests voor de randgevallen van `cleanStartPaths` en `cleanHostPaths` | ClusterForge | tests | ☑ CF #349 |

## Ronde 5 (1/12 nacht)

| # | Punt | Repo | Soort | Status |
| --- | --- | --- | --- | --- |
| 45 | Dashboard: tegel "Van ClusterForge" met hoeveel er veranderden na publicatie | cssthema | UX | ☑ #183 |
| 46 | Editor: snapshotkeuze markeert pagina's die na de publicatie veranderden | cssthema | UX | ☑ #184 |
| 47 | Tests: een key met alleen `snapshots:push` mag niet opruimen of "Wat veranderde" lezen | cssthema | security | ☑ #185 |
| 48 | "Wat veranderde" downloaden als `.diff` | cssthema | UX | ☑ #186 |
| 49 | Docs: uitrol stap 9 en troubleshooting bijwerken (rondes 3-5) | cssthema | docs | ☑ #188 |
| 50 | Bij een 429 van cssthema de rest van de ronde stoppen in plaats van elke pagina te laten falen | ClusterForge | performance | ☑ CF #339 |
| 51 | Aandacht nodig (oranje) als de bewaarde key meer mag dan aanleveren | ClusterForge | security | ☑ CF #340 |
| 52 | Extra pagina's per host (`domein=/pad`) naast de algemene | ClusterForge | feature | ☑ CF #342 |
| 53 | Kolom Verstuurd en Gecontroleerd relatief ("3 u geleden"), exacte tijd in de tooltip | ClusterForge | UX | ☑ CF #344 |
| 54 | Docs: cssthema-paginas.md bijwerken voor rondes 4-5 | ClusterForge | docs | ☑ CF #345 |

## Ronde 4 (1/12 nacht)

CI op GitHub draait traag (Free-plan, 20 jobs voor zes projecten): lokaal getest, de CI moet
per PR nog lopen.

| # | Punt | Repo | Soort | Status |
| --- | --- | --- | --- | --- |
| 35 | Editor: knop "Wat veranderde" in de melding "pagina veranderd" | cssthema | UX | ☑ #173 |
| 36 | Services: filter "veranderd na publicatie" (pagina nieuwer dan het gekoppelde thema) | cssthema | UX | ☑ #175 |
| 37 | Thema's: tag "pagina veranderd" op de themakaart | cssthema | UX | ☑ #174 |
| 38 | `/snapshots/{id}/changes` met ETag en 304, zoals het document | cssthema | performance | ☑ #176 |
| 39 | E2E: klassen in "Wat veranderde", knop in de editor, filter en tag "veranderd na publicatie" (Opruimen zit in de backendtests: e2e kan geen oude pagina maken) | cssthema | tests | ☑ #178 |
| 40 | Docs: API-specificatie (docs/05) met agent-snapshots, changes en agent-cleanup | cssthema | docs | ☑ #179 |
| 41 | "Verbinding testen" waarschuwt als de key meer mag dan pagina's aanleveren | ClusterForge | security | ☑ CF #330 |
| 42 | Duidelijke uitleg bij 413 (pagina te groot) en 422 (zip ongeldig) van cssthema | ClusterForge | UX | ☑ CF #331 |
| 43 | Keuze van de pagina's per ronde als pure functie met unittests (startpad, page, uit) | ClusterForge | tests | ☑ CF #332 |
| 44 | Eventcatalogus aanvullen: actions via `s.event(...)` ontbraken, de test zag ze niet | ClusterForge | bug | ☑ CF #333 |

## Ronde 3 (30/11 nacht)

CI op GitHub draaide op dat moment niet (wachtrij vol): elke PR is lokaal getest en meldt
in de beschrijving dat de CI nog moet lopen.

| # | Punt | Repo | Soort | Status |
| --- | --- | --- | --- | --- |
| 24 | Agent-snapshot zonder `on*`-attributen en `javascript:`-links bewaren (ook buiten de preview schoon) | cssthema | security | ☑ #142 |
| 25 | "Nu ophalen" toont het resultaat: zoveel verstuurd, ongewijzigd, overgeslagen, fout | ClusterForge | UX | ☑ CF #315 |
| 26 | Statusfilter boven de tabel (alle, fout, overgeslagen, uit) met tellers | ClusterForge | UX | ☑ CF #318 |
| 27 | Event in de activiteit als een pagina begint te falen of weer lukt (ClusterForge heeft geen eigen /metrics) | ClusterForge | monitoring | ☑ CF #319 |
| 28 | "Opnieuw" per rij haalt alleen die pagina op, niet alle pagina's van de host | ClusterForge | performance | ☑ CF #322 |
| 29 | "Wat veranderde" toont ook klassen die in de HTML bijkwamen of verdwenen | cssthema | feature | ☑ #161 |
| 30 | Agent-snapshots die 30 dagen niet meer gezien zijn in één keer opruimen | cssthema | feature | ☑ #165 |
| 31 | Editor: snapshotkeuze met een eigen groep "Van ClusterForge" | cssthema | UX | ☑ #167 |
| 32 | Melding op Dashboard en Services als ClusterForge een dag niets meer controleerde | cssthema | monitoring | ☑ #168 |
| 33 | Startpad per host (bv. Plex op `/web`) in plaats van altijd `/` | ClusterForge | feature | ☑ CF #323 |
| 34 | Docs: CHANGELOG-regels voor de ClusterForge-koppeling in beide repo's | beide | docs | ☑ #171 + CF #326 |

## Ronde 2 (30/11 avond)

| # | Punt | Repo | Soort | Status |
| --- | --- | --- | --- | --- |
| 13 | Grens per key op `/agent-snapshots` (600 per 5 min, 429 met Retry-After); ClusterForge wacht dan | beide | security | ☑ #81 + CF #229 |
| 14 | Een pagina met `fout` na 30 minuten opnieuw proberen in plaats van na zes uur | ClusterForge | bug | ☑ CF #229 |
| 15 | Services: zoekterm en filter in de URL (`?q=…&filter=clusterforge`) zodat je ernaar kunt linken | cssthema | UX | ☑ #83 |
| 16 | Link "Open in cssthema" per rij in het ClusterForge-venster (gebruikt punt 15) | ClusterForge | UX | ☑ CF #230 |
| 17 | Services: dienst die ClusterForge drie dagen niet meer controleerde krijgt "niet meer gezien" | cssthema | UX | ☑ #87 |
| 18 | Toon welke key bewaard is (begin `ct_xxxx…`) zodat je weet welke je moet intrekken | ClusterForge | security | ☑ CF #231 |
| 19 | Services: "Wat veranderde" — CSS-verschil tussen `<pagina>` en `<pagina>-vorige` | cssthema | feature | ☑ #90 |
| 20 | Drift-check van de hosts van een dienst meteen starten als ClusterForge een veranderde pagina levert | cssthema | feature | ☑ #91 |
| 21 | Per host "niet ophalen" aan- of uitzetten in de tabel, naast de skipwoorden | ClusterForge | UX | ☑ CF #233 |
| 22 | E2E (Playwright): filter Van ClusterForge en de editormelding "pagina veranderd" | cssthema | tests | ☑ #94 |
| 23 | Docs: Mermaid-schema van de stroom agent → ClusterForge → cssthema in beide repo's | beide | docs | ☑ #95 + CF #235 |

## Ronde 1

| # | Punt | Repo | Soort | Status |
| --- | --- | --- | --- | --- |
| 1 | Eigen scope `snapshots:push` (kan enkel aanleveren) en 4 MB-grens op `/agent-snapshots` | cssthema | security | ☑ #65 |
| 2 | Knop "Verbinding testen" in het cssthema-venster (bereikbaar, key geldig, juiste scope) | ClusterForge | UX | ☑ CF #219 |
| 3 | Lege SPA-pagina herkennen ("alleen een lege shell", tip vastleggen.py) | ClusterForge | UX | ☑ CF #219 |
| 4 | Weggevallen proxy hosts opruimen uit de stand per host | ClusterForge | bug | ☑ CF #219 |
| 5 | Services: "pagina veranderd" (gewijzigd-tijd) en filter "ClusterForge" | cssthema | UX | ☑ #74 |
| 6 | Editor: waarschuwing als de app-pagina veranderde na de laatste publicatie van het thema | cssthema | feature | ☑ #75 |
| 7 | Extra pagina's per host (bv. `/login`, `/settings`) | ClusterForge | feature | ☑ CF #222 |
| 8 | Aandacht/melding als leveren aan cssthema een dag blijft mislukken | ClusterForge | monitoring | ☑ CF #224 |
| 9 | Vorige versie van een agent-snapshot bewaren (voor/na een app-update vergelijken) | cssthema | feature | ☑ #77 |
| 10 | Tests: contracttest ClusterForge-zip ↔ cssthema-import (vaste fixture in beide repo's) | beide | tests | ☑ #79 + CF #226 |
| 11 | Docs: uitrolstap in docs/ops/uitrol.md en troubleshooting-tabel | beide | docs | ☑ #80 + CF #228 |
| 12 | Prestaties: hoogstens 4 pagina's tegelijk ophalen in plaats van na elkaar | ClusterForge | performance | ☑ CF #219 |
