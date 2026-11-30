# Aanmelden via Authentik (OIDC)

Met `AUTH_MODE=oidc` meld je je op het dashboard aan via Authentik (OpenID Connect, authorization code met PKCE). De rol in cssthema (Admin, Editor of Viewer) komt uit je Authentik-groepen. De lokale accounts uit [accounts.md](accounts.md) blijven werken als **noodweg**: onder de knop "Aanmelden met Authentik" staat "Lokaal inloggen", voor als Authentik plat ligt.

Zonder `AUTH_MODE=oidc` verandert er niets: standaard blijft `AUTH_MODE=geen` (geen login, iedereen in `TRUSTED_PROXIES` mag alles). De CSS- en JS-bestanden voor je apps zijn altijd zonder login bereikbaar.

## Rollen

| Authentik-groep (standaard) | Rol in cssthema | Mag |
|---|---|---|
| `cssthema-admins` | Admin | alles |
| `cssthema-editors` | Editor | thema's, scripts, hosts en services wijzigen en publiceren |
| `cssthema-viewers` | Viewer | alles bekijken, niets wijzigen |

Zit iemand in meerdere groepen, dan telt de hoogste rol. Wie in geen enkele zit, komt er niet in (de loginpagina zegt dat). De rol wordt bij elke aanmelding opnieuw uit de groepen gehaald. Andere groepsnamen kies je met `OIDC_ADMIN_GROUPS`, `OIDC_EDITOR_GROUPS` en `OIDC_VIEWER_GROUPS` (komma-gescheiden, zonder spaties in de namen).

## Gebruikers beheren in het dashboard

Een Admin ziet in de navigatie de pagina **👥 Gebruikers** (alleen met `AUTH_MODE` lokaal of oidc):

- Alle gebruikers met bron (Authentik of lokaal), rol, of ze actief zijn en wanneer ze laatst aanmeldden. Een lokaal account zonder MFA krijgt een rood label.
- **Rol** kiezen zet de rol vast; het vinkje **volgt groepen** gaat dan uit. Vink het weer aan, dan komt de rol bij de volgende aanmelding opnieuw uit Authentik.
- **Toegang** uitvinken schakelt iemand uit en meldt hem meteen af (ook als Authentik hem nog binnenlaat).
- Je eigen account kan je daar niet wijzigen, zodat je jezelf niet buitensluit. Lokale accounts maken en resetten blijft op de server met `cssthema-account`.
- Onderaan staan de laatste 100 aanmeldingen, geweigerde aanmeldingen (fout wachtwoord, foute MFA-code, geen cssthema-groep), resets en wijzigingen, met tijd en IP.

## API-keys voor scripts

Met een login aan heeft een script zonder browser een API-key nodig. Een Admin maakt die onderaan de pagina **Gebruikers**: geef een naam, kies of hij alleen mag lezen, en kopieer de key (`ct_...`). Die wordt maar één keer getoond; in de database staat alleen een hash. Een key is een jaar geldig, handelt als de admin die hem maakte, en is met één klik in te trekken. Een alleen-lezen-key krijgt bij elke wijziging een 403.

Gebruik (vervang op de eerste regel de tekst tussen de aanhalingstekens door je key):

```bash
KEY='plak-hier-je-ct-key'
curl -s -H "Authorization: Bearer $KEY" http://192.168.114.154/api/v1/themes
```

Schrijven met een key werkt alleen vanaf een adres in `TRUSTED_PROXIES`, net als vanuit de browser. Aanmaken en intrekken staan in de auditlog (`api_key.create`, `api_key.revoke`).

## 1. In Authentik

In de Authentik-beheerinterface (Admin interface):

1. **Directory > Groups > Create**: maak de groep `cssthema-admins` en zet jezelf erin (tab *Users > Add existing user*). Maak `cssthema-editors` en `cssthema-viewers` alleen als je ze nodig hebt.
2. **Applications > Applications > Create with Provider** (de wizard):
   - Application: naam `cssthema`, slug `cssthema`.
   - Provider type: **OAuth2/OpenID Connect**.
   - Authorization flow: `default-provider-authorization-implicit-consent`.
   - Client type: **Confidential**.
   - Redirect URIs/Origins: kies **Strict** en vul in: `http://192.168.114.154/api/v1/auth/oidc/callback` (het adres waarop je het dashboard opent, met `/api/v1/auth/oidc/callback` erachter; de installer toont het op het einde).
   - Laat de scopes op de standaard (`openid`, `email`, `profile`): `profile` geeft de groepen mee.
   - Opslaan.
