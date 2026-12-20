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

## Kant-en-klare thema's, kleuren en effecten

De repository heeft een themabibliotheek in [`themes/`](https://github.com/jbogaert-labs/cssthema/tree/main/themes) die je uploadt op **Import**:

- **Algemeen thema**: `algemeen.css` (of de lichtere modules) werkt op bijna elke app, met de
  netwerkachtergrond van `algemeen.js` die de muis volgt.
- **Kleurvarianten**: 46 donkere paletten (`alg-var-nord`, `alg-var-tokyonight`,
  `alg-var-matrix`, `alg-var-kerst` ...) plus een lichte en een automatische variant. Kies er
  per host een in de kolom **Kleur** op **Hosts**; het netwerk blijft grijs.
- **Eigen thema's** voor Vault-X, ClusterForge, het mediaplatform, Lokale AI, ModLab en de
  pentest-interface (`eigen-*`), met dezelfde paletten als `eigen-var-*`.
- **Effecten**: 22 scripts die op de muis reageren, zoals sneeuw, sterren, matrix-regen,
  vuurvliegjes, noorderlicht, een synthwave-raster, vonken, regen met een paraplu rond de
  cursor, vuurwerk, een school vissen, printplaat-sporen, een radar, een cursorspoor en
  kantelende kaarten (`eff-*`).

CSS en JS blijven gescheiden: op **Hosts** krijgt een host zijn thema's (vorm en kleuren) en
zijn scripts (netwerk en effecten) los van elkaar, terwijl de regel in de proxy voor elke host
dezelfde blijft. Meer in de [README van de themabibliotheek](https://github.com/jbogaert-labs/cssthema/blob/main/themes/README.nl.md).

## Een thema starten

- **Importeer** bestaande CSS-bestanden, of een pagina via URL of upload, op **Import** en
  **Services**.
- **Services** bewaart van elke app een snapshot van de pagina (HTML en CSS, zonder scripts),
  zodat de editor op de echte opmaak kan previewen.

### Een pagina klonen met je browser

De beste manier om een pagina binnen te halen is **Services › Kloon met je browser**: je legt
ze vast zoals jij ze ziet, aangemeld en na JavaScript, met het menu of de dialoog open die je wil
stijlen. Ook voor apps achter Authentik en apps die alles met JavaScript opbouwen.

1. Sleep de knop **cssthema-kloon** naar je bladwijzerbalk.
2. Open de pagina van de app en klik op de bladwijzer. Rechtsboven verschijnt een paneel.
3. Kies **Opslaan in cssthema**: een venster van het dashboard bewaart de pagina met jouw sessie
   (in de bladwijzer staat geen wachtwoord of API-key). Lukt dat niet (pop-ups geblokkeerd, of
   de app laat geen venster naar een andere site toe), kies dan **Downloaden** en upload het
   `.cssthema.json`-bestand bij **Webpagina uploaden**.

De CSS van de app, de afbeeldingen en de fonts komen mee, zodat de preview er net zo uitziet.
Scripts, wachtwoorden en wat je in velden typte niet. Werkt een bladwijzer niet op een pagina,
plak dan het script (knop **Script kopiëren**) in de console van de browser (F12).

Een pagina via haar URL of door ClusterForge opgehaald, ziet alleen de HTML van de server: van een
app die haar pagina met JavaScript opbouwt, is dat een lege pagina. Die krijgt de status
**lege pagina**; leg ze dan vast met de bladwijzer.
- Optionele plugins voegen AI-voorstellen, versiedetectie na een app-update en een
  contrastcontrole toe.

Apps veranderen hun opmaak bij een update. **Hosts › Alles controleren** en de versiedetectie
tonen welke thema's een blik nodig hebben.
