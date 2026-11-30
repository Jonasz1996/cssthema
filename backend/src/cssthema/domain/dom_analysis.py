"""DOM-analyse van een vastgelegde pagina (fase 2.7): classes, id's, variabelen en componenten.

Werkt op de HTML zoals hij in storage staat (scripts al weg) en de CSS van de pagina. Geen
browser nodig: een eenvoudige HTML-parser uit de standaardbibliotheek volstaat voor wat de
editor ermee doet (autocomplete, "selector matcht niets", een overzicht per snapshot).

- `classes` / `ids`: hoe vaak elke class of id voorkomt.
- `variables`: `--naam: waarde` uit de CSS (eerste waarde wint), voor autocomplete.
- `components`: herkenbare bouwstenen (navigatie, zijbalk, formulier, tabel, knoppen, kaarten,
  dialoog, loginformulier …) met een voorbeeld-selector en het aantal.
- `structure`: de bovenste lagen van de body als `tag#id.class`, om te zien hoe de app is
  opgebouwd (bv. `div#app > div.x-viewport > div.x-panel`).
- `frameworks`: hints uit classes en attributen (ExtJS, Bootstrap, Vue, Angular, …).
"""

import contextlib
import re
from collections import Counter
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import Any

MAX_CLASSES = 3000
MAX_IDS = 1000
MAX_VARIABLES = 2000
MAX_STRUCTURE = 80
STRUCTURE_DEPTH = 4
MAX_NAME = 200

_CSS_VAR_RE = re.compile(r"(--[A-Za-z0-9_-]{1,200})\s*:\s*([^;{}]{1,500})")
_VALID_NAME_RE = re.compile(r"^-?[A-Za-z_\u00a0-\uffff][\w\-\u00a0-\uffff]*$")

# Elementen zonder sluittag: die gaan niet op de stapel.
_VOID = frozenset(
    [
        "area",
        "base",
        "br",
        "col",
        "embed",
        "hr",
        "img",
        "input",
        "link",
        "meta",
        "param",
        "source",
        "track",
        "wbr",
    ]
)

# (naam, test op tag, test op classes/rol) → eerste match wint per element.
_LANDMARKS = {
    "header": "kop",
    "nav": "navigatie",
    "aside": "zijbalk",
    "main": "inhoud",
    "footer": "voet",
    "form": "formulier",
    "table": "tabel",
    "dialog": "dialoog",
    "button": "knop",
    "select": "keuzelijst",
    "textarea": "tekstvak",
    "iframe": "frame",
    "svg": "icoon",
}
_ROLES = {
    "navigation": "navigatie",
    "banner": "kop",
    "main": "inhoud",
    "complementary": "zijbalk",
    "dialog": "dialoog",
    "alertdialog": "dialoog",
    "button": "knop",
    "tablist": "tabbladen",
    "tab": "tabbladen",
    "menu": "menu",
    "menubar": "menu",
    "grid": "tabel",
    "table": "tabel",
    "alert": "melding",
    "tooltip": "tooltip",
    "progressbar": "voortgang",
}
# Class-woorden (los of als deel tussen `-`/`_`) die een component verraden.
_CLASS_WORDS = {
    "sidebar": "zijbalk",
    "sidenav": "zijbalk",
    "navbar": "navigatie",
    "topbar": "kop",
    "toolbar": "werkbalk",
    "header": "kop",
    "footer": "voet",
    "card": "kaart",
    "panel": "paneel",
    "modal": "dialoog",
    "dialog": "dialoog",
    "window": "dialoog",
    "btn": "knop",
    "button": "knop",
    "tab": "tabbladen",
    "tabs": "tabbladen",
    "menu": "menu",
    "dropdown": "menu",
    "table": "tabel",
    "grid": "tabel",
    "datatable": "tabel",
    "alert": "melding",
    "toast": "melding",
    "notification": "melding",
    "badge": "label",
    "chip": "label",
    "tag": "label",
    "tooltip": "tooltip",
    "breadcrumb": "kruimelpad",
    "pagination": "paginering",
    "login": "login",
    "signin": "login",
    "avatar": "avatar",
    "progress": "voortgang",
    "spinner": "laden",
    "loader": "laden",
}
_WORD_SPLIT_RE = re.compile(r"[-_]+")

# (framework, test) op de verzamelde classes / attributen.
_FRAMEWORK_CLASS_PREFIXES = (
    ("extjs", ("x-panel", "x-btn", "x-grid", "x-window", "x-viewport", "x-toolbar")),
    (
        "bootstrap",
        ("btn-primary", "navbar", "col-md-", "col-sm-", "form-control", "container-fluid"),
    ),
    ("tabler", ("page-wrapper", "navbar-brand-autodark", "card-body", "ti-")),
    ("adminlte", ("main-sidebar", "content-wrapper", "skin-", "sidebar-mini")),
    ("material", ("mat-", "mdc-", "mdl-")),
    ("vuetify", ("v-application", "v-btn", "v-card")),
    ("quasar", ("q-layout", "q-btn", "q-page")),
    ("element-ui", ("el-button", "el-menu", "el-table")),
    ("ant-design", ("ant-btn", "ant-layout", "ant-menu")),
    ("bulma", ("is-primary", "navbar-burger", "columns")),
    ("semantic-ui", ("ui button", "ui menu", "ui segment")),
    ("foundation", ("top-bar", "callout", "grid-x")),
    ("svelte", ("svelte-",)),
    ("chakra", ("chakra-",)),
    ("mui", ("Mui",)),
    ("patternfly", ("pf-c-", "pf-v5-")),
)
_TAILWIND_RE = re.compile(
    r"^(?:[a-z]+:)?(?:p[xytrbl]?|m[xytrbl]?|gap|w|h|text|bg|rounded)-[\w./\[\]#-]+$"
)