3. Open **Applications > Providers > cssthema** en noteer drie waarden: **Client ID**, **Client Secret** en **OpenID Configuration Issuer** (iets als `https://<jouw-authentik>/application/o/cssthema/`).
4. Optioneel: bij **Applications > cssthema > Policy / Group / User Bindings** de groepen hierboven binden. Dan weigert Authentik zelf al wie er niets te zoeken heeft.

## 2. Op de cssthema-server

Maak eerst een lokaal noodaccount, zodat je altijd binnenkan (zie [accounts.md](accounts.md)). Vervang op de eerste regel het voorbeeld door je eigen e-mailadres:

```bash
EMAIL=naam@voorbeeld.be
cssthema-account nieuw "$EMAIL"
```

Zet daarna de login via Authentik aan. Vervang op de eerste drie regels de waarde na `=` door wat je in stap 1.3 noteerde (alles tussen de aanhalingstekens):

```bash
OIDC_ISSUER='plak-hier-de-OpenID-Configuration-Issuer'
OIDC_CLIENT_ID='plak-hier-de-Client-ID'
OIDC_CLIENT_SECRET='plak-hier-het-Client-Secret'
AUTH_MODE=oidc OIDC_ISSUER="$OIDC_ISSUER" OIDC_CLIENT_ID="$OIDC_CLIENT_ID" OIDC_CLIENT_SECRET="$OIDC_CLIENT_SECRET" bash /opt/cssthema/deploy/debian/install.sh
```

De installer stopt zonder iets te veranderen als een van de drie ontbreekt. Op het einde toont hij de redirect-URI die in Authentik moet staan.

Controleer dat de server Authentik kan bereiken (moet `200` geven):

```bash
. /etc/cssthema/cssthema.env
curl -s -o /dev/null -w '%{http_code}\n' "${OIDC_ISSUER%/}/.well-known/openid-configuration"
```

Weer uitzetten: `AUTH_MODE=geen bash /opt/cssthema/deploy/debian/install.sh`. De instellingen blijven in `/etc/cssthema/cssthema.env` staan.

## Hoe het werkt

1. "Aanmelden met Authentik" opent `/api/v1/auth/oidc/start`. cssthema maakt een `state` en een PKCE-`code_verifier`, bewaart die 10 minuten in een ondertekende cookie en stuurt de browser naar Authentik.
2. Na het aanmelden (met de MFA die je in Authentik hebt ingesteld) stuurt Authentik de browser terug naar `/api/v1/auth/oidc/callback` met een code.
3. cssthema ruilt die code zelf, server naar server, in bij Authentik (met client secret en `code_verifier`) en haalt de gebruiker op bij het userinfo-endpoint: `sub`, e-mail, naam en groepen.
4. De gebruiker krijgt dezelfde sessiecookie als bij een lokaal account (12 uur, `SESSION_HOURS`).

Elke aanmelding en elke geweigerde aanmelding staat in de auditlog (`account.oidc_login`, `account.oidc_denied`). Afmelden in cssthema meldt je niet af bij Authentik.

## Problemen

Kan niemand meer aanmelden? Zie [runbook-aanmelden.md](runbook-aanmelden.md).

| Melding op de loginpagina | Oorzaak |
|---|---|
| Je zit in geen enkele cssthema-groep | Zet de gebruiker in `cssthema-admins`, `-editors` of `-viewers` in Authentik. |
| Authentik weigerde de aanmelding | Een binding in Authentik laat deze gebruiker niet toe, of je klikte op annuleren. |
| Authentik aanvaardde de aanmelding niet | Client ID, client secret of redirect-URI kloppen niet. De redirect-URI moet exact gelijk zijn aan het adres in de adresbalk + `/api/v1/auth/oidc/callback`. |
| Authentik is niet bereikbaar | De server kan `OIDC_ISSUER` niet ophalen (DNS, firewall, certificaat). Test met het `curl`-commando hierboven; meld je zolang lokaal aan. |
| De aanmelding duurde te lang | Meer dan 10 minuten tussen start en terugkeer, of een ander venster. Opnieuw proberen. |

Gebruik je het dashboard via een andere naam of achter een proxy die de Host verandert, zet de redirect-URI dan vast met `OIDC_REDIRECT_URI` (dezelfde waarde als in Authentik).
