"""Maakt het kleurenblok van themes/apps/alg-zabbix.css uit Zabbix' eigen thema's.

Zabbix (7.0 tot 8.0) heeft amper CSS-variabelen: elk thema (blue-theme.css, dark-theme.css)
is een volledige stylesheet met vaste kleuren. Wie in Zabbix het thema "Blue" (standaard)
kiest, krijgt witte widgets; een thema dat alleen de kaders donker maakt, geeft dan een
mengsel van donker en wit met lichtgrijze tekst op wit (de klacht van 1/12).

Dit script vergelijkt beide stylesheets en houdt per selector alleen de kleurdeclaraties
over waarin "Dark" van "Blue" verschilt, met de kleuren van Dark omgezet naar de grijze
stijl van het algemene thema (blauwe accenten worden grijs, statuskleuren blijven). Zo is
Zabbix donker en leesbaar, wat de gebruiker ook kiest (Blue, Dark of systeemstandaard).
Ernstkleuren (Disaster ... Not classified) stelt Zabbix zelf in per installatie; die
staan niet in deze bestanden en blijven dus ongemoeid.

Gebruik (de css-bestanden uit /usr/share/zabbix/assets/styles/ van een Zabbix-frontend):

    python scripts/themes/zabbix_donker.py 7.0/blue-theme.css 7.0/dark-theme.css \
        7.4/blue-theme.css 7.4/dark-theme.css 8.0/blue-theme.css 8.0/dark-theme.css

Per paar (één Zabbix-versie, oudste eerst) komen de verschillen in één blok; zo werkt het
thema op 7.0 LTS, 7.4 en 8.0. Het blok in de repo is gemaakt met 7.0.32, 7.4.16 en 8.0.0.

Het blok tussen de merktekens in themes/apps/alg-zabbix.css wordt vervangen.
`--check` meldt alleen of het blok overeenkomt (geen bestanden gewijzigd).
"""

from __future__ import annotations

import argparse
import colorsys
import re
import sys
from pathlib import Path

DOEL = Path(__file__).resolve().parents[2] / "themes" / "apps" / "alg-zabbix.css"
BEGIN = "/* >>> zabbix_donker.py: gegenereerd, niet met de hand aanpassen >>> */"
EINDE = "/* <<< zabbix_donker.py <<< */"

KLEUR_EIGENSCHAPPEN = re.compile(
    r"^(color|background(-color|-image)?|border(-(top|right|bottom|left))?(-color)?|"
    r"outline(-color)?|box-shadow|text-shadow|fill|stroke|caret-color|"
    r"text-decoration-color|column-rule-color|scrollbar-color)$"
)
KLEUR = re.compile(r"#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)")

# Zabbix' blauwe accenten en de blauwgrijze knoppen naar de grijstinten van alg-kern.
VAST = {
    "#4796c4": "#c4c4c4",  # links, actieve tab, focus
    "#0275b8": "#9a9a9a",
    "#69808d": "#6a6a6a",  # knop (wit erop 5.4:1)
    "#768d99": "#7a7a7a",  # knop hover
    "#5e737e": "#5e5e5e",
    "#1f2c33": "#222222",
    # Dark's PROBLEM-rood (#ff3333) haalt 3.6:1 op de rijen: iets zachter rood (5:1)
    "#ff3333": "#ff6b6b",
}


# alleen voor tekstkleur (color): Dark's grijze bijtekst (h3, sup, .grey, kolomkoppen)
# haalt maar 3:1; als achtergrond of rand blijven ze zoals in Dark
TEKST = {
    "#737373": "#a3a3a3",
    "#525252": "#757575",  # uitgeschakelde labels: zichtbaar, maar duidelijk uit
}


def _parse_kleur(tekst: str) -> tuple[float, float, float, float | None] | None:
    tekst = tekst.strip().lower()
    if tekst.startswith("#"):
        h = tekst[1:]
        if len(h) in (3, 4):
            h = "".join(c * 2 for c in h)
        if len(h) not in (6, 8):
            return None
        r, g, b = (int(h[i : i + 2], 16) for i in (0, 2, 4))
        a = int(h[6:8], 16) / 255 if len(h) == 8 else None
        return r, g, b, a
    m = re.match(r"rgba?\(([^)]*)\)", tekst)
    if not m:
        return None
    delen = [d.strip() for d in m.group(1).split(",")]
    try:
        r, g, b = (float(d) for d in delen[:3])
        a = float(delen[3]) if len(delen) > 3 else None
    except ValueError:
        return None
    return r, g, b, a


def zet_om(kleur: str, tekst: bool = False) -> str:
    """Eén kleur van Zabbix Dark naar de grijze stijl; statuskleuren blijven."""
    sleutel = kleur.lower()
    if tekst and sleutel in TEKST:
        return TEKST[sleutel]
    if sleutel in VAST:
        return VAST[sleutel]
    p = _parse_kleur(kleur)
    if p is None:
        return kleur
    r, g, b, a = p
    h, _l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    tint = h * 360
    blauwig = 180 <= tint <= 250
    # grijzen met een blauwe zweem (Dark heeft #2a353a, #454f55 ...) en het blauwe accent
    if s < 0.3 or (blauwig and s < 0.75 and (r, g, b) != (0, 38, 142)):
        grijs = round(0.299 * r + 0.587 * g + 0.114 * b)
        if a is None:
            return f"#{grijs:02x}{grijs:02x}{grijs:02x}"
        return f"rgba({grijs}, {grijs}, {grijs}, {a:g})"
    return kleur


