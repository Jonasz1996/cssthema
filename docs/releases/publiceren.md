# Publiek maken: checklist

Alles hieronder staat klaar in deze repo; niets is gepubliceerd. Pas op Jonas' teken, in deze
volgorde. Elke stap is terug te draaien behalve de tag en de release zelf (stap 6).

1. **Licentie**: `LICENSE` toevoegen (voorstel AGPL-3.0, zie de open vraag) en de sectie
   *License* in `README.md` en `README.nl.md` invullen.
2. **Repository** in de publieke organisatie aanmaken en deze `main` ernaartoe pushen. Een
   frisse geschiedenis is aan te raden: de oude commits bevatten nog interne adressen, ook al
   staan ze niet meer in de code (`git checkout --orphan publiek && git commit` op een kopie).
   De tag `v1.0.0` van de eigen repo gaat niet mee: de publieke reeks begint bij `v0.9.0`.
3. **Links** naar de nieuwe organisatie: zoek-en-vervang `Jonasz1996/cssthema` en
   `ghcr.io/jonasz1996` (README's, `deploy/docker/`, `website/`, `docs/releases/v0.9.0.md`,
   `FALLBACK_REPO` in `backend/src/cssthema/services/over.py`).
4. **Discussions** aanzetten (Settings → General → Features → Discussions); de link in
   `.github/ISSUE_TEMPLATE/config.yml` wijst er al naartoe (tot dan geeft die link 404).
5. **GitHub Pages**: Settings → Pages → Source *GitHub Actions*, dan Actions → *Docs-site* →
   Run workflow met *publiceren* aan.
6. **Release v0.9.0**: `bash scripts/release/voorbereiden.sh 0.9.0` op een branch, PR, merge.
   De workflow *Release* maakt de tag en de release met `docs/releases/v0.9.0.md`; *Images*
   bouwt de images. Zet daarna de drie pakketten op GHCR op *Public* (Package settings).
7. **Eigen installaties**: op Beheer › Over & updates de repository op de nieuwe organisatie
   zetten (of `UPDATE_REPO`). Let op: de eigen cluster draait `1.0.0`, hoger dan `0.9.0`; hij
   ziet de publieke releases pas als nieuwer vanaf de eerste versie boven `1.0.0`.
