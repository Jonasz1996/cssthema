# Languages (English, Dutch, …)

[Nederlands](talen.md)

cssthema is bilingual (English and Dutch) and ready for more languages.

| What | Where | How |
|---|---|---|
| Dashboard | `frontend/src/locales/<language>/<namespace>.json` | `en/` is the source of the keys; a text missing in another language shows in English. `pnpm test` checks keys and placeholders. |
| API texts (error messages, lint, host check) and ntfy notifications | `backend/src/cssthema/locales/<kind>/<language>.json` | Dutch is the source language in the code; every other language has a translation per source text. `tests/unit/test_problem_i18n.py` checks that every text has an English translation. The API answers in the language from `Accept-Language` (the dashboard sends the user's language). |
| Documentation (docs site) | `docs/<page>.md` (English) and `docs/<page>.nl.md` (Dutch) | Another language: `<page>.<code>.md` next to every page and one item under `languages` in `mkdocs.yml`. |
| Theme library | `themes/**/README.md` (English) and `README.nl.md` (Dutch) | A link to the other language at the top of each file. |
| Theme package (download on *Hosts*) | `README.txt` and `LEESMIJ.txt` in the zip | Both in `huisstijl_service.py`. |
| Generated CSS template and starter template of a new theme | `frontend/src/features/editor/template/english.ts`, `features/themes/lib/template.ts` | Follow the language of the dashboard. |
| Rule for NPM (*Hosts* page) | `backend/src/cssthema/domain/hosts.py` | The comments in the rule follow the language of the request. |
| Reasons and notes in API answers (skipped, pitfalls, update status) | `backend/src/cssthema/locales/teksten/<language>.json` | A field of type `Translated` (`schemas/text.py`) is translated when the answer is written. The test also finds texts passed through helper functions and reason fields. |
| AI proposal | `services/ai_proposal.py` | CSS comments and explanation in the language of the request. |
| Server commands (`install.sh`, `cssthema-backup`, `cssthema-account`, `cssthema-ontdek`, `cssthema-melding`, `cssthema-update`) | `deploy/debian/`, `backend/src/cssthema/*_cli.py` | English output; Dutch and English command names and options both work. |

Comments in the source code, in the themes (CSS/JS) and in the internal documents (`docs/ops/`,
design documents) are Dutch; that is not text for users.

## Which language you see

1. the language you chose yourself in **Admin › Language › Your language** (stored with your
   account, applies in every browser where you log in), or with the language button in the bar;
2. otherwise the language this browser chose (language button without logging in);
3. otherwise the **default language of the installation**: `DEFAULT_LANGUAGE` in the
   environment, otherwise what an admin chose in **Admin › Language**, otherwise **English**.

An existing installation (with accounts from before migration 0008) stays Dutch by default; a new
installation starts in English.

## Adding a language

1. copy `frontend/src/locales/en/` to `frontend/src/locales/<code>/` (for example `de`);
2. translate the texts, including `common.languageName` (the name of the language in that
   language, for example "Deutsch") and `common.switchToThis` ("Zu Deutsch wechseln");
3. the language appears by itself in the lists and behind the language button. A missing key
   falls back to English;
4. optional: a date format per country in `INTL` in `frontend/src/lib/i18n.ts` (for example
   `de: "de-BE"`), the API texts in `backend/src/cssthema/locales/<kind>/<code>.json` and the
   docs site (`docs/<page>.<code>.md` and `mkdocs.yml`).
