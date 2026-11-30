# Runbook: niemand kan nog aanmelden

Wat te doen als het dashboard je niet meer binnenlaat. Alles hieronder doe je als root op de cssthema-server (de LXC). De CSS en JS voor je apps blijven in elk geval werken: die vragen nooit een login.

Eerst kijken hoe de server staat:

```bash
grep '^AUTH_MODE=' /etc/cssthema/cssthema.env
cssthema-account lijst
journalctl -u cssthema-api --since '-15 min' | grep -i -E 'oidc|login|rate'
```

## Authentik ligt plat of is onbereikbaar

De loginpagina zegt "Authentik is niet bereikbaar". Klik op **Lokaal inloggen** en gebruik je noodaccount. Heb je er nog geen, maak er dan een. Vervang op de eerste regel het voorbeeld door je eigen e-mailadres:

```bash
EMAIL=naam@voorbeeld.be
cssthema-account nieuw "$EMAIL" --rol admin
```

Je krijgt een tijdelijk wachtwoord (24 uur geldig). Bij de eerste aanmelding kies je een eigen wachtwoord en stel je MFA in.

Controleer of de server Authentik kan bereiken (moet `200` geven):

```bash
. /etc/cssthema/cssthema.env
curl -s -o /dev/null -w '%{http_code}\n' "${OIDC_ISSUER%/}/.well-known/openid-configuration"
```

## Wachtwoord of telefoon (MFA) van het noodaccount kwijt

Vervang op de eerste regel het voorbeeld door het e-mailadres van het account:

```bash
EMAIL=naam@voorbeeld.be
cssthema-account reset "$EMAIL"
```

Dat geeft een nieuw tijdelijk wachtwoord, wist de MFA en meldt alle sessies van dat account af.

## Je Authentik-account komt er niet meer in

- **"Je zit in geen enkele cssthema-groep"**: zet jezelf in Authentik terug in `cssthema-admins`.
- **"Je account is uitgeschakeld in cssthema"** of je rol is per ongeluk op Viewer gezet: meld je aan met het noodaccount (Lokaal inloggen) en zet het op de pagina **Gebruikers** recht.

## "Te veel aanmeldpogingen"

Per IP zijn er 20 pogingen per minuut (`AUTH_RATE_PER_MINUTE`). Wacht een minuut. Daarnaast blokkeert een lokaal account 15 minuten na 10 foute pogingen; `cssthema-account reset` heft dat meteen op.

## Laatste redmiddel: login uitzetten

Zet de login uit. Daarna is het dashboard weer open voor iedereen in `TRUSTED_PROXIES`, zoals vóór de login:

```bash
AUTH_MODE=geen bash /opt/cssthema/deploy/debian/install.sh
```

Accounts, keys en de Authentik-instellingen blijven bewaard. Na het herstel zet je de login terug aan met `AUTH_MODE=oidc bash /opt/cssthema/deploy/debian/install.sh` (de OIDC-waarden staan nog in `/etc/cssthema/cssthema.env`).
