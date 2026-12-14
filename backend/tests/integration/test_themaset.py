"""Plugin themaset: de gedeelde ct-themaset op /ct/ en de pagina Themaset."""

from collections.abc import AsyncIterator

import pytest
from sqlalchemy import delete, text
from sqlalchemy.ext.asyncio import AsyncEngine

from cssthema.db.models import Setting
from cssthema.services import ctset_service
from tests.integration.api_helpers import Api, plugin_off


@pytest.fixture
async def clean(engine: AsyncEngine) -> AsyncIterator[None]:
    async def wipe() -> None:
        async with engine.begin() as conn:
            await conn.execute(delete(Setting).where(Setting.key == ctset_service.KEY))
            await conn.execute(text("DELETE FROM themes WHERE slug LIKE 'ct-adapter-it%'"))

    await wipe()
    yield
    await wipe()


async def test_set_op_ct(api: Api, clean: None) -> None:
    tokens = await api.client.get("/ct/ct-tokens.css")
    assert tokens.status_code == 200
    assert tokens.headers["Content-Type"] == "text/css; charset=utf-8"
    assert tokens.headers["Access-Control-Allow-Origin"] == "*"
    assert "--ct-info:" in tokens.text and "--ct-motion:" in tokens.text
    again = await api.client.get(
        "/ct/ct-tokens.css", headers={"If-None-Match": tokens.headers["ETag"]}
    )
    assert again.status_code == 304

    themas = (await api.client.get("/ct/ct-themas.css")).text
    for slug in ("donker", "licht", "hoog-contrast", "wolk", "terminal", "auto"):
        assert f'data-ct-thema="{slug}"' in themas
    # De ingebouwde paletten komen erbij; terminal botst met het ct-thema en heet palet-terminal.
    assert 'data-ct-thema="nord"' in themas
    assert 'data-ct-thema="palet-terminal"' in themas
    assert "--ct-font: Inter" in themas  # font-sans van een palet wordt --ct-font

    js = await api.client.get("/ct/ct-thema.js")
    assert js.headers["Content-Type"] == "text/javascript; charset=utf-8"
    assert '"gruvbox-dark"' in js.text and "/*ct-lijst*/" in js.text

    index = (await api.client.get("/ct/themas/index.json")).json()
    assert index["wolk"]["bron"] == "ingebouwd" and index["nord"]["bron"] == "palet"
    one = await api.client.get("/ct/themas/auto.css")
    assert one.status_code == 200 and "prefers-color-scheme: light" in one.text
    assert (await api.client.get("/ct/adapters/aiverslag.css")).status_code == 200
    assert (await api.client.get("/ct/ct-base.css")).status_code == 200

    # Demopagina (0.9.1): HTML met een strikte CSP, alleen eigen bestanden van /ct/.
    demo = await api.client.get("/ct/demo.html")
    assert demo.status_code == 200
    assert demo.headers["Content-Type"] == "text/html; charset=utf-8"
    csp = demo.headers["Content-Security-Policy"]
    assert "script-src 'self'" in csp and "unsafe-inline" not in csp
    assert 'src="ct-thema.js"' in demo.text and "<style" not in demo.text
    assert "<script>" not in demo.text and " style=" not in demo.text
    assert (
        (await api.client.get("/ct/demo.js")).headers["Content-Type"].startswith("text/javascript")
    )
    demo_css = await api.client.get("/ct/demo.css")
    assert demo_css.headers["Content-Type"].startswith("text/css")
    assert "Content-Security-Policy" not in demo_css.headers

    for bad in ("/ct/../main.py", "/ct/onbekend.css", "/ct/adapters/x.css", "/ct/eigen/a.css"):
        response = await api.client.get(bad)
        assert response.status_code == 404, bad


async def test_eigen_en_adapter_uit_cssthema(api: Api, clean: None) -> None:
    theme = await api.published_theme(css=".x { color: red; }")
    css = await api.client.get(f"/ct/eigen/{theme['slug']}.css")
    assert css.status_code == 200 and ".x" in css.text
    (api.css_dir / "it-script.js").write_text("console.log(1);\n")
    js = await api.client.get("/ct/eigen/it-script.js")
    assert js.status_code == 200 and "console.log" in js.text

    await api.published_theme(
        css=":root[data-ct-thema]{--a:var(--ct-bg)}", slug="ct-adapter-it-media"
    )
    adapter = await api.client.get("/ct/adapters/it-media.css")
    assert adapter.status_code == 200 and "--a:" in adapter.text
    view = (await api.client.get("/api/v1/themaset")).json()
    assert "it-media" in view["adapters"] and "aiverslag" in view["adapters"]


async def test_host_instellen_en_npm_blok(api: Api, clean: None) -> None:
    view = (await api.client.get("/api/v1/themaset")).json()
    slugs = [t["slug"] for t in view["themes"]]
    assert slugs[:6] == ["auto", "donker", "licht", "hoog-contrast", "wolk", "terminal"]
    auto = view["themes"][0]
    assert auto["tokens"]["bg"] == "#14161a" and auto["tokens_light"]["bg"] == "#f3f4f6"

    settings = await api.client.put(
        "/api/v1/themaset/instellingen",
        json={"domein": ".example.org", "bron": "http://198.51.100.7"},
    )
    assert settings.status_code == 200, settings.text
    put = await api.client.put(
        "/api/v1/themaset/hosts/it-media.example.org",
        json={"standaard": "wolk", "vast": True, "adapter": "aiverslag", "extra_js": ["it-x"]},
    )
    assert put.status_code == 200, put.text
    assert put.json()["hosts"][0]["standaard"] == "wolk"

    npm = (await api.client.get("/api/v1/themaset/hosts/it-media.example.org/npm")).json()
    fragment = npm["fragment"]
    assert "proxy_pass http://198.51.100.7/ct/;" in fragment
    assert "location ^~ /_ct/ {" in fragment
    assert (
        '<script src="/_ct/ct-thema.js" data-bron="npm" data-domein=".example.org" '
        'data-standaard="wolk" data-vast="1"></script>' in fragment
    )
    assert "/_ct/adapters/aiverslag.css" in fragment and "/_ct/eigen/it-x.js" in fragment
    assert fragment.count("sub_filter '</head>'") == 1

    for body, word in (
        ({"standaard": "bestaat-niet"}, "Onbekend thema"),
        ({"vast": True}, "standaardthema"),
        ({"adapter": "x"}, "adapter"),
        ({"extra_css": ["a'b"]}, "CSS-naam"),
    ):
        bad = await api.client.put("/api/v1/themaset/hosts/it-media.example.org", json=body)
        assert bad.status_code == 422 and word in bad.text, bad.text
    bad_domain = await api.client.put("/api/v1/themaset/instellingen", json={"domein": "a b"})
    assert bad_domain.status_code == 422
    bad_source = await api.client.put(
        "/api/v1/themaset/instellingen", json={"bron": "http://x/pad';"}
    )
    assert bad_source.status_code == 422

    gone = await api.client.delete("/api/v1/themaset/hosts/it-media.example.org")
    assert gone.json()["hosts"] == []
    missing = await api.client.get("/api/v1/themaset/hosts/it-media.example.org/npm")
    assert missing.status_code == 404


async def test_plugin_uit(api: Api, clean: None) -> None:
    async with plugin_off(api, "themaset"):
        assert (await api.client.get("/ct/ct-tokens.css")).status_code == 404
        assert (await api.client.get("/api/v1/themaset")).status_code == 404
    assert (await api.client.get("/ct/ct-tokens.css")).status_code == 200
