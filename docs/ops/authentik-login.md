# Aanmelden via Authentik (OIDC)

Vul je `OIDC_ISSUER`, `OIDC_CLIENT_ID` en `OIDC_CLIENT_SECRET` in, dan komt er een aanmeldweg **bij**: via Authentik (OpenID Connect, authorization code met PKCE). `AUTH_MODE` blijft gewoon `lokaal`; het is een toevoeging, geen omzetting (`AUTH_MODE=oidc` werkt nog als alias). De lokale accounts uit [accounts.md](accounts.md) (e-mail, wachtwoord en MFA) blijven gewoon werken, naast Authentik: op de loginpagina staat onder "Aanmelden met Authentik" meteen het lokale formulier, en API-keys werken in elke modus. Zo kom je ook binnen als Authentik of nginx plat ligt. De rol van een Authentik-gebruiker (Admin, Editor of Viewer) komt uit zijn Authentik-groepen.

**Geen tweede account.** Bestaat er al een account met hetzelfde e-mailadres (bv. je lokale `admin@…`), dan weigert de Authentik-aanmelding met "Er bestaat al een cssthema-account met dit e-mailadres". cssthema maakt er geen tweede, leeg account bij en koppelt ook niet vanzelf. Meld je dan lokaal aan en koppel Authentik in **Beheer › Mijn account › Koppel Authentik** (vraagt je wachtwoord en MFA-code).

**Standaard geen nieuwe accounts.** Heeft een Authentik-gebruiker nog geen (gekoppeld) cssthema-account, dan weigert de login met "Authentik-account nog niet gekoppeld" (`?oidc_fout=geen_account`). Een admin maakt het account (`cssthema-account` of Gebruikers), de gebruiker meldt zich lokaal aan en koppelt Authentik zelf. Wil je toch dat iedereen in een cssthema-groep automatisch een account krijgt: vink dat aan in Beheer › Authentik, of zet `OIDC_AUTO_CREATE=true`.

## Van nul tot aanmelden via Authentik (stappenplan)

1. **Authentik**: laad de blueprint (zie *Snel: met de blueprint*) en zet jezelf in `cssthema-admins`. Noteer *OpenID Configuration Issuer* en *Client Secret* van de provider `cssthema`.
2. **cssthema › Beheer › Authentik**: vul issuer, client-ID `cssthema` en secret in, **Verbinding testen** (groen), vink **Authentik aanzetten** aan, **Bewaren**.
3. **cssthema › Beheer › Mijn account › Koppel Authentik**: wachtwoord + MFA-code, je gaat naar Authentik, meldt je daar aan en komt terug met "Authentik is gekoppeld aan je account".
4. **Afmelden** en opnieuw aanmelden met **Aanmelden met Authentik**, of klik in Authentik op de tegel *cssthema*: de *Launch URL* `http://192.168.114.160/api/v1/auth/oidc/start` meldt je meteen aan.
5. Lokaal aanmelden (wachtwoord + MFA) blijft altijd werken, ook als Authentik plat ligt.

Beheer › Authentik toont ook hoeveel accounts al gekoppeld zijn en het startadres voor de tegel (met kopieerknop). Uit- en weer aanzetten wist niets: issuer, client-ID en secret blijven bewaard.

## Instellen in het dashboard (zonder env-variabelen)

**Beheer › Authentik (aanmelden via SSO)**, alleen voor een Admin die met wachtwoord + MFA aangemeld is (niet met een API-key):

1. Vink **Authentik aanzetten** aan.
2. **Issuer**: de *OpenID Configuration Issuer* uit Authentik › Applications › Providers › cssthema (met slash op het eind). **Verbinding testen** kijkt of de server die kan bereiken.
3. **Client-ID** (`cssthema` met de blueprint) en **Client secret**. Het secret wordt versleuteld in de databank bewaard (AES-GCM, sleutel afgeleid van `ENCRYPTION_KEY` of anders `SECRET_KEY`) en nooit meer getoond; leeg laten bij een volgende keer bewaren houdt het bestaande.
4. De **redirect-URI** die je in Authentik zet, staat eronder met een kopieerknop (op het cluster: `http://192.168.114.160/api/v1/auth/oidc/callback`).
5. **Bewaren**. Op de andere nodes van het cluster geldt het binnen 5 seconden; er is geen herstart nodig.

