# Runbook: huisstijl uitrollen, controleren en terugdraaien

Voor de LXC van cssthema (dashboard op `http://192.168.114.154/`). Uitleg over de thema's zelf:
[themes/huisstijl/README.md](../../themes/huisstijl/README.md).

## 1. Uitrollen

1. Bijwerken op de LXC (zoals altijd):

   ```bash
   git -C /opt/cssthema pull && bash /opt/cssthema/deploy/debian/install.sh
   ```

2. Dashboard → *Hosts* → **Huisstijl op alle hosts**. Lees de droge run:
   - *nieuw*: host die nog geen koppeling had (uit `themes/hosts-modules.conf`, een dienst of NPM);
   - *aangepast*: `+naam` komt erbij, `−naam` gaat weg, en eventueel "geen script" (kluizen);
   - "Wordt gepubliceerd uit de repo": thema's die nog niet op de server stonden;
   - "Ontbreekt": staat nergens; upload het zelf, anders toont die host een melding in zijn bundel.
3. **Toepassen**. Nog eens openen moet "al goed" tonen voor alles.
4. Optioneel alle NPM-hosts erbij: *Hosts* → **Uit NPM** (inloggen met 2FA) → **Huisstijl-droge run
   met deze hosts** → **Toepassen**.
5. Authentik apart: plak `themes/huisstijl/hs-authentik.css` in Authentik bij *System > Brands >
   (brand) > Custom CSS*, of laad de blueprint `themes/pakket/authentik/cssthema-brand-blueprint.yaml`
   (zie [authentik-login](authentik-login.md#het-loginscherm-in-de-huisstijl)). Het NPM-beheer met Stylus (stappen bovenaan
   `themes/huisstijl/hs-nginx-proxy-manager.css`).

## 2. Controleren

- Open twee apps (bv. proxmox100 en uptimekuma) met **Ctrl+F5**. Je ziet kaarten met ronde hoeken
  en koppen in HOOFDLETTERS.
- Op de LXC, de bundel van één host:

  ```bash
  curl -s -H 'Host: cssthema.jbogaert.be' http://127.0.0.1/host/proxmox100.jbogaert.be.css | grep -c -- '--hs-geladen'
  ```

  `1` (of meer) betekent: de huisstijl zit in de bundel. `0`: de koppeling heeft hem niet (kijk op
  *Hosts*). Staat er `niet gevonden` in de bundel, dan ontbreekt een thema (stap 1.2).
- *Hosts* → **Nu controleren**: hosts met de regel blijven groen.

## 3. Aanpassen voor alle apps

Editor → thema `huisstijl` → de tokens bovenaan (`--hs-kaart`, `--hs-knop`, `--hs-kop` ...) →
publiceren. Elke host krijgt het binnen een minuut (nginx-cache); Ctrl+F5 in de app.

Een app-specifiek detail: thema `hs-<app>` (bv. `hs-proxmox`). Tip: de preview in de editor op de
snapshot van die app toont de hele stapel van de host.

## 4. Terugdraaien

- **Eén thema**: editor → *Versies* → oudere versie → *Terugzetten* (maakt een nieuwe versie).
- **Huisstijl overal weg**: *Hosts* → **Huisstijl op alle hosts** → **Huisstijl weer weghalen…**
  → droge run → **Toepassen**. Haalt `huisstijl` en elke `hs-*` uit alle koppelingen; de rest
  (modules, `alg-<app>`, scripts) blijft. Kluizen krijgen hun script niet terug (bewust).
- **Alles van vandaag terug**: de installer maakt bij elke update een back-up
  (`cssthema-backup lijst`, `cssthema-backup terugzetten <naam>`).

## 5. Problemen

| Wat je ziet | Oorzaak | Oplossing |
|---|---|---|
| App ongewijzigd | browsercache of de regel staat niet in die proxy host | Ctrl+F5; *Hosts* → **Uit NPM** toont *geen regel*: zet hem met `scripts/npm/regel.py` |
| Wit vlak of onleesbare tekst in één app | selector van de app veranderd (update) | *Hosts* meldt "Thema gebroken door app-update"; pas `hs-<app>` of `alg-<app>` aan |
| Alles traag in een grote app | iemand zette `algemeen` op die host | haal `algemeen` weg, gebruik `alg-kern` + modules (de knop doet dat nooit) |
| Kluis toont het netwerk | script op de kluis-host | huisstijl-knop opnieuw: kluizen krijgen geen script |
| "Inloggen bij NPM mislukt" | verkeerde code of wachtwoord | nieuwe code afwachten (30 s) en opnieuw |

## Licht of donker volgens het toestel

In het venster **Huisstijl op alle hosts** kies je bij *Licht of donker*:

- **Volgens de systeeminstelling**: elke host krijgt `alg-var-auto` als laatste thema. Staat je
  telefoon of pc op licht, dan worden het algemene thema en de huisstijl licht; anders blijven ze
  donker. Het wisselt meteen mee als je de instelling verandert, zonder herladen.
- **Altijd licht**: `alg-var-licht` als laatste thema.
- **Altijd donker**: haalt de lichte variant weer weg.
- **Laten zoals het is** (standaard): verandert niets aan de lichte variant.

Zoals altijd zie je eerst een droge run.

Voor één host gaat het sneller: op de pagina **Hosts** staat per host een knop in de kolom
*Licht/donker*. Elke klik wisselt 🌙 donker → 🌓 toestel → ☀ licht en slaat meteen op (de knop zet
`alg-var-auto` of `alg-var-licht` onderaan de thema's van die host, of haalt hem weg). Dat werkt
ook zonder huisstijl, en ook voor `*`.

Een app met vaste donkere kleuren in haar eigen thema volgt niet en blijft donker; alles wat
met de `--alg-*`- en `--hs-*`-tokens tekent, volgt wel.

## Themapakket: Authentik-login, e-mails en NPM

Waar de NPM-regel niet komt (het inlogscherm van Authentik, de e-mails van Authentik en het
beheer van NPM zelf), gebruik je het themapakket. Hosts › **Huisstijl op alle hosts** ›
**Pakket voor Authentik-login, e-mails en NPM** downloadt `cssthema-themapakket.zip` met:

| Bestand | Waar |
|---|---|
| `authentik/custom.css` | Authentik › System › Brands › (brand) › Custom CSS |
| `authentik/email/*.html` | Map die in de Authentik-container op `/templates` staat; dan bij de e-mailstage › Template |
| `nginx-proxy-manager/stylus.css` | Stylus in je browser, voor het NPM-adres |

De e-mailtemplates (wachtwoord vergeten, account bevestigen, uitnodiging) komen uit
`scripts/themes/emails.py`: alle stijl inline, geen afbeeldingen of scripts, zodat ze in elk
e-mailprogramma hetzelfde ogen. Stappen voor Authentik staan in `LEESMIJ.txt` in de zip.

Bekijken vóór je ze installeert: **E-mails bekijken** in hetzelfde venster toont elke mail met
voorbeeldgegevens.

