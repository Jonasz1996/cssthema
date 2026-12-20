#!/usr/bin/env bash
# cssthema-backup: backups of the installation without Docker (deploy/debian/install.sh
# installs this as /usr/local/sbin/cssthema-backup, with a daily systemd timer).
#
#   cssthema-backup [create] [label]   database, css-files, storage, configuration, commit
#                                      and database migration
#   cssthema-backup list               existing backups, newest at the bottom
#   cssthema-backup restore <folder>   restore a backup (asks for confirmation first)
#   cssthema-backup verify [folder]    test-restore the newest (or given) backup into a
#                                      separate database and count; leaves cssthema alone
#   (the Dutch names maak, lijst, terugzetten and controleren work too)
#
# Settings in /etc/cssthema/cssthema.env:
#   BACKUP_DIR=/var/backups/cssthema   point this at a shared folder (NFS, SMB, Proxmox bind
#                                      mount) for a copy outside the container
#   BACKUP_KEEP=14                     this many backups are kept, the oldest are removed
# After each successful backup the time is in /var/lib/cssthema/laatste-backup.
set -euo pipefail

ENV_FILE=/etc/cssthema/cssthema.env
APP_DIR=@APP_DIR@
DATA_DIR=/var/lib/cssthema
STANDAARD_BACKUP_DIR=/var/backups/cssthema

die() { printf 'cssthema-backup: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run this as root"
[ -r "$ENV_FILE" ] || die "$ENV_FILE not found"
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a
BACKUP_DIR=${BACKUP_DIR:-$STANDAARD_BACKUP_DIR}
BACKUP_KEEP=${BACKUP_KEEP:-14}
case $BACKUP_KEEP in '' | *[!0-9]*) die "BACKUP_KEEP must be a number" ;; esac
[ "$BACKUP_KEEP" -ge 1 ] || die "BACKUP_KEEP must be at least 1"

psql_admin() { runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 "$@"; }

# De laatste migratie(s) van de code in APP_DIR: revisies die geen down_revision van een
# andere zijn. Daarop moet een teruggezette database staan, anders migreert de api hem bij
# het starten naar een ander schema (of start hij niet).
code_heads() {
    local versions=$APP_DIR/backend/migrations/versions revs downs rev
    revs=$(sed -n 's/^revision[^=]*= *"\([^"]*\)".*/\1/p' "$versions"/*.py)
    downs=$(sed -n 's/^down_revision[^=]*= *"\([^"]*\)".*/\1/p' "$versions"/*.py)
    for rev in $revs; do
        case $'\n'"$downs"$'\n' in *$'\n'"$rev"$'\n'*) ;; *) echo "$rev" ;; esac
    done
}

tmp=  # globaal: de EXIT-trap draait na het einde van maak(), waar een `local` al weg is
opruimen() { if [ -n "$tmp" ]; then rm -rf -- "$tmp"; fi; }
trap opruimen EXIT

maak() {
    local label=${1:-handmatig} prune=${2:-ja}
    case $label in *[!a-z0-9-]*) die "a label may only contain lower-case letters, digits and -" ;; esac
    local name
    name=$(date +%Y%m%d-%H%M%S)-$label
    # Alleen aanmaken als hij ontbreekt: install -d zet ook de rechten van een bestaande map,
    # en dat mag root niet op een bind mount van Proxmox (unprivileged LXC) of NFS.
    [ -d "$BACKUP_DIR" ] || install -d -m 0700 "$BACKUP_DIR"
    if [ "$BACKUP_DIR" != "$STANDAARD_BACKUP_DIR" ] &&
        [ "$(stat -c %d "$BACKUP_DIR")" = "$(stat -c %d /)" ]; then
        echo "cssthema-backup: note: $BACKUP_DIR is not a separate mount (NFS, SMB, bind mount), so the backup stays inside the container. Is the share mounted?" >&2
    fi
    # Halve back-ups van een vorige, afgebroken run (bevatten ook cssthema.env).
    find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '.bezig-*' -mmin +60 -exec rm -rf -- {} +
    tmp=$(mktemp -d "$BACKUP_DIR/.bezig-XXXXXX")

    runuser -u postgres -- pg_dump -Fc "$POSTGRES_DB" >"$tmp/database.dump"
    tar -C "$DATA_DIR" -czf "$tmp/css-files.tar.gz" css-files
    if [ -d "$DATA_DIR/storage" ]; then
        tar -C "$DATA_DIR" -czf "$tmp/storage.tar.gz" storage
    fi
    # Bevat SECRET_KEY en het databasewachtwoord: zonder dit bestand is een terugzetting op
    # een nieuwe container lastiger. De back-upmap is daarom alleen leesbaar voor root.
    cp "$ENV_FILE" "$tmp/cssthema.env"
    # De code die nu draait (install.sh noteert die), niet wat er al binnengehaald is.
    if [ -s "$DATA_DIR/geinstalleerde-commit" ]; then
        cp "$DATA_DIR/geinstalleerde-commit" "$tmp/commit"
    else
        git -C "$APP_DIR" rev-parse HEAD >"$tmp/commit" 2>/dev/null || echo onbekend >"$tmp/commit"
    fi
    # En de migratie van de database: terugzetten vergelijkt die met de code.
    psql_admin -d "$POSTGRES_DB" -tAc "SELECT version_num FROM alembic_version" >"$tmp/revisie" 2>/dev/null ||
        echo onbekend >"$tmp/revisie"
    chmod -R go-rwx "$tmp"
    mv "$tmp" "$BACKUP_DIR/$name"
    tmp=
    date -Iseconds >"$DATA_DIR/laatste-backup"
    echo "$BACKUP_DIR/$name"

    [ "$prune" = ja ] || return 0
    # Bewaartermijn: alleen mappen die dit script maakte (beginnen met een datum).
    local old
    old=$(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '2*' | sort | head -n "-$BACKUP_KEEP")
    if [ -n "$old" ]; then
        printf '%s\n' "$old" | while IFS= read -r dir; do rm -rf -- "$dir"; done
    fi
}

