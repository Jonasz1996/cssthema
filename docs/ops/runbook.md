# Runbook: wat te doen als er iets misgaat

Korte stappenplannen voor de zeven situaties die het vaakst voorkomen. Alles als root op de LXC
(192.168.114.154), tenzij er iets anders staat. Draait cssthema via ClusterForge (HA), dan is
het dashboard `http://192.168.114.160/` en staan de instellingen in
`/opt/cf-cssthema/files/.cf/cssthema.env`. Meer symptomen en oorzaken: § 7 van
[installatie-debian.md](installatie-debian.md).

Eerst altijd:

```bash
systemctl status cssthema-api cssthema-worker nginx postgresql redis-server --no-pager | grep -E "●|Active"
curl -s http://127.0.0.1/readyz
```

`/readyz` zegt welke afhankelijkheid faalt (`database`, `database_encoding`, `redis`).

## 1. Een thema maakt een app onbruikbaar

Snelste weg terug, van licht naar zwaar:

1. **Dashboard → Hosts**: zet bij die host de schakelaar *Aan* uit. Binnen een minuut (cache) krijgt de app
   een lege bundel; ververs de app met Ctrl+F5.
2. **Thema → Versies → Terugzetten naar v…** (de vorige versie), als het aan één thema ligt.
3. **Het dashboard is zelf niet bereikbaar?** Zet de host in de lijst die nooit een thema krijgt.
   Dat commando neemt de bestaande lijst over en voegt de host eraan toe:

   ```bash
   # De hostnaam van de kapotte app, zoals in de adresbalk
   KAPOT=proxmox.jbogaert.be
   EXCLUDED_HOSTS="$(sed -n 's/^EXCLUDED_HOSTS=//p' /etc/cssthema/cssthema.env),$KAPOT" bash /opt/cssthema/deploy/debian/install.sh
   ```

4. **De regel zelf eruit**: haal in NPM bij die proxy host de cssthema-regel (de `sub_filter`-regel
   met `$host`) uit de Advanced-tab. Had je de regel met `regel.py` gezet, dan zet `--terugzetten` met
   het back-upbestand de oude Advanced-tekst terug, op je pc (uitleg in
   [scripts/npm/README.md](../../scripts/npm/README.md), "Terugzetten").

## 2. Apps krijgen geen thema meer (allemaal tegelijk)

```bash
curl -sI https://cssthema.jbogaert.be/algemeen.js | head -n 1
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1/host/proxmox.jbogaert.be.css
```

- Eerste regel geen `200`: NPM of DNS stuurt het CSS-domein niet naar de LXC (NPM-host
  *Offline*? IP veranderd?).
- Tweede regel geen `200`: de api of nginx op de LXC. Kijk in
  `journalctl -u cssthema-api -n 100 --no-pager` en `nginx -t`.
- Beide `200`: de regel staat niet (meer) in de proxy hosts, bv. na een NPM-update. Controleer
  met Dashboard → Hosts → *Alles controleren*.

## 3. Een update ging mis

`install.sh` maakt vóór elke update een back-up (`-voor-update`). Terug naar de vorige code en
data:

```bash
cssthema-backup lijst
```

Neem de map van de nieuwste regel die eindigt op `-voor-update` en zet die terug. Het commando
hieronder kiest die map zelf:

```bash
cssthema-backup terugzetten "$(cssthema-backup lijst | grep -- '-voor-update ' | tail -n 1 | awk '{print $2}')"
```

Zegt het daarna *Data teruggezet, niet gestart*, voer dan het `git -C /opt/cssthema checkout
--detach …`-commando uit dat het toont. Later weer naar de nieuwste versie:
`git -C /opt/cssthema switch main && git -C /opt/cssthema pull && bash /opt/cssthema/deploy/debian/install.sh`.

## 4. Niemand kan nog inloggen

Met lokale accounts (die werken met `AUTH_MODE=lokaal` én met `oidc`, waar Authentik er alleen bij komt):

```bash
cssthema-account lijst
```

en dan voor je eigen account (vervang het adres door dat uit de lijst):

```bash
# Je e-mailadres zoals het in cssthema-account lijst staat
MIJN_ADRES=jonas@jbogaert.be
cssthema-account reset "$MIJN_ADRES"
```

