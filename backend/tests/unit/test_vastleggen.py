"""scripts/capture/vastleggen.py: de delen zonder browser (tokens wissen, lekscan, zips)."""

import importlib.util
import json
import os
import sys
import types
import zipfile
from pathlib import Path
from types import ModuleType

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "capture" / "vastleggen.py"


def _laad() -> ModuleType:
    # Het script draait op Jonas' pc met Playwright; voor deze tests is een lege stub genoeg.
    if "playwright.async_api" not in sys.modules:
        api = types.ModuleType("playwright.async_api")
        for naam in ("BrowserContext", "Page", "async_playwright", "Error", "TimeoutError"):
            setattr(api, naam, type(naam, (Exception,), {}))
        pkg = types.ModuleType("playwright")
        pkg.async_api = api  # type: ignore[attr-defined]
        sys.modules["playwright"] = pkg
        sys.modules["playwright.async_api"] = api
    spec = importlib.util.spec_from_file_location("vastleggen", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


v = _laad()


@pytest.mark.parametrize(
    ("voor", "na"),
    [
        (
            "https://plex.example.com/photo?width=80&X-Plex-Token=AbC123xyz",
            "https://plex.example.com/photo?width=80&X-Plex-Token=xxx",
        ),
        (
            '<img src="/Items/1/Images/Primary?api_key=0123abcd&amp;tag=9">',
            '<img src="/Items/1/Images/Primary?api_key=xxx&amp;tag=9">',
        ),
        (
            "https://app.example.com/#access_token=eyJabc.def&state=s1",
            "https://app.example.com/#access_token=xxx&state=xxx",
        ),
        ("https://jonas:geheim@nas.example.com/", "https://xxx@nas.example.com/"),
        ("/static/app.css?v=12&lang=nl", "/static/app.css?v=12&lang=nl"),
        ("?TOKEN=a1;sid=b2", "?TOKEN=xxx;sid=xxx"),
    ],
)
def test_wis_tokens(voor: str, na: str) -> None:
    assert v.wis_tokens(voor) == na


def _maak_capture(uit: Path, html: str) -> None:
    doel = uit / "plex.example.com" / "start"
    doel.mkdir(parents=True)
    (doel / "snapshot.html").write_text(html, encoding="utf-8")
    (doel / "info.json").write_text(json.dumps({"dienst": "plex.example.com", "status": "ok"}))
    (doel / "css.json").write_text("[]")


def test_inpakken_wist_tokens_ook_in_oude_mappen(tmp_path: Path) -> None:
    uit = tmp_path / "vastgelegd"
    _maak_capture(uit, '<img src="/p?X-Plex-Token=geheim123">')
    delen = v.inpakken(uit, 24)
    with zipfile.ZipFile(delen[0]) as z:
        html = z.read("vastgelegd/plex.example.com/start/snapshot.html").decode()
    assert "geheim123" not in html
    assert "X-Plex-Token=xxx" in html
    assert v.lekscan(delen[0]) == []


def test_lekscan_vindt_jwt_en_sleutels(tmp_path: Path) -> None:
    jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJqb25hcyJ9.c2lnbmF0dXJlLXZhbg"  # gitleaks:allow (nep-JWT)
    pad = tmp_path / "x.zip"
    with zipfile.ZipFile(pad, "w") as z:
        z.writestr("a/snapshot.html", f"<p>{jwt}</p>")
        z.writestr("a/info.json", '{"k": "-----BEGIN OPENSSH PRIVATE KEY-----"}')
        z.writestr("a/x.css", "a{background:url(/i?token=open)}")
        z.writestr("a/origineel.jpg", jwt)  # geen tekst: niet gescand
        z.writestr("a/ok.css", "a{background:url(/i?token=xxx)}")
    assert sorted(v.lekscan(pad)) == [
        ("a/info.json", "private key"),
        ("a/snapshot.html", "JWT"),
        ("a/x.css", "token in URL"),
    ]


def _args(uit: Path, negeren: bool = False) -> types.SimpleNamespace:
    return types.SimpleNamespace(uit=uit, deelgrootte=24, geen_zip=False, lekscan_negeren=negeren)


def test_afronden_verwijdert_zips_bij_een_lek(tmp_path: Path) -> None:
    uit = tmp_path / "vastgelegd"
    _maak_capture(uit, "<p>Bearer abcdefghijklmnopqrstuvwxyz0123</p>")
    with pytest.raises(SystemExit) as stop:
        v.afronden(_args(uit))
    assert stop.value.code == 2
    assert list(tmp_path.glob("*.zip")) == []

    v.afronden(_args(uit, negeren=True))
    assert len(list(tmp_path.glob("*.zip"))) == 1


def test_wis_tokens_laat_css_heel() -> None:
    assert v.wis_tokens("a{background:url(/i?token=open)}") == "a{background:url(/i?token=xxx)}"


@pytest.mark.parametrize(
    ("html", "leeg"),
    [
        ('<html><head><title>App</title></head><body><div id="app"></div></body></html>', True),
        ("<body><noscript>Zet JavaScript aan</noscript><script>x()</script></body>", True),
        ("<body><div>&nbsp;</div></body>", True),
        ("<body><p>Hallo</p></body>", False),
        ('<body><img src="logo.png"></body>', False),
        ('<body><x-app><template shadowrootmode="open"><b>Hi</b></template></x-app></body>', False),
    ],
)
def test_is_leeg(html: str, leeg: bool) -> None:
    assert v.is_leeg(html) is leeg


def _opname(map_: Path, status: str) -> Path:
    map_.mkdir(parents=True)
    (map_ / "info.json").write_text(json.dumps({"status": status}))
    (map_ / "snapshot.html").write_text(status)
    return map_


@pytest.mark.parametrize("nieuw_status", ["fout", "leeg", "authentik-login", "http-502"])
def test_mislukte_opname_houdt_de_goede_vorige(tmp_path: Path, nieuw_status: str) -> None:
    doel = _opname(tmp_path / "start", "ok")
    nieuw = _opname(tmp_path / ".start-nieuw", nieuw_status)
    assert v.opname_vervangen(doel, nieuw) is True
    assert (doel / "snapshot.html").read_text() == "ok"
    assert not nieuw.exists()


@pytest.mark.parametrize(
    ("oud", "nieuw_status"), [("ok", "ok"), ("fout", "fout"), ("ok", "http-404")]
)
def test_opname_vervangt_anders_de_vorige(tmp_path: Path, oud: str, nieuw_status: str) -> None:
    doel = _opname(tmp_path / "start", oud)
    nieuw = _opname(tmp_path / ".start-nieuw", nieuw_status)
    assert v.opname_vervangen(doel, nieuw) is False
    assert (doel / "snapshot.html").read_text() == nieuw_status
    assert not nieuw.exists()

    eerste = _opname(tmp_path / "x" / ".start-nieuw", "fout")
    assert v.opname_vervangen(tmp_path / "x" / "start", eerste) is False
    assert (tmp_path / "x" / "start" / "info.json").exists()


def test_inpakken_slaat_een_onafgewerkte_opname_over(tmp_path: Path) -> None:
    uit = tmp_path / "vastgelegd"
    _maak_capture(uit, "<p>Hallo</p>")
    _opname(uit / "plex.example.com" / ".start-nieuw", "fout")
    with zipfile.ZipFile(v.inpakken(uit, 24)[0]) as z:
        assert not [n for n in z.namelist() if ".start-nieuw" in n]


def test_opnieuw_proberen() -> None:
    assert [
        s
        for s in ("fout", "leeg", "http-502", "http-404", "ok", "authentik-login", None)
        if v.opnieuw_proberen(s)
    ] == ["fout", "leeg", "http-502"]


def test_twee_keer_opnieuw_proberen(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    statussen = iter(["fout", "http-503", "ok", "ok"])
    pogingen: list[str] = []

    async def openen(ctx, dienst, doel, uit, hosts, args, samenvatting):  # type: ignore[no-untyped-def]
        status = next(statussen)
        pogingen.append(status)
        _opname(doel, status)
        return {**samenvatting, "status": status}

    async def niet_wachten(_: float) -> None:
        return None

    monkeypatch.setattr(v, "_dienst_openen", openen)
    monkeypatch.setattr(v.asyncio, "sleep", niet_wachten)
    args = types.SimpleNamespace(opnieuw=False, pogingen=3)
    dienst = {"naam": "app.example.com", "url": "https://app.example.com/"}

    async def run() -> dict[str, object]:
        uit = tmp_path / "vastgelegd"
        return await v.dienst_vastleggen(None, dienst, uit, [], args, v.asyncio.Semaphore(1))

    r = v.asyncio.run(run())
    assert pogingen == ["fout", "http-503", "ok"]
    assert r["status"] == "ok" and r["pogingen"] == 3

    # Nog altijd mislukt na 3 pogingen: stopt; een volgende run probeert die dienst opnieuw.
    statussen = iter(["fout"] * 6)
    pogingen.clear()
    (tmp_path / "vastgelegd").rename(tmp_path / "oud")
    assert v.asyncio.run(run())["status"] == "fout"
    assert len(pogingen) == 3
    pogingen.clear()
    assert v.asyncio.run(run())["status"] == "fout"
    assert len(pogingen) == 3


def _grote_dienst(uit: Path, naam: str, mb: float, css: str = "a.css") -> None:
    doel = uit / naam / "start"
    doel.mkdir(parents=True)
    (doel / "info.json").write_text(json.dumps({"dienst": naam, "status": "ok"}))
    (doel / "css.json").write_text(json.dumps([css]))
    (doel / "origineel.jpg").write_bytes(os.urandom(int(mb * 1024 * 1024)))
    (uit / "_css").mkdir(exist_ok=True)
    (uit / "_css" / css).write_text(".a{color:red}")


def test_zip_boven_de_limiet_wordt_gesplitst(tmp_path: Path) -> None:
    uit = tmp_path / "vastgelegd"
    for naam in ("a", "b", "c"):
        _grote_dienst(uit, naam, 0.6)
    _grote_dienst(uit, "d", 2.5)  # alleen al groter dan het deel
    (uit / "overzicht.json").write_text("[]")
    delen = v.inpakken(uit, 1)
    inhoud = []
    for deel in delen:
        with zipfile.ZipFile(deel) as z:
            namen = z.namelist()
        inhoud.append(sorted({n.split("/")[1] for n in namen if n.endswith("origineel.jpg")}))
        # Elk deel heeft het overzicht en de CSS van zijn eigen pagina's.
        assert "vastgelegd/overzicht.json" in namen
        assert "vastgelegd/_css/a.css" in namen
    assert inhoud == [["a"], ["b"], ["c"], ["d"]]
    assert all(d.stat().st_size <= 1024 * 1024 for d in delen[:3])


def test_kleine_diensten_samen_in_een_deel(tmp_path: Path) -> None:
    uit = tmp_path / "vastgelegd"
    for naam in ("a", "b", "c"):
        _grote_dienst(uit, naam, 0.2)
    assert len(v.inpakken(uit, 1)) == 1


def test_het_vastlegscript_is_dat_van_het_dashboard() -> None:
    """vastleggen.py draagt een kopie van frontend/public/kloon/pagina.js (zie sync.py)."""
    sync_pad = SCRIPT.with_name("sync.py")
    spec = importlib.util.spec_from_file_location("capture_sync", sync_pad)
    assert spec is not None and spec.loader is not None
    sync = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sync)
    bron = sync.BRON.read_text(encoding="utf-8")
    doel = SCRIPT.read_text(encoding="utf-8")
    assert sync.bijgewerkt(doel, bron) == doel, "draai: python3 scripts/capture/sync.py"
    assert v.VERZAMEL_JS.strip() == bron.strip()
    # Playwright roept de functie aan met de opties van vastleggen.py.
    assert v.VERZAMEL_AANROEP.startswith("(opts) => {")
    assert v.VERZAMEL_AANROEP.rstrip().endswith("return cssthemaVastleggen(opts);\n}")
    assert "async function cssthemaVastleggen(opts) {" in v.VERZAMEL_JS
