# Talen (Engels, Nederlands, …)

[English](languages.md)

cssthema is tweetalig (Engels en Nederlands) en klaar voor meer talen.

| Wat | Waar | Hoe |
|---|---|---|
| Dashboard | `frontend/src/locales/<taal>/<namespace>.json` | `en/` is de bron van de sleutels; een tekst die in een andere taal ontbreekt, verschijnt in het Engels. `pnpm test` controleert sleutels en placeholders. |
| Teksten van de api (foutmeldingen, lint, controle van een host) en ntfy-meldingen | `backend/src/cssthema/locales/<soort>/<taal>.json` | Nederlands is de brontaal in de code; per andere taal een vertaling per brontekst. `tests/unit/test_problem_i18n.py` controleert dat elke tekst een Engelse vertaling heeft. De api antwoordt in de taal uit `Accept-Language` (het dashboard stuurt de taal van de gebruiker mee). |
| Documentatie (docs-site) | `docs/<pagina>.md` (Engels) en `docs/<pagina>.nl.md` (Nederlands) | Een taal erbij: `<pagina>.<code>.md` naast elke pagina en één item onder `languages` in `mkdocs.yml`. |
| Themabibliotheek | `themes/**/README.md` (Engels) en `README.nl.md` (Nederlands) | Bovenaan elk bestand een link naar de andere taal. |
| Themapakket (download op *Hosts*) | `README.txt` en `LEESMIJ.txt` in de zip | Allebei in `huisstijl_service.py`. |
| Gegenereerd CSS-template en basissjabloon van een nieuw thema | `frontend/src/features/editor/template/english.ts`, `features/themes/lib/template.ts` | Volgen de taal van het dashboard. |
| Regel voor NPM (pagina *Hosts*) | `backend/src/cssthema/domain/hosts.py` | De commentaar in de regel volgt de taal van het verzoek. |
| Redenen en opmerkingen in antwoorden van de api (overgeslagen, valkuilen, updatestatus) | `backend/src/cssthema/locales/teksten/<taal>.json` | Een veld van het type `Translated` (`schemas/text.py`) wordt vertaald bij het schrijven van het antwoord. De test vindt ook teksten via hulpfuncties en redenvelden. |
| AI-voorstel | `services/ai_proposal.py` | Commentaar in de CSS en uitleg in de taal van het verzoek. |
| Servercommando's (`install.sh`, `cssthema-backup`, `cssthema-account`, `cssthema-ontdek`, `cssthema-melding`, `cssthema-update`) | `deploy/debian/`, `backend/src/cssthema/*_cli.py` | Engelse uitvoer; Nederlandse en Engelse namen van commando's en opties werken allebei. |

Commentaar in de broncode, in de thema's (CSS/JS) en in de interne documenten (`docs/ops/`,
ontwerpdocumenten) is Nederlands; dat is geen tekst voor gebruikers.

## Welke taal je ziet

1. de taal die je zelf koos in **Beheer › Taal › Je taal** (bewaard bij je account, geldt op elke
   browser waar je aanmeldt), of met de taalknop in de balk;
2. anders de taal die deze browser koos (taalknop zonder aanmelding);
3. anders de **standaardtaal van de installatie**: `DEFAULT_LANGUAGE` in de omgeving, anders wat
   een admin in **Beheer › Taal** koos, anders **Engels**.

Een bestaande installatie (met accounts van vóór migratie 0008) blijft standaard Nederlands; een
nieuwe installatie begint in het Engels.

## Een taal toevoegen

1. kopieer `frontend/src/locales/en/` naar `frontend/src/locales/<code>/` (bv. `de`);
2. vertaal de teksten, met `common.languageName` (de naam van de taal in die taal, bv. "Deutsch")
   en `common.switchToThis` ("Zu Deutsch wechseln");
3. de taal verschijnt vanzelf in de keuzelijsten en achter de taalknop. Een ontbrekende sleutel
   valt terug op het Engels;
4. optioneel: een datumnotatie per land in `INTL` in `frontend/src/lib/i18n.ts` (bv. `de: "de-BE"`),
   de teksten van de api in `backend/src/cssthema/locales/<soort>/<code>.json` en de docs-site
   (`docs/<pagina>.<code>.md` en `mkdocs.yml`).