lijst() {
    [ -d "$BACKUP_DIR" ] || { echo "no backups in $BACKUP_DIR yet"; return; }
    local dir commit
    find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '2*' | sort | while IFS= read -r dir; do
        commit=$(cat "$dir/commit" 2>/dev/null || echo onbekend)
        [ "$commit" = onbekend ] || commit=${commit:0:7}
        printf '%s  %s  commit %s  migration %s\n' "$(du -sh "$dir" | cut -f1)" "$dir" \
            "$commit" "$(cat "$dir/revisie" 2>/dev/null || echo ?)"
    done
    if [ -s "$DATA_DIR/laatste-backup" ]; then
        echo "last successful backup: $(cat "$DATA_DIR/laatste-backup")"
    fi
}

terugzetten() {
    local src=${1:-} yes=${2:-}
    [ -n "$src" ] || die "usage: cssthema-backup restore <folder> (see: cssthema-backup list)"
    [ -d "$src" ] || src=$BACKUP_DIR/$src
    [ -f "$src/database.dump" ] && [ -f "$src/css-files.tar.gz" ] || die "no complete backup in $src"
    local commit current revisie heads
    commit=$(cat "$src/commit" 2>/dev/null || true)
    commit=${commit:-onbekend}
    current=$(git -C "$APP_DIR" rev-parse HEAD 2>/dev/null || echo onbekend)
    # Back-ups van vóór de migratie-notitie hebben geen revisie: dan alleen op de commit.
    revisie=$(cat "$src/revisie" 2>/dev/null || true)
    heads=$(code_heads)

    echo "Restoring $src"
    echo "This replaces the database, css-files and storage. A backup of the current state is made first."
    if [ "$yes" != "-y" ]; then
        read -r -p "Type yes to continue: " answer
        case $answer in yes | ja) ;; *) die "aborted" ;; esac
    fi

    # Zonder bewaartermijn: die zou de back-up die je terugzet (de oudste) kunnen wissen.
    maak voor-terugzetten nee >/dev/null
    [ -f "$src/database.dump" ] || die "$src disappeared during the restore; nothing was changed"
    systemctl stop cssthema-api cssthema-worker

    psql_admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$POSTGRES_DB' AND pid <> pg_backend_pid()" >/dev/null
    runuser -u postgres -- dropdb --if-exists "$POSTGRES_DB"
    runuser -u postgres -- createdb -E UTF8 -T template0 --locale=C.UTF-8 --owner="$POSTGRES_USER" "$POSTGRES_DB"
    runuser -u postgres -- pg_restore --no-owner --role="$POSTGRES_USER" -d "$POSTGRES_DB" <"$src/database.dump"

    rm -rf "${DATA_DIR:?}/css-files"
    tar -C "$DATA_DIR" -xzf "$src/css-files.tar.gz"
    chown -R cssthema:cssthema "$DATA_DIR/css-files"
    if [ -f "$src/storage.tar.gz" ]; then
        rm -rf "${DATA_DIR:?}/storage"
        tar -C "$DATA_DIR" -xzf "$src/storage.tar.gz"
        chown -R cssthema:cssthema "$DATA_DIR/storage"
    fi

    # Caches legen, anders blijft de oude CSS nog even geleverd worden.
    for cli in redis-cli valkey-cli; do
        if command -v "$cli" >/dev/null; then
            "$cli" -u "$REDIS_URL" FLUSHDB >/dev/null 2>&1 || true
            break
        fi
    done
    rm -rf /var/cache/nginx/css/*
    systemctl reload nginx || true

    if ! cmp -s "$src/cssthema.env" "$ENV_FILE"; then
        echo "Note: the configuration in the backup differs from $ENV_FILE (which was not changed)."
        echo "Compare with: diff $src/cssthema.env $ENV_FILE"
    fi

    # Alleen starten als de code bij de teruggezette database past: de api migreert bij het
    # starten naar het schema van de code die er nu staat, en een nieuwere code zou de
    # teruggezette database zo meteen weer omzetten. Niet gestart: de database hoort nu bij de
    # commit van de back-up. Die noteren, want een oudere install.sh schrijft dat bestand niet,
    # en anders noemt de volgende back-up de nieuwere code bij de oude migratie.
    if [ "$commit" = onbekend ]; then
        echo onbekend >"$DATA_DIR/geinstalleerde-commit"
        echo
        echo "Data restored, not started: the backup does not know which version of the code it belongs to"
        echo "(database migration ${revisie:-unknown}; the code here is at ${heads//$'\n'/, }). Find that version"
        echo "with git -C $APP_DIR reflog and start everything with:"
        echo "  git -C $APP_DIR checkout --detach <commit> && bash $APP_DIR/deploy/debian/install.sh"
    elif { [ -n "$revisie" ] && [ "$revisie" != "$heads" ]; } || { [ -z "$revisie" ] && [ "$commit" != "$current" ]; }; then
        echo "$commit" >"$DATA_DIR/geinstalleerde-commit"
        echo
        echo "Data restored, not started. The backup belongs to another version of the code ($commit${revisie:+, database migration $revisie})."
        echo "Put that code back and start everything with:"
        echo "  git -C $APP_DIR checkout --detach $commit && bash $APP_DIR/deploy/debian/install.sh"
        echo "(Back to the latest version later: git -C $APP_DIR switch main && git -C $APP_DIR pull && bash $APP_DIR/deploy/debian/install.sh)"
    else
        systemctl start cssthema-api cssthema-worker
        echo "Restored and started."
        if [ "$commit" != "$current" ]; then
            echo "(The backup is from commit ${commit:0:7}; the code is at ${current:0:7}, with the same database schema.)"
        fi
    fi
}

# Proefterugzetting: database in een tijdelijke database, archieven lezen, rijen tellen en
# vergelijken met de live database. Een back-up die je nooit terugzette, is geen back-up.
controleren() {
    local src=${1:-} db=cssthema_controle tabel live proef verschil=0
    if [ -z "$src" ]; then
        src=$(find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '2*' 2>/dev/null | sort | tail -n 1)
        [ -n "$src" ] || die "no backups in $BACKUP_DIR yet (make one with: cssthema-backup create)"
    fi
    [ -d "$src" ] || src=$BACKUP_DIR/$src
    [ -f "$src/database.dump" ] && [ -f "$src/css-files.tar.gz" ] || die "no complete backup in $src"
    echo "Verifying $src"
    tar -tzf "$src/css-files.tar.gz" >/dev/null || die "css-files.tar.gz is damaged"
    echo "  css-files.tar.gz: $(tar -tzf "$src/css-files.tar.gz" | grep -vc '/$') files"
    if [ -f "$src/storage.tar.gz" ]; then
        tar -tzf "$src/storage.tar.gz" >/dev/null || die "storage.tar.gz is damaged"
        echo "  storage.tar.gz: $(tar -tzf "$src/storage.tar.gz" | grep -vc '/$') files"
    fi
    [ -s "$src/cssthema.env" ] || die "cssthema.env is missing from the backup"
    runuser -u postgres -- dropdb --if-exists "$db"
    runuser -u postgres -- createdb -E UTF8 -T template0 --locale=C.UTF-8 "$db"
    if ! runuser -u postgres -- pg_restore --no-owner --exit-on-error -d "$db" <"$src/database.dump" 2>"$BACKUP_DIR/.controle.log"; then
        runuser -u postgres -- dropdb --if-exists "$db"
        die "pg_restore failed, see $BACKUP_DIR/.controle.log"
    fi
    echo "  database: restored into $db, migration $(psql_admin -d "$db" -tAc 'SELECT version_num FROM alembic_version')"
    for tabel in themes theme_versions host_bindings services users audit_logs; do
        proef=$(psql_admin -d "$db" -tAc "SELECT count(*) FROM $tabel" 2>/dev/null || echo -)
        live=$(psql_admin -d "$POSTGRES_DB" -tAc "SELECT count(*) FROM $tabel" 2>/dev/null || echo -)
        printf '  %-15s backup %6s   now %6s\n' "$tabel" "$proef" "$live"
        [ "$proef" != - ] || verschil=1
    done
    runuser -u postgres -- dropdb --if-exists "$db"
    rm -f "$BACKUP_DIR/.controle.log"
    [ "$verschil" = 0 ] || die "a table is missing from the backup"
    date -Iseconds >"$DATA_DIR/laatste-controle"
    echo "The backup is usable (test restore succeeded; now = the live database, which may have grown since)."
}

cmd=${1:-maak}
case $cmd in
    # Engelse en Nederlandse namen doen hetzelfde.
    maak | create) shift || true; maak "$@" ;;
    lijst | list) lijst ;;
    terugzetten | restore) shift; terugzetten "$@" ;;
    controleren | verify) shift; controleren "$@" ;;
    -h | --help | help) sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//' ;;
    *) maak "$cmd" ;;
esac
