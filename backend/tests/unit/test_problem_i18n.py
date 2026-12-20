"""Foutmeldingen van de api in de taal van de gebruiker (locales, webcheck 14/12)."""

import ast
import json
import re
from pathlib import Path

import pytest

from cssthema import locales

SRC = Path(locales.__file__).resolve().parents[1]
PLACEHOLDER = re.compile(r"\{([^{}]+)\}")
# Teksten zonder taal (alleen codes, statussen en paden): geen vertaling nodig.
NEUTRAL = {
    "HTTP {exc.status_code}: {exc.message}",
    "HTTP {listing.status_code}.",
    "HTTP {response.status_code}",
    "{code}: http(s)://…",
    "{directory}: {exc.strerror or exc}.",
    "{exc.strerror or exc} (in {directory}).",
}


def _text(node: ast.AST) -> str | None:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        parts = []
        for value in node.values:
            if isinstance(value, ast.Constant):
                parts.append(str(value.value))
            elif isinstance(value, ast.FormattedValue):
                parts.append("{" + ast.unparse(value.value) + "}")
        return "".join(parts)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        left, right = _text(node.left), _text(node.right)
        if left is not None and right is not None:
            return left + right
    return None


def _call_name(func: ast.AST) -> str:
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        return func.attr
    return ""


def error_helpers() -> set[str]:
    """Hulpfuncties die een fout maken (`def _invalid(message) -> InvalidInputError`): hun
    argumenten komen ook als title/detail of veldfout in een Problem."""
    found = {"field_error"}
    for path in SRC.rglob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef)
                and node.returns
                and ast.unparse(node.returns).split(".")[-1].endswith("Error")
            ):
                found.add(node.name)
    return found


def error_texts() -> set[str]:
    """Elke tekst (met een spatie) die de code als title/detail aan een fout meegeeft."""
    found: set[str] = set()
    helpers = error_helpers()
    for path in SRC.rglob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            func = node.func
            name = (
                func.id
                if isinstance(func, ast.Name)
                else func.attr
                if isinstance(func, ast.Attribute)
                else ""
            )
            if not (
                name.endswith("Error")
                or name in helpers
                or name in {"HTTPException", "problem_response", "InvalidSlug", "_name_error"}
            ):
                continue
            values = list(node.args) + [
                k.value for k in node.keywords if k.arg in ("title", "detail")
            ]
            for value in values:
                text = _text(value)
                if text and " " in text and any(c.isalpha() for c in text):
                    found.add(text)
    return found


def test_every_error_text_has_an_english_translation() -> None:
    catalog = json.loads((SRC / "locales/problems/en.json").read_text(encoding="utf-8"))
    missing = sorted(text for text in error_texts() - NEUTRAL if text not in catalog)
    assert missing == [], (
        "Nieuwe foutteksten zonder Engelse vertaling; zet ze in "
        "backend/src/cssthema/locales/problems/en.json:\n" + "\n".join(missing)
    )


def test_password_rules_have_an_english_translation() -> None:
    """De redenen van `password_problem` komen als detail en veldfout in een 422."""
    from cssthema.domain.auth.passwords import password_problem

    for password in ("kort", "x" * 300, "aaaaaaaaaaaaaaaa", "welkomwelkom123"):
        reason = password_problem(password)
        assert reason is not None
        assert locales.translate(reason, "en") != reason, reason


def test_translations_only_use_placeholders_from_the_source() -> None:
    catalog = json.loads((SRC / "locales/problems/en.json").read_text(encoding="utf-8"))
    for source, target in catalog.items():
        assert set(PLACEHOLDER.findall(target)) <= set(PLACEHOLDER.findall(source)), source


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Thema niet gevonden", "Theme not found"),
        (
            "Er bestaat al een thema met de slug 'proxmox'.",
            "A theme with the slug 'proxmox' already exists.",
        ),
        (
            "Publiceren geweigerd: 2 fouten; eerste op regel 3, kolom 4: kapot",
            "Publishing refused: 2 error(s); first at line 3, column 4: kapot",
        ),
        ("Value error, mag niet leeg zijn", "Value error, must not be empty"),
        ("Iets wat niet in de lijst staat", "Iets wat niet in de lijst staat"),
    ],
)
def test_translate_to_english(text: str, expected: str) -> None:
    assert locales.translate(text, "en") == expected


def test_dutch_and_unknown_languages_keep_the_source_text() -> None:
    assert locales.translate("Thema niet gevonden", "nl") == "Thema niet gevonden"
    assert locales.translate("Thema niet gevonden", "fr") == "Thema niet gevonden"
    assert locales.translate(None, "en") is None


@pytest.mark.parametrize(
    ("header", "language"),
    [
        (None, "nl"),
        ("", "nl"),
        ("en", "en"),
        ("en-US,en;q=0.9,nl;q=0.8", "en"),
        ("nl-BE,nl;q=0.9", "nl"),
        ("fr-FR,en;q=0.5", "en"),
        ("fr", "nl"),
        ("*", "nl"),
    ],
)
def test_request_language(header: str | None, language: str) -> None:
    assert locales.request_language(header) == language


def notification_texts() -> set[str]:
    """Titels en teksten van ntfy-meldingen: `Problem(...)` en `send(...)` in de code."""
    found: set[str] = set()
    for path in (
        SRC / "services/ntfy.py",
        SRC / "api/v1/ntfy.py",
        SRC / "melding_cli.py",
    ):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            func = node.func
            name = func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", "")
            args = node.args[:2] if name == "Problem" else node.args[1:3] if name == "send" else []
            for arg in args:
                text = _text(arg)
                if text and " " in text:
                    found.update(line for line in text.split("\n") if line)
    return found