Voorwaarden: `AUTH_MODE=lokaal` (of in ClusterForge *Aanmelden* = `lokaal`), en **geen** `OIDC_*` in de env. Staan die er wel (of `AUTH_MODE=oidc`), dan wint de env en is het scherm alleen-lezen. Wordt het secret onleesbaar (andere `SECRET_KEY`), dan staat Authentik uit tot je het opnieuw plakt; lokaal aanmelden blijft werken.

Zonder die drie waarden is het alleen lokaal: aanmelden met een lokaal account (zie [accounts.md](accounts.md)). De CSS- en JS-bestanden voor je apps zijn altijd zonder login bereikbaar.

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

## Snel: met de blueprint

In plaats van stap 1 hieronder met de hand kan Authentik alles in één keer aanmaken met de
blueprint `deploy/authentik/cssthema-blueprint.yaml`: de drie groepen, de provider (client ID
`cssthema`, confidential, scopes `openid email profile`, redirect-URI
`http://192.168.114.160/api/v1/auth/oidc/callback`) en de applicatie, die alleen leden van die
groepen binnenlaat. Nodig: Authentik 2024.12 of nieuwer. Opent je dashboard op een ander adres,
pas dan in het bestand de regels `redirect_uri` en `launch_url` aan.

Op de machine waar Authentik in Docker draait. De eerste regel toont de naam van de
worker-container; zet die naam op de tweede regel na `=` als hij anders is:

```bash
docker ps --format '{{.Names}}' | grep -i worker
WORKER=authentik-worker-1
curl -fsSL -o /tmp/cssthema-blueprint.yaml https://raw.githubusercontent.com/Jonasz1996/cssthema/main/deploy/authentik/cssthema-blueprint.yaml
docker cp /tmp/cssthema-blueprint.yaml "$WORKER":/tmp/cssthema-blueprint.yaml
docker exec "$WORKER" ak apply_blueprint /tmp/cssthema-blueprint.yaml
```

Daarna in de Authentik-beheerinterface:

1. **Directory > Groups > cssthema-admins > Users > Add existing user**: zet jezelf erin.
2. **Applications > Providers > cssthema**: noteer **Client Secret** en **OpenID Configuration
   Issuer** (de Client ID is `cssthema`).
3. Ga verder met stap 2 hieronder (op de cssthema-server), met `OIDC_CLIENT_ID='cssthema'`.

De blueprint nog eens laden verandert niets aan bestaande leden of aan het client secret.

### Het loginscherm in de huisstijl

Een tweede blueprint, `themes/pakket/authentik/cssthema-brand-blueprint.yaml`, zet de huisstijl
(`themes/huisstijl/hs-authentik.css`) in de *Custom CSS* van de brand `authentik-default`, zodat
het loginscherm en het beheer van Authentik meteen de huisstijl hebben. Alleen dat veld
verandert; titel, logo en flows blijven. Nodig: Authentik 2025.4 of nieuwer. Heeft je
loginscherm een eigen brand (*System > Brands*, kolom *Domain*), pas dan in het bestand de regel
`brand_domain` aan. Het bestand zit ook in het themapakket (Hosts › Huisstijl › Pakket).

Op dezelfde machine, met dezelfde `WORKER` als hierboven:

```bash
WORKER=authentik-worker-1
curl -fsSL -o /tmp/cssthema-brand-blueprint.yaml https://raw.githubusercontent.com/Jonasz1996/cssthema/main/themes/pakket/authentik/cssthema-brand-blueprint.yaml
docker cp /tmp/cssthema-brand-blueprint.yaml "$WORKER":/tmp/cssthema-brand-blueprint.yaml
docker exec "$WORKER" ak apply_blueprint /tmp/cssthema-brand-blueprint.yaml
```

Open daarna het loginscherm in een privévenster. Weer weg: *System > Brands > (brand) > Edit >
Custom CSS* leegmaken. Na een update van de huisstijl laad je de blueprint opnieuw.

