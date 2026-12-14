# Beveiliging

## Een kwetsbaarheid melden

Meld een beveiligingsprobleem **nooit in een publieke issue**. Gebruik het privé-meldformulier
van GitHub: open het tabblad **Security** van de repository en kies
**Report a vulnerability**. Vermeld de versie (Beheer › Over & updates), hoe je het probleem
opwekt en wat een aanvaller ermee kan. Alleen de nieuwste release krijgt beveiligingsfixes.

Elke host van cssthema antwoordt ook op `/.well-known/security.txt` (RFC 9116). Zet je eigen
contact met `SECURITY_CONTACT` (`mailto:`- of `https:`-adressen, met komma's) en eventueel
`SECURITY_POLICY_URL`.

## Wat cssthema zelf doet

- **Aanmelden** met e-mailadres, wachtwoord en MFA (TOTP) voor elk account. Authentik (OIDC)
  kan erbij als extra manier om aan te melden; het vervangt de lokale login nooit en maakt of
  koppelt nooit zelf accounts.
- **Rollen**: Admin, Editor en Viewer. API-keys hebben scopes en kunnen nooit meer dan de rol
  van wie ze maakte.
- **Het dashboard is niet publiek**: het antwoordt alleen op de hostnamen in `DASHBOARD_HOST`
  en op de IP-adressen van de machine. De api aanvaardt alleen verzoeken van
  `TRUSTED_PROXIES`; `HTTP_ALLOW_FROM` beperkt wie poort 80 überhaupt bereikt.
- **Verzoeken van andere sites worden geweigerd** (CSRF-token, controle op `Origin` en
  `Sec-Fetch-Site`).
- **Limieten** op aanmelden, de api en de publieke CSS.
- **Content-Security-Policy zonder `'unsafe-inline'`** voor scripts en stijlblokken: nginx zet
  per verzoek een nieuwe nonce. Alleen `style`-attributen blijven toegestaan, omdat de
  code-editor (Monaco) zijn regels daarmee tekent. Andere sites mogen het dashboard niet in een
  frame tonen.
- **Andere headers**: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`,
  `Permissions-Policy` en `Cross-Origin-Opener-Policy`.
- **Geheimen** (client secret van Authentik, token voor meldingen) staan versleuteld bewaard.
- **Geen telemetrie.** cssthema neemt alleen contact op met GitHub om nieuwe releases te
  zoeken, en dat kan je uitzetten.

## Wat bij je reverse proxy hoort

TLS, HSTS, open poorten en de firewall zijn voor al je apps dezelfde, dus die stel je één keer
in bij de reverse proxy of op de host, niet in elke app. cssthema stuurt zelf geen HSTS: zet
*HSTS* aan voor de host in Nginx Proxy Manager (tabblad SSL), of in de proxy die je gebruikt.

## Thema's en scripts

Thema's en scripts die een admin publiceert, draaien bewust in je apps. Geef de rollen Admin en
Editor dus alleen aan mensen die je vertrouwt, en laad geen scripts in gevoelige apps zoals een
wachtwoordkluis.
