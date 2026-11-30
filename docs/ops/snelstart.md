# Snelstart: je eerste thema in 5 minuten

Van een lege Debian 13-container tot één app met de huisstijl. Alles wat hier kort staat, staat
uitgebreid in [installatie-debian](installatie-debian.md), [huisstijl](huisstijl.md) en
[uitrol](uitrol.md) (overstappen van een oude CSS-server).

Wat je nodig hebt: een Debian 13-container (LXC of VM) op je LAN, Nginx Proxy Manager (NPM) met
minstens één proxy host voor een app, en een (sub)domein voor de CSS, bv. `css.jouwdomein.be`.

## 1. Installeren (± 2 minuten)

Op de container, als root. Pas de twee waarden bovenaan aan: het netwerk van je pc en het
publieke CSS-domein.

```bash
# Het netwerk waar je pc in zit (wie het dashboard mag gebruiken):
NETWERK=192.168.0.0/16
# Het publieke adres waar je apps de CSS vandaan halen (https, zonder / op het einde):
CSS_DOMEIN=https://css.jouwdomein.be

apt update && apt install -y git
git clone https://github.com/Jonasz1996/cssthema.git /opt/cssthema
TRUSTED_PROXIES="$NETWERK" PUBLIC_BASE_URL="$CSS_DOMEIN" bash /opt/cssthema/deploy/debian/install.sh
```

Onderaan de uitvoer staan het adres van het dashboard en een eerste account `admin@cssthema`
met een tijdelijk wachtwoord. Het IP van de container zie je met `hostname -I`.

## 2. Aanmelden (± 1 minuut)

Open `http://` + het IP van de container in je browser, meld je aan met `admin@cssthema` en het
tijdelijke wachtwoord, kies een eigen wachtwoord en scan de QR-code met je authenticator-app. Later kan het ook via Authentik:
zie [authentik-login](authentik-login.md).

## 3. Het CSS-domein in NPM (± 1 minuut)

Maak in NPM een proxy host voor je CSS-domein (bv. `css.jouwdomein.be`):

- *Forward*: `http`, het IP van de container, poort `80`;
- *Cache Assets* uit, *Advanced* leeg, een SSL-certificaat zoals je gewoon doet.

Controle vanaf je pc: `https://css.jouwdomein.be/host/*.css` toont CSS (geen dashboard: dat
staat bewust alleen op het LAN).

## 4. De huisstijl op je hosts zetten (± 30 seconden)

Dashboard → **🌐 Hosts** → **Huisstijl op alle hosts**. Kies bij *Licht of donker* wat je wil
(bv. *Volgens de systeeminstelling*), lees de droge run en klik **Toepassen**. Wil je je
NPM-hosts er meteen bij: eerst **Uit NPM** (inloggen in NPM, met je MFA-code).

Per host wisselen tussen donker, het toestel volgen en licht kan daarna met één klik in de
kolom *Licht/donker*.

## 5. De regel in je app zetten (± 30 seconden)

Open in NPM de proxy host van je app → **Advanced** en plak de regel die de pagina **Hosts**
toont (kaart *Regel voor NPM*; daar staat je eigen CSS-domein al in). Bewaar, en herlaad je app:
ze heeft de huisstijl.

Gelukt? Dan zijn de volgende stappen:

- **Alle hosts tegelijk**: [`scripts/npm/regel.py`](../../scripts/npm/README.md) zet de regel in
  al je proxy hosts (met droge run en back-up).
- **Een eigen thema per app**: 🧩 **Services** → pagina van de app importeren → **Bewerken** met
  live preview, zie [preview-en-editor](preview-en-editor.md).
- **Gewaarschuwd worden als een app-update het thema breekt**: *Hosts* › **Controleren**, en
  [monitoring](monitoring.md) voor Zabbix of een webhook.
- **Alles wat cssthema kan**: [functies](../functies.md).

## Lukt het niet?

| Wat je ziet | Wat te doen |
| --- | --- |
| App ziet er nog hetzelfde uit | In NPM staat de host niet *Online*: de config werd afgekeurd. Kijk of de regel volledig geplakt is. Daarna *Hosts* › **Controleren**: die zegt per host wat er mis is. |
| `css.jouwdomein.be` geeft een fout | Klopt het IP en poort 80 bij *Forward*? Op de container: `systemctl status nginx cssthema-api`. |
| Dashboard toont geen thema's of de api geeft `403` *Alleen via de reverse proxy* | Je pc zit niet in `TRUSTED_PROXIES`. Draai de installer opnieuw met het juiste netwerk: `TRUSTED_PROXIES="$NETWERK" bash /opt/cssthema/deploy/debian/install.sh` (na het zetten van `NETWERK` zoals in stap 1); je gegevens blijven. |
| Wachtwoord kwijt | `cssthema-account` op de container, zie [accounts](accounts.md). |

Meer: [runbook](runbook.md) en [runbook-thema-gebroken](runbook-thema-gebroken.md).
