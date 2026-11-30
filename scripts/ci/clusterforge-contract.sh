#!/bin/sh
# Wat de ClusterForge-template "cssthema (HA)" 1.0.0 (internal/templates/builtin/cssthema in
# github.com/Jonasz1996/ClusterForge, cssthema-ctl.sh) van deze repo verwacht. Faalt dit, dan
# breekt "bouwen" of "nginx" op een clusternode: pas eerst de template in ClusterForge aan.
# Gebruik: sh scripts/ci/clusterforge-contract.sh (vanuit de root van de repo)
set -eu
fout=0
nee() { echo "clusterforge-contract: $*" >&2; fout=1; }

for f in deploy/debian/install.sh backend/uv.lock backend/alembic.ini frontend/pnpm-lock.yaml \
    docker/nginx/conf.d/cssthema.conf \
    docker/nginx/entrypoint/40-cssthema-real-ip.sh \
    docker/nginx/entrypoint/41-cssthema-dashboard-host.sh; do
    [ -s "$f" ] || nee "$f ontbreekt"
done
ls docker/nginx/snippets/*.conf >/dev/null 2>&1 || nee "geen docker/nginx/snippets/*.conf"

# bouwen: uv-versie uit install.sh, migraties met `revision = "…"`.
grep -q '^UV_VERSION="[^"]*"' deploy/debian/install.sh || nee 'install.sh heeft geen regel UV_VERSION="..."'
grep -qsE '^revision[^=]*= *"' backend/migrations/versions/*.py || nee 'migraties zonder revision = "..."'

# nginx: deze vier regels vervangt cssthema-ctl.sh met sed.
for pattern in 'server api:8000 resolve;' 'root /usr/share/nginx/html;' \
    'include /etc/nginx/snippets/' 'listen 8081;'; do
    grep -qF "$pattern" docker/nginx/conf.d/cssthema.conf || nee "cssthema.conf mist '$pattern'"
done

# De entrypoint-scripts schrijven naar het pad uit deze variabelen.
grep -q CSSTHEMA_REAL_IP_CONF docker/nginx/entrypoint/40-cssthema-real-ip.sh || nee "40-cssthema-real-ip.sh kent CSSTHEMA_REAL_IP_CONF niet meer"
grep -q CSSTHEMA_DASHBOARD_HOST_CONF docker/nginx/entrypoint/41-cssthema-dashboard-host.sh || nee "41-cssthema-dashboard-host.sh kent CSSTHEMA_DASHBOARD_HOST_CONF niet meer"

# Units: uvicorn cssthema.main:app en arq cssthema.worker.WorkerSettings, /readyz als check.
grep -q '^app = ' backend/src/cssthema/main.py || nee "cssthema.main:app bestaat niet meer"
grep -q '^class WorkerSettings' backend/src/cssthema/worker.py || nee "cssthema.worker.WorkerSettings bestaat niet meer"
grep -q '"/readyz"' backend/src/cssthema/api/health.py || nee "/readyz bestaat niet meer"
grep -q 'geinstalleerde-commit' deploy/debian/install.sh || nee "install.sh schrijft geinstalleerde-commit niet meer"

[ "$fout" = 0 ] && echo "clusterforge-contract: ok"
exit "$fout"