Je krijgt een tijdelijk wachtwoord; MFA stel je opnieuw in. Ligt Authentik plat, gebruik dan
op de loginpagina het lokale formulier onder de Authentik-knop. Lukt ook dat niet, zet aanmelden tijdelijk uit (alleen het
LAN in `TRUSTED_PROXIES` kan dan nog bij het dashboard) en daarna terug aan:

```bash
AUTH_MODE=geen bash /opt/cssthema/deploy/debian/install.sh
```

```bash
AUTH_MODE=lokaal bash /opt/cssthema/deploy/debian/install.sh
```

(Authentik komt vanzelf weer mee: de OIDC-waarden staan nog in de configuratie.)

## 5. Een API-key is uitgelekt

1. 🔐 Beheer → API-keys → **Intrekken** bij die key. Vanaf dat moment geeft hij 401.
2. Beheer → Logboek: zoek rijen met *via API-key* om te zien wat er met de key gebeurde. Het
   zoekveld filtert op actie (`api_key.`, `theme.`, `account.`) of met de knoppen *Aanmeldingen*, *Thema's* en *API-keys*; de link (`/settings?audit=api_key.`) kan je delen.
3. Maak een nieuwe key en zet die waar de oude stond (Uptime Kuma, `/etc/zabbix/cssthema-api.header`).

Voorkomen: keys met *90 d ongebruikt* in de lijst heeft niets meer nodig; trek ze in.

Denk je dat iemand anders met **je account** is aangemeld (een vergeten sessie, een onbekend IP
bij 🔐 Beheer → Mijn account → *Laatste aanmeldingen*)? Klik daar **Overal afmelden**: elke
sessie van je account wordt ongeldig. Wijzig daarna je wachtwoord (lokaal account) of in
Authentik.

## 6. De LXC is weg: opnieuw opbouwen uit een back-up

Nodig: een back-upmap van `cssthema-backup` (in `BACKUP_DIR`, of uit een vzdump van Proxmox).

1. Nieuwe Debian 13-LXC, en installeer cssthema zoals in [installatie-debian.md](installatie-debian.md) § 2.
2. Zet de back-upmap op de nieuwe LXC, bv. in `/var/backups/cssthema/`.
3. Zet de configuratie terug (geheimen, `TRUSTED_PROXIES`, `PUBLIC_BASE_URL`) en daarna de data.
   Het commando kiest de nieuwste back-up:

   ```bash
   BK=$(ls -d /var/backups/cssthema/2* | tail -n 1)
   cp "$BK/cssthema.env" /etc/cssthema/cssthema.env && bash /opt/cssthema/deploy/debian/install.sh
   cssthema-backup terugzetten "$BK"
   ```

4. Heeft de nieuwe LXC een ander IP, zet het dan in NPM bij het CSS-domein (poort 80).
5. Controle: `cssthema-backup controleren` en Dashboard → Hosts → *Alles controleren*.

Geen back-upmap meer, maar wel een download van **Thema's › Alles exporteren**
(`cssthema-alle-themas-<datum>.zip`)? Installeer cssthema opnieuw en kies die zip bij
**Import › Uploaden**: elk thema komt terug met al zijn versies (hosts, scripts en accounts
zitten er niet in; die staan alleen in de back-up van `cssthema-backup`).

## 7. De schijf loopt vol (of de back-up loopt niet meer)

Meldt het dashboard *Geen back-up in de laatste 36 uur*:

```bash
systemctl status cssthema-backup.timer cssthema-backup.service --no-pager
journalctl -u cssthema-backup -n 50 --no-pager
cssthema-backup lijst
```

Vaak is het een volle schijf (zie hieronder) of een `BACKUP_DIR` die niet meer gekoppeld is.

Het dashboard waarschuwt (rode melding *Schijf bijna vol*) zodra `storage` of `css-files` minder
dan 10 % vrij heeft; 🔐 Beheer → Systeem toont de vrije ruimte en de grootte van de database.

```bash
df -h / /var/backups/cssthema
du -sh /var/backups/cssthema /var/lib/cssthema/storage /var/cache/nginx/css /var/log/journal
```

- Back-ups: zet `BACKUP_KEEP=7` in `/etc/cssthema/cssthema.env` (de volgende back-up ruimt op),
  of beter een `BACKUP_DIR` buiten de container ([installatie-debian.md](installatie-debian.md) § 6).
- Logs: `journalctl --vacuum-size=200M`.
- De CSS-cache van nginx mag altijd weg: `rm -rf /var/cache/nginx/css/* && systemctl reload nginx`.
