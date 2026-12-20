# Reverse proxy

cssthema verandert niets aan je apps. Je reverse proxy zet één regel in elke HTML-pagina die
hij doorgeeft: een `<link>` naar de CSS die cssthema voor die host serveert. De voorbeelden
gebruiken Nginx Proxy Manager (NPM); elke proxy op basis van nginx met `sub_filter` werkt
hetzelfde.

## Twee adressen

| Adres | Wat het serveert | Wie het opent |
|---|---|---|
| Dashboard, bv. `http://192.0.2.20/` | De editor en de beheerpagina's | Jij, op het LAN |
| Publiek CSS-domein, bv. `https://css.example.com` | Alleen gepubliceerde CSS en JS | Elke browser die een van je apps opent |

Zet het publieke domein in `PUBLIC_BASE_URL`. Dat domein serveert nooit het dashboard (daar
antwoordt het bewust 404). Maak er in NPM een proxy host voor die naar cssthema wijst.

## De regel voor elke host

Open **Hosts › Regel voor NPM** in het dashboard en kopieer het blok. Het is voor elke proxy
host hetzelfde, want het gebruikt `$host`:

- het vraagt de app om een niet-gecomprimeerde pagina, alleen voor HTML-pagina's, zodat
  `sub_filter` `</head>` vindt;
- het zet `<link rel="stylesheet" href="https://css.example.com/host/$host.css">` vóór
  `</head>`.

Plak het in de tab **Advanced** van een proxy host en bewaar. Welke thema's een host krijgt,
kies je op de pagina **Hosts**, niet in NPM: pas daar de stapel aan en de browser neemt het
over bij de volgende keer laden. Hosts zonder eigen rij volgen de rij `*`.

## Veel hosts tegelijk

`scripts/npm/regel.py` zet de regel via de NPM-api in de Advanced-tab van al je proxy hosts:
eerst als proefrun met een diff per host, daarna echt met `--toepassen`. De rest van Advanced
blijft staan, het maakt eerst een back-up en zet een host terug als nginx de nieuwe config
afkeurt. Lees [scripts/npm/README.nl.md](https://github.com/jbogaert-labs/cssthema/blob/main/scripts/npm/README.nl.md)
voor je het gebruikt.

## Controleren

**Hosts › Alles controleren** opent elke host zoals een browser en meldt per host of de regel
in de pagina staat en of de Content-Security-Policy van de app het CSS-domein toelaat.

## Goed om te weten

- **Content-Security-Policy**: een app met een strikte `style-src` blokkeert het CSS-domein.
  Sta het toe in die app (of in de header die je proxy zet), of laat de host weg.
- **Gevoelige apps** (wachtwoordkluizen, identity providers): geef ze alleen CSS, geen scripts.
- **Shadow DOM**: apps die in Shadow DOM tekenen, kun je alleen via hun eigen CSS-variabelen
  stylen. Zie [Thema's](themes.md).
