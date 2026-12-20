# Configuratie

Instellingen zijn omgevingsvariabelen: in `.env` naast `compose.yaml` (Docker) of in
`/etc/cssthema/cssthema.env` (Debian). Herstart na een wijziging: `docker compose up -d` of
`systemctl restart cssthema-api cssthema-worker`. Veel instellingen kun je ook in het dashboard
onder **Beheer** wijzigen; een omgevingsvariabele wint altijd van het dashboard.

| Variabele | Standaard | Betekenis |
| --- | --- | --- |
| `PUBLIC_BASE_URL` | `http://localhost:8080` | Adres waar je apps de CSS vandaan halen (https, zonder / op het einde). |
| `DASHBOARD_HOST` | `localhost` | Hostna(a)m(en) van het dashboard. Andere namen krijgen alleen CSS en scripts. Op het IP van de host staat het dashboard altijd. |
| `TRUSTED_PROXIES` | `172.16.0.0/12` | Netwerken die het dashboard en de api mogen gebruiken: je reverse proxy en/of het netwerk van je pc. |
| `EXCLUDED_HOSTS` | leeg | Hosts die nooit een thema krijgen, zoals je identity provider. |
| `AUTH_MODE` | `lokaal` (installscripts) | `lokaal` = accounts met wachtwoord + MFA (Authentik kan erbij). `geen` = geen login, alleen om te testen. |
| `DEFAULT_LANGUAGE` | `en` | Taal voor nieuwe gebruikers en het aanmeldscherm (`en`, `nl`). |
| `SECRET_KEY` | gegenereerd | Ondertekent sessies. Geheim houden; wijzigen meldt iedereen af. |
| `ENCRYPTION_KEY` | leeg | Versleutelt geheimen in de database. Leeg = afgeleid van `SECRET_KEY`. |
| `HTTP_PORT` | `8080` | Alleen Docker: poort op de host. |
| `UPDATE_REPO` | deze repository | `eigenaar/naam` op GitHub voor de releasecheck. |
| `DOCS_URL`, `SPONSOR_URL`, `COFFEE_URL` | leeg | Links op **Over & updates**. Leeg: de standaardlinks van het project (GitHub Sponsors en Buy me a coffee). Zet de plugin *Over & updates* uit om ze te verbergen. |
| `NTFY_URL`, `NTFY_TOPIC`, `NTFY_TOKEN` | leeg | Meldingen via ntfy (plugin). Leeg = uit. |
| `ANTHROPIC_API_KEY` | leeg | Optionele AI-voorstellen in de editor. Leeg = uit. |
| `BUNDLED_THEMES` | `true` | Bij het starten alle meegeleverde thema's (`alg-*`, `alg-var-*`, `eigen-*`, `eigen-var-*`, huisstijl) en scripts (`algemeen.js`, `eigen-gloed.js`, `eff-*.js`) publiceren die nog niet bestaan, zodat ze meteen te kiezen zijn op **Hosts**. Elke naam maar één keer: een verwijderd thema komt niet terug. `false` = uit. |

De volledige lijst met uitleg staat in
[`deploy/docker/env.example`](https://github.com/jbogaert-labs/cssthema/blob/main/deploy/docker/env.example).

## Authentik (optioneel)

Authentik is een extra aanmeldweg, nooit een vervanging: lokaal aanmelden blijft altijd werken,
en een account wordt pas gekoppeld als de gebruiker dat zelf doet in **Mijn account**. Instellen
via **Beheer › Authentik**.
