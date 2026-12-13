# Install

cssthema runs on a small Linux host on your LAN: 1 CPU and 1 GB RAM is enough. Pick one way.

## Docker (one line)

On a host with Docker and the compose plugin:

```bash
curl -fsSL https://raw.githubusercontent.com/Jonasz1996/cssthema/main/deploy/docker/install.sh | bash
```

The script:

- puts `docker-compose.yml` and a `.env` with random secrets in `/opt/cssthema`
  (`~/cssthema` when you are not root);
- starts the latest release from GHCR (`ghcr.io/jonasz1996/cssthema-*`);
- prints a first admin account `admin@cssthema` with a temporary password.

Want to read the script first? Download it, read it, then run `bash install.sh`. Settings for
the first run go in front of `bash`, for example `HTTP_PORT=8081 DEFAULT_LANGUAGE=nl bash install.sh`.
All options are listed at the top of the script.

## Debian 13 without Docker

As root in an empty container (LXC) or VM:

```bash
apt update && apt install -y git
git clone https://github.com/Jonasz1996/cssthema.git /opt/cssthema
bash /opt/cssthema/deploy/debian/install.sh
```

Before the last line you can set the network of your PC and the public CSS domain, for example
`TRUSTED_PROXIES=192.168.1.0/24 PUBLIC_BASE_URL=https://css.example.com bash /opt/cssthema/deploy/debian/install.sh`.
The script installs nginx, PostgreSQL, Redis and the app, a nightly backup and the self-update,
and prints the dashboard address and a first admin account.

## ClusterForge

ClusterForge users pick the cssthema template (three nodes, high availability). ClusterForge
then manages updates and backups; the self-update in cssthema is switched off.

## After the install

1. Open `http://<IP of the host>/` (Docker: port 8080) and log in with the account the script
   printed. Choose your own password and scan the MFA QR code.
2. In your reverse proxy, create a host for your public CSS domain that forwards to cssthema.
3. Open **Hosts** in the dashboard and copy the line for your proxy hosts.
