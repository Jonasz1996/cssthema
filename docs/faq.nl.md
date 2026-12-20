# Veelgestelde vragen

**Moet mijn app aangepast worden?**
Nee. De reverse proxy voegt één `<link>` (en eventueel een script) aan de pagina toe.

**Welke reverse proxies werken?**
Alles wat de inhoud van het antwoord kan herschrijven, zoals nginx met `sub_filter`. Nginx Proxy
Manager is het best beschreven: plak de regel van de pagina **Hosts** in het tabblad *Advanced*.

**Een app ziet er na zijn update kapot uit. Wat nu?**
Open **Hosts › Alles controleren**: dat zegt per host wat er mis is. Zet de host op alleen het
algemene thema, of herstel het app-thema in de editor.

**Ik ben mijn wachtwoord kwijt.**
Debian: `cssthema-account reset <e-mail>`. Docker:
`docker compose exec api cssthema-account reset <e-mail>`. Je krijgt een tijdelijk wachtwoord en
stelt MFA opnieuw in.

**Kan ik een taal toevoegen?**
Ja. Kopieer `frontend/src/locales/en` naar een map met de nieuwe taalcode en vertaal de bestanden.
Voor deze site zet je een `<pagina>.<code>.md` naast elke pagina in `docs/`. Zie
[docs/ops/talen.md](https://github.com/jbogaert-labs/cssthema/blob/main/docs/ops/talen.md).

**Waar meld ik een beveiligingsprobleem?**
Privé, zoals beschreven in
[SECURITY.md](https://github.com/jbogaert-labs/cssthema/blob/main/SECURITY.md).
