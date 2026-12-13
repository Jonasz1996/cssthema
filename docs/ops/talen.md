# Talen (Engels, Nederlands, …)

Het dashboard is meertalig. Alle teksten staan in vertaalbestanden:
`frontend/src/locales/<taal>/<namespace>.json` (`en/` is de bron van de sleutels; een tekst die in
een andere taal ontbreekt, verschijnt in het Engels).

## Welke taal je ziet

1. de taal die je zelf koos in **Beheer › Taal › Je taal** (bewaard bij je account, geldt op elke
   browser waar je aanmeldt), of met de taalknop in de balk;
2. anders de taal die deze browser koos (taalknop zonder aanmelding);
3. anders de **standaardtaal van de installatie**: `DEFAULT_LANGUAGE` in de omgeving, anders wat
   een admin in **Beheer › Taal** koos, anders **Engels**.

Een bestaande installatie (met accounts van vóór migratie 0008) blijft standaard Nederlands; een
nieuwe installatie begint in het Engels (publieke release).

## Een taal toevoegen

1. kopieer `frontend/src/locales/en/` naar `frontend/src/locales/<code>/` (bv. `de`);
2. vertaal de teksten, met `common.languageName` (de naam van de taal in die taal, bv. "Deutsch")
   en `common.switchToThis` ("Zu Deutsch wechseln");
3. klaar: de taal verschijnt vanzelf in de keuzelijsten en achter de taalknop. Een ontbrekende
   sleutel valt terug op het Engels; `pnpm test` controleert dat de placeholders kloppen.

Optioneel: een datumnotatie per land in `INTL` in `frontend/src/lib/i18n.ts` (bv. `de: "de-BE"`).

## Wat (nog) niet vertaald is

De foutteksten die de api zelf terugstuurt (`title`/`detail` van een Problem) zijn nog
Nederlands; het dashboard vertaalt de bekende foutcodes van nieuwe schermen zelf. De
documentatie in `docs/` is Nederlands; een Engelse documentatiesite komt met de publieke release.
