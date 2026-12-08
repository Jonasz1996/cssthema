# Meldingen via ntfy (plugin `ntfy`)

cssthema stuurt alleen meldingen bij een **probleem**, naar de centrale ntfy-server van het
homelab (cluster Mailrelay in ClusterForge), topic `cssthema`.

| Wat | Prioriteit | Opgelost-melding |
|---|---|---|
| Nachtelijke back-up mislukt (`cssthema-ctl.sh backup`) | high | ja, bij de volgende geslaagde back-up |
| Worker-job mislukt (`check_hosts`, `prune_audit`) | high | ja, als de job weer lukt |
| Onverwachte fout in de api (500) | high | nee, gaat na 24 uur stil dicht |
| Thema breekt na een app-update (hostcontrole) | high | ja, als het thema weer past |

- **Geen ruis:** een probleem komt één keer, met een herinnering na 24 uur als het nog open
  staat. Komt het binnen het uur na "opgelost" terug, dan geen nieuwe melding. Meer dan drie
  nieuwe problemen tegelijk gaan in één bundelmelding.
- **Click-link** naar het dashboard (Hosts of Beheer). Het adres onthoudt cssthema bij de eerste
  *Testmelding sturen* (het adres waarop je het dashboard opent), of vul het in.
- **Geen geheimen of persoonsgegevens** in een melding: alleen hostnamen, jobnamen en
  fouttypes. Het token komt nooit in de log, de browser of git.
- **Standalone:** zonder token gaat er niets weg. ntfy plat of traag (timeout 5 s) laat nooit
  een request, job of back-up falen.

## Instellen

Via ClusterForge (aanbevolen): de env van cssthema krijgt

```
NTFY_URL=http://192.168.109.10
NTFY_TOKEN=<geheim, maakt ClusterForge>
NTFY_TOPIC=cssthema
```

Die winnen van het dashboard. Zonder ClusterForge-token: **Beheer › Meldingen (ntfy)**, token
plakken (wordt versleuteld bewaard, net als het Authentik-secret), Bewaren, *Testmelding
sturen*. Daar staan ook de minimale prioriteit en de problemen die nog open staan.

Vanaf de server: `cssthema-melding test` (met de env van cssthema), en `cssthema-melding
backup-mislukt <reden>` / `cssthema-melding backup-ok`, wat de back-up van ClusterForge
aanroept.

Uitzetten: Beheer › Plugins › Meldingen (ntfy), of `PLUGINS_UIT=ntfy` in de env. Dan doet
cssthema niets met ntfy: geen request, geen schrijfacties.

Firewall: elk privé-VLAN mag al naar 192.168.109.10 TCP 80. De ClusterForge-template van
cssthema declareert `uitgaand TCP 80 naar 192.168.109.10 (ntfy)`.
