# Aanmelden op het dashboard en accountreset

Aanmelden is verplicht, ook op het LAN: standaard staat `AUTH_MODE=lokaal`. Het dashboard heeft dan eigen accounts met een wachtwoord en verplichte MFA (een code uit een authenticator-app zoals Aegis, Google Authenticator, 1Password of Bitwarden). De CSS- en JS-bestanden voor je apps blijven altijd zonder login bereikbaar.

Aanmelden via Authentik (OIDC) kan er ook bij: dat is een toevoeging, deze lokale accounts blijven altijd werken (ook als Authentik plat ligt). Zie [authentik-login.md](authentik-login.md).

Accounts beheer je op de server met `cssthema-account` (als root, in de cssthema-container).

## Eerste aanmelding

De installer zet de login aan en maakt, als er nog geen lokaal account is, een admin-account `admin@cssthema` (een ander adres kies je met `ADMIN_EMAIL=...`). Het tijdelijke wachtwoord staat onderaan de uitvoer van de installer. Ook een installatie die vroeger zonder login draaide, krijgt dat bij de eerstvolgende update.

Een extra account maak je zo. Zet op de eerste regel het e-mailadres in plaats van het voorbeeld:

```bash
EMAIL=naam@voorbeeld.be
cssthema-account nieuw "$EMAIL"
```

`cssthema-account nieuw` toont een tijdelijk wachtwoord (24 uur geldig). Open daarna het dashboard en meld je aan met je e-mailadres en dat wachtwoord. Je kiest dan meteen een eigen wachtwoord (minstens 10 tekens) en scant een QR-code met je authenticator-app. Vanaf dan vraagt het dashboard bij elke aanmelding je wachtwoord en de code uit de app. Een aanmelding blijft 12 uur geldig.

Uitzetten kan nog (afgeraden: dan kan iedereen in `TRUSTED_PROXIES` zonder login thema's en scripts wijzigen, en het dashboard toont een rode waarschuwing): `AUTH_MODE=geen bash /opt/cssthema/deploy/debian/install.sh`. De accounts blijven bewaard.

## Kan niet inloggen (wachtwoord vergeten, telefoon kwijt)

Op de loginpagina staat de knop **Wachtwoord vergeten of kan niet inloggen?**. Daar vul je je e-mailadres in en toont de pagina het commando dat je systeembeheerder op de server uitvoert, bijvoorbeeld:

```bash
cssthema-account reset naam@voorbeeld.be
```

De pagina stuurt daarvoor niets naar de server: ze zegt dus niet of een e-mailadres een account heeft.

Wat `reset` doet:

- maakt een nieuw tijdelijk wachtwoord (24 uur geldig) en toont het; de beheerder geeft het aan de gebruiker;
- wist de MFA van het account;
- meldt het account overal af (oude sessies werken niet meer);
- heft een tijdelijke blokkering op.

Daarna meldt de gebruiker zich aan met het tijdelijke wachtwoord, kiest een nieuw wachtwoord en stelt MFA opnieuw in, zoals bij een nieuw account.

## Alle commando's

| Commando | Wat |
|---|---|
| `cssthema-account nieuw <e-mail>` | nieuw account met tijdelijk wachtwoord (rol `admin`; `--rol editor` of `--rol viewer` kan ook, maar rollen worden nog niet afgedwongen) |
| `cssthema-account reset <e-mail>` | tijdelijk wachtwoord, MFA gewist, overal afgemeld |
| `cssthema-account lokaal <e-mail>` | een account dat via Authentik ontstond, krijgt een tijdelijk wachtwoord (blijft aan Authentik gekoppeld) |
| `cssthema-account ontkoppel <e-mail>` | de Authentik-koppeling van een lokaal account weghalen (bv. Authentik-account kwijt of gelekt); wachtwoord en MFA blijven, alle sessies worden afgemeld. In het dashboard: 👥 Gebruikers › *Authentik ontkoppelen* |
| `cssthema-account lijst` | alle lokale accounts met rol, MFA en of ze aan Authentik gekoppeld zijn; daaronder de accounts die alleen via Authentik binnenkomen |
| `cssthema-account uitschakelen <e-mail>` | account blokkeren en afmelden |
| `cssthema-account inschakelen <e-mail>` | geblokkeerd account weer toelaten |

## Goed om te weten

- Na 10 foute pogingen (wachtwoord of code) is een account 15 minuten geblokkeerd. De loginpagina zegt dan hetzelfde als bij een fout wachtwoord. `reset` heft de blokkering meteen op.
- Instellingen in `/etc/cssthema/cssthema.env`: `SESSION_HOURS` (standaard 12) en `TEMP_PASSWORD_HOURS` (standaard 24). Daarna `bash /opt/cssthema/deploy/debian/install.sh`.
- De sessiecookie is ondertekend met `SECRET_KEY`. Een nieuwe `SECRET_KEY` meldt iedereen af.
- Open je het dashboard over gewoon http op het LAN, dan gaan wachtwoord en code onversleuteld over je netwerk. Achter NPM met https niet.
- Elke aanmelding, reset en wijziging komt in het auditlog (`audit_logs`, acties `account.*`).
