#!/usr/bin/env bash
# cssthema: install or update on Debian 13 (or 12) without Docker: nginx + FastAPI in a venv,
# PostgreSQL and Redis from Debian, systemd services.
#
# One line, as root in an empty container or VM (installs git, clones into /opt/cssthema, main):
#   curl -fsSL https://raw.githubusercontent.com/jbogaert-labs/cssthema/main/deploy/debian/install.sh | bash
# Settings go in front of `bash`, for example:
#   curl -fsSL .../deploy/debian/install.sh | TRUSTED_PROXIES=192.0.2.0/24 PUBLIC_BASE_URL=https://css.example.com bash
# From a checkout: bash /opt/cssthema/deploy/debian/install.sh
#
# The dashboard is always on http://<any IP of this machine>/ (LAN only), also after a new IP.
# DASHBOARD_HOST is optional: set it only when you also open the dashboard through a name in your
# reverse proxy (behind Authentik), e.g. DASHBOARD_HOST=cssthema.example.com.
#
# Updating: run the same command again (or: git -C /opt/cssthema pull && bash .../install.sh).
# Before every update the script makes a backup (cssthema-backup lijst); restore with
# cssthema-backup terugzetten <folder>. A backup also runs every night (systemd timer).
# Running it again is safe: configuration, secrets and data stay. Settings you pass again
# (DASHBOARD_HOST, EXCLUDED_HOSTS, TRUSTED_PROXIES, PUBLIC_BASE_URL, AUTH_MODE, ...) are updated.
#
# Signing in is required (AUTH_MODE=lokaal, also on the LAN). Without any account the script
# creates an admin account (ADMIN_EMAIL, default admin@cssthema) and prints a one-time password;
# at the first sign-in you choose your own password and set up MFA. Open dashboard without
# sign-in (not recommended): AUTH_MODE=geen. Authentik (OIDC) as an extra way in, local accounts
# keep working (docs/ops/authentik-login.md):
#   OIDC_ISSUER=... OIDC_CLIENT_ID=... OIDC_CLIENT_SECRET=... bash install.sh
#
# Options for the one-line install: CSSTHEMA_DIR (default /opt/cssthema), CSSTHEMA_BRANCH
# (default main), CSSTHEMA_REPO (default the GitHub repository above).
set -euo pipefail

# One-line install (`curl ... | bash`): there is no checkout next to this script. Install git,
# clone or update the repository and run the install.sh in it. In a function, so that a cut-off
# download runs nothing.
cssthema_bootstrap() {
    local dir=${CSSTHEMA_DIR:-/opt/cssthema}
    local repo=${CSSTHEMA_REPO:-https://github.com/jbogaert-labs/cssthema.git}
    local branch=${CSSTHEMA_BRANCH:-main}
    fail() { printf 'cssthema-install: %s\n' "$*" >&2; exit 1; }
    [ "$(id -u)" -eq 0 ] || fail "run this as root (for example after: su -)"
    command -v apt-get >/dev/null || fail "only Debian (or Ubuntu) with apt is supported"
    if ! command -v git >/dev/null; then
        printf '\n\033[1m==> %s\033[0m\n' "Installing git"
        DEBIAN_FRONTEND=noninteractive apt-get update -qq </dev/null
        DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends git ca-certificates \
            </dev/null >/dev/null
    fi
    if [ -d "$dir/.git" ]; then
        printf '\n\033[1m==> %s\033[0m\n' "Updating $dir (branch $branch)"
        [ -z "$(git -C "$dir" status --porcelain --untracked-files=no)" ] ||
            fail "$dir has local changes; check them with: git -C $dir status"
        git -C "$dir" fetch -q origin "+refs/heads/$branch:refs/remotes/origin/$branch" </dev/null
        if [ "$(git -C "$dir" branch --show-current)" != "$branch" ]; then
            git -C "$dir" switch -q "$branch" 2>/dev/null || git -C "$dir" switch -q -c "$branch" "origin/$branch"
        fi
        git -C "$dir" merge -q --ff-only "origin/$branch" ||
            fail "$dir: branch $branch cannot be fast-forwarded to origin/$branch; check: git -C $dir status"
    elif [ -e "$dir" ] && [ -n "$(ls -A "$dir" 2>/dev/null)" ]; then
        fail "$dir exists but is not a git checkout; move it away or set CSSTHEMA_DIR"
    else
        printf '\n\033[1m==> %s\033[0m\n' "Downloading cssthema ($branch) into $dir"
        git clone -q --branch "$branch" "$repo" "$dir" </dev/null
    fi
    exec bash "$dir/deploy/debian/install.sh" </dev/null
}
if [ -z "${BASH_SOURCE[0]:-}" ] || [ ! -f "$(dirname "${BASH_SOURCE[0]}")/../../backend/pyproject.toml" ]; then
    cssthema_bootstrap
fi

# Meegegeven bij het aanroepen; gaan voor op wat in de configuratie staat. Hostnamen mogen
# met spaties of komma's gescheiden zijn; in de configuratie komen ze komma-gescheiden.
hostlijst() { printf %s "$1" | tr ' ' ',' | tr -s ',' | sed -e 's/^,//' -e 's/,$//'; }
ARG_TRUSTED_PROXIES=${TRUSTED_PROXIES:-}
ARG_PUBLIC_BASE_URL=${PUBLIC_BASE_URL:-}
ARG_DASHBOARD_HOST=$(hostlijst "${DASHBOARD_HOST:-}")
ARG_EXCLUDED_HOSTS=$(hostlijst "${EXCLUDED_HOSTS:-}")
# Thema-controle: elke hoeveel minuten (0 = alleen met de knop) en een optionele webhook
# (`uit` haalt hem weg).
ARG_HOST_CHECK_INTERVAL_MINUTES=${HOST_CHECK_INTERVAL_MINUTES:-}
ARG_HOST_CHECK_WEBHOOK_URL=${HOST_CHECK_WEBHOOK_URL:-}
ARG_AUTH_MODE=${AUTH_MODE:-}
case $ARG_AUTH_MODE in
    '' | geen | lokaal | oidc) ;;
    *)
        printf 'cssthema-install: AUTH_MODE must be geen, lokaal or oidc, not %s\n' "$ARG_AUTH_MODE" >&2
        exit 1
        ;;
