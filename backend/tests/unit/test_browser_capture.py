"""Het bestand van "Kloon met je browser" lezen (services/page_upload.py).

De bladwijzer van het dashboard (frontend/public/kloon/) legt een pagina vast in de browser en
levert één JSON-bestand: de DOM na JavaScript met `@@CSS:n@@` waar een stylesheet hoort, de
stylesheets zelf, en wat de browser mat (frameworks, variabelen, kleuren). Hier het lezen van
dat bestand en het herschrijven tot een snapshot, zonder database.
"""

import json
import re
from datetime import UTC, datetime
from typing import Any

import pytest

from cssthema.services import page_upload
from cssthema.services.errors import InvalidInputError
from cssthema.services.page_upload import read_browser_capture, url_page_name

PIXEL = "data:image/png;base64,iVBORw0KGgo="
SHEETS = [
    ":root{--merk:#3366ff}.kaart{border:1px solid var(--merk);border-bottom-width:2px}",
    ".print{display:none}",
    ".chip{color:green}",
]


def capture(**changes: Any) -> bytes:
    payload: dict[str, Any] = {
        "cssthema_kloon": 2,
        "vastgelegd": "2026-12-19T05:10:00.000Z",
        "url": "https://app.example.com/admin/users#/detail?id=7",
        "titel": "Gebruikers",
        "pagina": "gebruikers",
        "snapshot": (
            '<!DOCTYPE html><html class="dark"><head><meta charset="windows-1252">'
            '<link rel="stylesheet" href="@@CSS:0@@">'
            '<link rel="stylesheet" href="@@CSS:1@@" media="print">'
            '<link rel="stylesheet" href="https://cdn.example.com/lib.css">'
            "</head><body>"
            f'<img src="{PIXEL}" alt=""><button onclick="weg()">Bewaar</button>'
            '<my-chip><template shadowrootmode="open"><link rel="stylesheet" href="@@CSS:2@@">'
            '<span class="chip">ok</span></template></my-chip>'
            "<script>alert(1)</script></body></html>"
        ),
        "sheets": SHEETS,
        "info": {
            "url": "https://app.example.com/admin/users#/detail?id=7",
            "frameworks": ["vue", "tailwind", 7],
            "inlogpagina": False,
            "variabelen": {"--merk": "#3366ff", "geen-variabele": "x"},
        },
        "kleuren": {"achtergrond": [{"waarde": "rgb(15, 23, 42)", "aantal": 12}]},
        "stats": {
            "bestanden": {"ingesloten": 4, "te_groot": 1},
            "onleesbareCss": ["https://cdn.example.com/lib.css"],
        },
    }
    payload.update(changes)
    return json.dumps(payload).encode()


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"<!DOCTYPE html><html><body>{}</body></html>",
        b"PK\x03\x04rest-van-een-zip",
        b'{"snapshot": "<html></html>", "sheets": []}',
        b"{geen json",
        b"[1, 2]",
        b'"tekst"',
    ],
)
def test_other_uploads_are_not_a_browser_capture(data: bytes) -> None:
    assert read_browser_capture(data) is None


def test_reads_the_page_its_stylesheets_and_what_the_browser_measured() -> None:
    found = read_browser_capture(capture())
    assert found is not None
    # Elke stylesheet is een bestand naast de pagina, zoals in een zip.
    assert set(found.files) == {"_kloon/0.css", "_kloon/1.css", "_kloon/2.css"}
    assert found.files["_kloon/0.css"].decode() == SHEETS[0]
    assert '<link rel="stylesheet" href="_kloon/0.css">' in found.html
    assert '<link rel="stylesheet" href="_kloon/1.css" media="print">' in found.html
    assert '<link rel="stylesheet" href="_kloon/2.css">' in found.html
    assert "@@CSS" not in found.html
    assert found.url == "https://app.example.com/admin/users#/detail?id=7"
    assert found.page == "gebruikers"
    assert found.version == 2
    assert found.captured_at == datetime(2026, 12, 19, 5, 10, tzinfo=UTC)
    assert found.login_page is False
    assert found.frameworks == ["vue", "tailwind"]
    assert found.variables == {"--merk": "#3366ff"}
    assert found.colors == {"achtergrond": [{"waarde": "rgb(15, 23, 42)", "aantal": 12}]}
    assert found.inlined == 4
    assert found.unreadable == 1


def test_a_bom_or_whitespace_before_the_json_is_fine() -> None:
    found = read_browser_capture(b"\xef\xbb\xbf\n  " + capture())
    assert found is not None and found.version == 2


def test_only_the_page_and_its_stylesheets_are_required() -> None:
    minimal = {"cssthema_kloon": 3, "snapshot": "<html><p>x</p></html>", "sheets": []}
    found = read_browser_capture(json.dumps(minimal).encode())
    assert found is not None
    assert (found.url, found.page, found.captured_at) == (None, None, None)
    assert (found.frameworks, found.variables, found.colors) == ([], {}, {})
    assert (found.inlined, found.unreadable, found.login_page) == (0, 0, False)


