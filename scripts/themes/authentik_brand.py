"""Maakt de Authentik-blueprint voor het loginscherm (R2-10).

Uitvoer: themes/pakket/authentik/cssthema-brand-blueprint.yaml (zit ook in het themapakket).

Authentik tekent zijn loginscherm in shadow DOM; alleen de *Custom CSS* van een brand komt daar
in. Deze blueprint zet `themes/huisstijl/hs-authentik.css` in die Custom CSS (veld
`branding_custom_css`, Authentik 2025.4 of nieuwer), zodat het loginscherm meteen de huisstijl
heeft. Hij past alleen dat veld aan; de rest van de brand (titel, logo, flows) blijft.

`--check` controleert dat de blueprint up-to-date is met de CSS (CI).

    python scripts/themes/authentik_brand.py [--check]
"""

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "themes" / "huisstijl" / "hs-authentik.css"
TARGET = ROOT / "themes" / "pakket" / "authentik" / "cssthema-brand-blueprint.yaml"

HEADER = """\
# Authentik-blueprint voor cssthema (backlog R2-10): de huisstijl op het loginscherm.
# Zet de CSS van themes/huisstijl/hs-authentik.css in de Custom CSS van een brand
# (standaard de brand "authentik-default"). Alleen dat veld verandert; titel, logo en flows
# blijven zoals ze zijn. Voor Authentik 2025.4 of nieuwer.
# Een andere brand? Pas de regel brand_domain hieronder aan vóór je de blueprint laadt
# (het veld Domain van die brand bij System > Brands).
# Uitleg: docs/ops/authentik-login.md, "Het loginscherm in de huisstijl".
#
# GEMAAKT DOOR scripts/themes/authentik_brand.py: niet met de hand aanpassen.
version: 1
metadata:
  name: cssthema-huisstijl
  labels:
    blueprints.goauthentik.io/description: "cssthema: huisstijl op het loginscherm"
context:
  brand_domain: authentik-default
entries:
  - model: authentik_brands.brand
    state: present
    identifiers:
      domain: !Context brand_domain
    attrs:
      branding_custom_css: |
"""


def expected() -> str:
    css = SOURCE.read_text()
    lines = [f"        {line}" if line.strip() else "" for line in css.rstrip("\n").split("\n")]
    return HEADER + "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="alleen controleren (CI)")
    args = parser.parse_args()
    text = expected()
    if args.check:
        if not TARGET.is_file() or TARGET.read_text() != text:
            print(f"verouderd: {TARGET.relative_to(ROOT)}", file=sys.stderr)
            print("Draai: python scripts/themes/authentik_brand.py", file=sys.stderr)
            return 1
        return 0
    TARGET.write_text(text)
    print(f"{TARGET.relative_to(ROOT)}: {len(text)} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