esac
# E-mailadres van het admin-account dat dit script maakt als er nog geen lokaal account is.
ARG_ADMIN_EMAIL=${ADMIN_EMAIL:-admin@cssthema}
[[ $ARG_ADMIN_EMAIL =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$ ]] ||
    { printf 'cssthema-install: invalid ADMIN_EMAIL: %s\n' "$ARG_ADMIN_EMAIL" >&2; exit 1; }
# Authentik (AUTH_MODE=oidc); groepen komma-gescheiden, zonder spaties in de namen.
ARG_OIDC_ISSUER=${OIDC_ISSUER:-}
ARG_OIDC_CLIENT_ID=${OIDC_CLIENT_ID:-}
ARG_OIDC_CLIENT_SECRET=${OIDC_CLIENT_SECRET:-}
ARG_OIDC_REDIRECT_URI=${OIDC_REDIRECT_URI:-}
ARG_OIDC_ADMIN_GROUPS=$(hostlijst "${OIDC_ADMIN_GROUPS:-}")
ARG_OIDC_EDITOR_GROUPS=$(hostlijst "${OIDC_EDITOR_GROUPS:-}")
ARG_OIDC_VIEWER_GROUPS=$(hostlijst "${OIDC_VIEWER_GROUPS:-}")
ARG_OIDC_LOGOUT_AT_PROVIDER=${OIDC_LOGOUT_AT_PROVIDER:-}

APP_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
CONF_DIR=/etc/cssthema
ENV_FILE=$CONF_DIR/cssthema.env
DATA_DIR=/var/lib/cssthema
RUNTIME_DIR=/usr/local/lib/cssthema
VENV=$RUNTIME_DIR/venv
NODE_DIR=$RUNTIME_DIR/node
NODE_MAJOR=22
UV_VERSION="uv==0.8.17"  # dezelfde versie die backend/uv.lock schreef

