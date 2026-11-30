"""Themapakket (B4): de e-mailtemplates voor Authentik zijn up-to-date en leesbaar."""

import importlib.util
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SCRIPT = ROOT / "scripts" / "themes" / "emails.py"


def _module():  # type: ignore[no-untyped-def]
    spec = importlib.util.spec_from_file_location("emails", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _contrast(a: str, b: str) -> float:
    def lum(color: str) -> float:
        rgb = [int(color.lstrip("#")[i : i + 2], 16) / 255 for i in (0, 2, 4)]
        lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

    high, low = sorted((lum(a), lum(b)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def test_templates_are_up_to_date_and_safe() -> None:
    emails = _module()
    for name, text in emails.expected().items():
        on_disk = (emails.TARGET / name).read_text()
        assert on_disk == text, f"{name} verouderd: draai scripts/themes/emails.py"
        assert 'href="{{ url }}"' in text
        assert "<script" not in text and "<link" not in text and "<img" not in text
        # Elke Django-tag is een eenvoudige variabele (geen {% %}-logica).
        assert "{%" not in text
        assert all(re.fullmatch(r"[\w.|:'/ -]+", tag) for tag in re.findall(r"{{(.*?)}}", text))


def test_template_colours_pass_wcag_aa() -> None:
    k = _module().KLEUR
    assert _contrast(k["tekst"], k["kaart"]) >= 4.5
    assert _contrast(k["gedempt"], k["kaart"]) >= 4.5
    assert _contrast(k["knop_tekst"], k["knop"]) >= 4.5
    assert _contrast(k["kop"], k["kaart"]) >= 4.5
