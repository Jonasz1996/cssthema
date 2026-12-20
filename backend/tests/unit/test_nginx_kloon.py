"""nginx levert /kloon/ (Services, Kloon met je browser) met eigen koppen.

Het venster `/kloon/ontvang.html` wordt geopend vanaf de pagina van een app en krijgt de
vastgelegde pagina via `postMessage`. Met de `Cross-Origin-Opener-Policy: same-origin` van de
rest van het dashboard is `window.opener` daar leeg en komt er niets aan; daarom heeft deze
location haar eigen koppen. Het gedrag zelf is getest in een echte browser; hier de configuratie.
"""

import re
from pathlib import Path

ROOT = Path(__file__).parents[3]
CONF = ROOT / "docker/nginx/conf.d/cssthema.conf"
SNIPPETS = ROOT / "docker/nginx/snippets"
PUBLIC = ROOT / "frontend/public/kloon"


def kloon_location() -> str:
    match = re.search(r"\n    location \^~ /kloon/ \{\n(.*?)\n    \}\n", CONF.read_text(), re.S)
    assert match, "location ^~ /kloon/ ontbreekt in cssthema.conf"
    return match.group(1)


def headers(name: str) -> dict[str, str]:
    """De `add_header`-regels van een snippet (naam in kleine letters → waarde)."""
    found = re.findall(r'^add_header (\S+) "([^"]*)" always;$', (SNIPPETS / name).read_text(), re.M)
    return {key.lower(): value for key, value in found}


def test_kloon_is_only_served_on_the_dashboard_host() -> None:
    location = kloon_location()
    guard = location.index("if ($ct_dashboard_host = 0) {")
    assert "return 404;" in location[guard : guard + 80]
    assert guard < location.index("try_files $uri =404;")
    # Een prefix met `^~` gaat vóór de regex-locations voor `.js` en `.css` (thema-scripts uit
    # css-files, en "elke andere .js is een 404").
    conf = CONF.read_text()
    assert conf.index("location ^~ /kloon/") < conf.index(r"location ~ \.js$")


def test_kloon_has_its_own_headers_without_the_opener_policy() -> None:
    location = kloon_location()
    assert "include /etc/nginx/snippets/kloon-headers.conf;" in location
    assert "security-headers.conf" not in location and "dashboard-csp.conf" not in location
    kloon = headers("kloon-headers.conf")
    assert "cross-origin-opener-policy" not in kloon
    # Al het andere van security-headers.conf blijft (Referrer-Policy is strenger).
    general = headers("security-headers.conf")
    assert general.pop("cross-origin-opener-policy") == "same-origin"
    assert kloon.pop("referrer-policy") == "no-referrer"
    general.pop("referrer-policy")
    for name, value in general.items():
        assert kloon[name] == value, name
    assert kloon["cache-control"] == "no-cache"


def test_kloon_csp_allows_only_its_own_files_and_the_api() -> None:
    csp = dict(
        part.strip().split(" ", 1)
        for part in headers("kloon-headers.conf")["content-security-policy"].split(";")
    )
    assert csp == {
        "default-src": "'none'",
        "script-src": "'self'",
        "style-src": "'self'",
        "img-src": "'self' data:",
        "connect-src": "'self'",
        "base-uri": "'none'",
        "form-action": "'none'",
        "frame-ancestors": "'none'",
    }


def test_the_receiver_page_needs_no_inline_script_or_style() -> None:
    """De CSP hierboven laat geen inline script of stijl toe: de pagina heeft er dan ook geen."""
    html = (PUBLIC / "ontvang.html").read_text()
    assert re.findall(r"<script\b[^>]*>", html) == ['<script src="/kloon/ontvang.js">']
    assert "<style" not in html and " style=" not in html
    assert not re.search(r"\son[a-z]+=", html)
    assert '<link rel="stylesheet" href="/kloon/ontvang.css" />' in html
    for name in ("pagina.js", "bladwijzer.js", "ontvang.js", "ontvang.css"):
        assert (PUBLIC / name).is_file(), name