step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
die() { printf 'cssthema-install: %s\n' "$*" >&2; exit 1; }
# Zoals HOSTNAME_RE in de backend: een naam die de api weigert, legt anders na de back-up en de
# build de api plat (migraties en uvicorn lezen dezelfde instellingen).
HOSTNAAM_RE='^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$'
hostnamen_controleren() {
    local naam=$1 host hosts
    read -ra hosts <<<"$(printf %s "$2" | tr ',' ' ' | tr '[:upper:]' '[:lower:]')"
    for host in "${hosts[@]}"; do
        if [ ${#host} -gt 253 ] || ! [[ $host =~ $HOSTNAAM_RE ]]; then
            die "invalid host name in $naam: $host (only the name, without scheme or port, e.g. cssthema.example.com); database, code and nginx have not been changed yet"
        fi
    done
}
trap 'printf "cssthema-install: failed (line %s), see the message above\n" "$LINENO" >&2' ERR
# Stopt het script nadat het api en worker stopte (UTF8-omzetting), dan draaien ze weer:
# anders blijven alle thema's en /host-bundels weg tot iemand het merkt.
services_gestopt=0
afsluiten() {
    local status=$?
    if [ "$status" -ne 0 ] && [ "$services_gestopt" = 1 ]; then
        echo "cssthema-install: starting api and worker again" >&2
        systemctl start cssthema-api cssthema-worker || true
    fi
}
trap afsluiten EXIT

[ "$(id -u)" -eq 0 ] || die "run this script as root"
command -v apt-get >/dev/null || die "only Debian (or Ubuntu) with apt is supported"
[ -f "$APP_DIR/backend/pyproject.toml" ] || die "repository not found in $APP_DIR"
# DASHBOARD_HOST is optioneel: het dashboard staat altijd op elk IP van deze machine
# (41-cssthema-dashboard-host.sh). Een naam is alleen nodig voor het dashboard via NPM.
hostnamen_controleren DASHBOARD_HOST "$ARG_DASHBOARD_HOST"
hostnamen_controleren EXCLUDED_HOSTS "$ARG_EXCLUDED_HOSTS"
export DEBIAN_FRONTEND=noninteractive

# Requirements "Debian without Docker", "Without optional parts" (measured: about 90 MB RAM and
# 1.0-1.4 GB disk at rest); the same values are in the README and on the Install page. Only
# warnings: this script also runs for every update, which must not stop on a small container.
MIN_RAM_MB=256
REC_RAM_MB=512
BUILD_RAM_MB=2048    # building the dashboard (vite) needs RAM plus swap for a few minutes
MIN_DISK_GB=2
REC_DISK_GB=5
ram_mb=$(awk '/^MemTotal:/ { printf "%d", $2 / 1024 }' /proc/meminfo)
swap_mb=$(awk '/^SwapTotal:/ { printf "%d", $2 / 1024 }' /proc/meminfo)
disk_gb=$(df -Pk / | awk 'NR == 2 { printf "%d", $4 / 1048576 }')
echo "RAM: ${ram_mb} MB (swap ${swap_mb} MB); free disk space on /: ${disk_gb} GB"
if [ "$ram_mb" -lt $((MIN_RAM_MB * 9 / 10)) ]; then
    echo "warning: cssthema needs at least ${MIN_RAM_MB} MB RAM, this machine has ${ram_mb} MB" >&2
elif [ "$ram_mb" -lt $((REC_RAM_MB * 9 / 10)) ]; then
    echo "warning: ${REC_RAM_MB} MB RAM is recommended; with all plugins and real data 1 GB" >&2
fi
if [ $((ram_mb + swap_mb)) -lt $((BUILD_RAM_MB * 9 / 10)) ]; then
    echo "warning: building the dashboard needs about 2 GB RAM plus swap, this machine has $((ram_mb + swap_mb)) MB; give it more RAM or swap during the install if the build fails" >&2
fi
if [ "$disk_gb" -lt "$MIN_DISK_GB" ]; then
    echo "warning: cssthema needs at least ${MIN_DISK_GB} GB free disk space, / has ${disk_gb} GB" >&2
elif [ "$disk_gb" -lt "$REC_DISK_GB" ]; then
    echo "warning: ${REC_DISK_GB} GB free disk space is recommended; with all plugins and real data 10 GB" >&2
fi

step "Installing packages (nginx, PostgreSQL, Redis, Python)"
apt_install() { apt-get install -y -qq --no-install-recommends "$@" >/dev/null; }
apt-get update -qq
apt_install ca-certificates curl git xz-utils openssl nginx postgresql python3 python3-venv
if apt-cache show redis-server >/dev/null 2>&1; then
    REDIS_SERVICE=redis-server
else
    REDIS_SERVICE=valkey-server
fi
apt_install "$REDIS_SERVICE"
systemctl -q enable --now postgresql "$REDIS_SERVICE"

step "User and folders"
id cssthema >/dev/null 2>&1 ||
    useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin cssthema
install -d -m 0755 "$DATA_DIR" "$RUNTIME_DIR"
# Handgemaakte CSS en thema-scripts (bewerkbaar als root, bv. met nano). De api moet erin
# kunnen schrijven: scripts uploaden (altijd modus 0644, zodat nginx als www-data ze kan
# lezen), en na een import of vervangen archiveren naar .geimporteerd/ en .scripts-archief/.
install -d -m 0775 -o cssthema -g cssthema "$DATA_DIR/css-files"
install -d -m 0750 -o cssthema -g cssthema "$DATA_DIR/storage"
install -d -m 0750 -o root -g cssthema "$CONF_DIR"
install -d -m 0700 -o www-data -g www-data /var/cache/nginx/css

step "Configuration ($ENV_FILE)"
if [ ! -f "$ENV_FILE" ]; then
    ip=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
    cat >"$ENV_FILE" <<EOF
# cssthema configuration. After a change: bash $APP_DIR/deploy/debian/install.sh
ENVIRONMENT=production
# Public CSS domain (https, not an IP): the base of the proxy rule in every proxy host.
PUBLIC_BASE_URL=http://localhost

# The dashboard is always on http://<any IP of this machine>/ (LAN only). If you also open it
# through a name in your reverse proxy (behind Authentik), put that name here, comma-separated.
# The public CSS domain never serves the dashboard (404 there).
DASHBOARD_HOST=
# Hosts that never get themes or scripts, besides the dashboard and the CSS domain (e.g.
# Authentik and the proxy itself), comma-separated.
EXCLUDED_HOSTS=

# Who may use the api, comma-separated IPs or networks: the network of your PC when you open the
# dashboard on the LAN (e.g. 192.0.2.0/24), or the IP of your reverse proxy. nginx also takes
# the client IP from X-Forwarded-For from these addresses (rate limit, audit).
TRUSTED_PROXIES=127.0.0.1

POSTGRES_HOST=localhost
POSTGRES_USER=cssthema
POSTGRES_PASSWORD=$(openssl rand -hex 24)
POSTGRES_DB=cssthema
REDIS_URL=redis://localhost:6379/0

SECRET_KEY=$(openssl rand -hex 32)
ENCRYPTION_KEY=

# Signing in to the dashboard: lokaal (own accounts with password and MFA; manage them with
# cssthema-account, see docs/ops/accounts.md) or geen (open: everyone in TRUSTED_PROXIES may do
# everything). Authentik is added as soon as the three OIDC values below are filled in; local
# accounts keep working (docs/ops/authentik-login.md). oidc is an alias of lokaal + Authentik.
AUTH_MODE=lokaal
OIDC_ISSUER=
OIDC_CLIENT_ID=
OIDC_CLIENT_SECRET=
# Authentik groups per role (comma-separated); whoever is in none of them is refused.
OIDC_ADMIN_GROUPS=cssthema-admins
OIDC_EDITOR_GROUPS=cssthema-editors
OIDC_VIEWER_GROUPS=cssthema-viewers

LOG_LEVEL=INFO
LOG_JSON=true
EOF
    echo "created with new secrets"
else
    echo "already exists, kept"
fi
set_conf() { # set_conf NAAM WAARDE: regel in de configuratie vervangen of toevoegen
    case $2 in *[!A-Za-z0-9.:/,_-]*) die "invalid value for $1: '$2'" ;; esac
    if grep -q "^$1=" "$ENV_FILE"; then
        sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"
    else
        printf '%s=%s\n' "$1" "$2" >>"$ENV_FILE"
    fi
    case $1 in *SECRET*) echo "$1=(hidden)" ;; *) echo "$1=$2" ;; esac
}
# AUTH_MODE=oidc zonder issuer, client ID of secret: de api start dan niet. Eerst controleren,
# vóór er iets in de configuratie verandert.
conf_waarde() { grep -m1 "^$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- || true; }
# Authentik staat aan met AUTH_MODE=oidc, of met lokaal zodra alle drie de OIDC-waarden er zijn.
oidc_ontbreekt=""
oidc_ingevuld=0
for naam in OIDC_ISSUER OIDC_CLIENT_ID OIDC_CLIENT_SECRET; do
    arg=ARG_$naam
    waarde=${!arg:-$(conf_waarde "$naam")}
    if [ -n "$waarde" ]; then oidc_ingevuld=$((oidc_ingevuld + 1)); else oidc_ontbreekt="$oidc_ontbreekt $naam"; fi
done
if [ "${ARG_AUTH_MODE:-$(conf_waarde AUTH_MODE)}" = oidc ] && [ -n "$oidc_ontbreekt" ]; then
    die "AUTH_MODE=oidc also needs$oidc_ontbreekt (see docs/ops/authentik-login.md); nothing was changed"
fi
if [ "$oidc_ingevuld" -gt 0 ] && [ -n "$oidc_ontbreekt" ]; then
    echo "Note: Authentik stays off until$oidc_ontbreekt is filled in too; local sign-in works as usual."
fi
if [ -z "$oidc_ontbreekt" ]; then
    case ${ARG_OIDC_ISSUER:-$(conf_waarde OIDC_ISSUER)} in
        http://* | https://*) ;;
        *) die "OIDC_ISSUER must start with https://; nothing was changed" ;;
    esac
