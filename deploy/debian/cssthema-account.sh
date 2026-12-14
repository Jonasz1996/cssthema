#!/usr/bin/env bash
# cssthema-account: manage the local accounts of the dashboard (AUTH_MODE=lokaal).
# deploy/debian/install.sh installs this as /usr/local/sbin/cssthema-account.
#
#   cssthema-account new <email> [--role admin|editor|viewer]  account with a one-time password
#   cssthema-account reset <email>        one-time password, MFA cleared, all sessions signed out
#   cssthema-account list                 all accounts
#   cssthema-account disable <email> / enable <email>
# The Dutch names (nieuw, lijst, uitschakelen, inschakelen, --rol, --naam) keep working.
set -euo pipefail

ENV_FILE=/etc/cssthema/cssthema.env
VENV=@VENV@

[ "$(id -u)" -eq 0 ] || { echo "cssthema-account: draai dit als root" >&2; exit 1; }
[ -r "$ENV_FILE" ] || { echo "cssthema-account: $ENV_FILE niet gevonden" >&2; exit 1; }
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a
exec "$VENV/bin/cssthema-account" "$@"
