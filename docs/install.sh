#!/usr/bin/env bash
# cssthema: install or update with Docker in one line (Linux, amd64 or arm64).
#
#   curl -fsSL https://docs.jbogaert.be/cssthema/install.sh | bash
#
# What it does:
#   1. checks the CPU architecture, RAM and free disk space against the minimum requirements;
#   2. offers to install Docker (get.docker.com) when it is missing, and checks Compose v2;
#   3. downloads compose.yaml from github.com/jbogaert-labs/cssthema (main) into /opt/cssthema;
#   4. writes /opt/cssthema/.env with random secrets (chmod 600), only the first time;
#   5. runs `docker compose pull` and `docker compose up -d`, creates a first admin account on
#      a new install, and prints the address and the documentation link.
# Running the same command again updates cssthema. An existing .env is never overwritten.
#
# Optional environment variables (put them in front of `bash`):
#   NONINTERACTIVE=1   no questions: install Docker without asking when it is missing
#   CSSTHEMA_DIR       install folder (default /opt/cssthema)
#   HTTP_PORT          port on this host (default 8080; first install only)
#   PUBLIC_BASE_URL    https address your apps load the CSS from (first install only)
#   TRUSTED_PROXIES    networks that may use the dashboard (first install only)
#   DEFAULT_LANGUAGE   en or nl (default en; first install only)
#   ADMIN_EMAIL        first admin account (default admin@cssthema)
#   CSSTHEMA_VERSION   image version, e.g. v1.2.3 (default latest; first install only)
#   SKIP_CHECKS=1      continue even when the host is below the minimum requirements
#   CSSTHEMA_LOCAL_COMPOSE=<file>, CSSTHEMA_PULL=0   for tests and offline installs
#
# Nothing is sent anywhere except the downloads from GitHub, GHCR and Docker.
set -euo pipefail

# Requirements for "Linux with Docker", "Without optional parts" (estimated from the measured
# Debian install plus the Docker engine and the PostgreSQL, Redis and nginx containers); the same
# values are in the README and on the Install page. Below the minimum the script stops, between
# minimum and recommended it warns.
MIN_RAM_MB=512
REC_RAM_MB=1024      # 1 GB
MIN_DISK_GB=3
REC_DISK_GB=5
MIN_COMPOSE="2.20.0"

REPO="jbogaert-labs/cssthema"
COMPOSE_URL="https://raw.githubusercontent.com/$REPO/main/compose.yaml"
DOCS_URL="https://docs.jbogaert.be/cssthema/"
DIR="${CSSTHEMA_DIR:-/opt/cssthema}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@cssthema}"
HTTP_PORT="${HTTP_PORT:-8080}"

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mwarning:\033[0m %s\n' "$*" >&2; }
fail() {
    printf '\033[1;31mcssthema install:\033[0m %s\n' "$*" >&2
    exit 1
}

# Root or sudo: /opt and Docker need it.
SUDO=()
if [ "$(id -u)" -ne 0 ]; then
    command -v sudo >/dev/null 2>&1 || fail "run this as root, or install sudo."
    SUDO=(sudo)
fi
as_root() { ${SUDO[@]+"${SUDO[@]}"} "$@"; }

ask_yes() {
    # ask_yes "question": yes with NONINTERACTIVE=1, otherwise asks on the terminal.
    if [ "${NONINTERACTIVE:-0}" = 1 ]; then
        return 0
    fi
    if ! { exec 3</dev/tty; } 2>/dev/null; then
        fail "no terminal to ask: run again with NONINTERACTIVE=1 in front of bash to answer yes."
    fi
    local answer=""
    printf '%s [y/N] ' "$1" >/dev/tty
    read -r answer <&3 || true
    exec 3<&-
    case "$answer" in
        y | Y | yes | YES | j | J | ja | JA) return 0 ;;
        *) return 1 ;;
    esac
}

# version_ge 2.24.1 2.20.0 -> true
version_ge() {
    [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n 1)" = "$2" ]
}

free_gb() {
    # Free space in GB on the filesystem that holds $1 (or its nearest existing parent).
    local path="$1"
    while [ ! -e "$path" ] && [ "$path" != / ]; do
        path="$(dirname "$path")"
    done
    df -Pk "$path" | awk 'NR == 2 { printf "%d", $4 / 1048576 }'
}

below_minimum() {
    if [ "${SKIP_CHECKS:-0}" = 1 ]; then
        warn "$* (continuing because SKIP_CHECKS=1)"
    else
        fail "$* Set SKIP_CHECKS=1 to continue anyway."
    fi
}

# --- 1. Host checks --------------------------------------------------------------------------
[ "$(uname -s)" = Linux ] || fail "this script is for Linux; on Windows use install.ps1 ($DOCS_URL)."
command -v curl >/dev/null 2>&1 || fail "curl is not installed."

case "$(uname -m)" in
    x86_64 | amd64) arch=amd64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) fail "CPU architecture $(uname -m) is not supported; cssthema needs amd64 or arm64." ;;
esac
cpus="$(nproc 2>/dev/null || echo 1)"
say "CPU: $arch, $cpus core(s)"

ram_mb="$(awk '/^MemTotal:/ { printf "%d", $2 / 1024 }' /proc/meminfo)"
say "RAM: ${ram_mb} MB"
# A machine with 512 MB reports a little less as MemTotal (kernel, firmware): allow 10%.
if [ "$ram_mb" -lt $((MIN_RAM_MB * 9 / 10)) ]; then
    below_minimum "cssthema with Docker needs at least ${MIN_RAM_MB} MB RAM, this host has ${ram_mb} MB."
elif [ "$ram_mb" -lt $((REC_RAM_MB * 9 / 10)) ]; then
    warn "$((REC_RAM_MB / 1024)) GB RAM is recommended; with all plugins and real data 2 GB."