fi
[ -z "$ARG_TRUSTED_PROXIES" ] || set_conf TRUSTED_PROXIES "$ARG_TRUSTED_PROXIES"
[ -z "$ARG_PUBLIC_BASE_URL" ] || set_conf PUBLIC_BASE_URL "$ARG_PUBLIC_BASE_URL"
[ -z "$ARG_DASHBOARD_HOST" ] || set_conf DASHBOARD_HOST "$ARG_DASHBOARD_HOST"
[ -z "$ARG_EXCLUDED_HOSTS" ] || set_conf EXCLUDED_HOSTS "$ARG_EXCLUDED_HOSTS"
if [ -n "$ARG_HOST_CHECK_INTERVAL_MINUTES" ]; then
    case $ARG_HOST_CHECK_INTERVAL_MINUTES in
        *[!0-9]*) die "HOST_CHECK_INTERVAL_MINUTES must be a number (minutes, 0 = only with the button), not '$ARG_HOST_CHECK_INTERVAL_MINUTES'" ;;
    esac
    set_conf HOST_CHECK_INTERVAL_MINUTES "$ARG_HOST_CHECK_INTERVAL_MINUTES"
fi
if [ -n "$ARG_HOST_CHECK_WEBHOOK_URL" ]; then
    # Een URL kan ? & = bevatten: tussen enkele aanhalingstekens, zodat `. $ENV_FILE` en
    # systemd hem letterlijk lezen. Geen sed (& en | zijn daar speciaal).
    sed -i '/^HOST_CHECK_WEBHOOK_URL=/d' "$ENV_FILE"
    if [ "$ARG_HOST_CHECK_WEBHOOK_URL" = uit ]; then
        echo "HOST_CHECK_WEBHOOK_URL removed"
    else
        case $ARG_HOST_CHECK_WEBHOOK_URL in
            http://* | https://*) ;;
            *) die "HOST_CHECK_WEBHOOK_URL must start with http:// or https://" ;;
        esac
        case $ARG_HOST_CHECK_WEBHOOK_URL in
            *"'"* | *[[:space:]]*) die "HOST_CHECK_WEBHOOK_URL must not contain spaces or single quotes" ;;
        esac
        printf "HOST_CHECK_WEBHOOK_URL='%s'\n" "$ARG_HOST_CHECK_WEBHOOK_URL" >>"$ENV_FILE"
        echo "HOST_CHECK_WEBHOOK_URL set (the value is in $ENV_FILE)"
    fi
fi
if [ -n "$ARG_AUTH_MODE" ]; then
    set_conf AUTH_MODE "$ARG_AUTH_MODE"
elif [ "$(conf_waarde AUTH_MODE)" = geen ] || [ -z "$(conf_waarde AUTH_MODE)" ]; then
    # Vroeger de standaard: het dashboard stond open voor het hele LAN. Nu is aanmelden
    # verplicht; wie het toch open wil, geeft AUTH_MODE=geen expliciet mee.
    echo "Signing in becomes required (was: no sign-in). To keep it open, pass AUTH_MODE=geen."
    set_conf AUTH_MODE lokaal
fi
[ -z "$ARG_OIDC_ISSUER" ] || set_conf OIDC_ISSUER "$ARG_OIDC_ISSUER"
[ -z "$ARG_OIDC_CLIENT_ID" ] || set_conf OIDC_CLIENT_ID "$ARG_OIDC_CLIENT_ID"
[ -z "$ARG_OIDC_CLIENT_SECRET" ] || set_conf OIDC_CLIENT_SECRET "$ARG_OIDC_CLIENT_SECRET"
[ -z "$ARG_OIDC_REDIRECT_URI" ] || set_conf OIDC_REDIRECT_URI "$ARG_OIDC_REDIRECT_URI"
[ -z "$ARG_OIDC_ADMIN_GROUPS" ] || set_conf OIDC_ADMIN_GROUPS "$ARG_OIDC_ADMIN_GROUPS"
[ -z "$ARG_OIDC_EDITOR_GROUPS" ] || set_conf OIDC_EDITOR_GROUPS "$ARG_OIDC_EDITOR_GROUPS"
[ -z "$ARG_OIDC_VIEWER_GROUPS" ] || set_conf OIDC_VIEWER_GROUPS "$ARG_OIDC_VIEWER_GROUPS"
[ -z "$ARG_OIDC_LOGOUT_AT_PROVIDER" ] || set_conf OIDC_LOGOUT_AT_PROVIDER "$ARG_OIDC_LOGOUT_AT_PROVIDER"
chown root:cssthema "$ENV_FILE"
chmod 0640 "$ENV_FILE"
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a
# Ook wat alleen in de configuratie staat (bv. met de hand aangepast) nu al controleren:
# anders stopt het script pas bij nginx, na de back-up en de build, met een nginx-config die
# naar een nog ontbrekende map verwijst.
hostnamen_controleren DASHBOARD_HOST "${DASHBOARD_HOST:-}"
hostnamen_controleren EXCLUDED_HOSTS "${EXCLUDED_HOSTS:-}"
# PUBLIC_BASE_URL mag niet het IP van het dashboard zijn. Dat adres komt in de regel van elke
# app, en de variant voor het eigen domein (/alg-thema/) zou dan via elke app rechtstreeks het
# dashboard en de api doorgeven, langs NPM heen. Een domeinnaam gaat wel via NPM (zie "Eén
# domein voor dashboard en CSS" in de docs), en localhost bereikt vanuit NPM deze machine niet.
basis=${PUBLIC_BASE_URL:-}
basis=${basis#*://}
basis=${basis%%/*}
basis=$(printf %s "${basis%:*}" | tr '[:upper:]' '[:lower:]')
case ",$(printf %s "${DASHBOARD_HOST:-}" | tr ' ' ',' | tr '[:upper:]' '[:lower:]')," in
    *",$basis,"*)
        case $basis in
            127.0.0.1) ;;
            *[0-9]) die "PUBLIC_BASE_URL=$PUBLIC_BASE_URL is the address of the dashboard ($basis is in DASHBOARD_HOST).
That address goes into the proxy rule of every app, and the own-domain variant would then pass the
dashboard and the api through your apps. Set your public CSS domain and run the script again, e.g.:
  PUBLIC_BASE_URL=https://css.example.com bash $APP_DIR/deploy/debian/install.sh
Database, code and nginx have not been changed yet." ;;
        esac
        ;;
esac
controle=$(mktemp -d)
if ! { TRUSTED_PROXIES=$TRUSTED_PROXIES HTTP_ALLOW_FROM=${HTTP_ALLOW_FROM:-} CSSTHEMA_REAL_IP_CONF=$controle/real-ip.conf \
    sh "$APP_DIR/docker/nginx/entrypoint/40-cssthema-real-ip.sh" &&
    DASHBOARD_HOST=${DASHBOARD_HOST:-} PUBLIC_BASE_URL=${PUBLIC_BASE_URL:-} CSSTHEMA_DASHBOARD_HOST_CONF=$controle/dashboard-host.conf \
        sh "$APP_DIR/docker/nginx/entrypoint/41-cssthema-dashboard-host.sh"; }; then
    rm -rf "$controle"
    die "fix $ENV_FILE (see the message above) and run the script again; database, code and nginx have not been changed yet"
fi
rm -rf "$controle"

step "PostgreSQL: user"
psql_admin() { runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 "$@"; }
if [ "$(psql_admin -tAc "SELECT 1 FROM pg_roles WHERE rolname = '$POSTGRES_USER'")" != 1 ]; then
    psql_admin -v user="$POSTGRES_USER" -v pw="$POSTGRES_PASSWORD" <<'SQL'
CREATE ROLE :"user" LOGIN PASSWORD :'pw';
SQL
else
    # Wachtwoord gelijk houden met de .env, ook als het daar is aangepast.
    psql_admin -v user="$POSTGRES_USER" -v pw="$POSTGRES_PASSWORD" <<'SQL'
ALTER ROLE :"user" WITH LOGIN PASSWORD :'pw';
SQL
fi
bestaande_db=0
if [ "$(psql_admin -tAc "SELECT 1 FROM pg_database WHERE datname = '$POSTGRES_DB'")" = 1 ] &&
    [ "$(psql_admin -d "$POSTGRES_DB" -tAc "SELECT to_regclass('public.alembic_version') IS NOT NULL")" = t ]; then
    bestaande_db=1
fi

if [ "$bestaande_db" = 1 ]; then
    step "Database schema and code"
    # Kent deze code de migratie van de database niet, dan is de code ouder dan wat er
    # draaide (bv. na `git switch` naar een oudere branch): de api zou niet meer starten.
    # Stoppen vóór er iets herstart of gemigreerd wordt.
    db_revisie=$(psql_admin -d "$POSTGRES_DB" -tAc "SELECT version_num FROM alembic_version")
    code_revisies=$(sed -n 's/^revision[^=]*= *"\([^"]*\)".*/\1/p' "$APP_DIR"/backend/migrations/versions/*.py)
    case $'\n'"$code_revisies"$'\n' in
        *$'\n'"$db_revisie"$'\n'*) ;;
        *)
            vorige=$(cat "$DATA_DIR/geinstalleerde-commit" 2>/dev/null || true)
            case $vorige in
                "" | onbekend) vorige="<commit>" zoek="
