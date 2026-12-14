# Installeren

cssthema draait in Docker op een kleine Linux-host of op een Windows-pc. Kies één manier.

## Vereisten

Gemeten op verse testinstallaties (Debian 13-container, in rust na installatie en inrichting):
cssthema zelf gebruikt ongeveer 90 MB RAM en 1,0–1,4 GB schijf. Het minimum is dat plus marge;
aanbevolen is comfortabel met echte data en gebruikers.

### Zonder optionele onderdelen

Thema's, editor, publiceren en de pagina Hosts; plugins uit, geen demodata.

|  | Minimum | Aanbevolen |
|---|---|---|
| CPU | 1 kern, 64-bit (amd64 of arm64) | 1 kern |
| RAM, Debian zonder Docker (gemeten) | 256 MB | 512 MB |
| RAM, Linux met Docker (geschat) | 512 MB | 1 GB |
| RAM, Windows met Docker Desktop | 4 GB | 8 GB |
| Schijf (vrij), Debian zonder Docker (gemeten) | 2 GB | 5 GB |
| Schijf (vrij), Linux met Docker (geschat) | 3 GB | 5 GB |
| Schijf (vrij), Windows met Docker Desktop | 10 GB | 20 GB |
| Software | Linux met Docker Engine en Docker Compose 2.20, Debian 12/13 zonder Docker, of Windows 10/11 (64-bit) met Docker Desktop | Actuele Docker-release op Debian 12/13 of Ubuntu 24.04 LTS |

### Met alles

Alle plugins aan (NPM-koppeling, importer, paletten, AI-voorstellen, themaset,
ntfy-meldingen, Over & updates), demodata, en echt gebruik: tientallen apps met snapshots,
screenshots, versies en back-ups.

|  | Minimum | Aanbevolen |
|---|---|---|
| CPU | 1 kern | 2 kernen |
| RAM, Debian zonder Docker | 512 MB | 1 GB |
| RAM, Linux met Docker (geschat) | 1 GB | 2 GB |
| RAM, Windows met Docker Desktop | 4 GB | 8 GB |
| Schijf (vrij), Debian zonder Docker | 5 GB | 10 GB |
| Schijf (vrij), Linux met Docker (geschat) | 5 GB | 10 GB |
| Schijf (vrij), Windows met Docker Desktop | 10 GB | 20 GB |

Kanttekeningen:

- **Docker is geschat, niet gemeten.** Onder Docker draaien PostgreSQL, Redis en nginx als eigen
  containers naast api en worker, plus de Docker-engine zelf: reken op ongeveer 200–300 MB meer
  RAM en 1 GB meer schijf (images) dan zonder Docker.
- **Windows**: Docker Desktop draait een Linux-VM (WSL 2) en heeft een eigen minimum van 4 GB RAM,
  los van wat cssthema nodig heeft.
- **Eerste installatie en updates op Debian zonder Docker** bouwen het dashboard op de host:
  dat vraagt een paar minuten ongeveer 2 GB vrij RAM (RAM plus swap). De Docker-installaties
  halen kant-en-klare images en bouwen niets.
- **ClusterForge (3 nodes)**: per node hetzelfde als Debian zonder Docker, plus PostgreSQL met
  Patroni (ongeveer 150–250 MB; 210 MB gemeten per node).
- **Vastlegtooling** (`vastleggen.py` met Playwright en Chromium) draait op je eigen pc, niet op
  de server: ongeveer 1 GB schijf en 0,5 GB RAM tijdens het vastleggen.
- **Lokale AI** voor de AI-voorstellen zit er niet in: het model bepaalt het RAM/VRAM (bijvoorbeeld
  qwen3:0.6b ongeveer 0,5 GB, 8B-modellen ongeveer 5–6 GB).

De installatiescripts controleren de waarden van *Zonder optionele onderdelen* voordat ze iets
veranderen. Onder het minimum stoppen ze (zet `SKIP_CHECKS=1` om toch door te gaan); tussen
minimum en aanbevolen waarschuwen ze en gaan ze verder. Het Debian-script zonder Docker
waarschuwt alleen.

