# Installeren

cssthema draait op een kleine Linux-host op je LAN: 1 CPU en 1 GB RAM is genoeg. Kies één manier.

## Docker (één regel)

Op een host met Docker en de compose-plugin:

```bash
curl -fsSL https://raw.githubusercontent.com/Jonasz1996/cssthema/main/deploy/docker/install.sh | bash
```

Het script:

- zet `docker-compose.yml` en een `.env` met willekeurige geheimen in `/opt/cssthema`
  (`~/cssthema` als je geen root bent);
- start de laatste release van GHCR (`ghcr.io/jonasz1996/cssthema-*`);
- toont een eerste admin-account `admin@cssthema` met een tijdelijk wachtwoord.

Wil je het script eerst lezen? Download het, lees het, en draai dan `bash install.sh`.
Instellingen voor de eerste keer zet je vóór `bash`, bijvoorbeeld
`HTTP_PORT=8081 DEFAULT_LANGUAGE=nl bash install.sh`. Alle opties staan bovenaan het script.

## Debian 13 zonder Docker

Als root in een lege container (LXC) of VM:

```bash
apt update && apt install -y git
git clone https://github.com/Jonasz1996/cssthema.git /opt/cssthema
bash /opt/cssthema/deploy/debian/install.sh
```

Vóór de laatste regel kun je het netwerk van je pc en het publieke CSS-domein meegeven, bijvoorbeeld
`TRUSTED_PROXIES=192.168.1.0/24 PUBLIC_BASE_URL=https://css.example.com bash /opt/cssthema/deploy/debian/install.sh`.
Het script installeert nginx, PostgreSQL, Redis en de app, een nachtelijke back-up en de
zelfupdate, en toont het adres van het dashboard en een eerste admin-account.

## ClusterForge

Met ClusterForge kies je de cssthema-template (drie nodes, hoge beschikbaarheid). ClusterForge
beheert dan updates en back-ups; de zelfupdate in cssthema staat uit.

## Na de installatie

1. Open `http://<IP van de host>/` (Docker: poort 8080) en meld je aan met het account dat het
   script toonde. Kies een eigen wachtwoord en scan de MFA-QR-code.
2. Maak in je reverse proxy een host voor je publieke CSS-domein die naar cssthema doorstuurt.
3. Open **Hosts** in het dashboard en kopieer de regel voor je proxy hosts.
