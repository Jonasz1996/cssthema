#!/usr/bin/env python3
"""Zet het vastlegscript van het dashboard in vastleggen.py.

`frontend/public/kloon/pagina.js` is de bron: de functie die in de pagina van een app draait en
haar vastlegt (bladwijzer en console-snippet van het dashboard). `vastleggen.py` is één los
bestand dat je naar een pc kopieert, dus het draagt een kopie tussen twee merktekens.

    python3 scripts/capture/sync.py          # kopie bijwerken
    python3 scripts/capture/sync.py --check  # klopt de kopie? (ook in de tests van de backend)
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BRON = ROOT / "frontend" / "public" / "kloon" / "pagina.js"
DOEL = ROOT / "scripts" / "capture" / "vastleggen.py"
BEGIN = "# --- begin pagina.js (python3 scripts/capture/sync.py) ---\n"
EINDE = "# --- einde pagina.js ---\n"


def blok(bron: str) -> str:
    """Het stuk van vastleggen.py tussen de merktekens, voor deze inhoud van pagina.js."""
    if '"""' in bron:
        raise SystemExit(f'{BRON}: bevat """ en past zo niet in een Python-tekst')
    return f'{BEGIN}VERZAMEL_JS = r"""\n{bron.rstrip()}\n"""\n{EINDE}'


def bijgewerkt(doel: str, bron: str) -> str:
    try:
        start = doel.index(BEGIN)
        einde = doel.index(EINDE, start) + len(EINDE)
    except ValueError:
        raise SystemExit(f"{DOEL}: merktekens voor pagina.js niet gevonden") from None
    return doel[:start] + blok(bron) + doel[einde:]


def main() -> int:
    bron = BRON.read_text(encoding="utf-8")
    doel = DOEL.read_text(encoding="utf-8")
    nieuw = bijgewerkt(doel, bron)
    if "--check" in sys.argv[1:]:
        if nieuw != doel:
            print(
                "scripts/capture/vastleggen.py loopt achter op frontend/public/kloon/pagina.js: "
                "draai python3 scripts/capture/sync.py",
                file=sys.stderr,
            )
            return 1
        return 0
    if nieuw != doel:
        DOEL.write_text(nieuw, encoding="utf-8")
        print("scripts/capture/vastleggen.py bijgewerkt")
    return 0


if __name__ == "__main__":
    sys.exit(main())