def _blokken(css: str, prefix: str = ""):
    """Geeft (context, selector, declaraties) voor elke regel; @media wordt context."""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)
    i, n = 0, len(css)
    while i < n:
        open_ = css.find("{", i)
        if open_ == -1:
            return
        kop = css[i:open_].strip()
        # einde van dit blok zoeken (geneste accolades tellen)
        diepte, j = 1, open_ + 1
        while j < n and diepte:
            if css[j] == "{":
                diepte += 1
            elif css[j] == "}":
                diepte -= 1
            j += 1
        inhoud = css[open_ + 1 : j - 1]
        kop = re.sub(r"^@charset[^;]*;", "", kop).strip()
        if kop.startswith(("@media", "@supports")):
            yield from _blokken(inhoud, prefix + kop + " ")
        elif kop.startswith("@"):
            pass  # @keyframes, @font-face: geen kleuren die we willen
        else:
            yield prefix.strip(), " ".join(kop.split()), inhoud
        i = j


def _declaraties(inhoud: str) -> dict[str, str]:
    uit: dict[str, str] = {}
    for deel in inhoud.split(";"):
        if ":" not in deel:
            continue
        eig, waarde = deel.split(":", 1)
        eig = eig.strip().lower()
        # 8.0 zet een deel van zijn kleuren in variabelen (--details-panel-background-color ...)
        if KLEUR_EIGENSCHAPPEN.match(eig) or (eig.startswith("--") and KLEUR.search(waarde)):
            uit[eig] = " ".join(waarde.split())
    return uit


def _index(css: str) -> dict[tuple[str, str], dict[str, str]]:
    idx: dict[tuple[str, str], dict[str, str]] = {}
    for ctx, sel, inhoud in _blokken(css):
        idx.setdefault((ctx, sel), {}).update(_declaraties(inhoud))
    return idx


def maak_blok(paren: list[tuple[str, str]]) -> str:
    """Eén blok voor meerdere Zabbix-versies: per selector de verschillen, nieuwste wint."""
    alle: dict[tuple[str, str], dict[str, str]] = {}
    for blauw, donker in paren:
        b, d = _index(blauw), _index(donker)
        for sleutel, decl in d.items():
            verschil = {k: v for k, v in decl.items() if b.get(sleutel, {}).get(k) != v}
            if verschil:
                alle.setdefault(sleutel, {}).update(verschil)
    per_ctx: dict[str, list[str]] = {}
    for (ctx, sel), verschil in alle.items():
        regels = "".join(
            f"  {k}: {KLEUR.sub(lambda m, k=k: zet_om(m.group(0), k == 'color'), v)};\n"
            for k, v in verschil.items()
        )
        # zelfde selector als Zabbix: deze stylesheet laadt later en wint dus
        selectors = ",\n".join(_splits(sel))
        per_ctx.setdefault(ctx, []).append(f"{selectors} {{\n{regels}}}\n")
    uit = [BEGIN, ""]
    for ctx, regels in per_ctx.items():
        if ctx:
            uit.append(f"{ctx} {{")
            uit.extend(regels)
            uit.append("}")
        else:
            uit.extend(regels)
    uit.append(EINDE)
    return "\n".join(uit)


def _splits(sel: str) -> list[str]:
    delen, diepte, huidig = [], 0, ""
    for c in sel:
        if c in "([":
            diepte += 1
        elif c in ")]":
            diepte -= 1
        if c == "," and diepte == 0:
            delen.append(huidig.strip())
            huidig = ""
        else:
            huidig += c
    if huidig.strip():
        delen.append(huidig.strip())
    return delen


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument(
        "css", type=Path, nargs="+", help="paren blue-theme.css dark-theme.css, oudste versie eerst"
    )
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    if len(args.css) % 2:
        ap.error("geef de bestanden per paar: blue-theme.css dark-theme.css")
    teksten = [p.read_text(encoding="utf-8") for p in args.css]
    blok = maak_blok(list(zip(teksten[0::2], teksten[1::2], strict=True)))
    tekst = DOEL.read_text(encoding="utf-8")
    patroon = re.compile(re.escape(BEGIN) + ".*?" + re.escape(EINDE), re.DOTALL)
    if not patroon.search(tekst):
        print(f"merktekens niet gevonden in {DOEL}", file=sys.stderr)
        return 1
    nieuw = patroon.sub(lambda _m: blok, tekst)
    if args.check:
        if nieuw != tekst:
            print("alg-zabbix.css: kleurenblok verouderd; draai zabbix_donker.py", file=sys.stderr)
            return 1
        return 0
    DOEL.write_text(nieuw, encoding="utf-8")
    print(f"{DOEL}: {blok.count('{')} regels in het kleurenblok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
