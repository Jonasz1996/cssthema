"""Z5: lint op de volledige bundel van een host (puur, zonder I/O).

Meldt wat in een stapel niet thuishoort: scanlijnen (`repeating-linear-gradient`), een
overlay over de hele pagina (`body::after`/`body::before`) en twee basisthema's tegelijk
(`algemeen` en `alg-kern`, die elk het hele scherm opmaken). Commentaar telt niet mee.
"""

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

LintCode = Literal["scanlijnen", "overlay", "dubbele_basis"]

# Twee basisthema's die elk de hele app opmaken: samen geven ze dubbele regels.
BASE_THEMES = ("algemeen", "alg-kern")

_COMMENT_RE = re.compile(r"/\*.*?\*/", re.S)
_SCANLINES_RE = re.compile(r"repeating-linear-gradient\s*\(", re.I)
_OVERLAY_SELECTOR_RE = re.compile(r"(?:^|[\s,>])body\s*::?(?:after|before)\b", re.I)
_RULE_RE = re.compile(r"([^{}]+)\{([^{}]*)\}")
_CONTENT_RE = re.compile(r"(?:^|;)\s*content\s*:\s*(?!none\b|normal\b)[^;]+", re.I)


def _has_overlay(text: str) -> bool:
    """Een regel die een pseudo-element op body maakt (`content: ...`). Een regel die zo'n
    overlay alleen wegzet (`background: none`) telt niet."""
    for selector, body in _RULE_RE.findall(text):
        if _OVERLAY_SELECTOR_RE.search(" " + selector) and _CONTENT_RE.search(body):
            return True
    return False


@dataclass(frozen=True, slots=True)
class LintFinding:
    code: LintCode
    style: str  # naam in de stapel (bij dubbele_basis: de tweede)
    detail: str


def lint_stack(styles: Sequence[str], contents: Mapping[str, str | None]) -> list[LintFinding]:
    """Bevindingen voor de stapel `styles`, met de CSS per naam (None = ontbreekt)."""
    found: list[LintFinding] = []
    bases = [name for name in styles if name in BASE_THEMES]
    if len(set(bases)) > 1:
        found.append(
            LintFinding(
                "dubbele_basis",
                bases[-1],
                f"{' en '.join(dict.fromkeys(bases))} samen: kies één basisthema.",
            )
        )
    for name in dict.fromkeys(styles):
        css = contents.get(name)
        if not css:
            continue
        text = _COMMENT_RE.sub("", css)
        if _SCANLINES_RE.search(text):
            found.append(LintFinding("scanlijnen", name, "repeating-linear-gradient (scanlijnen)"))
        if _has_overlay(text):
            found.append(LintFinding("overlay", name, "body::after/::before over de hele pagina"))
    return found
