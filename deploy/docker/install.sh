#!/usr/bin/env bash
# cssthema with Docker in one line (on a host with Docker and the compose plugin):
#
#   curl -fsSL https://raw.githubusercontent.com/Jonasz1996/cssthema/main/deploy/docker/install.sh | bash
#
# What it does: downloads docker-compose.yml into CSSTHEMA_DIR, writes a .env with random
# secrets (only the first time), pins the latest release, starts the stack and creates a first
# admin account with a temporary password. Running it again updates to the latest release and
# keeps your data and .env.
#
# Optional settings (environment variables):
#   CSSTHEMA_DIR       install folder (default /opt/cssthema as root, else ~/cssthema)
#   CSSTHEMA_REPO      owner/name on GitHub (default Jonasz1996/cssthema)
#   CSSTHEMA_VERSION   release tag to install, e.g. v1.2.3 (default: latest release)
#   PUBLIC_BASE_URL    address your apps load CSS from (first install only)
#   TRUSTED_PROXIES    networks allowed to use the dashboard, comma separated (first install
#                      only; default: Docker and the private LAN ranges, login is required)
#   DASHBOARD_HOST     host name(s) of the dashboard (first install only)
#   HTTP_PORT          port on the host (first install only, default 8080)
#   DEFAULT_LANGUAGE   en or nl (first install only, default en)
#   ADMIN_EMAIL        first admin account (default admin@cssthema)
#   CSSTHEMA_LOCAL_COMPOSE, CSSTHEMA_PULL=0   for CI/offline: local compose file, no pull
#
# Nothing is sent anywhere except the downloads from GitHub and GHCR.
set -euo pipefail

REPO="${CSSTHEMA_REPO:-Jonasz1996/cssthema}"
if [ "$(id -u)" -eq 0 ]; then
    DIR="${CSSTHEMA_DIR:-/opt/cssthema}"
else
    DIR="${CSSTHEMA_DIR:-$HOME/cssthema}"
fi
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@cssthema}"
RAW="https://raw.githubusercontent.com/$REPO"

say() { printf '==> %s\n' "$*"; }
fail() {
    printf 'cssthema install: %s\n' "$*" >&2
    exit 1
}

command -v docker >/dev/null 2>&1 || fail "Docker is not installed (https://docs.docker.com/engine/install/)."
docker compose version >/dev/null 2>&1 || fail "the Docker compose plugin is missing (docker compose version)."
command -v curl >/dev/null 2>&1 || fail "curl is not installed."

random_hex() {
    if command -v openssl >/dev/null 2>&1; then
        openssl rand -hex 32
    else
        od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
    fi
}

# Latest release (tag), unless CSSTHEMA_VERSION is set. Without a release: main + latest.
VERSION="${CSSTHEMA_VERSION:-}"
if [ -z "$VERSION" ]; then
    VERSION="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null |
        sed -n 's/^ *"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1 || true)"
fi
case "$VERSION" in
    "" | latest)
        VERSION=latest
        REF=main
        ;;
    *)
        printf '%s' "$VERSION" | grep -Eq '^v?[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$' ||
            fail "CSSTHEMA_VERSION must be a release tag such as v1.2.3 (got: $VERSION)."
        REF="$VERSION"
        ;;
esac

say "Installing cssthema $VERSION in $DIR"
mkdir -p "$DIR/css-files"
cd "$DIR"

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
if [ -n "${CSSTHEMA_LOCAL_COMPOSE:-}" ]; then
    # For CI and offline installs: use this compose file instead of downloading it.
    cp "$CSSTHEMA_LOCAL_COMPOSE" "$tmp"
else
    curl -fsSL "$RAW/$REF/deploy/docker/docker-compose.yml" -o "$tmp" ||
        fail "could not download docker-compose.yml from $RAW/$REF"
fi
mv "$tmp" docker-compose.yml
chmod 0644 docker-compose.yml

if [ ! -f .env ]; then
    say "Writing .env with random secrets"
    umask 077
    cat >.env <<EOF
# Written by deploy/docker/install.sh; see env.example in the cssthema repository.
PUBLIC_BASE_URL=${PUBLIC_BASE_URL:-http://localhost:${HTTP_PORT:-8080}}
DASHBOARD_HOST=${DASHBOARD_HOST:-localhost}
TRUSTED_PROXIES=${TRUSTED_PROXIES:-172.16.0.0/12,10.0.0.0/8,192.168.0.0/16}
HTTP_PORT=${HTTP_PORT:-8080}
POSTGRES_PASSWORD=$(random_hex)
SECRET_KEY=$(random_hex)
AUTH_MODE=lokaal
DEFAULT_LANGUAGE=${DEFAULT_LANGUAGE:-en}
CSSTHEMA_VERSION=$VERSION
COMPOSE_DIR=$DIR
EOF
    umask 022
    new_install=yes
else
    say "Keeping the existing .env, setting CSSTHEMA_VERSION=$VERSION"
    if grep -q '^CSSTHEMA_VERSION=' .env; then
        sed -i.bak "s|^CSSTHEMA_VERSION=.*|CSSTHEMA_VERSION=$VERSION|" .env && rm -f .env.bak
    else
        printf 'CSSTHEMA_VERSION=%s\n' "$VERSION" >>.env
    fi
    new_install=no
fi

# The api (uid 10001) archives imported hand-made CSS files in css-files/.
if [ "$(id -u)" -eq 0 ]; then
    chown 10001 css-files
else
    chmod 0777 css-files 2>/dev/null || true
fi

if [ "${CSSTHEMA_PULL:-1}" != 0 ]; then
    say "Pulling images"
    docker compose pull
fi
say "Starting (database migrations run automatically)"
docker compose up -d --wait --wait-timeout 300 ||
    fail "the stack did not become healthy; see: cd $DIR && docker compose logs"

if [ "$new_install" = yes ]; then
    say "Creating the first admin account $ADMIN_EMAIL"
    docker compose exec -T api cssthema-account nieuw "$ADMIN_EMAIL" --rol admin ||
        say "Could not create the account. Try: cd $DIR && docker compose exec api cssthema-account nieuw $ADMIN_EMAIL --rol admin"
fi

port="$(sed -n 's/^HTTP_PORT=//p' .env | head -n 1)"
cat <<EOF

cssthema $VERSION is running.
  Dashboard: http://<IP of this host>:${port:-8080} (log in with the account above, then set
             your own password and MFA)
  Update:    run this script again, or: cd $DIR && docker compose pull && docker compose up -d
  Settings:  $DIR/.env (then: docker compose up -d)
EOF
