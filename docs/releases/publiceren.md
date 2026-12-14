# Publiek maken: checklist

Alles hieronder staat klaar in deze repo; niets is gepubliceerd. Pas op Jonas' teken, in deze
volgorde. Elke stap is terug te draaien behalve de tag en de release zelf (stap 6).

1. **Licentie**: klaar (14/12). `LICENSE` is GNU AGPL-3.0, gekozen door Jonas, ook voor
   scripts, extensies en clients; de README's vermelden het.
2. **Repository** in de publieke organisatie aanmaken en deze `main` ernaartoe pushen. Een
   frisse geschiedenis is aan te raden: de oude commits bevatten nog interne adressen, ook al
   staan ze niet meer in de code (`git checkout --orphan publiek && git commit` op een kopie).
   De tag `v1.0.0` van de eigen repo gaat niet mee: de publieke reeks begint bij `v0.9.0`.
3. **Links** naar de nieuwe organisatie (`compose.yaml`, `docs/install.sh`, `docs/install.ps1` en
   de README's gebruiken al `jbogaert-labs`; verandert de orgnaam, vervang die dan ook): zoek-en-vervang `Jonasz1996/cssthema` en
   `ghcr.io/jonasz1996` (README's, `docs/`, `docs/releases/v0.9.0.md`,
   `FALLBACK_REPO` in `backend/src/cssthema/services/over.py`).
4. **Discussions** aanzetten (Settings → General → Features → Discussions); de link in
   `.github/ISSUE_TEMPLATE/config.yml` wijst er al naartoe (tot dan geeft die link 404).
5. **Documentatie** (vaste regel publieke release, 14/12): komt centraal online via de workflow
   van de organisatie op `https://docs.jbogaert.be/cssthema/`; deze repo heeft zelf geen
   Pages-workflow. Controleer vóór de release:
   - `docs/` heeft Markdown met Engels als `pagina.md` en Nederlands als `pagina.nl.md`, minstens
     `index`, `install`, `configuration`, `updating` (Beheer › Over & updates) en `security`;
   - `mkdocs.yml` in de root: theme `material` met features `navigation.sections`,
     `search.suggest`, `content.code.copy` (**niet** `navigation.instant`, dat botst met de
     taalwissel), plugins `search` en `i18n` (mkdocs-static-i18n, `docs_structure: suffix`, `en`
     standaard + `nl`), `site_url` `https://docs.jbogaert.be/cssthema/` en `repo_url`
     `https://github.com/jbogaert-labs/cssthema` (orgnaam voorlopig);
   - `pip install -r requirements-docs.txt && mkdocs build --strict` slaagt;
   - bovenaan `README.md` staat **[Documentation](https://docs.jbogaert.be/cssthema/)**;
   - geen interne IP's, hostnamen of geheimen in de publieke pagina's (de releaseworkflow
     blokkeert ze): voorbeelden met `example.com` en `192.0.2.0/24`. De interne documenten in
     `docs/` (ontwerp, `ops/`, `releases/`, `spikes/`) staan in `exclude_docs` en komen niet op
     de site.
6. **Release v0.9.0**: `bash scripts/release/voorbereiden.sh 0.9.0` op een branch, PR, merge.
   Daarna publiceert Jonas de release `v0.9.0` zelf in de webinterface (tekst uit
   `docs/releases/v0.9.0.md`); de workflow *Release* (`release: published`) bouwt dan de images. Zet daarna de drie pakketten op GHCR op *Public* (Package settings).
7. **Eigen installaties**: op Beheer › Over & updates de repository op de nieuwe organisatie
   zetten (of `UPDATE_REPO`). Let op: de eigen cluster draait `1.0.0`, hoger dan `0.9.0`; hij
   ziet de publieke releases pas als nieuwer vanaf de eerste versie boven `1.0.0`.