def test_every_notification_text_has_an_english_translation() -> None:
    catalog = json.loads((SRC / "locales/meldingen/en.json").read_text(encoding="utf-8"))
    texts = notification_texts()
    assert "cssthema: testmelding" in texts
    missing = sorted(text for text in texts if text not in catalog)
    assert missing == [], (
        "Nieuwe ntfy-teksten zonder Engelse vertaling; zet ze in "
        "backend/src/cssthema/locales/meldingen/en.json:\n" + "\n".join(missing)
    )


def test_lint_and_host_texts_have_english_translations() -> None:
    """Teksten van de CSS-lint en de hostcontrole (locales/teksten)."""
    catalog = json.loads((SRC / "locales/teksten/en.json").read_text(encoding="utf-8"))
    found: set[str] = set()
    for path in (SRC / "domain/css/linter.py", SRC / "domain/host_health.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            for arg in node.args:
                text = _text(arg)
                if text and text[:1].isupper() and " " in text and text.rstrip()[-1:] in ".)":
                    found.add(text)
    missing = sorted(found - set(catalog))
    assert missing == [], "\n".join(missing)


def test_lint_message_follows_the_request_language() -> None:
    from cssthema.schemas.common import LintIssueOut

    issue = LintIssueOut(
        line=1, column=2, rule="r", severity="error", message="String wordt niet afgesloten."
    )
    locales.set_current("en")
    try:
        assert issue.model_dump()["message"] == "String is not closed."
    finally:
        locales.set_current("nl")
    assert issue.model_dump()["message"] == "String wordt niet afgesloten."


def test_elke_plugin_heeft_een_engelse_naam_en_uitleg() -> None:
    """De pagina Plugins toont naam en uitleg in de taal van de gebruiker (0.9.1)."""
    from cssthema import plugins

    same = {"Nginx Proxy Manager", "Importer"}
    for plugin in plugins.PLUGINS:
        for text in (plugin.title, plugin.description):
            translated = locales.translate(text, "en", "teksten")
            assert translated is not None
            assert translated != text or text in same, f"{plugin.key}: {text}"


# Teksten die als reden, opmerking of valkuil in een antwoord staan (geen Problem): de schema's
# vertalen ze met `translate_current` (teksten, dan problems). Per bestand de aanroepen waarvan
# de tekstargumenten zo'n reden zijn, en de namen van constanten met een reden.
REASON_CALLS = {
    "CaptureSkipped",
    "HostBulkSkipped",
    "SkippedLine",
    "SkippedFile",
    "LintFinding",
    "Verdict",
    "skip",
}
REASON_FILES = (
    "domain/fingerprints.py",
    "domain/host_lint.py",
    "domain/hosts.py",
    "domain/huisstijl.py",
    "services/bulk_drafts.py",
    "services/capture_import.py",
    "services/host_health.py",
    "services/host_service.py",
    "services/import_export.py",
)


def reason_texts() -> set[str]:
    found: set[str] = set()
    for name in REASON_FILES:
        tree = ast.parse((SRC / name).read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            values: list[ast.AST] = []
            if isinstance(node, ast.Call) and _call_name(node.func) in REASON_CALLS:
                values = list(node.args) + [k.value for k in node.keywords]
            elif (isinstance(node, ast.keyword) and node.arg in ("pitfalls", "skip", "reason")) or (
                isinstance(node, ast.Assign)
                and any(
                    isinstance(t, ast.Name) and (t.id.startswith("REASON_") or t.id == "reason")
                    for t in node.targets
                )
            ):
                values = [node.value]
            stack = list(values)
            while stack:
                value = stack.pop()
                text = _text(value)
                if text is None:
                    # Een keuze (`a if x else b`), een lijst of een samenstelling: de delen.
                    if isinstance(value, ast.IfExp):
                        stack += [value.body, value.orelse]
                    elif isinstance(value, ast.Tuple | ast.List):
                        stack += value.elts
                    elif isinstance(value, ast.BinOp):
                        stack += [value.left, value.right]
                    continue
                if " " in text.strip() and re.search(r"[a-z]{3}", text):
                    found.add(text.strip())
    return found


def test_reasons_in_responses_have_english_translations() -> None:
    """Redenen (overgeslagen, niet te publiceren, valkuilen) staan in het Engels in het
    dashboard als de gebruiker Engels kiest."""
    found = reason_texts()
    assert "Koppeling staat uit." in found
    texts: dict[str, str] = {}
    for domain in ("teksten", "problems"):
        texts.update(json.loads((SRC / f"locales/{domain}/en.json").read_text(encoding="utf-8")))
    missing = sorted(text for text in found if text not in texts)
    assert missing == [], (
        "Redenen zonder Engelse vertaling; zet ze in "
        "backend/src/cssthema/locales/teksten/en.json:\n" + "\n".join(missing)
    )


def test_translate_current_falls_back_to_the_error_texts() -> None:
    locales.set_current("en")
    try:
        assert locales.translate_current("Thema niet gevonden.") == "Theme not found."
        assert locales.translate_current("Koppeling staat uit.") == "Binding is off."
    finally:
        locales.set_current("nl")
    assert locales.translate_current("Koppeling staat uit.") == "Koppeling staat uit."
