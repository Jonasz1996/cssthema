# Thema's en paletten

## Thema's

Een thema is een CSS-bestand met een naam en een slug, bv. `grafana` → `/grafana.css` op het
publieke CSS-domein.

- **Draft en gepubliceerd**: je bewerkt een draft; pas **Publiceren** zet het live. Elke
  publicatie is een nieuwe versie, met een diff tegenover de vorige en **terugzetten** in één klik.
- **Live editor**: Monaco met CSS-aanvulling en linting, en ernaast een preview op een snapshot
  van de echte app-pagina (uit **Services**).
- **Dupliceren, exporteren en importeren**: per thema, of alle thema's in één bestand.
- **Controle bij publiceren**: syntaxfouten, `url()` of `@import` naar een host buiten de
  allowlist en scripttrucs (`expression(`, `javascript:`) worden geweigerd, met het regelnummer.

## Paletten

Een palet is een set kleuren als `--ct-*`-variabelen (`--ct-bg`, `--ct-surface`, `--ct-fg`,
`--ct-muted`, `--ct-accent`, …). Een thema dat die variabelen gebruikt, volgt zijn palet: kies
een ander palet en elke app met dat thema verandert tegelijk van kleur.

cssthema heeft ingebouwde paletten (Nord, Dracula, Catppuccin, Gruvbox, Solarized, Tokyo Night,
Terminal) en toont voor elk een WCAG-contrastcontrole. Dupliceer een ingebouwd palet om het aan
te passen, of importeer er een als JSON.

Je eigen apps kunnen dezelfde `--ct-*`-tokens gebruiken: zie [Gedeelde themaset](theme-set.md).

## Hosts: welke app krijgt wat

Op de pagina **Hosts** heeft elke proxy host een stapel thema's, in volgorde: meestal eerst een
algemene huisstijl, dan het thema van die app. Hosts zonder eigen rij volgen `*`. De proxy laadt
`/host/<hostnaam>.css`: die stapel in één bestand, met ETag en caching.

## Een thema starten

- **Importeer** bestaande CSS-bestanden, of een pagina via URL of upload, op **Import** en
  **Services**.
- **Services** bewaart van elke app een snapshot van de pagina (HTML en CSS, zonder scripts),
  zodat de editor op de echte opmaak kan previewen.
- Optionele plugins voegen AI-voorstellen, versiedetectie na een app-update en een
  contrastcontrole toe.

Apps veranderen hun opmaak bij een update. **Hosts › Alles controleren** en de versiedetectie
tonen welke thema's een blik nodig hebben.
