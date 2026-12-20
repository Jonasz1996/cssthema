"""nginx geeft de Host mét poort door aan de api.

De CSRF-controle (`require_same_origin`) vergelijkt de `Origin` van een POST met de `Host`. Bij
directe toegang via `http://<ip>:<poort>` stuurt de browser `Origin: http://<ip>:<poort>`; met
`proxy_set_header Host $host` (zonder poort) kwam daar `<ip>` aan en faalde het inloggen.
"""

import re
from pathlib import Path

ROOT = Path(__file__).parents[3]
SNIPPET = ROOT / "docker/nginx/snippets/proxy-api.conf"


def test_host_is_forwarded_with_its_port() -> None:
    directives = [
        line.strip()
        for line in SNIPPET.read_text().splitlines()
        if not line.lstrip().startswith("#")
    ]
    host = [line for line in directives if line.startswith("proxy_set_header Host")]
    assert len(host) == 1, host
    assert re.fullmatch(r"proxy_set_header Host\s+\$http_host;", host[0]), host[0]
