"""Breekt een app-update het thema? Puur: geen netwerk, geen Redis.

De controle (`services/host_health.py`) haalt de pagina van een host op. Daaruit halen we:

- een **vingerafdruk** van de app: de scripts en stylesheets van de app zelf (hun URL's dragen
  meestal een versie of hash, bv. `/static/js/main.4f2a9c.js` of `?v=8.2.4`) en een
  `<meta name="generator">`. Verandert die, dan is de app bijgewerkt.
- de **klassen en id's** in de HTML.

De eerste goede controle wordt de **basis**. Bij elke volgende controle vergelijken we:
klassen/id's die het thema van die host gebruikt, die in de basis wél in de pagina stonden en
nu niet meer, zijn *gebroken selectors*. Alleen wat de server als HTML stuurt telt: wat een
single-page app pas met JavaScript opbouwt, ziet de controle niet (daar blijft de vingerafdruk
over als signaal dat de app veranderde).
"""

import hashlib
import re
from collections.abc import Iterable
from dataclasses import dataclass, field, replace
from enum import StrEnum
from html.parser import HTMLParser
from typing import Any

import tinycss2

MAX_TOKENS = 4000
MAX_ASSETS = 200
MAX_REPORTED = 40


class DriftStatus(StrEnum):
    NEW = "new"  # eerste controle: dit is nu de basis
    SAME = "same"  # app niet veranderd
    UPDATED = "updated"  # app veranderd, het thema vindt nog alles terug
    BROKEN = "broken"  # klassen/id's van het thema staan niet meer in de pagina


@dataclass(frozen=True, slots=True)
class Page:
    """Wat we van een pagina bewaren (JSON-baar via `to_json`)."""

    assets: tuple[str, ...]
    generator: str | None
    tokens: frozenset[str]
    # Klassen/id's van het thema die als tekst in de scripts/stylesheets van de app staan (voor
    # single-page apps, die hun HTML pas met JavaScript opbouwen). None: niet bekeken.
    asset_tokens: frozenset[str] | None = None
    # Versie die een ClusterForge-agent meestuurde (R2-2): exact, dus gaat voor op het raden.
    reported_version: str | None = None

    @property
    def version(self) -> str | None:
        """De versie van de app, zo goed als we ze zien (B3).

        Eerst `<meta name="generator">` als daar een versienummer in staat (bv. "Grafana v11.2.0"),
        anders het versienummer dat het vaakst in de URL's van de scripts en stylesheets staat
        (`?v=8.2.4`, `/static/10.10.3/`, `main-2.1.0.js`). Geen nummer gevonden: None. Telt niet
        mee in de vingerafdruk (die blijft zoals hij was).
        """
        return self.reported_version or app_version(self.generator, self.assets)

    @property
    def fingerprint(self) -> str:
        data = "\n".join([self.generator or "", *self.assets])
        return hashlib.sha256(data.encode()).hexdigest()[:16]

    def to_json(self) -> dict[str, Any]:
        return {
            "assets": list(self.assets),
            "generator": self.generator,
            "tokens": sorted(self.tokens),
            "asset_tokens": None if self.asset_tokens is None else sorted(self.asset_tokens),
            "reported_version": self.reported_version,
        }

    @classmethod
    def from_json(cls, raw: dict[str, Any]) -> "Page":
        return cls(
            assets=tuple(str(a) for a in raw.get("assets", []))[:MAX_ASSETS],
            generator=raw.get("generator"),
            tokens=frozenset(str(t) for t in raw.get("tokens", []))
            if isinstance(raw.get("tokens"), list)
            else frozenset(),
            asset_tokens=frozenset(str(t) for t in raw["asset_tokens"])
            if isinstance(raw.get("asset_tokens"), list)
            else None,
            reported_version=str(raw["reported_version"]) if raw.get("reported_version") else None,
        )

    def with_asset_tokens(self, found: frozenset[str] | None) -> "Page":
        return replace(self, asset_tokens=found)

    def with_reported_version(self, version: str | None) -> "Page":
        return replace(self, reported_version=version or None)


