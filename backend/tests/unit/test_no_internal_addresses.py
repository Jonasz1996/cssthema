"""De repo bevat geen eigen domein of interne IP's van de ontwikkelaar (publieke release, 13/12).

Voorbeelden gebruiken `example.com` en de documentatie-adressen 192.0.2.0/24 en 198.51.100.0/24
(RFC 5737); echte waarden komen uit de configuratie (env of Beheer).
"""

import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
FORBIDDEN = re.compile(r"jbogaert|192\.168\.(?:114|109|105)\.\d+", re.IGNORECASE)
# Publieke namen van de release (docsregel 14/12): de documentatiesite, de organisatie en de
# Buy me a coffee-pagina.
PUBLIC = re.compile(
    r"docs\.jbogaert\.be|jbogaert-labs|buymeacoffee\.com/jbogaertlabs", re.IGNORECASE
)
SKIP_SUFFIXES = (".png", ".jpg", ".jpeg", ".webp", ".zip", ".woff2", ".ico", ".lock")


def _tracked() -> list[Path]:
    try:
        out = subprocess.run(  # noqa: S603
            ["git", "-C", str(ROOT), "ls-files"],  # noqa: S607
            capture_output=True,
            text=True,
            check=True,
            timeout=30,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        pytest.skip("geen git-checkout")
    return [ROOT / line for line in out.splitlines() if line and not line.endswith(SKIP_SUFFIXES)]


def test_no_internal_domain_or_addresses() -> None:
    hits: list[str] = []
    for path in _tracked():
        # .release-allow is de uitzonderingslijst van de publicatiescan zelf (regex-vorm).
        if path.name in (Path(__file__).name, ".release-allow"):
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for number, line in enumerate(text.splitlines(), 1):
            if FORBIDDEN.search(PUBLIC.sub("", line)):
                hits.append(f"{path.relative_to(ROOT)}:{number}: {line.strip()[:120]}")
    assert not hits, (
        "Interne adressen in de repo (gebruik example.com of 192.0.2.x):\n" + "\n".join(hits[:30])
    )
