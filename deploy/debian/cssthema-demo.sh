#!/usr/bin/env bash
# cssthema-demo: demothema's en demohosts toevoegen (verzonnen, onder demo.example.com).
# deploy/debian/install.sh installeert dit als /usr/local/sbin/cssthema-demo.
#
#   cssthema-demo            toevoegen wat ontbreekt
#   cssthema-demo --list     alleen tonen (ook: --lijst; --reset of --opnieuw wist eerst de demodata)
set -euo pipefail

ENV_FILE=/etc/cssthema/cssthema.env
VENV=@VENV@

[ "$(id -u)" -eq 0 ] || { echo "cssthema-demo: draai dit als root" >&2; exit 1; }
[ -r "$ENV_FILE" ] || { echo "cssthema-demo: $ENV_FILE niet gevonden" >&2; exit 1; }
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a
exec "$VENV/bin/cssthema-demo" "$@"
