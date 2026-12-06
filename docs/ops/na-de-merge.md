# Na de grote merge: de server bijwerken

Deze pagina is voor het moment dat de open PR's (integratie-PR #67 en de backlog erop) in `main`
staan. Ze zegt wat er op de server verandert, in welke volgorde je het doet, wat je daarna
controleert en hoe je terug kan. Reken op een kwartier.

## Wat er verandert

| Wat | Gevolg voor jou |
| --- | --- |
| **Login verplicht, ook op het LAN** (#60) | Na de update vraagt het dashboard een aanmelding. Draaide je zonder login, dan maakt de installer een account `admin@cssthema` met een tijdelijk wachtwoord (onderaan zijn uitvoer). Authentik komt erbij via Beheer › Authentik; lokaal aanmelden blijft altijd werken. |
| Een nieuwe databasemigratie (0006, scope `snapshots:push` voor ClusterForge) | Doet de installer zelf, na een back-up. |
| Thema-controle elke 6 uur, met app-versie | Loopt vanzelf. Een webhook bij een gebroken thema is optioneel (`HOST_CHECK_WEBHOOK_URL`). |
| Audit-log 2 jaar bewaard, elke nacht opgeruimd | Loopt vanzelf. |
| Zabbix: per host de status en app-versie | De installer zet de nieuwe agent-bestanden; in Zabbix maak je één discovery-regel aan (zie [monitoring](monitoring.md), *Per host*). |
| Afmelden meldt ook af bij Authentik | Standaard aan. Uit: `OIDC_LOGOUT_AT_PROVIDER=false`. |

## Stappen

**1. Op de server (de cssthema-LXC), als root.** De installer maakt eerst zelf een back-up.

```bash
git -C /opt/cssthema checkout main
git -C /opt/cssthema pull
bash /opt/cssthema/deploy/debian/install.sh
```

Schrijf het tijdelijke wachtwoord over als de installer er een toont.

**2. Aanmelden.** Open het dashboard in je browser (`http://` + het IP van de LXC). Met het
tijdelijke wachtwoord kies je een eigen wachtwoord en stel je MFA in. Met Authentik:
*Aanmelden met Authentik*.

**3. Controleren.**

- **🔐 Beheer**: de versie bovenaan is de nieuwe.
- **🌐 Hosts › Controleren**: na een minuut staat bij elke host een status; **⚠ Alleen problemen**
  toont wat aandacht vraagt.
- Een app openen met **Ctrl+F5**: ze heeft haar thema nog.
- Op de server: `cssthema-backup lijst` toont bovenaan een back-up van vandaag die eindigt op
  `-voor-update`.

**4. Optioneel: Authentik.** Twee blueprints maken het klikwerk overbodig:

- de OIDC-login (groepen, provider en applicatie): [authentik-login § Snel: met de blueprint](authentik-login.md#snel-met-de-blueprint);
- de huisstijl op het loginscherm: [authentik-login § Het loginscherm in de huisstijl](authentik-login.md#het-loginscherm-in-de-huisstijl).

**5. Optioneel: GitHub.** Zet in *Settings › General* de standaardbranch op `main`, zodat
Dependabot en nieuwe PR's daarvan vertrekken.

## Iets misgelopen? Terug

De installer bewaarde vóór de update alles in een back-up. Zet die terug zoals in het
[runbook § 3](runbook.md#3-een-update-ging-mis):

```bash
cssthema-backup terugzetten "$(cssthema-backup lijst | grep -- '-voor-update ' | tail -n 1 | awk '{print $2}')"
```

Zegt het daarna *Data teruggezet, niet gestart*, voer dan het `git -C /opt/cssthema checkout
--detach …`-commando uit dat het toont. Kan je niet meer aanmelden: [runbook § 4](runbook.md#4-niemand-kan-nog-inloggen).
