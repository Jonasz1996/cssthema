# cssthema

cssthema geeft al je self-hosted apps één uitstraling. Je ontwerpt een thema één keer in het
dashboard, met een live voorbeeld van de echte app, en je reverse proxy (bijvoorbeeld Nginx Proxy
Manager) zet het met één regel in elke app. Geen enkele app hoeft aangepast of opnieuw gebouwd te
worden.

![Dashboard](../assets/dashboard.jpg)

## Wat het doet

- **Eén huisstijl voor elke app**: een algemeen thema plus eventueel een thema per app, per host
  gestapeld.
- **Live editor** met een voorbeeld van de eigen pagina van de app, concepten en gepubliceerde
  versies, en geschiedenis.
- **Pagina Hosts** die toont welk thema elke proxy host krijgt, en controleert of het thema na een
  app-update nog werkt.
- **Plugins** die je aan- of uitzet: meldingen, versiedetectie, contrastcontrole, Over & updates
  en meer.
- **Accounts met wachtwoord en MFA**, met Authentik (OIDC) als extra aanmeldweg als je wil.
- **Engels en Nederlands**, per gebruiker, met een standaard per installatie. Een taal toevoegen is
  één vertaalbestand toevoegen.

## Beginnen

1. [Installeren](install.md) met Docker of op Debian zonder Docker.
2. Meld je aan met het eerste admin-account en kies een eigen wachtwoord en MFA.
3. Zet de regel van de pagina **Hosts** in je reverse proxy.

Vragen? Zie de [veelgestelde vragen](faq.md).
