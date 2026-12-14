# Install

cssthema runs in Docker on a small Linux host or on a Windows PC. Pick one way.

## Requirements

|  | Minimum | Recommended |
|---|---|---|
| CPU | 1 core, 64-bit (amd64 or arm64) | 2 cores |
| RAM | 2 GB (Windows with Docker Desktop: 4 GB) | 4 GB (Windows: 8 GB) |
| Disk (free) | 10 GB | 20 GB |
| Software | Linux with Docker Engine and Docker Compose 2.20, or Windows 10/11 (64-bit) with Docker Desktop | Current Docker release on Debian 12/13 or Ubuntu 24.04 LTS |

The install scripts check these values before they change anything. Below the minimum they
stop; set `SKIP_CHECKS=1` to continue anyway.

## Linux with Docker (one line)

```bash
curl -fsSL https://docs.jbogaert.be/cssthema/install.sh | bash
```

The script:

- checks the CPU (amd64 or arm64), RAM and free disk space;
- offers to install Docker with the official script from get.docker.com when it is missing
  (`NONINTERACTIVE=1` in front of `bash` answers yes without asking), and checks Compose v2;
- downloads `compose.yaml` into `/opt/cssthema` and writes a `.env` with random secrets
  (`chmod 600`);
- runs `docker compose pull` and `docker compose up -d`;
- prints the dashboard address, a first admin account `admin@cssthema` with a temporary password
  and the link to this documentation.

**Update**: run the same command again. Your `.env` and your data are never overwritten.

Want to read the script first? Download it, read it, then run `bash install.sh`. Settings for
the first run go in front of `bash`, for example
`HTTP_PORT=8081 DEFAULT_LANGUAGE=nl bash install.sh`. All options are listed at the top of
[install.sh](install.sh).

## Windows (one line)

In PowerShell:

```powershell
irm https://docs.jbogaert.be/cssthema/install.ps1 | iex
```

The script checks RAM and free disk space, offers to install Docker Desktop with
`winget install -e --id Docker.DockerDesktop` when it is missing (then start Docker Desktop and run
the command again), and tells you clearly when Docker Desktop is not running. It installs in
`%USERPROFILE%\cssthema`, writes a `.env` with secrets from the Windows random number generator,
starts cssthema and opens the dashboard in your browser. Run it again to update. Options are
listed at the top of [install.ps1](install.ps1).

## Debian 13 without Docker

Everything directly on the host (nginx, PostgreSQL, Redis, no containers), as root in an empty
container (LXC) or VM. This is a different script from the Docker one-liner above: it installs
git, downloads cssthema into `/opt/cssthema` (branch `main`) and sets everything up. Run the same
line again to update.

```bash
curl -fsSL https://raw.githubusercontent.com/Jonasz1996/cssthema/main/deploy/debian/install.sh | TRUSTED_PROXIES=192.0.2.0/24 PUBLIC_BASE_URL=https://css.example.com bash
```

Replace `192.0.2.0/24` with the network of your PC and `https://css.example.com` with your public
CSS domain. The dashboard is on `http://<IP of the container>/` (LAN only); `DASHBOARD_HOST` is
only needed when you also open it through a name in your reverse proxy.
The script installs nginx, PostgreSQL, Redis and the app, a nightly backup and the self-update,
and prints the dashboard address and a first admin account. The same requirements apply.

## ClusterForge

ClusterForge users pick the cssthema template (three nodes, high availability). ClusterForge
then manages updates and backups; the self-update in cssthema is switched off.

## After the install

1. Open `http://<IP of the host>:8080/` (Windows: `http://localhost:8080/`; Debian without
   Docker: port 80) and log in with the account the script printed. Choose your own password
   and scan the MFA QR code.
2. In your reverse proxy, create a host for your public CSS domain that forwards to cssthema.
3. Open **Hosts** in the dashboard and copy the line for your proxy hosts.
