"""Maakt de JS-effecten van cssthema: themes/effecten/eff-<naam>.js.

Elk effect staat in scripts/themes/effecten/<naam>.js (een commentaar met de uitleg en een
functie die de definitie teruggeeft); de kern die alle effecten delen (canvas, muis, lus,
prefers-reduced-motion, kleuren uit de tokens van het thema) staat in kern.js. Dit script
plakt per effect de kern erachter tot één script dat op zichzelf werkt, zodat je op de pagina
Hosts per host alleen de effecten koppelt die je wil. `--check` controleert dat de bestanden
up-to-date zijn (CI).

    python scripts/themes/effecten.py [--check]
"""

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BRON = ROOT / "scripts" / "themes" / "effecten"
TARGET = ROOT / "themes" / "effecten"

KOP = re.compile(r"\A/\*(?P<uitleg>.*?)\*/\s*(?P<code>function \(\) \{.*\})\s*\Z", re.S)


def inspring(tekst: str, n: int = 2) -> str:
    return "\n".join((" " * n + regel) if regel.strip() else "" for regel in tekst.splitlines())


def kern() -> str:
    """kern.js zonder het commentaarblok bovenaan (dat is uitleg voor wie een effect schrijft)."""
    regels = (BRON / "kern.js").read_text().splitlines()
    while regels and (regels[0].startswith("//") or not regels[0].strip()):
        regels.pop(0)
    return "\n".join(regels)


def effecten() -> dict[str, tuple[str, str]]:
    """Naam → (uitleg, code) van elk effect in BRON."""
    out: dict[str, tuple[str, str]] = {}
    for pad in sorted(BRON.glob("*.js")):
        if pad.name == "kern.js":
            continue
        m = KOP.match(pad.read_text())
        if not m:
            raise SystemExit(f"{pad.name}: verwacht /* uitleg */ gevolgd door function () {{ ... }}")
        uitleg = "\n".join(
            regel.strip().removeprefix("*").strip() for regel in m["uitleg"].strip().splitlines()
        )
        out[pad.stem] = (uitleg, m["code"])
    return out


def render(naam: str, uitleg: str, code: str, kerncode: str) -> str:
    tekst = " ".join(uitleg.split())
    woorden = tekst.split(" ")
    regels: list[str] = []
    regel = ""
    for woord in woorden:
        if len(regel) + len(woord) + 1 > 92:
            regels.append(regel)
            regel = woord
        else:
            regel = f"{regel} {woord}".strip()
    if regel:
        regels.append(regel)
    kop = [
        "/*",
        f" * eff-{naam}.js - effect van cssthema",
        " *",
        *(f" * {r}" for r in regels),
        " *",
        " * Laden: op de pagina Hosts als script bij een host, los van de thema's (CSS) en naast",
        " * algemeen.js (het netwerk blijft). Meer dan één effect per host kan.",
        f" * Uit: :root {{ --eff-{naam}: 0; }} (dit effect) of :root {{ --eff: none; }} (alle effecten).",
        " * Kleur: het accent van de kleurvariant (alg-var-*, eigen-var-*), anders de eigen kleur van",
        " * het effect; zelf kiezen met --eff-kleur en --eff-kleur-2 (r, g, b). Verder --eff-dichtheid",
        f" * en --eff-snelheid (0.1 tot 3, ook per effect: --eff-{naam}-dichtheid) en --eff-zicht",
        f" * (doorzichtigheid van de laag, 0 tot 1; ook --eff-{naam}-zicht).",
        " * Bij prefers-reduced-motion één stilstaand beeld (of niets). Draait niet in iframes, en",
        " * staat stil als het tabblad verborgen is of de app het hele venster bedekt.",
        " *",
        f" * Gemaakt met scripts/themes/effecten.py uit scripts/themes/effecten/kern.js en {naam}.js;",
        " * pas die aan, niet dit bestand.",
        " */",
    ]
    lichaam = [
        "(function () {",
        '  "use strict";',
        "",
        f'  var BESTAND = "eff-{naam}";',
        "  var DEFS = {};",
        "",
        f"  DEFS[{naam!r}] = " + inspring(code).lstrip() + ";",
        "",
        inspring(kerncode),
        "})();",
        "",
    ]
    return "\n".join(kop + lichaam).replace(f"DEFS[{naam!r}]", f'DEFS["{naam}"]')


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="alleen controleren (CI)")
    args = parser.parse_args()
    kerncode = kern()
    expected = {
        f"eff-{naam}.js": render(naam, uitleg, code, kerncode)
        for naam, (uitleg, code) in effecten().items()
    }
    if args.check:
        stale = [
            n
            for n, text in expected.items()
            if not (TARGET / n).is_file() or (TARGET / n).read_text() != text
        ]
        extra = sorted(p.name for p in TARGET.glob("eff-*.js") if p.name not in expected)
        if stale or extra:
            print(f"verouderd: {stale}, overbodig: {extra}", file=sys.stderr)
            print("Draai: python scripts/themes/effecten.py", file=sys.stderr)
            return 1
        return 0
    TARGET.mkdir(parents=True, exist_ok=True)
    for old in TARGET.glob("eff-*.js"):
        if old.name not in expected:
            old.unlink()
    for filename, text in expected.items():
        (TARGET / filename).write_text(text)
        print(f"{filename}: {len(text)} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
