# Preview, import en editor: wat te doen als iets niet werkt

Dit is de handleiding voor het werken met de preview: een pagina van een app binnenhalen, het thema live bewerken en kijken wat het doet. Voor de installatie zelf, zie [installatie-debian.md](installatie-debian.md) § 7.

## Hoe het in elkaar zit (kort)

- De preview toont een **snapshot**: een vastgelegde kopie van een pagina (HTML, CSS, afbeeldingen, fonts), zonder scripts. In de preview wordt niets van het netwerk geladen, dus inloggen of een app die down is maakt voor de preview niet uit.
- Een snapshot komt op drie manieren binnen:
  1. **Pagina via URL importeren** (op *Services* of in de editor): de cssthema-server haalt de pagina zelf op. Snel, maar zonder browser: apps die alles met JavaScript opbouwen tonen alleen hun lege begin.
  2. **Pagina uploaden** (een `.html` of `.mhtml` die je in je browser opslaat met *Pagina opslaan als*). Werkt voor elke app waar je in je browser in kunt.
  3. **`vastleggen.py`** op je pc (Playwright): voor JavaScript-apps en Shadow DOM (Home Assistant, Authentik).
- Bij elke snapshot wordt een **analyse** gemaakt: classes, id's, CSS-variabelen, herkende app en valkuilen. De editor gebruikt die voor aanvullen en voor de waarschuwing *selector matcht niets*.

## Snel controleren

```
systemctl status cssthema-api cssthema-worker --no-pager
journalctl -u cssthema-api --since "10 min ago" --no-pager | tail -n 50
```

Een import of AI-voorstel dat mislukt staat in dat log met de URL of de reden.

## URL-import

| Melding | Wat het betekent en wat je doet |
|---|---|
| *… is niet te vinden (DNS)* | De cssthema-server kent die naam niet. Gebruik het LAN-adres van de app (bv. `https://192.168.114.20:8006/`) en zet de echte naam in het veld **Hostnaam**. Controleren op de server: `getent hosts proxmox.jbogaert.be`. |
| *… wijst naar de cssthema-server zelf of een geblokkeerd adres* | Bewust: loopback (`127.x`), link-local (`169.254.x`, o.a. cloud-metadata) en multicast worden nooit opgehaald. LAN-adressen mogen wel. Ophalen via een publieke naam die op NPM uitkomt geeft vaak de Authentik-login; gebruik het LAN-adres. |
| *Geen verbinding met …* of *antwoordde niet binnen … s* | De server kan de app niet bereiken. Test op de server: `curl -skI https://192.168.114.20:8006/`. Een firewall tussen de VLAN's (OPNsense) is de gebruikelijke oorzaak. |
| *certificate verify failed* in de melding | Zelfondertekend certificaat (Proxmox, OPNsense, …): vink **certificaat niet controleren** aan. |
| *… gaf HTTP 401/403* of de preview toont de Authentik-login | De pagina zit achter een login. Haal hem via het LAN-adres op (langs NPM en Authentik heen), of gebruik *Pagina uploaden* of `vastleggen.py`. |
| *… is geen HTML-pagina* | De URL geeft JSON of een bestand terug. Gebruik de URL van de pagina zelf, niet die van een api. |
| *… is groter dan … MB* of *Ophalen duurde langer dan … s* | De pagina is te zwaar voor een import. Sla hem op in je browser en gebruik *Pagina uploaden*. |
| De snapshot is (bijna) leeg, alleen een spinner of `<div id="app">` | Een JavaScript-app: de server draait geen browser. Gebruik *Pagina uploaden* (opslaan nadat de pagina geladen is) of `vastleggen.py`. |

Is de app bijgewerkt en ziet de pagina er nu anders uit? Kies die snapshot in de preview en klik **↻ Opnieuw ophalen**: de server haalt dezelfde URL opnieuw op, met dezelfde hostnaam, pagina en certificaatkeuze, en de snapshot (en dus de preview, de analyse en de waarschuwingen) is bijgewerkt. De knop staat er alleen bij pagina's uit een URL-import.

Veel apps tegelijk: `cssthema-ontdek --lijst /root/apps.txt` op de server, met per regel `URL [hostnaam] [pagina]` (voeg `--onveilig` toe voor zelfondertekende certificaten).

## Preview en live editor