@dataclass(frozen=True, slots=True)
class Drift:
    status: DriftStatus
    fingerprint: str
    baseline_fingerprint: str
    missing: list[str] = field(default_factory=list)
    checked_tokens: int = 0
    generator: str | None = None
    baseline_generator: str | None = None
    version: str | None = None
    baseline_version: str | None = None

    def to_json(self) -> dict[str, Any]:
        return {
            "status": str(self.status),
            "fingerprint": self.fingerprint,
            "baseline_fingerprint": self.baseline_fingerprint,
            "missing": self.missing,
            "checked_tokens": self.checked_tokens,
            "generator": self.generator,
            "baseline_generator": self.baseline_generator,
            "version": self.version,
            "baseline_version": self.baseline_version,
        }


class _Collector(HTMLParser):
    def __init__(self, base_host: str | None) -> None:
        super().__init__(convert_charrefs=True)
        self.assets: list[str] = []
        self.tokens: set[str] = set()
        self.generator: str | None = None
        self._base_host = base_host

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = {name.lower(): (value or "") for name, value in attrs}
        if len(self.tokens) < MAX_TOKENS:
            for cls in values.get("class", "").split():
                self.tokens.add(f".{cls}")
            if element_id := values.get("id", "").strip():
                self.tokens.add(f"#{element_id}")
        url = ""
        if tag == "script":
            url = values.get("src", "")
        elif tag == "link" and "stylesheet" in values.get("rel", "").lower():
            url = values.get("href", "")
        elif tag == "meta" and values.get("name", "").lower() == "generator":
            self.generator = values.get("content", "").strip()[:200] or None
        if url and not self._is_ours(url) and len(self.assets) < MAX_ASSETS:
            self.assets.append(url.strip()[:500])

    def _is_ours(self, url: str) -> bool:
        lowered = url.lower()
        if "/host/" in lowered or "/alg-thema/" in lowered:
            return True
        return bool(self._base_host) and f"//{self._base_host}/" in lowered


def parse_page(html: str, public_host: str | None = None) -> Page:
    """Vingerafdruk en klassen/id's van een HTML-pagina; zonder scripts van cssthema zelf."""
    collector = _Collector(public_host.lower() if public_host else None)
    try:
        collector.feed(html)
        collector.close()
    except Exception:  # noqa: S110 (kapotte HTML: we nemen wat we hebben)
        pass
    return Page(
        assets=tuple(sorted(dict.fromkeys(collector.assets))),
        generator=collector.generator,
        tokens=frozenset(collector.tokens),
    )


# Een versienummer: 1.2, 1.2.3 of 1.2.3.4, eventueel met een v ervoor (ook 2024.01.05: bij
# veel apps is dat de versie). Alleen pad en query tellen, zodat een IP-adres als host niet
# als versie meetelt.
_VERSION_RE = re.compile(r"(?<![\w.])v?(\d{1,4}\.\d{1,4}(?:\.\d{1,6}){0,2})(?![\w.]*\d)")
_GENERATOR_VERSION_RE = re.compile(r"v?(\d+\.\d+(?:\.\d+){0,2})")


def app_version(generator: str | None, assets: Iterable[str]) -> str | None:
    """Versie van de app uit de generator-meta of de asset-URL's (zie `Page.version`)."""
    if generator and (match := _GENERATOR_VERSION_RE.search(generator)):
        return match.group(1)
    counts: dict[str, int] = {}
    for url in assets:
        path = re.sub(r"^[a-z]+://[^/]+", "", url, flags=re.IGNORECASE)
        for found in dict.fromkeys(_VERSION_RE.findall(path)):
            counts[found] = counts.get(found, 0) + 1
    if not counts:
        return None
    # Meest gevonden; bij gelijkspel het langste (1.2.3 boven 1.2), dan het hoogste.
    return max(counts, key=lambda v: (counts[v], v.count("."), [int(x) for x in v.split(".")]))


_TOKEN_RE = re.compile(r"([.#])(-?[_a-zA-Z][_a-zA-Z0-9-]*)")


def theme_tokens(css: str) -> frozenset[str]:
    """Alle `.klasse` en `#id` uit de selectors van een stylesheet (ook binnen @media e.d.)."""
    tokens: set[str] = set()

    def walk(nodes: Iterable[Any]) -> None:
        for node in nodes:
            if node.type == "qualified-rule":
                prelude = tinycss2.serialize(node.prelude)
                # Strings tussen aanhalingstekens ([href="x.y"]) niet als klasse lezen.
                prelude = re.sub(r"\"[^\"]*\"|'[^']*'", "", prelude)
                for prefix, name in _TOKEN_RE.findall(prelude):
                    tokens.add(f"{prefix}{name}")
            elif node.type == "at-rule" and node.content is not None:
                walk(tinycss2.parse_blocks_contents(node.content, skip_whitespace=True))

    walk(tinycss2.parse_stylesheet(css, skip_comments=True, skip_whitespace=True))
    return frozenset(tokens)