def test_a_stylesheet_number_without_a_sheet_stays_as_it_is() -> None:
    found = read_browser_capture(
        capture(snapshot='<html><link rel="stylesheet" href="@@CSS:9@@"></html>')
    )
    assert found is not None
    assert 'href="@@CSS:9@@"' in found.html


@pytest.mark.parametrize(
    "changes",
    [
        {"cssthema_kloon": "2"},
        {"cssthema_kloon": True},
        {"snapshot": None},
        {"snapshot": "geen html"},
        {"sheets": "a{}"},
        {"sheets": [".a{}", 5]},
    ],
)
def test_an_incomplete_or_damaged_capture_is_refused(changes: dict[str, Any]) -> None:
    with pytest.raises(InvalidInputError) as error:
        read_browser_capture(capture(**changes))
    assert "onvolledig of beschadigd" in (error.value.detail or "")


def test_too_many_stylesheets_are_refused() -> None:
    sheets = [".a{}"] * (page_upload.MAX_BROWSER_SHEETS + 1)
    with pytest.raises(InvalidInputError) as error:
        read_browser_capture(capture(sheets=sheets))
    assert "de limiet is 400" in (error.value.detail or "")


def test_a_page_that_does_not_fit_the_preview_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(page_upload, "MAX_BROWSER_HTML_BYTES", 200)
    with pytest.raises(InvalidInputError) as error:
        read_browser_capture(capture())
    assert "past niet in de preview" in (error.value.detail or "")


@pytest.mark.parametrize(
    ("moment", "expected"),
    [
        ("2026-12-19T06:10:00+01:00", datetime(2026, 12, 19, 5, 10, tzinfo=UTC)),
        ("2026-12-19 05:10:00", None),  # zonder zone: onbekend, dan telt het moment van de upload
        ("gisteren", None),
        (None, None),
        (17, None),
    ],
)
def test_capture_time(moment: Any, expected: datetime | None) -> None:
    found = read_browser_capture(capture(vastgelegd=moment))
    assert found is not None
    assert found.captured_at == expected


def test_login_page_and_address_from_info() -> None:
    info = {"url": "https://vault.example.com/#/login", "inlogpagina": True}
    found = read_browser_capture(capture(url=None, pagina="  ", info=info))
    assert found is not None
    assert found.login_page is True
    assert found.url == "https://vault.example.com/#/login"
    assert found.page is None
    # Geen adres met een hostnaam: dan vraagt de upload om de host.
    found = read_browser_capture(capture(url="about:blank", info={}))
    assert found is not None and found.url is None


@pytest.mark.parametrize(
    ("url", "name"),
    [
        (None, "start"),
        ("", "start"),
        ("https://app.example.com", "start"),
        ("https://app.example.com/", "start"),
        ("https://app.example.com/admin/users", "admin-users"),
        ("https://app.example.com/Admin/Users/", "admin-users"),
        ("https://app.example.com/index.html", "index"),
        # Een hash-route is in een single-page app een eigen pagina.
        ("https://app.example.com/#/nodes", "nodes"),
        ("https://app.example.com/ui/#!/settings/users?tab=2", "ui-settings-users"),
        # Een anker is dat niet.
        ("https://app.example.com/v2/#soc", "v2"),
        ("https://app.example.com/%E2%9C%93", "start"),
        ("http://[kapot", "start"),
    ],
)
def test_url_page_name(url: str | None, name: str) -> None:
    assert url_page_name(url) == name


def test_the_capture_becomes_a_snapshot_document() -> None:
    """Zoals `store_page` het doet: stylesheets als `_css/<sha16>.css`, scripts eruit."""
    found = read_browser_capture(capture())
    assert found is not None
    html, sheets, missing = page_upload._rewrite_html(
        found.html, "", page_upload._Files(found.files)
    )
    assert [css for _, css in sheets] == SHEETS  # paginavolgorde, de bron ongewijzigd
    names = [name for name, _ in sheets]
    assert all(re.fullmatch(r"[0-9a-f]{16}\.css", name) for name in names)
    assert f'<link rel="stylesheet" href="_css/{names[0]}">' in html
    assert f'<link rel="stylesheet" href="_css/{names[1]}" media="print">' in html
    # Ook de stylesheet in de shadow root, binnen haar <template>.
    assert f'<template shadowrootmode="open"><link rel="stylesheet" href="_css/{names[2]}">' in html
    # Wat de browser niet kon lezen, meldt de upload als ontbrekend.
    assert missing == ["https://cdn.example.com/lib.css"]
    assert "cdn.example.com" not in html
    assert "<script" not in html and "onclick" not in html and "alert(1)" not in html
    assert f'<img src="{PIXEL}" alt="">' in html
    assert '<html class="dark">' in html