@dataclass
class DomAnalysis:
    classes: Counter[str] = field(default_factory=Counter)
    ids: Counter[str] = field(default_factory=Counter)
    elements: Counter[str] = field(default_factory=Counter)
    variables: dict[str, str] = field(default_factory=dict)
    components: list[dict[str, Any]] = field(default_factory=list)
    structure: list[str] = field(default_factory=list)
    frameworks: list[str] = field(default_factory=list)
    has_shadow_dom: bool = False

    def summary(self) -> dict[str, Any]:
        """Kort overzicht voor de API (de top van elke lijst)."""
        return {
            "classes": [{"name": n, "count": c} for n, c in self.classes.most_common(60)],
            "ids": [{"name": n, "count": c} for n, c in self.ids.most_common(30)],
            "variables": len(self.variables),
            "components": self.components,
            "structure": self.structure,
            "frameworks": self.frameworks,
        }


def _selector(tag: str, element_id: str | None, classes: list[str]) -> str:
    out = tag
    if element_id and _VALID_NAME_RE.match(element_id):
        out += f"#{element_id}"
    for name in classes[:2]:
        if _VALID_NAME_RE.match(name):
            out += f".{name}"
    return out


class _Parser(HTMLParser):
    def __init__(self, analysis: DomAnalysis) -> None:
        super().__init__(convert_charrefs=True)
        self.a = analysis
        self.stack: list[str] = []
        self.in_body = False
        self.found: dict[str, dict[str, Any]] = {}
        self.attr_names: set[str] = set()
        self.password = False

    def _component(self, kind: str, selector: str) -> None:
        entry = self.found.get(kind)
        if entry is None:
            self.found[kind] = {"name": kind, "selector": selector, "count": 1}
        else:
            entry["count"] += 1

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        values = {k.lower(): (v or "") for k, v in attrs}
        self.attr_names.update(values)
        if tag == "body":
            self.in_body = True
        if tag == "template" and "shadowrootmode" in values:
            self.a.has_shadow_dom = True
        classes = [c for c in values.get("class", "").split() if 0 < len(c) <= MAX_NAME]
        element_id = values.get("id", "").strip() or None
        self.a.elements[tag] += 1
        for name in classes:
            self.a.classes[name] += 1
        if element_id and len(element_id) <= MAX_NAME:
            self.a.ids[element_id] += 1
        selector = _selector(tag, element_id, classes)

        if self.in_body and tag != "body":
            depth = len(self.stack) - self.stack.index("body") if "body" in self.stack else 0
            if 1 <= depth <= STRUCTURE_DEPTH and len(self.a.structure) < MAX_STRUCTURE:
                self.a.structure.append("  " * (depth - 1) + selector)

        kind = _LANDMARKS.get(tag) or _ROLES.get(values.get("role", "").lower())
        if kind is None:
            for name in classes:
                words = _WORD_SPLIT_RE.split(name.lower())
                hit = next((_CLASS_WORDS[w] for w in words if w in _CLASS_WORDS), None)
                if hit:
                    kind = hit
                    selector = f".{name}" if _VALID_NAME_RE.match(name) else selector
                    break
        if tag == "input":
            kind = "invoerveld"
            if values.get("type", "").lower() == "password":
                self.password = True
        if kind:
            self._component(kind, selector)
        if tag not in _VOID:
            self.stack.append(tag)

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in self.stack:
            while self.stack and self.stack.pop() != tag:
                pass


def _frameworks(analysis: DomAnalysis, attr_names: set[str]) -> list[str]:
    names = list(analysis.classes)
    joined = " ".join(names)
    out: list[str] = []
    for framework, prefixes in _FRAMEWORK_CLASS_PREFIXES:
        if any(name.startswith(prefixes) for name in names) or any(
            " " in p and p in joined for p in prefixes
        ):
            out.append(framework)
    if sum(1 for name in names if _TAILWIND_RE.match(name)) >= 15:
        out.append("tailwind")
    if any(a.startswith("data-v-") for a in attr_names):
        out.append("vue")
    if any(a.startswith(("_ngcontent", "_nghost", "ng-version")) for a in attr_names):
        out.append("angular")
    if "data-reactroot" in attr_names or any(n.startswith("css-") for n in names[:500]):
        out.append("react")
    if analysis.has_shadow_dom:
        out.append("shadow-dom")
    return out


def analyse(html: str, stylesheets: list[str] | None = None) -> DomAnalysis:
    """Analyse van één pagina; fouten in de HTML stoppen de parser niet."""
    analysis = DomAnalysis()
    parser = _Parser(analysis)
    # HTMLParser is tolerant; een rare pagina mag de import nooit breken.
    with contextlib.suppress(Exception):
        parser.feed(html)
        parser.close()
    if parser.password:
        parser._component("login", "input[type=password]")
    order = sorted(parser.found.values(), key=lambda c: (-int(c["count"]), str(c["name"])))
    analysis.components = order[:40]
    analysis.frameworks = _frameworks(analysis, parser.attr_names)

    inline = re.findall(r"<style\b[^>]*>(.*?)</style\s*>", html, re.I | re.S)
    for css in [*(stylesheets or []), *inline]:
        for name, value in _CSS_VAR_RE.findall(css):
            if len(analysis.variables) >= MAX_VARIABLES:
                break
            if not value.lstrip().startswith('url("data:'):
                analysis.variables.setdefault(name, value.strip()[:500])
    return analysis