def compare(baseline: Page, current: Page, theme: frozenset[str]) -> Drift:
    """Vergelijk de huidige pagina met de basis, voor de klassen/id's van het thema."""
    relevant = theme & baseline.tokens
    gone = relevant - current.tokens
    if baseline.asset_tokens is not None and current.asset_tokens is not None:
        in_bundles = theme & baseline.asset_tokens
        relevant |= in_bundles
        gone |= in_bundles - current.asset_tokens - current.tokens
    missing = sorted(gone)
    changed = baseline.fingerprint != current.fingerprint
    if missing:
        status = DriftStatus.BROKEN
    elif changed:
        status = DriftStatus.UPDATED
    else:
        status = DriftStatus.SAME
    return Drift(
        status=status,
        fingerprint=current.fingerprint,
        baseline_fingerprint=baseline.fingerprint,
        missing=missing[:MAX_REPORTED],
        checked_tokens=len(relevant),
        generator=current.generator,
        baseline_generator=baseline.generator,
        version=current.version,
        baseline_version=baseline.version,
    )


def first(current: Page, theme: frozenset[str]) -> Drift:
    return Drift(
        status=DriftStatus.NEW,
        fingerprint=current.fingerprint,
        baseline_fingerprint=current.fingerprint,
        checked_tokens=len(theme & (current.tokens | (current.asset_tokens or frozenset()))),
        generator=current.generator,
        baseline_generator=current.generator,
        version=current.version,
        baseline_version=current.version,
    )


def next_baseline(baseline: Page | None, current: Page, drift: Drift) -> Page:
    """Wat de basis na deze controle wordt.

    Gebroken: de basis blijft staan tot je de wijziging aanvaardt (anders verdwijnt de melding
    bij de volgende controle). Anders schuift hij op naar de huidige pagina, zodat de melding
    'app bijgewerkt' maar één keer komt.
    """
    if drift.status is DriftStatus.BROKEN and baseline is not None:
        return baseline
    return current


_WORD_RE = re.compile(r"[\w-]+")


def tokens_in_text(theme: Iterable[str], texts: Iterable[str]) -> frozenset[str]:
    """Welke `.klasse`/`#id` van het thema als naam in de bundels van de app staan.

    Een naam telt als hij er los staat (niet als deel van een langere naam): `btn` niet in
    `btn-primary`. Gehashte namen (CSS-modules) vinden we zo niet; die vindt de app zelf ook
    pas na een build, en wijzigen dan bij elke update.
    """
    wanted = {token[1:]: token for token in theme}
    if not wanted:
        return frozenset()
    # Eén keer alle namen uit elke tekst halen en dan doorsnijden: ook met duizenden klassen
    # (algemeen.css) en bundels van megabytes blijft dat lineair, anders dan één grote regex.
    found: set[str] = set()
    for text in texts:
        found.update(wanted.keys() & set(_WORD_RE.findall(text)))
        if len(found) == len(wanted):
            break
    return frozenset(wanted[name] for name in found)


def version_change(drift: dict[str, Any]) -> str | None:
    """ "10.10.3 → 10.11.0" als de versie veranderde en we beide kennen, anders None."""
    before, after = drift.get("baseline_version"), drift.get("version")
    if before and after and before != after:
        return f"{before} → {after}"
    return None


def summary_text(hostname: str, drift: dict[str, Any]) -> str:
    """Eén regel voor een webhook of log."""
    change = version_change(drift)
    label = f"app-update {change}" if change else "app-update"
    if drift.get("status") == DriftStatus.BROKEN:
        names = ", ".join(drift.get("missing", [])[:10])
        return f"{hostname}: {label} breekt het thema ({names})"
    done = f"app bijgewerkt ({change})" if change else "app bijgewerkt"
    return f"{hostname}: {done}, het thema vindt nog alles terug"


__all__ = [
    "MAX_REPORTED",
    "Drift",
    "DriftStatus",
    "Page",
    "app_version",
    "compare",
    "first",
    "next_baseline",
    "parse_page",
    "summary_text",
    "theme_tokens",
    "tokens_in_text",
    "version_change",
]
