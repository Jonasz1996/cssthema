<p align="center">
  <img src="docs/assets/logo.svg" alt="cssthema" width="96">
</p>

<h1 align="center">cssthema</h1>

<p align="center">
  <b>Eén uitstraling voor al je self-hosted webapps: beheer thema's en kleurpaletten op één plek en pas ze toe op elke dienst achter je reverse proxy.</b><br>
  <a href="README.md">English</a> · Nederlands
</p>

<p align="center">
  <a href="https://github.com/jbogaert-labs/cssthema/releases"><img src="https://img.shields.io/github/v/release/jbogaert-labs/cssthema?include_prereleases" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/jbogaert-labs/cssthema" alt="Licentie"></a>
  <!-- Aan na de securitytestronde:
  <a href="https://scorecard.dev/viewer/?uri=github.com/jbogaert-labs/cssthema"><img src="https://api.scorecard.dev/projects/github.com/jbogaert-labs/cssthema/badge" alt="OpenSSF Scorecard"></a>
  <a href="https://github.com/jbogaert-labs/cssthema/actions/workflows/codeql.yml"><img src="https://github.com/jbogaert-labs/cssthema/actions/workflows/codeql.yml/badge.svg" alt="CodeQL"></a>
  <a href="https://www.bestpractices.dev/projects/PROJECT_ID"><img src="https://www.bestpractices.dev/projects/PROJECT_ID/badge" alt="OpenSSF Best Practices"></a>
  -->
</p>

<p align="center">
  <a href="https://docs.jbogaert.be/cssthema/nl/"><b>📖 Documentatie</b></a> ·
  <a href="https://github.com/orgs/jbogaert-labs/discussions">💬 Vragen &amp; ideeën</a> ·
  <a href="https://github.com/sponsors/Jonasz1996">💖 Sponsor</a> ·
  <a href="https://buymeacoffee.com/jbogaertlabs">☕ Buy me a coffee</a>
</p>

<p align="center">
  <img src="docs/assets/screenshots/dashboard.png" alt="cssthema-dashboard" width="900">
</p>

<details>
<summary>Meer screenshots</summary>

| | |
|---|---|
| ![Thema's](docs/assets/screenshots/themes.png) | ![Paletten](docs/assets/screenshots/palettes.png) |
| ![Hosts](docs/assets/screenshots/hosts.png) | ![Diensten](docs/assets/screenshots/services.png) |

</details>

> [!WARNING]
> **Vroege fase.** cssthema geeft mijn eigen homelab elke dag zijn uitstraling, maar thema's voor apps van anderen kunnen breken als die apps updaten. Reken op ingrijpende wijzigingen vóór v1.0.

## Belangrijkste functies

- **Thema's en paletten**: bouw een thema één keer en wissel de kleuren voor al je apps tegelijk.
- **Per host of dienst**: kies welke apps welk thema krijgen, en houd uitzonderingen.
- **Werkt met je reverse proxy**: het thema wordt ingevoegd via Nginx Proxy Manager (bulkscript meegeleverd), zonder iets aan de apps zelf te veranderen.
- **Importeer** bestaande thema's en CSS.
- **Gebruikers en rollen**, lokaal aanmelden met MFA, SSO (OIDC) als optionele extra.
- **Licht**: cssthema zelf gebruikt ongeveer 90 MB RAM.
- Interface in het Engels en Nederlands, ingebouwd **Over &amp; updates**.

## Snel starten

**Linux** (Debian, Ubuntu, Proxmox LXC, … met of zonder Docker):
```bash
curl -fsSL https://docs.jbogaert.be/cssthema/install.sh | bash
```

**Windows** (PowerShell, Docker Desktop):
```powershell
irm https://docs.jbogaert.be/cssthema/install.ps1 | iex
```

Het script controleert je systeem, biedt aan Docker te installeren, maakt een `.env` met willekeurige geheimen en start cssthema.
Hetzelfde commando opnieuw draaien werkt het bij; je `.env` wordt nooit overschreven.
Open daarna het adres dat het toont en meld je aan met het eerste admin-account dat het toont (eenmalig wachtwoord); daarna kies je je eigen wachtwoord en stel je MFA in.

## Vereisten

| | Minimum | Aanbevolen |
|---|---|---|
| CPU | 1 core (amd64 of arm64) | 1 core |
| RAM | 512 MB (256 MB op Debian zonder Docker) | 1 GB (512 MB op Debian zonder Docker) |
| Schijf | 3 GB (2 GB op Debian zonder Docker) | 5 GB |
| Software | Docker met Compose 2.20+ | een reverse proxy, bv. Nginx Proxy Manager |

Zonder optionele onderdelen. Met alle plugins en echt gebruik, en op Windows (Docker Desktop vraagt 4 GB RAM): zie [Installeren](https://docs.jbogaert.be/cssthema/nl/install/).

## Andere manieren om te installeren

- **Docker Compose met de hand**: download [`compose.yaml`](compose.yaml) en [`deploy/docker/env.example`](deploy/docker/env.example) (bewaar het als `.env`), vul de geheimen in, `docker compose up -d`. Zie [Installeren](https://docs.jbogaert.be/cssthema/nl/install/).
- **Hoge beschikbaarheid met ClusterForge**: installeer cssthema als app op een ClusterForge-cluster van 3 nodes. Zie [ClusterForge](https://github.com/jbogaert-labs/clusterforge).

## Documentatie

[Installeren](https://docs.jbogaert.be/cssthema/nl/install/) ·
[Reverse proxy](https://docs.jbogaert.be/cssthema/nl/reverse-proxy/) ·
[Thema's](https://docs.jbogaert.be/cssthema/nl/themes/) ·
[Bijwerken](https://docs.jbogaert.be/cssthema/nl/updating/) ·
[Beveiliging](https://docs.jbogaert.be/cssthema/nl/security/)

## Beveiliging

Een kwetsbaarheid gevonden? Open **geen** publiek issue. Meld het privé zoals beschreven in [SECURITY.md](SECURITY.md).

## Het project steunen

cssthema is gratis. Heb je er iets aan, dan kun je me [💖 sponsoren op GitHub](https://github.com/sponsors/Jonasz1996) of [☕ een koffie trakteren](https://buymeacoffee.com/jbogaertlabs). Zo blijven de updates komen.

## Over dit project

Gebouwd door een sysadmin als homelab-hobby, ontwikkeld met hulp van AI (Claude) en dagelijks getest op een Proxmox-cluster met meerdere nodes.
De code is grotendeels "vibe-coded" met Claude: ik ontwerp, test en draai het, de AI schrijft het meeste van de code. Bekijk het zoals elk jong project voor je het belangrijke gegevens toevertrouwt.

## Licentie

[GNU AGPL-3.0](LICENSE). Je mag het gebruiken, aanpassen en delen; bied je een aangepaste versie aan als dienst, dan moet je je wijzigingen ook delen. Dit geldt voor alles in deze repository, ook de scripts, extensies en clients.
