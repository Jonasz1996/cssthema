"""Een opgeslagen webpagina uploaden als snapshot (/api/v1/pages)."""

import io
import json
import re
import uuid
import zipfile
from typing import Any

from tests.integration.api_helpers import Api

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20


def host() -> str:
    return f"pg-{uuid.uuid4().hex[:8]}.example.be"


def saved_page(hostname: str, body: str = "Hoi") -> bytes:
    """Zoals Chrome "Webpagina, volledig": Portainer.html + Portainer_files/."""
    html = (
        f"<!DOCTYPE html>\n<!-- saved from url=(0030)https://{hostname}/#!/home -->\n"
        '<html class="app"><head><meta charset="utf-8"><title>Portainer</title>'
        '<link rel="stylesheet" href="./Portainer_files/main.css">'
        '<link rel="stylesheet" href="https://cdn.example.com/extern.css">'
        '<link rel="icon" href="./Portainer_files/logo.png">'
        "<style>.kop{background:url(Portainer_files/logo%20groot.png)}</style>"
        '<script src="./Portainer_files/app.js"></script><script>alert(1)</script>'
        '</head><body class="theme-dark">'
        f'<div id="main" class="card x"><img src="Portainer_files/logo.png" alt="">{body}</div>'
        "</body></html>"
    )
    files = {
        "Portainer.html": html.encode(),
        "Portainer_files/main.css": (
            b'@import "deel.css";\n:root{--pt-bg:#123}\n.card{background:url(logo.png)}'
        ),
        "Portainer_files/deel.css": b".x{color:blue;font:12px/1 f}"
        b"@font-face{font-family:f;src:url(f.woff2)}",
        "Portainer_files/logo.png": PNG,
        "Portainer_files/logo groot.png": PNG + b"1",
        "Portainer_files/f.woff2": b"wOF2" + b"0" * 10,
        "Portainer_files/app.js": b"alert(2)",
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return buffer.getvalue()


async def upload(api: Api, data: bytes, name: str, **form: str) -> Any:
    return await api.client.post(
        "/api/v1/pages", files={"file": (name, data, "application/octet-stream")}, data=form
    )


async def test_saved_page_zip_becomes_a_snapshot_with_its_css_and_images(api: Api) -> None:
    name = host()
    response = await upload(api, saved_page(name), "Portainer.zip")
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["hostname"] == name
    assert result["page"] == "portainer"
    assert result["service_created"] is True
    assert result["stylesheets"] == 1
    assert result["missing_stylesheets"] == ["https://cdn.example.com/extern.css"]
    assert result["inlined_files"] == 3

    document = (await api.client.get(f"/api/v1/snapshots/{result['snapshot_id']}/document")).json()
    html = document["html"]
    assert "<script" not in html and "alert" not in html
    assert 'class="card x"' in html
    assert 'src="data:image/png;base64,' in html
    assert 'url("data:image/png;base64,' in html  # <style> in de kop
    assert "_files/main.css" not in html and "/_css/" not in html
    assert len(document["stylesheets"]) == 1
    css = document["stylesheets"][0]
    assert ".x{color:blue" in css  # @import ingevoegd
    assert "data:font/woff2;base64," in css
    assert "data:image/png;base64," in css

    services = (await api.client.get("/api/v1/services")).json()
    service = next(s for s in services if s["hostname"] == name)
    assert service["name"] == "Portainer"
    assert service["snapshots"][0]["page"] == "portainer"
    assert service["snapshots"][0]["has_document"] is True


async def test_reupload_keeps_the_snapshot_id(api: Api) -> None:
    name = host()
    first = (await upload(api, saved_page(name), "Portainer.zip")).json()
    second = (await upload(api, saved_page(name, "Nieuw"), "Portainer.zip")).json()
    assert second["snapshot_id"] == first["snapshot_id"]
    assert second["service_created"] is False
    document = (await api.client.get(f"/api/v1/snapshots/{second['snapshot_id']}/document")).json()
    assert "Nieuw" in document["html"]


async def test_plain_html_needs_a_hostname_when_none_is_in_the_page(api: Api) -> None:
    page = b"<html><head><style>.a{color:red}</style></head><body class='a'>x</body></html>"
    response = await upload(api, page, "login.html")
    assert response.status_code == 422
    assert "hostnaam" in response.json()["detail"]

    name = host()
    response = await upload(api, page, "login.html", hostname=f"https://{name}/login", page="Login")
    assert response.status_code == 200, response.text
    assert response.json()["hostname"] == name
    assert response.json()["page"] == "login"


async def test_rejects_a_capture_zip_and_junk(api: Api) -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("vastgelegd/a/start/info.json", b"{}")
        archive.writestr("vastgelegd/a/start/snapshot.html", b"<html></html>")
    response = await upload(api, buffer.getvalue(), "deel1.zip", hostname="a.example.be")
    assert response.status_code == 422
    response = await upload(api, b"\x00\x01\x02", "x.bin", hostname="a.example.be")
    assert response.status_code == 422


# --- Kloon met je browser: het bestand van de bladwijzer --------------------------------------

BROWSER_SHEET = ":root{--app-bg:#101820}.card{border:1px solid var(--app-bg);border-top-width:3px}"


def browser_capture(hostname: str, body: str = "Dashboard", **changes: Any) -> bytes:
    """Zoals de bladwijzer het maakt (frontend/public/kloon/bladwijzer.js)."""
    payload: dict[str, Any] = {
        "cssthema_kloon": 2,
        "vastgelegd": "2026-12-01T05:10:00.000Z",
        "url": f"https://{hostname}/admin/#/nodes",
        "titel": "Nodes",
        "snapshot": (
            '<!DOCTYPE html><html class="dark"><head><title>Nodes</title>'
            '<link rel="stylesheet" href="@@CSS:0@@">'
            '<link rel="stylesheet" href="https://cdn.example.com/extern.css">'
            '</head><body><main id="app" class="card">'
            f'<img src="data:image/png;base64,iVBORw0KGgo=" alt="">{body}</main>'
            '<button onclick="x()">Bewaar</button><script>alert(1)</script></body></html>'
        ),
        "sheets": [BROWSER_SHEET],
        "info": {
            "frameworks": ["vue"],
            "inlogpagina": False,
            "variabelen": {"--app-bg": "#101820"},
        },
        "kleuren": {"achtergrond": [{"waarde": "rgb(16, 24, 32)", "aantal": 9}]},
        "stats": {
            "bestanden": {"ingesloten": 2},
            "onleesbareCss": ["https://cdn.example.com/extern.css"],
        },
    }
    payload.update(changes)
    return json.dumps(payload).encode()


async def test_browser_capture_becomes_a_snapshot(api: Api) -> None:
    name = host()
    response = await upload(api, browser_capture(name), f"{name}-nodes.cssthema.json")
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["hostname"] == name
    assert result["page"] == "admin-nodes"  # het pad en de hash-route van de app
    assert result["service_created"] is True
    assert result["stylesheets"] == 1
    assert result["inlined_files"] == 2  # door de browser al als data:-URL in de pagina gezet
    assert result["missing_stylesheets"] == ["https://cdn.example.com/extern.css"]
    assert result["detected_url"] == f"https://{name}/admin/#/nodes"

    document = (await api.client.get(f"/api/v1/snapshots/{result['snapshot_id']}/document")).json()
    html = document["html"]
    assert "<script" not in html and "onclick" not in html and "alert" not in html
    assert 'src="data:image/png;base64,iVBORw0KGgo="' in html
    assert re.search(r'<link rel="stylesheet" href="_css/[0-9a-f]{16}\.css">', html)
    assert "@@CSS" not in html and "_kloon/" not in html and "cdn.example.com" not in html
    # De CSS zoals de app ze schreef: een shorthand met var() blijft heel.
    assert document["stylesheets"] == [BROWSER_SHEET]

    services = (await api.client.get("/api/v1/services")).json()
    service = next(s for s in services if s["hostname"] == name)
    assert service["name"] == "Nodes"
    snapshot = service["snapshots"][0]
    assert snapshot["page"] == "admin-nodes"
    assert snapshot["status"] == "ok"
    assert snapshot["has_document"] is True
    assert snapshot["frameworks"] == ["vue"]  # zoals de browser ze zag
    assert snapshot["captured_at"].startswith("2026-12-01T05:10:00")
    assert snapshot["refetchable"] is False and snapshot["agent"] is None

    analysis = (await api.client.get(f"/api/v1/snapshots/{result['snapshot_id']}/analysis")).json()
    assert [item["name"] for item in analysis["variables"]] == ["--app-bg"]


async def test_browser_capture_takes_host_and_page_from_the_form(api: Api) -> None:
    """Het venster /kloon/ontvang.html stuurt de host van de afzender en de gekozen naam mee."""
    name, other = host(), host()
    capture = browser_capture(other, info={"inlogpagina": True})
    response = await upload(api, capture, "x.cssthema.json", hostname=name, page="Inlog Scherm")
    assert response.status_code == 200, response.text
    first = response.json()
    assert first["hostname"] == name
    assert first["page"] == "inlog-scherm"
    services = (await api.client.get("/api/v1/services")).json()
    snapshot = next(s for s in services if s["hostname"] == name)["snapshots"][0]
    assert snapshot["status"] == "inlogpagina"
    assert snapshot["page_kind"] == "login"
    # Het adres in het bestand is van een andere host: dan het adres van de dienst zelf.
    assert snapshot["url"] == f"https://{name}/"

    again = browser_capture(other, "Nieuw", info={"inlogpagina": True})
    second = (
        await upload(api, again, "x.cssthema.json", hostname=name, page="Inlog Scherm")
    ).json()
    assert second["snapshot_id"] == first["snapshot_id"]
    assert second["service_created"] is False
    document = (await api.client.get(f"/api/v1/snapshots/{second['snapshot_id']}/document")).json()
    assert "Nieuw" in document["html"]


async def test_damaged_browser_capture_is_refused(api: Api) -> None:
    name = host()
    response = await upload(api, browser_capture(name, sheets="a{}"), "x.cssthema.json")
    assert response.status_code == 422
    assert "onvolledig of beschadigd" in response.json()["detail"]
    # Zonder adres in het bestand en zonder host in het formulier is de app onbekend.
    response = await upload(api, browser_capture(name, url=None), "x.cssthema.json")
    assert response.status_code == 422
    assert "hostnaam" in response.json()["detail"]


async def test_an_empty_javascript_shell_gets_status_leeg(api: Api) -> None:
    """Zonder browser opgeslagen: een single-page app is dan alleen een lege <div id="app">."""
    name = host()
    shell = (
        b'<!doctype html><html><head><title>App</title><script src="/app.js"></script>'
        b'</head><body><div id="app"></div><noscript>JavaScript nodig</noscript></body></html>'
    )
    response = await upload(api, shell, "app.html", hostname=name)
    assert response.status_code == 200, response.text
    services = (await api.client.get("/api/v1/services")).json()
    snapshot = next(s for s in services if s["hostname"] == name)["snapshots"][0]
    assert snapshot["status"] == "leeg"
    # Dezelfde lege pagina via de bladwijzer is wat de browser echt toonde: gewoon ok.
    capture = browser_capture(
        name, body="", snapshot='<html><body><div id="app"></div></body></html>'
    )
    response = await upload(api, capture, "x.cssthema.json", page="app")
    assert response.status_code == 200, response.text
    services = (await api.client.get("/api/v1/services")).json()
    snapshot = next(s for s in services if s["hostname"] == name)["snapshots"][0]
    assert snapshot["status"] == "ok"