## 1. In Authentik

In de Authentik-beheerinterface (Admin interface):

1. **Directory > Groups > Create**: maak de groep `cssthema-admins` en zet jezelf erin (tab *Users > Add existing user*). Maak `cssthema-editors` en `cssthema-viewers` alleen als je ze nodig hebt.
2. **Applications > Applications > Create with Provider** (de wizard):
   - Application: naam `cssthema`, slug `cssthema`.
   - Provider type: **OAuth2/OpenID Connect**.
   - Authorization flow: `default-provider-authorization-implicit-consent`.
   - Client type: **Confidential**.
   - Redirect URIs/Origins: kies **Strict** en vul in: `http://192.168.114.160/api/v1/auth/oidc/callback` (het adres waarop je het dashboard opent, met `/api/v1/auth/oidc/callback` erachter; de installer toont het op het einde).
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
OIDC_ISSUER="$OIDC_ISSUER" OIDC_CLIENT_ID="$OIDC_CLIENT_ID" OIDC_CLIENT_SECRET="$OIDC_CLIENT_SECRET" bash /opt/cssthema/deploy/debian/install.sh
```

Ontbreekt een van de drie, dan zegt de installer dat Authentik uit blijft; lokaal aanmelden werkt gewoon.

Via ClusterForge (de drie cssthema-nodes) gaan deze drie regels niet via het formulier: zet ze in `/opt/cf-cssthema/files/.cf/cssthema.env` (het secret blijft zo buiten ClusterForge) en rol uit; `AUTH_MODE` blijft `lokaal`. Op het einde toont hij de redirect-URI die in Authentik moet staan.

Controleer dat de server Authentik kan bereiken (moet `200` geven):

```bash
. /etc/cssthema/cssthema.env
curl -s -o /dev/null -w '%{http_code}\n' "${OIDC_ISSUER%/}/.well-known/openid-configuration"
```

Terug naar alleen lokale accounts: maak `OIDC_CLIENT_SECRET` leeg en herstart de api:

```bash
sed -i 's/^OIDC_CLIENT_SECRET=.*/OIDC_CLIENT_SECRET=/' /etc/cssthema/cssthema.env
systemctl restart cssthema-api
```

## Hoe het werkt

1. "Aanmelden met Authentik" opent `/api/v1/auth/oidc/start`. cssthema maakt een `state` en een PKCE-`code_verifier`, bewaart die 10 minuten in een ondertekende cookie en stuurt de browser naar Authentik.
2. Na het aanmelden (met de MFA die je in Authentik hebt ingesteld) stuurt Authentik de browser terug naar `/api/v1/auth/oidc/callback` met een code.
3. cssthema ruilt die code zelf, server naar server, in bij Authentik (met client secret en `code_verifier`) en haalt de gebruiker op bij het userinfo-endpoint: `sub`, e-mail, naam en groepen.
4. De gebruiker krijgt dezelfde sessiecookie als bij een lokaal account (12 uur, `SESSION_HOURS`).

Elke aanmelding en elke geweigerde aanmelding staat in de auditlog (`account.oidc_login`, `account.oidc_denied`). **Afmelden** in cssthema meldt een Authentik-gebruiker ook af bij Authentik: de browser gaat naar het end-session-adres van de provider, dat de *invalidation flow* van Authentik toont. Zo vraagt de volgende aanmelding weer je wachtwoord. Liever alleen uit cssthema (Authentik blijft aangemeld voor je andere apps): `OIDC_LOGOUT_AT_PROVIDER=false bash /opt/cssthema/deploy/debian/install.sh`. Lokale accounts melden alleen af bij cssthema.

## Je lokale account aan Authentik koppelen

Heb je al een lokaal account (bijvoorbeeld `admin@cssthema`), dan maakt een Authentik-login met hetzelfde e-mailadres er geen tweede account bij (`oidc_fout=account_bestaat`). Koppel in de plaats je eigen account, één keer:

1. Meld je lokaal aan en open **Instellingen**, blok *Account*.
2. Klik **Authentik koppelen**, geef je wachtwoord en MFA-code en bevestig.
3. Je gaat naar Authentik; na het aanmelden daar kom je terug op Instellingen met "Authentik is gekoppeld aan je account".

Daarna kom je met "Aanmelden met Authentik" binnen in **datzelfde** account: rol, naam en e-mail blijven zoals in cssthema ingesteld, de Authentik-groepen veranderen er niets aan. Lokaal aanmelden blijft gewoon werken. Koppelen raakt alleen het account dat aangemeld is; hoort die Authentik-gebruiker al bij een ander account, dan weigert cssthema (`sso_fout=al_gekoppeld`). **Ontkoppelen** kan op dezelfde plek, ook na wachtwoord en MFA-code. In de auditlog: `account.sso_linked`, `account.sso_unlinked`, `account.sso_denied`.

Is iemands Authentik-account kwijt of gelekt? Een **admin** haalt de koppeling weg bij 👥 Gebruikers › *Authentik ontkoppelen* (naast de bron "Lokaal + Authentik"). Het lokale wachtwoord en MFA blijven, de sessies van dat account vervallen, en in de auditlog staat `account.sso_unlinked` met de admin als actor en `door: admin`. Je eigen koppeling haal je weg in Instellingen.

## Een Authentik-account ook lokaal laten aanmelden

Een account dat via Authentik ontstond, heeft eerst geen eigen wachtwoord. Ligt Authentik plat, dan kom je er niet in. Zo los je dat op, één keer per account:

1. Meld je aan via Authentik en open **Instellingen**, blok *Account*.
2. Klik **Lokaal wachtwoord instellen**. Je meldt je opnieuw aan bij Authentik (als bevestiging) en komt terug in Instellingen.
3. Kies binnen 10 minuten een wachtwoord. Daarna vraagt het dashboard meteen MFA in te stellen.

Het account blijft aan Authentik gekoppeld. Een beheerder kan hetzelfde op de server doen met `cssthema-account lokaal <e-mail>`: dat geeft een tijdelijk wachtwoord en bij de eerste lokale aanmelding volgen een nieuw wachtwoord en MFA.

## Problemen

| Melding op de loginpagina | Oorzaak |
|---|---|
| Je zit in geen enkele cssthema-groep | Zet de gebruiker in `cssthema-admins`, `-editors` of `-viewers` in Authentik. |
| Authentik weigerde de aanmelding | Een binding in Authentik laat deze gebruiker niet toe, of je klikte op annuleren. |
| Authentik aanvaardde de aanmelding niet | Client ID, client secret of redirect-URI kloppen niet. De redirect-URI moet exact gelijk zijn aan het adres in de adresbalk + `/api/v1/auth/oidc/callback`. |
| Authentik is niet bereikbaar | De server kan `OIDC_ISSUER` niet ophalen (DNS, firewall, certificaat). Test met het `curl`-commando hierboven; meld je zolang lokaal aan. |
| De aanmelding duurde te lang | Meer dan 10 minuten tussen start en terugkeer, of een ander venster. Opnieuw proberen. |

Gebruik je het dashboard via een andere naam of achter een proxy die de Host verandert, zet de redirect-URI dan vast met `OIDC_REDIRECT_URI` (dezelfde waarde als in Authentik).

## Niemand komt er nog in via Authentik

De algemene stappen (noodaccount, reset, login uitzetten) staan in het runbook, sectie "Niemand kan nog inloggen" (`docs/ops/runbook.md`). Specifiek voor Authentik:

- **Authentik ligt plat of is onbereikbaar**: klik op **Lokaal inloggen** en gebruik je lokale account. Test de verbinding met het `curl`-commando onder stap 2.
- **"Je zit in geen enkele cssthema-groep"**: zet jezelf in Authentik terug in `cssthema-admins`.
- **Per ongeluk uitgeschakeld of op Viewer gezet**: meld je lokaal aan en zet het recht op de pagina **Gebruikers**.
- **"Te veel aanmeldpogingen"**: nginx laat 10 pogingen per minuut per IP toe. Wacht een minuut.

