# Gedeelde themaset (plugin `themaset`)

cssthema is de bron van één themaset voor al je eigen apps (aiverslag, ClusterForge, media,
Vault-X, ...). Elke app gebruikt dezelfde `--ct-*`-variabelen; de gebruiker kiest één keer een
thema en alle apps op hetzelfde domein volgen (cookie `ct_thema`).

De alg-*-thema's voor externe apps (Proxmox, Zabbix, ...) blijven apart op de pagina Hosts.

## Wat er op `/ct/` staat

| Pad | Inhoud |
|---|---|
| `/ct/ct-tokens.css` | Het schema: de 9 kleuren van de cssthema-paletten (`bg`, `surface`, `fg`, `muted`, `accent`, `accent-fg`, `success`, `warning`, `danger`) plus `info`, afgeleide tokens (`surface-2`, `border`, `*-soft`, ...), achtergrond en glas (`bg-image`, `panel-alpha`, `blur`, `panel`), lettertypes (`font`, `font-mono`), vorm (`radius`, `radius-sm`, `shadow`) en beweging (`motion`). Waarden = "donker". |
| `/ct/ct-themas.css` | De 6 ingebouwde thema's (`auto`, `donker`, `licht`, `hoog-contrast`, `wolk`, `terminal`) en elk palet van cssthema, gekozen met `<html data-ct-thema="...">`. Een palet met de naam van een ingebouwd thema heet `palet-<slug>` (bv. `palet-terminal`). |
| `/ct/themas/<slug>.css`, `/ct/themas/index.json` | Eén thema los, en de lijst. |
| `/ct/ct-thema.js` | Kiest en onthoudt het thema. `CTThema.zet('wolk')`, `CTThema.huidig()`. |
| `/ct/ct-base.css` | Optionele klassen (`.ct-panel`, `.ct-btn`, `.ct-badge`, ...) voor nieuwe schermen. |
| `/ct/adapters/<app>.css` | Koppelt de eigen variabelen van een app aan de ct-tokens. Meegeleverd: `aiverslag`, `lokale-ai` (en `_sjabloon`). Een eigen adapter = een gepubliceerd thema `ct-adapter-<app>`. |
| `/ct/eigen/<naam>.css` / `.js` | Een gepubliceerd thema of een script van cssthema als extra. |

Staat de plugin uit, dan geeft alles onder `/ct/` een 404 en vallen de apps terug op hun
ingebouwde kopie.

## Voorrang

1. `data-vast="1"` (vast thema, bv. een tv-scherm) wint altijd;
2. de keuze van de gebruiker (cookie `ct_thema` op het cookie-domein, anders localStorage);
3. de standaard uit NPM (`data-standaard` op het script dat NPM invoegt, `data-bron="npm"`);
4. de standaard van de app zelf (`data-standaard` op het eigen script);
5. `auto`.

## Instellen

1. Pagina **Themaset** › Instellingen (Admin): cookie-domein (bv. `.example.org`) en het
   bronadres waar NPM `/ct/` ophaalt (het interne adres van cssthema; leeg = `PUBLIC_BASE_URL`).
2. **Host toevoegen**: hostnaam zoals in NPM, standaardthema (of leeg = standaard van de app),
   eventueel vast, de adapter en extra CSS/JS. Wie op die host ook de alg-*-stapel van de
   pagina Hosts wil, vinkt dat aan.
3. **NPM-blok** kopiëren naar NPM › Proxy Host › Advanced (server-niveau, nooit in een
   `location /`). Het blok vervangt een bestaand `# cssthema`-blok op die host: nginx aanvaardt
   maar één `sub_filter_once` per server.

Het blok maakt een `location ^~ /_ct/` die naar `<bron>/ct/` doorstuurt (zonder cookies of
Authorization) en zet de tags vóór `</head>`. De bestanden komen zo van dezelfde origin als de
app: geen CSP-wijziging nodig.

## Een app bundelt de set zelf

Voor toegang via IP en voor publieke releases zonder NPM: kopieer `ct-tokens.css`,
`ct-themas.css` en `ct-thema.js` (en de adapter) in de app en laad ze in `<head>`:

```html
<link rel="stylesheet" href="ct-tokens.css">
<link rel="stylesheet" href="ct-themas.css">
<link rel="stylesheet" href="adapters/mijnapp.css">
<script src="ct-thema.js" data-standaard="donker"></script>
```

Laadt NPM de set ook, dan geldt de instelling van NPM (het script voegt beide samen).

## cssthema zelf

Het dashboard draait op dezelfde tokens (`frontend/src/styles/ct/`, een kopie van de set; een
test houdt ze gelijk). Zonder keuze toont het zijn eigen look; de kiezer bovenaan zet een
ct-thema. Dat stukje is kern en werkt ook met de plugin uit.
