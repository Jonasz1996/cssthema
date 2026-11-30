# cssthema installeren met ClusterForge

Twee manieren, allebei op Debian 13 in een Proxmox-LXC die ClusterForge maakt of al kent.

| | Eén node: recept `cssthema.cfr` | Drie of vijf nodes: template "cssthema (HA)" |
| --- | --- | --- |
| Waar | Dit bestand, in ClusterForge onder **Recepten** | Ingebouwd in ClusterForge (fase 19) |
| Wat | Draait `deploy/debian/install.sh` van een release | Eigen build, Patroni, keepalived, syncs |
| Database | Lokale PostgreSQL 17 | PostgreSQL-cluster met VIP |
| Bijwerken | Versie in het formulier wijzigen, opnieuw uitrollen | Cluster → Wijzigen → Versie |
| Voor wie | Een nieuwe of losse installatie | Overname van een bestaande, zonder verlies |

## Eén node (recept)

1. ClusterForge → **Recepten** → **Nieuw**. Plak de inhoud van
   [`cssthema.cfr`](cssthema.cfr) en sla op (de editor toont rechts de stappen).
2. **Cluster uitrollen** → **Zelf samenstellen**: één rol met één node (een bestaande CT of
   een nieuwe uit het golden image, Debian 13, 2 vCPU, 2 GB, 16 GB schijf), recept
   `cssthema`, geen VIP, geen database (het recept brengt zijn eigen PostgreSQL mee).
3. Vul het formulier in. De standaardwaarden passen bij jouw opstelling:

   | Veld | Standaard | Betekenis |
   | --- | --- | --- |
   | versie | `1.0.0` | Release (tag `v1.0.0`) |
   | publieke_url | `https://cssthema.jbogaert.be` | Het CSS-domein in NPM |
   | vertrouwd | `192.168.0.0/16` | Je LAN en NPM mogen de api gebruiken |
   | nooit_thema | `authentik.jbogaert.be,nginx.jbogaert.be,nginx105.jbogaert.be` | Hosts die nooit een thema krijgen |
   | aanmelden | `lokaal` | `lokaal`, `oidc` of `geen` (open, afgeraden); de eerste installatie maakt `admin@cssthema` en toont het tijdelijke wachtwoord (docs/ops/accounts.md, docs/ops/authentik-login.md) |

4. Uitrollen. ClusterForge meldt de node gezond als `cssthema-api`, `cssthema-worker`, nginx
   en `http://localhost/readyz` in orde zijn.
5. Zet in NPM de proxy host van het CSS-domein naar het IP van de node, poort 80.

Bijwerken: zet `versie` op de nieuwe release en rol opnieuw uit. Het recept doet
`git checkout v<versie>` en `install.sh`, dat eerst een back-up maakt. Draait die versie al met
dezelfde instellingen, dan slaat ClusterForge de stap over.

Het dashboard staat altijd op `http://<IP van de node>/`, alleen op het LAN. Wil je het ook
via een naam in NPM openen, zet die dan als `DASHBOARD_HOST=` in `/etc/cssthema/cssthema.env`
op de node en draai `bash /opt/cssthema/deploy/debian/install.sh`.

### Aannames

- ClusterForge voert `RUN`, `FILE` en `HEALTH` uit zoals docs/design/fase9-recepten.md van
  ClusterForge beschrijft; de CI van cssthema controleert het recept met de parser van
  ClusterForge (job *ClusterForge*).
- De node mag naar github.com (git clone en `git fetch --tags`) en naar de Debian-mirrors.
- Geheimen (`SECRET_KEY`, het databasewachtwoord) maakt `install.sh` zelf aan op de node; ze
  staan nooit in ClusterForge.

## Drie of vijf nodes (template "cssthema (HA)")

Dit staat volledig in ClusterForge (docs/design/fase19-cssthema.md daar). Voor cssthema 1.0.0:
zet **Versie van cssthema** op `v1.0.0`. Neem je je bestaande LXC (192.168.114.154) over, dan
eerst daar bijwerken naar dezelfde versie, en daarna `cssthema-ctl.sh overnemen`.

De template leest bestanden uit deze repo (nginx-config, snippets, entrypoint-scripts, de
uv-versie in install.sh). `scripts/ci/clusterforge-contract.sh` controleert in de CI dat die er
nog zijn; faalt hij, pas dan eerst de template in ClusterForge aan.
