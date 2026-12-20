"""Vertaling van de teksten van de backend (webcheck 14/12).

De backend schrijft zijn teksten in het Nederlands (de brontaal). Per soort tekst een map:
`problems/` voor de foutmeldingen van de api (Problem `title`/`detail`), `meldingen/` voor de
ntfy-meldingen, `teksten/` voor andere teksten in antwoorden (CSS-lint, controle van een host).
Per andere taal staat in `<soort>/<taal>.json` een vertaling per brontekst; een tekst met
`{...}` (een f-string in de code) is een sjabloon: wat er op die plek stond, komt op dezelfde
`{...}` in de vertaling, en wordt zelf ook vertaald (een titel in een opsomming, een reden in
een zin). Een taal toevoegen = per soort één bestand toevoegen.
`tests/unit/test_problem_i18n.py` controleert dat elke tekst in de code een Engelse vertaling
heeft.

Welke taal: voor de api de eerste taal uit `Accept-Language` (het dashboard stuurt de taal van
de gebruiker mee); Nederlands, geen header of een taal zonder bestand: de brontekst. De
ntfy-meldingen volgen de standaardtaal van de installatie. De taal van het request staat in een
contextvar (`RequestContextMiddleware`), zodat een schema een veld kan vertalen
(`translate_current`).
"""

import json
import re
from contextvars import ContextVar
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import Literal

SOURCE_LANGUAGE = "nl"
_DIR = Path(__file__).parent
_PLACEHOLDER = re.compile(r"\{([^{}]+)\}")
_PYDANTIC_PREFIX = "Value error, "

Domain = Literal["problems", "meldingen", "teksten"]

_current: ContextVar[str] = ContextVar("cssthema_language", default=SOURCE_LANGUAGE)


def set_current(language: str) -> None:
    """Taal van het lopende request (middleware)."""
    _current.set(language)


def current() -> str:
    return _current.get()


def translate_current(text: str, domain: Domain = "teksten") -> str:
    """`text` in de taal van het lopende request. Een tekst uit `teksten` die daar niet staat,
    wordt ook in `problems` gezocht (een reden in een antwoord is soms ook een foutmelding)."""
    language = current()
    translated = translate(text, language, domain) or text
    if translated == text and domain == "teksten":
        translated = translate(text, language, "problems") or text
    return translated


@dataclass(frozen=True)
class _Entry:
    pattern: re.Pattern[str]
    groups: dict[str, str]  # expressie uit de bron -> groepsnaam
    target: str


def _compile(source: str, target: str) -> _Entry:
    groups: dict[str, str] = {}
    out: list[str] = []
    pos = 0
    for match in _PLACEHOLDER.finditer(source):
        out.append(re.escape(source[pos : match.start()]))
        expr = match.group(1)
        if expr in groups:
            out.append(f"(?P={groups[expr]})")
        else:
            groups[expr] = f"g{len(groups)}"
            out.append(f"(?P<{groups[expr]}>.*?)")
        pos = match.end()
    out.append(re.escape(source[pos:]))
    return _Entry(re.compile("^" + "".join(out) + "$", re.DOTALL), groups, target)


@cache
def _catalog(language: str, domain: str) -> tuple[dict[str, str], tuple[_Entry, ...]]:
    path = _DIR / domain / f"{language}.json"
    if not re.fullmatch(r"[a-z]{2,3}", language) or not path.is_file():
        return {}, ()
    data: dict[str, str] = json.loads(path.read_text(encoding="utf-8"))
    exact = {source: target for source, target in data.items() if "{" not in source}
    templates = tuple(_compile(s, t) for s, t in data.items() if "{" in s)
    return exact, templates


def languages() -> list[str]:
    """Talen met een vertaling van de foutmeldingen, plus de brontaal."""
    return sorted({SOURCE_LANGUAGE, *(p.stem for p in (_DIR / "problems").glob("*.json"))})


def translate(text: str | None, language: str, domain: Domain = "problems") -> str | None:
    """`text` in `language`, of ongewijzigd als er geen vertaling is."""
    if not text or language == SOURCE_LANGUAGE:
        return text
    return _translate(text, language, domain, 0)


def _translate(text: str, language: str, domain: Domain, depth: int) -> str:
    if not text or depth > 2:
        return text
    exact, templates = _catalog(language, domain)
    if not exact and not templates:
        return text
    if text in exact:
        return exact[text]
    if text.startswith(_PYDANTIC_PREFIX):
        inner = _translate(text[len(_PYDANTIC_PREFIX) :], language, domain, depth)
        return _PYDANTIC_PREFIX + inner
    for entry in templates:
        match = entry.pattern.match(text)
        if match:
            return _fill(entry, match, language, domain, depth)
    return text


def _fill(entry: _Entry, match: re.Match[str], language: str, domain: Domain, depth: int) -> str:
    values = {
        expr: _translate(match.group(name), language, domain, depth + 1)
        for expr, name in entry.groups.items()
    }
    return _PLACEHOLDER.sub(lambda m: values.get(m.group(1), m.group(0)), entry.target)


def request_language(accept_language: str | None) -> str:
    """De taal voor de foutteksten uit `Accept-Language` (eerste taal met een vertaling)."""
    if not accept_language:
        return SOURCE_LANGUAGE
    available = set(languages())
    for part in accept_language.split(","):
        tag = part.split(";", 1)[0].strip().lower()
        primary = tag.split("-", 1)[0]
        if primary == "*":
            continue
        if primary in available:
            return primary
    return SOURCE_LANGUAGE
