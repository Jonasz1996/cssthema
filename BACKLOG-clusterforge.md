# Backlog: integratie met ClusterForge

Werkt de thread "ClusterForge-agents laden app-HTML in cssthema" af, punt voor punt, elk
als eigen PR (gestapeld) met groene CI. Status: ☐ open, ◐ bezig, ☑ PR klaar.
Basis: cssthema #44 (agent-snapshots) en ClusterForge #191 (agent haalt pagina's op).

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
| 10 | Tests: contracttest ClusterForge-zip ↔ cssthema-import (vaste fixture in beide repo's) | beide | tests | ☑ deze PR + CF #226 |
| 11 | Docs: uitrolstap in docs/ops/uitrol.md en troubleshooting-tabel | beide | docs | ☑ deze PR + CF |
| 12 | Prestaties: hoogstens 4 pagina's tegelijk ophalen in plaats van na elkaar | ClusterForge | performance | ☑ CF #219 |
