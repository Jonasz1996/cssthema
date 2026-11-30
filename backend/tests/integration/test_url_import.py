"""Een pagina via haar URL importeren (/api/v1/pages/url) en de DOM-analyse van een snapshot."""

import threading
import uuid
from collections.abc import Iterator
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from cssthema.services import url_import
from tests.integration.api_helpers import Api

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 20


class _Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args: object) -> None:
        pass


@pytest.fixture
def site(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    root = tmp_path / "site"
    (root / "static").mkdir(parents=True)
    (root / "app").mkdir()
    (root / "app" / "index.html").write_text(
        "<!doctype html><html><head><title>pve01 - Proxmox Virtual Environment</title>"
        '<link rel="stylesheet" href="/static/main.css">'
        '<link rel="stylesheet" href="ontbreekt.css">'
        '<script src="/static/app.js"></script></head>'
        '<body class="x-body"><div id="app" class="x-viewport">'
        '<nav class="navbar"><img src="../static/logo.png"></nav>'
        '<button class="x-btn">Ok</button></div></body></html>',
        encoding="utf-8",
    )
    (root / "static" / "main.css").write_text(
        '@import "deel.css";\n:root{--pve-bg:#123}\n.x-body{background:url(logo.png)}'
    )
    (root / "static" / "deel.css").write_text(".x-btn{color:blue}")
    (root / "static" / "logo.png").write_bytes(PNG)
    (root / "static" / "app.js").write_text("alert(1)")
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(_Quiet, directory=str(root)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    # De testserver draait op 127.0.0.1; die blokkeert de SSRF-check normaal.
    monkeypatch.setattr(url_import, "_blocked", lambda address: False)
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()


def host() -> str:
    return f"url-{uuid.uuid4().hex[:8]}.example.be"


async def test_url_becomes_a_snapshot_with_css_images_and_analysis(api: Api, site: str) -> None:
    name = host()
    response = await api.client.post(
        "/api/v1/pages/url", json={"url": f"{site}/app/index.html", "hostname": name}
    )
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["hostname"] == name
    assert result["page"] == "app-index"
    assert result["stylesheets"] == 1
    assert result["inlined_files"] == 1
    assert result["redirected"] is False and result["login_page"] is False
    assert result["failed_stylesheets"] == [f"{site}/app/ontbreekt.css"]

    document = (await api.client.get(f"/api/v1/snapshots/{result['snapshot_id']}/document")).json()
    assert "<script" not in document["html"]
    assert "data:image/png;base64," in document["html"]
    css = document["stylesheets"][0]
    assert ".x-btn{color:blue}" in css and 'url("data:image/png;base64,' in css

    analysis = await api.client.get(f"/api/v1/snapshots/{result['snapshot_id']}/analysis")
    assert analysis.status_code == 200, analysis.text
    data = analysis.json()
    assert "extjs" in data["frameworks"]
    assert {"name": "app", "count": 1} in data["ids"]
    assert any(v["name"] == "--pve-bg" for v in data["variables"])
    assert any(c["name"] == "knop" for c in data["components"])
    assert data["structure"][0] == "div#app.x-viewport"
    assert data["app"]["key"] == "proxmox" and data["app"]["pitfalls"]

    services = (await api.client.get("/api/v1/services")).json()
    service = next(s for s in services if s["hostname"] == name)
    assert service["snapshots"][0]["id"] == result["snapshot_id"]
    assert service["snapshots"][0]["app"] == "proxmox"


async def test_same_url_again_updates_the_same_snapshot(api: Api, site: str) -> None:
    name = host()
    body = {"url": f"{site}/app/index.html", "hostname": name, "page": "start"}
    first = (await api.client.post("/api/v1/pages/url", json=body)).json()
    second = (await api.client.post("/api/v1/pages/url", json=body)).json()
    assert first["snapshot_id"] == second["snapshot_id"]
    assert second["page"] == "start"


async def test_loopback_and_bad_urls_are_refused(api: Api) -> None:
    for url in ("http://127.0.0.1:9/", "file:///etc/passwd", "http://169.254.169.254/latest"):
        response = await api.client.post("/api/v1/pages/url", json={"url": url, "hostname": host()})
        assert response.status_code == 422, (url, response.text)


async def test_non_html_is_refused(api: Api, site: str) -> None:
    response = await api.client.post(
        "/api/v1/pages/url", json={"url": f"{site}/static/main.css", "hostname": host()}
    )
    assert response.status_code == 422
    assert "geen HTML" in response.json()["detail"]


async def test_refetch_uses_the_same_url_hostname_and_page(api: Api, site: str) -> None:
    name = host()
    body = {"url": f"{site}/app/index.html", "hostname": name, "page": "beheer"}
    first = (await api.client.post("/api/v1/pages/url", json=body)).json()
    services = (await api.client.get("/api/v1/services")).json()
    summary = next(s for s in services if s["hostname"] == name)["snapshots"][0]
    assert summary["refetchable"] is True

    again = await api.client.post(f"/api/v1/snapshots/{first['snapshot_id']}/refetch")
    assert again.status_code == 200, again.text
    result = again.json()
    assert result["snapshot_id"] == first["snapshot_id"]
    assert result["hostname"] == name and result["page"] == "beheer"


async def test_refetch_refuses_uploads_and_unknown_snapshots(api: Api) -> None:
    name = host()
    upload = await api.client.post(
        "/api/v1/pages",
        files={"file": ("pagina.html", b"<html><body class='a'>x</body></html>", "text/html")},
        data={"hostname": name},
    )
    assert upload.status_code == 200, upload.text
    snapshot_id = upload.json()["snapshot_id"]
    services = (await api.client.get("/api/v1/services")).json()
    summary = next(s for s in services if s["hostname"] == name)["snapshots"][0]
    assert summary["refetchable"] is False

    refused = await api.client.post(f"/api/v1/snapshots/{snapshot_id}/refetch")
    assert refused.status_code == 422, refused.text
    missing = await api.client.post(f"/api/v1/snapshots/{uuid.uuid4()}/refetch")
    assert missing.status_code == 404, missing.text
