#!/usr/bin/env bash
# Zet een release klaar op een eigen branch, zonder te taggen of te publiceren:
#
#   bash scripts/release/voorbereiden.sh 0.9.0
#
# - zet het versienummer in backend/pyproject.toml, backend/src/cssthema/__init__.py,
#   backend/uv.lock (pakket cssthema) en frontend/package.json;
# - maakt van "## [Unreleased]" in CHANGELOG.md "## [<versie>] - <datum>" (met daarin ook het
#   oudere blok "## [Nog niet uitgebracht]") en zet er een lege "## [Unreleased]" boven;
# - controleert dat docs/releases/v<versie>.md (de releasenotities) bestaat.
#
# Daarna: commit, PR, merge naar main. Jonas publiceert de release v<versie> zelf in de
# webinterface van GitHub (tekst uit docs/releases/v<versie>.md); de workflow Release bouwt
# dan de images.
set -euo pipefail

versie="${1:-}"
printf '%s' "$versie" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$' ||
    { echo "gebruik: $0 <versie>, bv. 0.9.0" >&2; exit 2; }
cd "$(dirname "$0")/../.."
[ -f "docs/releases/v$versie.md" ] ||
    { echo "docs/releases/v$versie.md ontbreekt: schrijf eerst de releasenotities" >&2; exit 1; }
grep -q "^## \[$versie\]" CHANGELOG.md && { echo "CHANGELOG.md heeft al [$versie]" >&2; exit 1; }

sed -i "s/^version = \".*\"/version = \"$versie\"/" backend/pyproject.toml
sed -i "s/^__version__ = \".*\"/__version__ = \"$versie\"/" backend/src/cssthema/__init__.py
awk -v v="$versie" '
    prev == "name = \"cssthema\"" && /^version = / { print "version = \"" v "\""; prev = $0; next }
    { print; prev = $0 }
' backend/uv.lock > backend/uv.lock.nieuw && mv backend/uv.lock.nieuw backend/uv.lock
tmp=$(mktemp)
jq --arg v "$versie" '.version = $v' frontend/package.json > "$tmp" && mv "$tmp" frontend/package.json

datum=$(date -u +%F)
awk -v v="$versie" -v d="$datum" '
    /^## \[Unreleased\]/ { print; print ""; print "## [" v "] - " d; next }
    /^## \[Nog niet uitgebracht\]/ { skip = 1; next }
    skip && /^### / { skip = 0 }
    skip { next }
    { print }
' CHANGELOG.md > CHANGELOG.md.nieuw && mv CHANGELOG.md.nieuw CHANGELOG.md

echo "Klaar voor $versie. Controleer met: git diff --stat"