fi

# --- 2. Docker and Compose v2 ----------------------------------------------------------------
if ! command -v docker >/dev/null 2>&1; then
    say "Docker is not installed."
    if ask_yes "Install Docker now with the official script from get.docker.com?"; then
        tmp_docker="$(mktemp)"
        curl -fsSL https://get.docker.com -o "$tmp_docker" || fail "could not download get.docker.com."
        as_root sh "$tmp_docker"
        rm -f "$tmp_docker"
        as_root systemctl enable --now docker >/dev/null 2>&1 || true
    else
        fail "Docker is needed. Install it (https://docs.docker.com/engine/install/) and run this command again."
    fi
fi
as_root docker info >/dev/null 2>&1 ||
    fail "Docker is installed but not running. Start it (systemctl start docker) and run this command again."

compose_version="$(as_root docker compose version --short 2>/dev/null || true)"
compose_version="${compose_version#v}"
[ -n "$compose_version" ] ||
    fail "Docker Compose v2 is missing (the 'docker compose' plugin). Install docker-compose-plugin, or Docker from get.docker.com."
version_ge "$compose_version" "$MIN_COMPOSE" ||
    fail "Docker Compose $compose_version is too old; cssthema needs $MIN_COMPOSE or newer."
say "Docker Compose $compose_version"

# Disk: the images and the database live in Docker's data folder.
docker_root="$(as_root docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /var/lib/docker)"
disk_gb="$(free_gb "$docker_root")"
say "Free disk space for Docker ($docker_root): ${disk_gb} GB"
if [ "$disk_gb" -lt "$MIN_DISK_GB" ]; then
    below_minimum "cssthema needs at least $MIN_DISK_GB GB free disk space, $docker_root has ${disk_gb} GB."
elif [ "$disk_gb" -lt "$REC_DISK_GB" ]; then
    warn "$REC_DISK_GB GB free disk space is recommended; with all plugins and real data 10 GB (snapshots, screenshots, backups)."
fi

# --- 3. compose.yaml -------------------------------------------------------------------------
say "Installing in $DIR"
as_root mkdir -p "$DIR/css-files"
tmp_compose="$(mktemp)"
trap 'rm -f "$tmp_compose"' EXIT
if [ -n "${CSSTHEMA_LOCAL_COMPOSE:-}" ]; then
    cp "$CSSTHEMA_LOCAL_COMPOSE" "$tmp_compose"
else
    curl -fsSL "$COMPOSE_URL" -o "$tmp_compose" || fail "could not download $COMPOSE_URL"
fi
as_root install -m 0644 "$tmp_compose" "$DIR/compose.yaml"

# --- 4. .env with random secrets (never overwritten) -----------------------------------------
random_hex() {
    if command -v openssl >/dev/null 2>&1; then
        openssl rand -hex 32
    else
        od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
    fi
}

new_install=no
if as_root test -e "$DIR/.env"; then
    say "Keeping the existing $DIR/.env"
else
    say "Writing $DIR/.env with random secrets"
    new_install=yes
    umask 077
    {
        echo "# Written by install.sh on $(date -u +%Y-%m-%d). Settings: $DOCS_URL"
        echo "# This file is never overwritten by install.sh. After a change: docker compose up -d"
        echo "PUBLIC_BASE_URL=${PUBLIC_BASE_URL:-http://localhost:$HTTP_PORT}"
        echo "DASHBOARD_HOST=localhost"
        echo "TRUSTED_PROXIES=${TRUSTED_PROXIES:-172.16.0.0/12,10.0.0.0/8,192.168.0.0/16}"
        echo "HTTP_PORT=$HTTP_PORT"
        echo "POSTGRES_PASSWORD=$(random_hex)"
        echo "SECRET_KEY=$(random_hex)"
        echo "ENCRYPTION_KEY=$(random_hex)"
        echo "AUTH_MODE=lokaal"
        echo "DEFAULT_LANGUAGE=${DEFAULT_LANGUAGE:-en}"
        echo "CSSTHEMA_VERSION=${CSSTHEMA_VERSION:-latest}"
        echo "COMPOSE_DIR=$DIR"
    } | as_root tee "$DIR/.env" >/dev/null
    as_root chmod 600 "$DIR/.env"
    umask 022
fi

# The api (uid 10001) archives imported hand-made CSS files in css-files/.
as_root chown 10001 "$DIR/css-files"

# --- 5. Start --------------------------------------------------------------------------------
cd "$DIR"
if [ "${CSSTHEMA_PULL:-1}" != 0 ]; then
    say "Pulling images"
    as_root docker compose pull
fi
say "Starting (database migrations run automatically)"
as_root docker compose up -d --wait --wait-timeout 300 ||
    fail "cssthema did not become healthy; see: cd $DIR && sudo docker compose logs"

if [ "$new_install" = yes ]; then
    say "Creating the first admin account $ADMIN_EMAIL"
    as_root docker compose exec -T api cssthema-account nieuw "$ADMIN_EMAIL" --rol admin ||
        warn "could not create the account. Try: cd $DIR && sudo docker compose exec api cssthema-account nieuw $ADMIN_EMAIL --rol admin"
fi

port="$(as_root sed -n 's/^HTTP_PORT=//p' "$DIR/.env" | head -n 1)"
ip="$(hostname -I 2>/dev/null | awk '{ print $1 }')"
cat <<EOF

cssthema is running.
  Dashboard:     http://${ip:-localhost}:${port:-$HTTP_PORT}/
                 (log in with the account above, then choose your own password and MFA)
  Documentation: $DOCS_URL
  Update:        run the same command again
  Settings:      $DIR/.env (then: cd $DIR && sudo docker compose up -d)
EOF