| Symptoom | Oorzaak en oplossing |
|---|---|
| De preview blijft leeg of wit | Kies rechtsboven een snapshot. Is de lijst leeg, dan is er voor de dienst van dit thema nog niets binnengehaald: importeer een pagina. Werkt het in een ander thema wel, herlaad de pagina met Ctrl+F5 (na een update kan de browser nog oude bestanden hebben). |
| Een wijziging in de editor verschijnt niet | Kijk onderaan in het probleempaneel: bij een syntaxfout stopt de CSS vanaf die plek. Staat de regel er goed, vergelijk dan met **◐ Zonder thema**: als er niets verandert, wint de CSS van de app zelf (specifieker of met `!important`). Maak de selector specifieker of zet `!important`. |
| *Selector matcht niets* bij een selector die wel bestaat | De waarschuwing kijkt alleen naar de gekozen snapshot. Komt dat element pas na een klik (menu, dialoog), dan staat het er niet in: leg die toestand vast met `vastleggen.py`, of negeer de waarschuwing. Het is een waarschuwing, publiceren gaat gewoon. |
| 🎯 (element kiezen) doet niets | Klik eerst 🎯 zodat de knop oplicht en beweeg dan in de preview: het element onder de muis krijgt een kader. Esc stopt. Werkt het helemaal niet, herlaad de pagina (de preview moet de nieuwe `preview-bridge.js` hebben). |
| Element kiezen geeft een lange of rare selector | Het element heeft geen id of vaste class (veel apps genereren classes zoals `css-1x2y3z`). cssthema neemt dan de dichtstbijzijnde ouder met een bruikbare naam. Pas de selector gerust aan; *N elementen in de preview* onder de preview toont hoeveel er geraakt worden. |
| Ctrl+K of Ctrl+P opent de zoekbalk van de browser | Klik eerst ergens in de editor of de preview, zodat de pagina de toetsen krijgt. |
| **🔗 Koppelen aan thema** is grijs en toont *Gekoppeld aan …* | Het thema hoort al bij de dienst van deze snapshot; er is niets te doen. Kies een snapshot van een andere dienst om het thema daaraan te koppelen. |
| **⇆ Gepubliceerd ernaast** toont rechts *Nog niet gepubliceerd* | Het thema is nog nooit gepubliceerd; rechts komt de versie na je eerste publicatie. |

## Voor/na-afbeeldingen op de themakaarten

De kaarten op *Thema's* tonen de schermafbeelding van de laatste snapshot van de gekoppelde dienst, zonder en met thema. Ontbreken ze:

1. Is het thema aan een dienst gekoppeld (*🔗 Koppelen aan thema* in de preview)?
2. Heeft die dienst een snapshot met schermafbeeldingen? Alleen `vastleggen.py` maakt die (en ClusterForge, zodra die koppeling gemerged is); een URL-import of upload heeft er geen.

## AI-voorstellen (✨)

De knop staat er alleen als `ANTHROPIC_API_KEY` is ingesteld én er een snapshot gekozen is. Instellen: [installatie-debian.md § AI-voorstellen](installatie-debian.md#ai-voorstellen-optioneel).

| Melding | Wat je doet |
|---|---|
| *AI-sleutel geweigerd* | De sleutel klopt niet of is ingetrokken. Zet een nieuwe in `/etc/cssthema/cssthema.env` en `systemctl restart cssthema-api`. |
| *AI niet bereikbaar* | De server kan `api.anthropic.com` niet bereiken: `curl -sI https://api.anthropic.com` op de server. Vaak een uitgaande firewallregel. |
| *AI even te druk* | Even wachten en opnieuw. |
| *AI weigerde dit voorstel* of *Voorstel te lang* | Kies een andere stijl of maak de wens korter. |

Een voorstel komt nooit vanzelf in het thema: je ziet het eerst en kiest zelf **Onderaan toevoegen** of **Vervangen**. Ctrl+Z in de editor draait het terug, en er wordt niets gepubliceerd tot jij publiceert.

## Paletten

| Symptoom | Oorzaak en oplossing |
|---|---|
| **Bewerken** en **Verwijderen** ontbreken | Ingebouwde paletten zijn alleen-lezen. Klik **Dupliceren** en bewerk de kopie. |
| *Palet is in gebruik* bij verwijderen | Een of meer thema's gebruiken het nog. Kies in die thema's eerst een ander palet. |
| Bewaren geeft een conflictmelding | Het palet is tussendoor gewijzigd (ander tabblad of andere gebruiker): herlaad de pagina en doe je wijziging opnieuw. |
