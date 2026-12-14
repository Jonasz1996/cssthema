# Installeren

cssthema draait in Docker op een kleine Linux-host of op een Windows-pc. Kies één manier.

## Vereisten

|  | Minimum | Aanbevolen |
|---|---|---|
| CPU | 1 kern, 64-bit (amd64 of arm64) | 2 kernen |
| RAM | 2 GB (Windows met Docker Desktop: 4 GB) | 4 GB (Windows: 8 GB) |
| Schijf (vrij) | 10 GB | 20 GB |
| Software | Linux met Docker Engine en Docker Compose 2.20, of Windows 10/11 (64-bit) met Docker Desktop | Actuele Docker-release op Debian 12/13 of Ubuntu 24.04 LTS |

De installatiescripts controleren deze waarden voordat ze iets veranderen. Onder het minimum
stoppen ze; zet `SKIP_CHECKS=1` om toch door te gaan.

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
curl -fsSL https://raw.githubusercontent.com/Jonasz1996/cssthema/main/deploy/debian/install.sh | TRUSTED_PROXIES=192.0.2.0/24 PUBLIC_BASE_URL=https://css.example.com bash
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
