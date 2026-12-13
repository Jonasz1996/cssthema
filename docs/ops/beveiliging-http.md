# Poort 80 afschermen en security.txt (pentest 13/12)

## Wie mag poort 80 bereiken (`HTTP_ALLOW_FROM`)

cssthema luistert op poort 80 met gewone http: het dashboard staat bewust alleen op het LAN,
de publieke CSS gaat via Nginx Proxy Manager (TLS daar). Met `HTTP_ALLOW_FROM` beperk je
poort 80 tot NPM en je eigen netwerk:

```
HTTP_ALLOW_FROM=192.168.10.0/24,192.168.0.5
```

- Komma-gescheiden IP's of netten. Leeg (standaard) = iedereen, zoals vroeger.
- nginx kijkt naar het adres van de **verbinding** (`$realip_remote_addr`), niet naar
  X-Forwarded-For: publieke bezoekers via NPM komen dus binnen zolang het IP van NPM erin staat.
- Deze machine zelf (127.0.0.1, ::1) mag altijd (health checks, keepalived).
- Andere verbindingen sluit nginx zonder antwoord (444).
- Zet ook de machines erbij die de api aanspreken: de agents van ClusterForge (snapshots) en
  Zabbix. Een LAN-net dekt ze meestal.

Waar zet je het:

- **ClusterForge**: cluster cssthema › Wijzigen › parameter *Poort 80 alleen vanaf*.
- **Debian zonder ClusterForge**: in `/etc/cssthema/cssthema.env`, dan
  `bash /opt/cssthema/deploy/debian/install.sh`.
- **Docker**: in `.env` naast `docker-compose.yml`, dan `docker compose up -d`.

TLS op het dashboard zelf is een alternatief (een eigen certificaat op poort 443), maar dan heb
je een certificaat per node nodig; de allow-list is eenvoudiger en sluit hetzelfde gat.

## /.well-known/security.txt

Op elke host, ook het publieke CSS-domein (RFC 9116). `Contact` komt uit `SECURITY_CONTACT`
(komma-gescheiden `mailto:` of `https:`); leeg is het meldformulier van GitHub
(Security › Report a vulnerability), zoals in [SECURITY.md](../../SECURITY.md).
`SECURITY_POLICY_URL` zet een `Policy`-regel. `Expires` ligt altijd een jaar vooruit.

## HSTS (Strict-Transport-Security)

nginx van cssthema stuurt `Strict-Transport-Security: max-age=31536000` alleen als de browser via
HTTPS kwam: de reverse proxy zet `X-Forwarded-Proto: https` (NPM doet dat) of nginx doet zelf
TLS. Over gewoon http, zoals het dashboard op het LAN via het VIP, blijft de header weg: browsers
negeren hem daar toch. Geen `includeSubDomains` en geen `preload`: die gelden voor meer dan
cssthema. Zet je in NPM ook *HSTS Enabled* aan, dan krijgt de browser twee keer dezelfde header;
dat kan geen kwaad, maar één van de twee volstaat.
