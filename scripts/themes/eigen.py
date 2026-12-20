"""Converteert de gedeelde stijl naar de eigen projecten: themes/eigen/eigen-<project>.css.

Twee soorten bronnen in scripts/themes/eigen/:

- stijlen/<stijl>/: hoe het eruitziet, voor alle projecten hetzelfde.
  tokens.css  de --eigen-*-tokens (kleuren, glas, schaduw, radius ...); een kleurvariant
              (eigen-var-*.css uit varianten.py) overschrijft later alleen die tokens.
  basis.css   wat elk project krijgt: achtergrond, muisgloed, selectie.
  rollen.css  bouwstenen per soort element: `@rol glas { ... }`, `@rol knop { ... }`, ...
- projecten/<project>.css: de elementen van één app. Gewone CSS met de selectors en variabelen
  van die app, plus drie aanwijzingen die dit script invult:
  `@tokens;` en `@basis;` (op een eigen regel) en `@rol <naam>;` binnen een regel.

Gebruik:
- Nieuwe GUI in een app (andere classes): pas projecten/<project>.css aan en draai dit script.
- Nieuwe stijl voor alle projecten: maak stijlen/<nieuw>/ met dezelfde rollen en draai
  `--stijl <nieuw>`; alle eigen thema's krijgen die stijl. Kleuren blijven uit varianten.py.

    python scripts/themes/eigen.py [--stijl glas] [--uit MAP] [--check]

`--check` controleert dat themes/eigen/ klopt met de bronnen (CI); `--uit` schrijft naar een
andere map, om een nieuwe stijl eerst te bekijken.
"""

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BRON = ROOT / "scripts" / "themes" / "eigen"
TARGET = ROOT / "themes" / "eigen"
STANDAARD = "glas"

ROL_DEF = re.compile(r"^@rol ([a-z0-9-]+) \{\n(.*?)^\}\n", re.M | re.S)
ROL_GEBRUIK = re.compile(r"^([ \t]*)@rol ([a-z0-9-]+);\n", re.M)


class BronFout(Exception):
    pass


def lees_stijl(naam: str) -> tuple[str, str, dict[str, list[str]]]:
    """(tokens, basis, rollen) van een stijl; rollen als declaratieregels zonder inspringing."""
    map_ = BRON / "stijlen" / naam
    if not map_.is_dir():
        raise BronFout(f"stijl {naam!r} bestaat niet ({map_})")
    tokens = (map_ / "tokens.css").read_text()
    basis = (map_ / "basis.css").read_text()
    rollen: dict[str, list[str]] = {}
    for m in ROL_DEF.finditer((map_ / "rollen.css").read_text()):
        rollen[m.group(1)] = [regel.strip() for regel in m.group(2).splitlines() if regel.strip()]
    return tokens, basis, rollen


def render(sjabloon: str, project: str, tokens: str, basis: str, rollen: dict[str, list[str]]) -> str:
    def rol(m: re.Match[str]) -> str:
        inspring, naam = m.group(1), m.group(2)
        if naam not in rollen:
            raise BronFout(f"{project}: onbekende rol {naam!r}")
        return "".join(f"{inspring}{regel}\n" for regel in rollen[naam])

    tekst = ROL_GEBRUIK.sub(rol, sjabloon)
    tekst = re.sub(r"^@tokens;\n", lambda _: tokens, tekst, flags=re.M)
    tekst = re.sub(r"^@basis;\n", lambda _: basis, tekst, flags=re.M)
    if "@rol " in tekst or "@tokens;" in tekst or "@basis;" in tekst:
        raise BronFout(f"{project}: aanwijzing niet op een eigen regel")
    return tekst


def bouw(stijl: str) -> dict[str, str]:
    tokens, basis, rollen = lees_stijl(stijl)
    return {
        f"eigen-{pad.stem}.css": render(pad.read_text(), pad.stem, tokens, basis, rollen)
        for pad in sorted((BRON / "projecten").glob("*.css"))
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stijl", default=STANDAARD, help=f"map in stijlen/ (standaard {STANDAARD})")
    parser.add_argument("--uit", type=Path, default=TARGET, help="doelmap (standaard themes/eigen)")
    parser.add_argument("--check", action="store_true", help="alleen controleren (CI)")
    args = parser.parse_args()
    try:
        expected = bouw(args.stijl)
    except BronFout as exc:
        print(f"fout: {exc}", file=sys.stderr)
        return 1
    if args.check:
        stale = [
            n
            for n, text in expected.items()
            if not (args.uit / n).is_file() or (args.uit / n).read_text() != text
        ]
        if stale:
            print(f"verouderd: {stale}", file=sys.stderr)
            print("Draai: python scripts/themes/eigen.py", file=sys.stderr)
            return 1
        return 0
    args.uit.mkdir(parents=True, exist_ok=True)
    for filename, text in expected.items():
        (args.uit / filename).write_text(text)
        print(f"{filename}: {len(text)} bytes (stijl {args.stijl})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
