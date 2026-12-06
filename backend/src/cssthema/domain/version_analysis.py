"""Analyse van een versiewissel van een app (backlog V2): wat moet het thema bijwerken?

Puur (geen databank, geen netwerk). Twee vragen, met de stylesheets en HTML van de vorige en de
nieuwe versie van een pagina en de CSS van het thema:

1. **Weg uit de app** (`theme_missing`): klassen en id's die het thema stijlt, die in de vorige
   versie bestonden (HTML of CSS van de app) en in de nieuwe niet meer. Die regels van het thema
   doen niets meer.
2. **Nieuw en niet gedekt** (`uncovered`): regels uit de CSS van de app die nieuw zijn in deze
   versie, een lichte achtergrond of donkere tekst zetten en waarvan het thema geen enkele klasse
   of id kent. Dat is precies de witte tabel die na Zabbix 8 opdook.
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any

import tinycss2
from tinycss2.ast import Declaration

from cssthema.domain.theme_drift import theme_tokens

MAX_UNCOVERED = 100
MAX_MISSING = 200
LIGHT = 0.85  # relatieve luminantie vanaf waar een achtergrond "licht" is
DARK = 0.15  # tot waar tekst "donker" is

_TOKEN_RE = re.compile(r"([.#])(-?[_a-zA-Z][_a-zA-Z0-9-]*)")
_HEX_RE = re.compile(r"#([0-9a-fA-F]{3,8})\b")
_RGB_RE = re.compile(
    r"rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:[\s,/]+([\d.]+%?))?\s*\)"
)
_NAMED = {
    "white": (255, 255, 255),
    "whitesmoke": (245, 245, 245),
    "snow": (255, 250, 250),
    "ghostwhite": (248, 248, 255),
    "aliceblue": (240, 248, 255),
    "ivory": (255, 255, 240),
    "floralwhite": (255, 250, 240),
    "linen": (250, 240, 230),
    "gainsboro": (220, 220, 220),
    "black": (0, 0, 0),
}
_BACKGROUND = {"background", "background-color"}


@dataclass(frozen=True)
class UncoveredRule:
    selector: str
    property: str
    value: str
    kind: str  # "lichte_achtergrond" of "donkere_tekst"


@dataclass
class VersionAnalysis:
    theme_missing: list[str] = field(default_factory=list)
    uncovered: list[UncoveredRule] = field(default_factory=list)


def _channel(raw: str) -> float:
    if raw.endswith("%"):
        return float(raw[:-1]) * 2.55
    return float(raw)


def color(value: str) -> tuple[float, float, float, float] | None:
    """De eerste kleur in een waarde als (r, g, b, alpha); None als er geen te lezen is."""
    text = value.strip().lower()
    match = _HEX_RE.search(text)
    if match:
        digits = match.group(1)
        if len(digits) in (3, 4):
            digits = "".join(ch * 2 for ch in digits)
        if len(digits) not in (6, 8):
            return None
        alpha = int(digits[6:8], 16) / 255 if len(digits) == 8 else 1.0
        return int(digits[0:2], 16), int(digits[2:4], 16), int(digits[4:6], 16), alpha
    match = _RGB_RE.search(text)
    if match:
        r, g, b = (_channel(match.group(i)) for i in (1, 2, 3))
        raw_alpha = match.group(4)
        alpha = 1.0
        if raw_alpha:
            alpha = float(raw_alpha[:-1]) / 100 if raw_alpha.endswith("%") else float(raw_alpha)
        return r, g, b, alpha
    for word in re.findall(r"[a-z]+", text):
        if word in _NAMED:
            return (*_NAMED[word], 1.0)
    return None


def luminance(rgb: tuple[float, float, float, float]) -> float:
    """Relatieve luminantie (WCAG), 0 = zwart, 1 = wit."""

    def lin(c: float) -> float:
        c = max(0.0, min(255.0, c)) / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b, _ = rgb
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)


def _rules(css: str) -> list[tuple[str, list[tuple[str, str]]]]:
    """(selector, [(eigenschap, waarde)]) van elke gewone regel, ook binnen @media e.d."""
    out: list[tuple[str, list[tuple[str, str]]]] = []

    def walk(nodes: Iterable[Any]) -> None:
        for node in nodes:
            if node.type == "qualified-rule":
                selector = " ".join(tinycss2.serialize(node.prelude).split())
                decls = [
                    (d.lower_name, tinycss2.serialize(d.value).strip())
                    for d in tinycss2.parse_blocks_contents(
                        node.content, skip_comments=True, skip_whitespace=True
                    )
                    if isinstance(d, Declaration)
                ]
                out.append((selector, decls))
            elif node.type == "at-rule" and node.content is not None:
                walk(tinycss2.parse_blocks_contents(node.content, skip_whitespace=True))

    walk(tinycss2.parse_stylesheet(css, skip_comments=True, skip_whitespace=True))
    return out


def _tokens(selector: str) -> set[str]:
    selector = re.sub(r"\"[^\"]*\"|'[^']*'", "", selector)
    return {f"{prefix}{name}" for prefix, name in _TOKEN_RE.findall(selector)}


def _light_kind(prop: str, value: str) -> str | None:
    found = color(value)
    if found is None or found[3] < 0.5:
        return None
    if prop in _BACKGROUND and luminance(found) >= LIGHT:
        return "lichte_achtergrond"
    if prop == "color" and luminance(found) <= DARK:
        return "donkere_tekst"
    return None


def analyse(
    theme_css: str,
    old_sheets: Iterable[str],
    new_sheets: Iterable[str],
    old_classes: Iterable[str] = (),
    new_classes: Iterable[str] = (),
) -> VersionAnalysis:
    theme = theme_tokens(theme_css)
    old_rules = [rule for css in old_sheets for rule in _rules(css)]
    new_rules = [rule for css in new_sheets for rule in _rules(css)]

    old_present = {f".{name}" for name in old_classes}
    new_present = {f".{name}" for name in new_classes}
    for selector, _ in old_rules:
        old_present |= _tokens(selector)
    for selector, _ in new_rules:
        new_present |= _tokens(selector)
    missing = sorted(token for token in theme if token in old_present and token not in new_present)

    seen_old = {(sel, prop, value) for sel, decls in old_rules for prop, value in decls}
    uncovered: list[UncoveredRule] = []
    done: set[tuple[str, str, str]] = set()
    for selector, decls in new_rules:
        tokens = _tokens(selector)
        if tokens & theme:
            continue
        for prop, value in decls:
            key = (selector, prop, value)
            if key in seen_old or key in done:
                continue
            kind = _light_kind(prop, value)
            if kind is None:
                continue
            done.add(key)
            uncovered.append(UncoveredRule(selector[:300], prop, value[:200], kind))
            if len(uncovered) >= MAX_UNCOVERED:
                break
        if len(uncovered) >= MAX_UNCOVERED:
            break
    return VersionAnalysis(theme_missing=missing[:MAX_MISSING], uncovered=uncovered)


# --- V3: automatisch voorstel in de draft ---------------------------------------------------

BLOCK_START = "/* cssthema: automatisch na "
BLOCK_END = "/* /cssthema: automatisch */"
_BLOCK_RE = re.compile(re.escape(BLOCK_START) + r".*?" + re.escape(BLOCK_END) + r"\n?", re.S)
_SAFE_LABEL_RE = re.compile(r"[^A-Za-z0-9 ._+-]")

# Palet-tokens van de thema's, met een vaste terugval als het thema ze niet heeft.
FILL = {
    "lichte_achtergrond": ("background-color", "var(--alg-vlak, var(--ct-surface, #181818))"),
    "donkere_tekst": ("color", "var(--alg-tekst, var(--ct-text, #ddd))"),
}


def proposal_block(app: str, version: str, uncovered: Iterable[UncoveredRule]) -> str:
    """Het blok voor de draft: per selector de tokens die de lichte regels overschrijven.

    Leeg als er niets te dekken is. De selectors komen uit de CSS van de app; een `*/` erin kan
    het commentaar niet sluiten (alleen in de kop staat tekst van buiten, en die is gefilterd).
    """
    per_selector: dict[str, dict[str, str]] = {}
    for rule in uncovered:
        prop, value = FILL[rule.kind]
        per_selector.setdefault(rule.selector, {})[prop] = value
    if not per_selector:
        return ""
    label = _SAFE_LABEL_RE.sub("", f"{app} {version}".strip())[:80] or "app-update"
    lines = [f"{BLOCK_START}{label} */"]
    for selector, decls in per_selector.items():
        body = " ".join(f"{prop}: {value} !important;" for prop, value in decls.items())
        lines.append(f"{selector} {{ {body} }}")
    lines.append(BLOCK_END)
    return "\n".join(lines) + "\n"


def merge_block(draft_css: str, block: str) -> str:
    """Het voorstel in de draft: een vorig automatisch blok vervangen, anders achteraan."""
    if not block and not _BLOCK_RE.search(draft_css):
        return draft_css  # niets voor te stellen en geen vorig blok: de draft blijft zoals hij is
    rest = _BLOCK_RE.sub("", draft_css).rstrip()
    if not block:
        return f"{rest}\n" if rest else ""
    return f"{rest}\n\n{block}" if rest else block
