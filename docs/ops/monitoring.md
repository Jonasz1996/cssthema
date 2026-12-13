# Monitoring: Zabbix en Uptime Kuma

## Zabbix (agent op de LXC)

`install.sh` zet twee bestanden in `zabbix_agent2.d` (of `zabbix_agentd.d`) als die map bestaat,
en herstart de agent:

| Bestand | Items |
| --- | --- |
| `cssthema-beheer.conf` | `cssthema.gezond`, `cssthema.versie`, `cssthema.backup.leeftijd`, `cssthema.backup.controle`, `cssthema.systeem.database`, `cssthema.systeem.vrij[storage]`, `cssthema.systeem.vrij[css-files]` |
| `cssthema.conf` (thema-controle per host) | `cssthema.thema.gebroken`, `cssthema.thema.hosts`, `cssthema.thema.bijgewerkt` |

Items en triggers die je in Zabbix op de host van de LXC aanmaakt (type *Zabbix agent*):

| Item-sleutel | Type | Interval | Trigger | Ernst |
| --- | --- | --- | --- | --- |
| `cssthema.gezond` | numeriek | 1m | `max(/cssthema-host/cssthema.gezond,5m)=0` | Hoog |
| `cssthema.versie` | tekst | 1h | `change(/cssthema-host/cssthema.versie)=1` | Informatie |
| `cssthema.backup.leeftijd` | numeriek (s) | 10m | `last(/cssthema-host/cssthema.backup.leeftijd)>129600 or last(/cssthema-host/cssthema.backup.leeftijd)=-1` | Gemiddeld |
| `cssthema.backup.controle` | numeriek (s) | 10m | `last(/cssthema-host/cssthema.backup.controle)>129600 or last(/cssthema-host/cssthema.backup.controle)=-1` | Gemiddeld |
| `cssthema.thema.gebroken` | numeriek | 15m | `last(/cssthema-host/cssthema.thema.gebroken)>0` | Waarschuwing |
| `cssthema.systeem.vrij[storage]` | numeriek (%) | 15m | `last(/cssthema-host/cssthema.systeem.vrij[storage])<10 and last(/cssthema-host/cssthema.systeem.vrij[storage])>=0` | Gemiddeld |
| `cssthema.systeem.database` | numeriek (B) | 1h | geen (grafiek: groeit de database?) | — |

`cssthema-host` is de naam van de host in Zabbix; staat hij er anders, gebruik dan die naam.
129600 s = 36 uur: de back-up draait elke nacht, dus één gemiste nacht geeft een melding.

Testen op de LXC (met de agent geïnstalleerd):

```bash
zabbix_agent2 -t cssthema.gezond
zabbix_agent2 -t cssthema.backup.leeftijd
```

(Met de oude agent: `zabbix_agentd -t ...`.)

### Per host: status en app-versie (low-level discovery)

Wil je per app een eigen melding ("Jellyfin: thema gebroken na 10.11.0"), maak dan op de host
van de LXC een **discovery-regel** aan:

| Wat | Waarde |
| --- | --- |
| Discovery-regel | sleutel `cssthema.thema.discovery`, type *Zabbix agent*, interval 1h |
| Item-prototype | `cssthema.thema.status[{#HOST}]`, tekst, interval 15m (same, updated, broken, new of -) |
| Item-prototype | `cssthema.thema.versie[{#HOST}]`, tekst, interval 15m (de herkende app-versie, of -) |
| Trigger-prototype | `last(/cssthema-host/cssthema.thema.status[{#HOST}])="broken"`, ernst Waarschuwing, naam `Thema van {#HOST} gebroken door een app-update` |

Testen op de LXC:

```bash
zabbix_agent2 -t cssthema.thema.discovery
```

## Uptime Kuma

- **Monitor "cssthema"**: type HTTP(s) - Keyword, URL `http://192.0.2.160/readyz`,
  keyword `"status":"ok"`.
- **Monitor "CSS-domein"**: type HTTP(s), URL `https://cssthema.example.com/algemeen.js`
  (via NPM, zoals je apps hem laden).
- **Monitor "Thema's"**: type HTTP(s) - Keyword, URL `http://192.0.2.160/api/v1/hosts/drift`,
  keyword `"broken":[]`. Met aanmelden aan (`AUTH_MODE=lokaal` of `oidc`) vraagt de api een login:
  maak dan in het dashboard op **🔐 Beheer** een API-key met alleen `services:read` en zet bij de
  monitor onder *Headers*:

  ```json
  {"Authorization": "Bearer de-key-uit-Beheer"}
  ```

## Met aanmelden aan: de Zabbix-items van de thema-controle

De items `cssthema.thema.*` lezen `/api/v1/hosts/drift`. Met `AUTH_MODE=lokaal` of `oidc` geeft
die zonder login 401. Maak dan een API-key met alleen `services:read` (🔐 Beheer) en zet hem op
de LXC in een bestand dat alleen de Zabbix-agent leest:

```bash
# De key uit Beheer → API-keys (begint met ct_); vervang de tekst na Bearer
CSSTHEMA_KEY=ct_0123abcd_plak-hier-de-rest
printf 'Authorization: Bearer %s\n' "$CSSTHEMA_KEY" > /etc/zabbix/cssthema-api.header
chown root:zabbix /etc/zabbix/cssthema-api.header && chmod 0640 /etc/zabbix/cssthema-api.header
```

Voor de items `cssthema.systeem.*` (uit 🔐 Beheer › Systeem) heeft de key ook scope
`audit:read` nodig: vink bij het maken van de key `services:read` én `audit:read` aan.

Zodra dat bestand bestaat, sturen de items het mee (`curl -H @/etc/zabbix/cssthema-api.header`, sinds PR #40).
Alleen zonder aanmelden (`AUTH_MODE=geen`, afgeraden; de standaard is `lokaal`) is het niet nodig.
