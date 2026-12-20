#!/usr/bin/env bash
# cssthema-ontdek: pagina's via hun URL importeren als diensten en snapshots (met analyse).
# deploy/debian/install.sh installeert dit als /usr/local/sbin/cssthema-ontdek.
#
#   cssthema-ontdek https://192.0.2.20:8006/            één of meer URL's
#   cssthema-ontdek --lijst /root/apps.txt [--onveilig]     per regel: URL [hostnaam] [pagina]
#   cssthema-ontdek --list /root/apps.txt [--insecure]      hetzelfde, Engelse opties
set -euo pipefail

ENV_FILE=/etc/cssthema/cssthema.env
VENV=@VENV@

[ "$(id -u)" -eq 0 ] || { echo "cssthema-ontdek: run this as root" >&2; exit 1; }
[ -r "$ENV_FILE" ] || { echo "cssthema-ontdek: $ENV_FILE not found" >&2; exit 1; }
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a
exec "$VENV/bin/cssthema-ontdek" "$@"