(Earlier versions are listed by: git -C $APP_DIR reflog)" ;;
                *) zoek="" ;;
            esac
            die "the database is at migration $db_revisie, which the code in $APP_DIR does not know
($(git -C "$APP_DIR" log -1 --format='%h %s' 2>/dev/null || echo 'unknown commit')): that code is older than the database.
Nothing was restarted or migrated; cssthema keeps running as it was. Put the code back on the
version that was running and run the script again with it:
  git -C $APP_DIR checkout --detach $vorige && bash $APP_DIR/deploy/debian/install.sh$zoek"
            ;;
    esac
    echo "database at migration $db_revisie, which this code knows"
fi

step "Backups (cssthema-backup, every night)"
sed -e "s|@APP_DIR@|$APP_DIR|g" "$APP_DIR/deploy/debian/cssthema-backup.sh" >/usr/local/sbin/cssthema-backup
chmod 0755 /usr/local/sbin/cssthema-backup
install -m 0644 "$APP_DIR/deploy/debian/cssthema-backup.service" "$APP_DIR/deploy/debian/cssthema-backup.timer" \
    /etc/systemd/system/
# Zelfupdate vanuit Beheer > Over & updates (docs/ops/over-en-updates.md): de api legt een
# aanvraag in $DATA_DIR/update, cssthema-update.path start cssthema-update.service (root).
# Via een tijdelijk bestand: draait dit script vanuit cssthema-update, dan blijft dat werken.
sed -e "s|@APP_DIR@|$APP_DIR|g" "$APP_DIR/deploy/debian/cssthema-update.py" >/usr/local/sbin/.cssthema-update.nieuw
chmod 0755 /usr/local/sbin/.cssthema-update.nieuw
mv -f /usr/local/sbin/.cssthema-update.nieuw /usr/local/sbin/cssthema-update
install -m 0644 "$APP_DIR/deploy/debian/cssthema-update.service" "$APP_DIR/deploy/debian/cssthema-update.path" \
    /etc/systemd/system/
install -d -m 0770 -o root -g cssthema "$DATA_DIR/update"
install -d -m 0755 -o root -g root "$DATA_DIR/update-status"
# Vóór de update (venv, dashboard, nginx, UTF8-omzetting en migraties) een back-up van de
# huidige toestand, behalve bij de eerste installatie.
if [ "$bestaande_db" = 1 ]; then
    # De back-up noteert welke code draaide (geinstalleerde-commit, aan het einde van elke
    # geslaagde run geschreven). Oudere versies schreven dat niet: dan de commit van vóór de
    # laatste `git pull` of `git switch`, en anders "onbekend" (terugzetten start dan niet).
    if [ ! -s "$DATA_DIR/geinstalleerde-commit" ]; then
        vorige=$(git -C "$APP_DIR" rev-parse -q --verify 'HEAD@{1}' 2>/dev/null || echo onbekend)
        echo "$vorige" >"$DATA_DIR/geinstalleerde-commit"
        echo "no $DATA_DIR/geinstalleerde-commit; assuming $vorige was running (HEAD@{1})"
    fi
    # Apart toewijzen: in een argument breekt een mislukte $(...) `set -e` niet af.
    if ! backup_dir=$(/usr/local/sbin/cssthema-backup maak voor-update); then
        echo "The backup before the update failed; the update stops (nothing has been migrated yet)." >&2
        echo "Fix the error above, or skip the backup on purpose with SKIP_BACKUP=1." >&2
        [ "${SKIP_BACKUP:-0}" = 1 ] || exit 1
    else
        echo "backup before the update: $backup_dir"
    fi
fi

