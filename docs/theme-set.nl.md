# Gedeelde themaset

!!! warning "Experimental"
    De gedeelde themaset is een plugin met het label *Experimental*. Namen van tokens en thema's
    en het proxyblok kunnen nog veranderen vóór 1.0. Feedback is welkom.

De gedeelde themaset is één set kleurtokens (`--ct-*`) en zes ingebouwde thema's die je **eigen**
webapps kunnen gebruiken. Je voegt hem in met één reverse-proxyblok per host. De gebruiker kiest
één keer een thema en elke app op hetzelfde domein volgt, want de keuze staat in een cookie op het
hoofddomein.

![De pagina Themaset](assets/screenshots/theme-set.png)

Het is de makkelijkste manier om cssthema te proberen zonder zelf CSS te schrijven: open de
demopagina, wissel van thema en zet daarna het blok in een van je apps.

## Wat zit er in de set

cssthema serveert alles onder `/ct/`:

| Bestand | Wat het is |
|---|---|
| `ct-tokens.css` | Het tokenschema met de waarden van het donkere thema: kleuren (`--ct-bg`, `--ct-surface`, `--ct-fg`, `--ct-muted`, `--ct-accent`, `--ct-success`, `--ct-warning`, `--ct-danger`, `--ct-info`), afgeleide tinten, achtergrond, glas, lettertypes, afronding, schaduw en beweging. |
| `ct-themas.css` | De zes ingebouwde thema's (`auto`, `donker`, `licht`, `hoog-contrast`, `wolk` nachtwolk, `terminal`) plus elk palet van cssthema als extra thema. |
| `ct-thema.js` | Kiest en onthoudt het thema en zet `<html data-ct-thema="…">`. |
| `ct-base.css` | Optionele `.ct-*`-klassen (panelen, knoppen, badges, tabellen, meldingen) voor nieuwe schermen. |
| `adapters/<app>.css` | Koppelt de eigen CSS-variabelen van een app aan de `--ct-*`-tokens. |
| `eigen/<naam>.css` / `.js` | Een gepubliceerd cssthema-thema of een script, als extra per host. |
| `themas/index.json` | De lijst met thema's. |
| `demo.html` | Een voorbeeldapp die alleen de tokens gebruikt, met een themakiezer. |

Elk thema krijgt een WCAG AA-contrastcheck (4,5:1) op de pagina **Themaset**; voor `auto` voor de
donkere en de lichte variant.

## Proberen

1. Zet de plugin aan: **Beheer › Plugins › Gedeelde themaset**.
2. Open **Themaset › Probeer de demopagina** (of `/ct/demo.html` op het adres van het dashboard)
   en wissel rechtsboven van thema.

![De demopagina in het thema nachtwolk](assets/screenshots/theme-set-demo.png)

## Invoegen met Nginx Proxy Manager

1. Zet op **Themaset › Instellingen** het **cookie-domein** (bv. `.example.com`, zodat alle apps
   eronder de keuze delen) en, als NPM het publieke CSS-adres niet bereikt, het **bronadres**
   waar NPM `/ct/` ophaalt.
2. **Host toevoegen**: de naam van de proxy host, het standaardthema, eventueel *vast* (de
   gebruiker kan niet wisselen, handig voor een kioskscherm), een adapter en extra CSS/JS.
3. Klik **NPM-blok** en plak het in NPM › Proxy Host › **Advanced** (op serverniveau, nooit
   binnen een `location /`).

Het blok maakt een `location /_ct/` die naar cssthema doorstuurt, zodat de bestanden van **dezelfde
origin** komen als de app en de Content-Security-Policy van de app niet hoeft te veranderen. Het
voegt de tags in met één `sub_filter` vóór `</head>`. Het vervangt het algemene `# cssthema`-blok
van de pagina **Hosts** op die host, want nginx aanvaardt maar één `sub_filter` op `</head>` per
server; zet **Ook de alg-\*-thema's van deze host laden** aan om de thema's van de pagina Hosts
in dezelfde regel te houden.

Het blok ziet er zo uit (kopieer het echte van de pagina, dat is ingevuld voor jouw host):

```nginx
location ^~ /_ct/ {
    limit_except GET HEAD { deny all; }
    proxy_set_header Cookie "";
    proxy_set_header Authorization "";
    proxy_hide_header Set-Cookie;
    proxy_pass https://css.example.com/ct/;
}
sub_filter '</head>' '<link rel="stylesheet" href="/_ct/ct-tokens.css"><link rel="stylesheet" href="/_ct/ct-themas.css"><script src="/_ct/ct-thema.js" data-bron="npm" data-domein=".example.com" data-standaard="wolk"></script></head>';
sub_filter_once on;
```

Met gewone nginx komen dezelfde regels in het `server`-blok van de app.

## Welk thema wint

1. Een **vast** thema (`data-vast="1"`) wint altijd.
2. Dan de **keuze van de gebruiker**: cookie `ct_thema` op het cookie-domein, anders
   `localStorage`.
3. Dan de **standaard van de proxy** (`data-standaard` op het script dat NPM invoegt).
4. Dan de **standaard van de app** zelf.
5. Anders `auto`, dat de licht/donker-instelling van het toestel volgt.

Vanuit JavaScript: `CTThema.zet("licht")`, `CTThema.huidig()` en `CTThema.lijst`.

## In je eigen app gebruiken

Een app die op de tokens gebouwd is, blijft werken zonder cssthema of proxy: kopieer
`ct-tokens.css`, `ct-themas.css` en `ct-thema.js` in de app en laad ze in `<head>`:

```html
<link rel="stylesheet" href="ct-tokens.css">
<link rel="stylesheet" href="ct-themas.css">
<script src="ct-thema.js" data-domein=".example.com" data-standaard="donker"></script>
```

Gebruik `var(--ct-bg)`, `var(--ct-fg)`, `var(--ct-accent)` enzovoort in je CSS. Voegt de proxy de
set ook in, dan winnen de instellingen van de proxy en gelden de bestanden van cssthema.

Voor een bestaande app met eigen variabelen schrijf je een **adapter**: een gepubliceerd thema
`ct-adapter-<app>` in cssthema dat de variabelen van de app aan de tokens koppelt. Het komt op
`/ct/adapters/<app>.css` en is per host te kiezen.