## Linux met Docker (één regel)

```bash
curl -fsSL https://docs.jbogaert.be/cssthema/install.sh | bash
```

Het script:

- controleert de CPU (amd64 of arm64), het RAM en de vrije schijfruimte;
- biedt aan Docker te installeren met het officiële script van get.docker.com als het ontbreekt
  (`NONINTERACTIVE=1` vóór `bash` zegt ja zonder te vragen), en controleert Compose v2;
- haalt `compose.yaml` naar `/opt/cssthema` en schrijft een `.env` met willekeurige geheimen
  (`chmod 600`);
- draait `docker compose pull` en `docker compose up -d`;
- toont het adres van het dashboard, een eerste admin-account `admin@cssthema` met een tijdelijk
  wachtwoord en de link naar deze documentatie.

**Bijwerken**: draai hetzelfde commando opnieuw. Je `.env` en je gegevens worden nooit
overschreven.

Wil je het script eerst lezen? Download het, lees het, en draai dan `bash install.sh`.
Instellingen voor de eerste keer zet je vóór `bash`, bijvoorbeeld
`HTTP_PORT=8081 DEFAULT_LANGUAGE=nl bash install.sh`. Alle opties staan bovenaan
[install.sh](install.sh).

## Windows (één regel)

In PowerShell:

```powershell
irm https://docs.jbogaert.be/cssthema/install.ps1 | iex
```

Het script controleert RAM en vrije schijfruimte, biedt aan Docker Desktop te installeren met
`winget install -e --id Docker.DockerDesktop` als het ontbreekt (start daarna Docker Desktop en
draai het commando opnieuw), en zegt duidelijk wanneer Docker Desktop niet draait. Het installeert
in `%USERPROFILE%\cssthema`, schrijft een `.env` met geheimen uit de random-generator van
Windows, start cssthema en opent het dashboard in je browser. Opnieuw draaien = bijwerken. De
opties staan bovenaan [install.ps1](install.ps1).

## Debian 13 zonder Docker

Alles rechtstreeks op de host (nginx, PostgreSQL, Redis, geen containers), als root in een lege
container (LXC) of VM. Dit is een ander script dan de Docker-regel hierboven: het installeert git,
haalt cssthema binnen in `/opt/cssthema` (branch `main`) en zet alles op. Dezelfde regel opnieuw
draaien = bijwerken.

```bash
curl -fsSL https://raw.githubusercontent.com/jbogaert-labs/cssthema/main/deploy/debian/install.sh | TRUSTED_PROXIES=192.0.2.0/24 PUBLIC_BASE_URL=https://css.example.com bash
```

Vervang `192.0.2.0/24` door het netwerk van je pc en `https://css.example.com` door je publieke
CSS-domein. Het dashboard staat op `http://<IP van de container>/` (alleen op het LAN);
`DASHBOARD_HOST` is alleen nodig als je het ook via een naam in je reverse proxy opent.
Het script installeert nginx, PostgreSQL, Redis en de app, een nachtelijke back-up en de
zelfupdate, en toont het adres van het dashboard en een eerste admin-account. Dezelfde vereisten
gelden.

## ClusterForge

Met ClusterForge kies je de cssthema-template (drie nodes, hoge beschikbaarheid). ClusterForge
beheert dan updates en back-ups; de zelfupdate in cssthema staat uit.

## Na de installatie

1. Open `http://<IP van de host>:8080/` (Windows: `http://localhost:8080/`; Debian zonder
   Docker: poort 80) en meld je aan met het account dat het script toonde. Kies een eigen
   wachtwoord en scan de MFA-QR-code.
2. Maak in je reverse proxy een host voor je publieke CSS-domein die naar cssthema doorstuurt.
3. Open **Hosts** in het dashboard en kopieer de regel voor je proxy hosts.