step "Backend: Python-venv in $VENV"
[ -x "$VENV/bin/python" ] || python3 -m venv "$VENV"
"$VENV/bin/pip" install --quiet --disable-pip-version-check "$UV_VERSION"
(
    cd "$APP_DIR/backend"
    UV_PROJECT_ENVIRONMENT=$VENV UV_PYTHON_DOWNLOADS=never \
        "$VENV/bin/uv" sync --frozen --no-dev --inexact --python "$VENV/bin/python"
)
sed -e "s|@VENV@|$VENV|g" "$APP_DIR/deploy/debian/cssthema-account.sh" >/usr/local/sbin/cssthema-account
chmod 0755 /usr/local/sbin/cssthema-account
sed -e "s|@VENV@|$VENV|g" "$APP_DIR/deploy/debian/cssthema-ontdek.sh" >/usr/local/sbin/cssthema-ontdek
chmod 0755 /usr/local/sbin/cssthema-ontdek
sed -e "s|@VENV@|$VENV|g" "$APP_DIR/deploy/debian/cssthema-demo.sh" >/usr/local/sbin/cssthema-demo
chmod 0755 /usr/local/sbin/cssthema-demo

step "Building the dashboard (Node.js $NODE_MAJOR, only for the build)"
if [ "$("$NODE_DIR/bin/node" --version 2>/dev/null | cut -d. -f1)" != "v$NODE_MAJOR" ]; then
    case "$(uname -m)" in
        x86_64) node_arch=x64 ;;
        aarch64) node_arch=arm64 ;;
        *) die "no Node.js build for $(uname -m)" ;;
    esac
    base=https://nodejs.org/dist/latest-v$NODE_MAJOR.x
    line=$(curl -fsSL "$base/SHASUMS256.txt" | grep " node-v.*-linux-$node_arch.tar.xz\$")
    tarball=${line##* }
    tmp=$(mktemp -d)
    curl -fsSL "$base/$tarball" -o "$tmp/$tarball"
    (cd "$tmp" && echo "$line" | sha256sum -c --quiet -)
    rm -rf "$NODE_DIR" && mkdir -p "$NODE_DIR"
    tar -xJf "$tmp/$tarball" -C "$NODE_DIR" --strip-components=1 --no-same-owner
    rm -rf "$tmp"
fi
# Het archief is van uid 1000; root draait deze binaries, dus root moet eigenaar zijn.
chown -R root:root "$NODE_DIR"
(
    cd "$APP_DIR/frontend"
    export PATH=$NODE_DIR/bin:$PATH CI=true COREPACK_ENABLE_DOWNLOAD_PROMPT=0
    corepack pnpm install --frozen-lockfile
    # In een aparte map bouwen en pas daarna omwisselen: een mislukte build laat het
    # draaiende dashboard staan (vite maakt de uitvoermap eerst leeg).
    rm -rf dist.nieuw
    log=$(mktemp)
    { corepack pnpm exec tsc -b && corepack pnpm exec vite build --outDir dist.nieuw --emptyOutDir; } >"$log" 2>&1 ||
        { cat "$log" >&2; rm -f "$log"; rm -rf dist.nieuw; die "building the dashboard failed; the previous dashboard keeps running"; }
    rm -f "$log"
    rm -rf dist.oud
    if [ -d dist ]; then mv dist dist.oud; fi
    mv dist.nieuw dist
    rm -rf dist.oud
)

step "nginx"
site_src=$APP_DIR/docker/nginx/conf.d/cssthema.conf
for pattern in 'server api:8000 resolve;' 'root /usr/share/nginx/html;' \
    'include /etc/nginx/snippets/' 'listen 8081;'; do
    grep -qF "$pattern" "$site_src" || die "nginx config changed: '$pattern' not found in $site_src"
done
install -d /etc/nginx/snippets/cssthema
install -m 0644 "$APP_DIR"/docker/nginx/snippets/*.conf /etc/nginx/snippets/cssthema/
sed -e 's|server api:8000 resolve;|server 127.0.0.1:8000;|' \
    -e "s|root /usr/share/nginx/html;|root $APP_DIR/frontend/dist;|" \
    -e 's|include /etc/nginx/snippets/|include /etc/nginx/snippets/cssthema/|' \
    -e 's|listen 8081;|listen 127.0.0.1:8081;|' \
    "$site_src" >/etc/nginx/sites-available/cssthema
ln -sf /etc/nginx/sites-available/cssthema /etc/nginx/sites-enabled/cssthema
rm -f /etc/nginx/sites-enabled/default
TRUSTED_PROXIES=$TRUSTED_PROXIES HTTP_ALLOW_FROM=${HTTP_ALLOW_FROM:-} CSSTHEMA_REAL_IP_CONF=/etc/nginx/conf.d/cssthema-real-ip.conf \
    sh "$APP_DIR/docker/nginx/entrypoint/40-cssthema-real-ip.sh"
DASHBOARD_HOST=${DASHBOARD_HOST:-} PUBLIC_BASE_URL=${PUBLIC_BASE_URL:-} CSSTHEMA_DASHBOARD_HOST_CONF=/etc/nginx/conf.d/cssthema-dashboard-host.conf \
    sh "$APP_DIR/docker/nginx/entrypoint/41-cssthema-dashboard-host.sh"
nginx -t -q
systemctl -q enable nginx
systemctl reload-or-restart nginx

step "PostgreSQL: database (UTF8)"
# Altijd UTF8, ook als de cluster iets anders heeft (een LXC zonder locale krijgt SQL_ASCII,
# en dan geeft elke é of ë een fout 500).
create_db() { runuser -u postgres -- createdb -E UTF8 -T template0 --locale=C.UTF-8 --owner="$POSTGRES_USER" "$1"; }
if [ "$(psql_admin -tAc "SELECT 1 FROM pg_database WHERE datname = '$POSTGRES_DB'")" != 1 ]; then
    create_db "$POSTGRES_DB"
else
    encoding=$(psql_admin -tAc "SELECT pg_encoding_to_char(encoding) FROM pg_database WHERE datname = '$POSTGRES_DB'")
    if [ "$encoding" != UTF8 ]; then
        echo "The database is in $encoding; converting to UTF8."
        services_gestopt=1
        systemctl stop cssthema-api cssthema-worker 2>/dev/null || true
        stamp=$(date +%Y%m%d%H%M%S)
        [ -d "${BACKUP_DIR:-/var/backups/cssthema}" ] || install -d -m 0700 "${BACKUP_DIR:-/var/backups/cssthema}"
        dump=${BACKUP_DIR:-/var/backups/cssthema}/voor-utf8-$stamp.dump
        runuser -u postgres -- pg_dump -Fc "$POSTGRES_DB" >"$dump"
        new_db=${POSTGRES_DB}_utf8_$stamp
        create_db "$new_db"
        if ! runuser -u postgres -- pg_restore --no-owner --role="$POSTGRES_USER" -d "$new_db" <"$dump"; then
            runuser -u postgres -- dropdb "$new_db"
            # De nieuwe code staat al klaar: de EXIT-trap start api en worker daarmee, en de
            # api migreert bij het starten de database (nog in $encoding).
            die "converting to UTF8 failed (dump: $dump). api and worker start again, with the new
code on the database in $encoding, which the api migrates when it starts. Fix the error above and
run the script again; the backup from before the update is listed by: cssthema-backup lijst"
        fi
        old_db=${POSTGRES_DB}_$(echo "$encoding" | tr '[:upper:]' '[:lower:]')_$stamp
        psql_admin -v old="$POSTGRES_DB" -v bak="$old_db" -v new="$new_db" <<'SQL'
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :'old' AND pid <> pg_backend_pid();
ALTER DATABASE :"old" RENAME TO :"bak";
ALTER DATABASE :"new" RENAME TO :"old";
SQL
        echo "Converted. The old database is kept as $old_db (remove: runuser -u postgres -- dropdb $old_db)."
    fi
fi

step "Services (systemd)"
for unit in cssthema-api cssthema-worker; do
    sed -e "s|@APP_DIR@|$APP_DIR|g" -e "s|@VENV@|$VENV|g" \
        "$APP_DIR/deploy/debian/$unit.service" >"/etc/systemd/system/$unit.service"
done
systemctl daemon-reload
systemctl -q enable cssthema-api cssthema-worker
systemctl -q enable --now cssthema-backup.timer
systemctl -q enable --now cssthema-update.path
systemctl restart cssthema-api cssthema-worker
services_gestopt=0

# Zabbix-agent op deze container: items voor de thema-controle (cssthema.thema.*).
for zabbix_dir in /etc/zabbix/zabbix_agent2.d /etc/zabbix/zabbix_agentd.d; do
    [ -d "$zabbix_dir" ] || continue
    install -m 0644 "$APP_DIR/deploy/debian/zabbix-cssthema.conf" "$zabbix_dir/cssthema.conf"
    for agent in zabbix-agent2 zabbix-agent; do
        systemctl -q is-active "$agent" 2>/dev/null && systemctl restart "$agent" || true
    done
    echo "Zabbix items cssthema.thema.* in $zabbix_dir/cssthema.conf"
    break
done

step "Health check"
for _ in $(seq 1 30); do
    if curl -fsS http://127.0.0.1/readyz >/dev/null 2>&1; then
        break
    fi
    sleep 2
done
if ! ready=$(curl -fsS http://127.0.0.1/readyz); then
    journalctl -u cssthema-api -n 30 --no-pager >&2 || true
    die "cssthema does not answer on /readyz; see the logs above"
fi
echo "$ready"
# Welke code nu draait: de back-ups noteren dit, zodat terugzetten de juiste versie noemt.
git -C "$APP_DIR" rev-parse HEAD >"$DATA_DIR/geinstalleerde-commit" 2>/dev/null || true

ip=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
dashboard_url="http://${ip:-<ip-of-this-machine>}/"
dashboard_waar="any IP of this machine, LAN only"
# The IP in PUBLIC_BASE_URL does not get the dashboard (41-cssthema-dashboard-host.sh).
case " $(hostname -I 2>/dev/null || true) " in
    *" $basis "*) case ",${DASHBOARD_HOST:-}," in
        *",$basis,"*) ;;
        *)
            dashboard_url="http://localhost/"
            dashboard_waar="on this machine only: not on http://$basis/ while PUBLIC_BASE_URL is that IP (see below)"
            ;;
    esac ;;
esac
# A name in DASHBOARD_HOST: the dashboard is also there, through the reverse proxy. A domain name
# never ends in a digit (HOSTNAAM_RE), an IP always does.
proxy_url=""
for naam in $(printf %s "${DASHBOARD_HOST:-}" | tr ',' ' '); do
    case $naam in localhost | *[0-9]) ;; *) proxy_url="https://$naam/" && break ;; esac
done
case $basis in
    "" | localhost | 127.0.0.1) publieke_css="not set yet: pass PUBLIC_BASE_URL=https://css.example.com (your CSS domain)" ;;
    *) publieke_css="${PUBLIC_BASE_URL%/}/<name>.css  (themes for your apps; the dashboard is not served there)" ;;
esac
printf '\n\033[1;32mcssthema is running.\033[0m\n'
echo "  Dashboard:      $dashboard_url  ($dashboard_waar)"
[ -z "$proxy_url" ] || echo "                  $proxy_url  (through your reverse proxy, DASHBOARD_HOST)"
cat <<OVERZICHT
  Public CSS:     $publieke_css
  Own CSS files:  $DATA_DIR/css-files/<name>.css
  Configuration:  $ENV_FILE
  Backups:        ${BACKUP_DIR:-/var/backups/cssthema} (cssthema-backup lijst)
  Logs:           journalctl -u cssthema-api -u cssthema-worker -f
  Sign-in:        AUTH_MODE=${AUTH_MODE:-geen} (accounts: cssthema-account list)
  Update:         run the same install command again
OVERZICHT
if [ "${AUTH_MODE:-geen}" = oidc ] || { [ "${AUTH_MODE:-geen}" = lokaal ] && [ -n "${OIDC_ISSUER:-}" ] && [ -n "${OIDC_CLIENT_ID:-}" ] && [ -n "${OIDC_CLIENT_SECRET:-}" ]; }; then
    echo
    echo "Sign-in through Authentik is on, next to the local accounts. Redirect URI to fill in in Authentik:"
    echo "  ${OIDC_REDIRECT_URI:-http://${ip:-<ip-of-this-machine>}/api/v1/auth/oidc/callback}"
fi
if [ "${AUTH_MODE:-geen}" = geen ]; then
    echo
    printf '\033[1;31mNote: AUTH_MODE=geen. Everyone on the LAN (in TRUSTED_PROXIES) can change the themes and\033[0m\n'
    printf '\033[1;31mscripts that run in all your apps, without signing in. Turn sign-in on with:\033[0m\n'
    echo "  AUTH_MODE=lokaal bash $APP_DIR/deploy/debian/install.sh"
fi
branch=$(git -C "$APP_DIR" branch --show-current 2>/dev/null || true)
if [ -n "$branch" ] && [ "$branch" != main ] &&
    git -C "$APP_DIR" cat-file -e origin/main:backend/pyproject.toml 2>/dev/null; then
    echo
    # Alleen als main alles van deze branch bevat: anders is overschakelen een stap terug.
    if git -C "$APP_DIR" merge-base --is-ancestor HEAD origin/main; then
        echo "Note: this installation follows '$branch', but new versions appear on main. Switch with:"
        echo "  git -C $APP_DIR switch main && git -C $APP_DIR pull --ff-only && bash $APP_DIR/deploy/debian/install.sh"
    else
        echo "Note: this installation follows '$branch', with commits that are not on main (yet). Stay"
        echo "on this branch until they are on main; this script then tells you how to switch."
    fi
fi
# Alleen deze machine zelf in TRUSTED_PROXIES: dan geeft de api elke browser een 403.
ander_adres=0
for proxy in $(printf %s "${TRUSTED_PROXIES:-}" | tr ',' ' '); do
    case " 127.0.0.1 ::1 $(hostname -I 2>/dev/null || true) " in
        *" ${proxy%/32} "*) ;;
        *) ander_adres=1 ;;
    esac
done
if [ -n "${TRUSTED_PROXIES:-}" ] && [ "$ander_adres" = 0 ]; then
    echo
    echo "Note: TRUSTED_PROXIES=$TRUSTED_PROXIES is only this machine itself. Until you change that, the api"
    echo "(themes, Hosts) gives every browser a 403."
    case ${DASHBOARD_HOST:-} in
        "" | *,* | *[0-9])
            netwerk=192.0.2.0/24
            case $ip in *.*.*.*) netwerk=${ip%.*}.0/24 ;; esac
            echo "Dashboard on the LAN: set the network of your PC (look it up with ipconfig or ip addr), e.g.:"
            echo "  TRUSTED_PROXIES=$netwerk bash $APP_DIR/deploy/debian/install.sh"
            ;;
        *)
            echo "Dashboard through your reverse proxy: set only the IP of the proxy, never a whole network"
            echo "(then every device on the LAN can bypass Authentik), e.g. TRUSTED_PROXIES=192.0.2.10."
            ;;
    esac
fi
# PUBLIC_BASE_URL komt in de NPM-regel van elke proxy host: http of een IP werkt daar niet.
base_host=${PUBLIC_BASE_URL#*://}
base_host=${base_host%%/*}
slecht_adres=""
case $PUBLIC_BASE_URL in
    https://*) ;;
    *) slecht_adres="not https: apps on https block CSS and scripts from http (mixed content)" ;;
esac
case ${base_host%:*} in
    # Een IPv4-adres eindigt op een cijfer (een domein nooit), een IPv6-adres staat tussen [ ].
    \[* | *[0-9]) slecht_adres="${slecht_adres:+$slecht_adres; }an IP address: no valid certificate, and the CSP of apps names domains" ;;
esac
if [ -n "$slecht_adres" ]; then
    printf '\n\033[1;33mNote: PUBLIC_BASE_URL=%s is %s.\033[0m\n' "$PUBLIC_BASE_URL" "$slecht_adres"
    echo "That address goes into the proxy rule of every proxy host. Set your public CSS domain (in your"
    echo "proxy without sign-in) and run this script again, e.g.:"
    echo "  PUBLIC_BASE_URL=https://css.example.com bash $APP_DIR/deploy/debian/install.sh"
fi

# Zabbix-agent op deze container: items voor werking, versie en back-ups (cssthema.gezond,
# cssthema.versie, cssthema.backup.*; docs/ops/monitoring.md).
for zabbix_dir in /etc/zabbix/zabbix_agent2.d /etc/zabbix/zabbix_agentd.d; do
    [ -d "$zabbix_dir" ] || continue
    if ! cmp -s "$APP_DIR/deploy/debian/zabbix-cssthema-beheer.conf" "$zabbix_dir/cssthema-beheer.conf"; then
        install -m 0644 "$APP_DIR/deploy/debian/zabbix-cssthema-beheer.conf" "$zabbix_dir/cssthema-beheer.conf"
        for agent in zabbix-agent2 zabbix-agent; do
            if systemctl -q is-active "$agent" 2>/dev/null; then systemctl restart "$agent" || true; fi
        done
        echo "Zabbix items cssthema.gezond, cssthema.versie and cssthema.backup.* in $zabbix_dir/cssthema-beheer.conf"
    fi
    break
done

# Without any local account nobody can sign in (lokaal) or only through Authentik (oidc): create
# one. Last, so the one-time password is the final thing on the screen. At the first sign-in the
# dashboard makes the user choose an own password and set up MFA before anything else.
if [ "${AUTH_MODE:-geen}" != geen ]; then
    accounts=$(psql_admin -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM users WHERE oidc_subject LIKE 'lokaal:%'" 2>/dev/null || echo "?")
    if [ "$accounts" = 0 ]; then
        printf '\n\033[1;33m==> First admin account (local; also works next to Authentik)\033[0m\n'
        if /usr/local/sbin/cssthema-account new "$ARG_ADMIN_EMAIL" --role admin; then
            echo
            echo "Sign in at $dashboard_url with the email address and one-time password above."
            echo "At the first sign-in you choose your own password and set up MFA (authenticator app)."
            echo "The password is shown only now. Lost it: cssthema-account reset $ARG_ADMIN_EMAIL"
            [ "$ARG_ADMIN_EMAIL" != admin@cssthema ] ||
                echo "Own address instead: cssthema-account new you@example.com, then: cssthema-account disable admin@cssthema"
        else
            echo "Creating the account failed. Try yourself: cssthema-account new $ARG_ADMIN_EMAIL --role admin"
        fi
    fi
fi
