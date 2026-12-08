# Meldingen via ntfy (plugin `ntfy`)

cssthema stuurt alleen meldingen bij een **eigen, functioneel probleem**, naar de centrale
ntfy-server van het homelab (cluster Mailrelay in ClusterForge), topic `cssthema`.

**Rolverdeling (centraal meldingsplan, Jonas 8/12):** ClusterForge meldt ALLE infra: dienst
up/down, schijf, back-ups, certificaten, updates, database-replica's. cssthema meldt dat niet
(ook niet de nachtelijke back-up; `cf-cssthema-backup` die faalt, meldt ClusterForge als
gefaalde dienst).

Vaste prioriteitentabel (voor alle apps):

| Prio | ntfy | Betekenis | Bij cssthema |
|---|---|---|---|
| 5 | urgent | dienst plat / dataverlies | nooit: dat meldt ClusterForge |
| 4 | high | degraded: een functie werkt niet | thema breekt, publicatie bereikt de apps niet, Authentik-koppeling faalt |
| 3 | default | waarschuwing | worker-job mislukt, onverwachte api-fout |
| 2 | low | info | testmelding |
| 1 | min | gelukt / ruis | "Opgelost" |

| Wat | Prio | Probleem-ID | Opgelost |
|---|---|---|---|
| Thema breekt na een app-update (hostcontrole) | 4 | `cssthema-thema-<host>` | als het thema weer past |
| Publicatie bereikt de apps niet (Redis- of nginx-cache niet ververst) | 4 | `cssthema-publicatie-<thema>` | bij de volgende geslaagde publicatie of rollback |
| Authentik-koppeling faalt (onbereikbaar, of client/secret geweigerd) | 4 | `cssthema-authentik-koppeling` | bij de volgende geslaagde Authentik-login |
| Worker-job mislukt (`check_hosts`, `prune_audit`) | 3 | `cssthema-worker-<job>` | als de job weer lukt |
| Onverwachte fout in de api (500) | 3 | `cssthema-api-<fouttype>` | geen; gaat na 24 uur stil dicht |

Een Authentik-login van één gebruiker zonder account of groep, of een verlopen/geweigerde code,
is geen probleem van cssthema en geeft geen melding.

- **Problemen, geen berichtenstroom:** elk probleem heeft een vaste probleem-ID. Die staat
  onderaan de tekst en gaat mee als `X-Sequence-ID`: ntfy 2.16 of nieuwer vervangt op de
  telefoon de melding door de herinnering en door "Opgelost" met dezelfde ID (oudere ntfy
  toont ze gewoon na elkaar).
- **Herhalingen bundelen:** een probleem komt één keer; staat het na 24 uur nog open, dan één
  herinnering "Nog steeds: …" met hoe vaak het intussen voorkwam en sinds wanneer. Komt het
  binnen het uur na "opgelost" terug, dan geen nieuwe melding. Meer dan drie nieuwe problemen
  tegelijk gaan in één bundelmelding.
- **Minimale prioriteit** (Beheer › Meldingen): lager gaat niet weg. "Opgelost" (1) komt
  altijd, maar alleen voor een probleem dat ook echt gemeld werd.
- **Click-link** naar het dashboard (Hosts of Beheer). Het adres onthoudt cssthema bij de eerste
  *Testmelding sturen* (het adres waarop je het dashboard opent), of vul het in.
- **Geen geheimen of persoonsgegevens** in een melding: alleen hostnamen, jobnamen en
  fouttypes. Het token komt nooit in de log, de browser of git.
- **Standalone:** zonder token gaat er niets weg. ntfy plat of traag (timeout 5 s) laat nooit
  een request of job falen.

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

Vanaf de server: `cssthema-melding test` (met de env van cssthema). De oude commando's
`backup-mislukt` en `backup-ok` doen niets meer (back-ups meldt ClusterForge) en geven exit 0,
zodat een oudere ClusterForge-template die ze nog aanroept niet faalt.

Uitzetten: Beheer › Plugins › Meldingen (ntfy), of `PLUGINS_UIT=ntfy` in de env. Dan doet
cssthema niets met ntfy: geen request, geen schrijfacties.

Firewall: elk privé-VLAN mag al naar 192.168.109.10 TCP 80. De ClusterForge-template van
cssthema declareert `uitgaand TCP 80 naar 192.168.109.10 (ntfy)`.
