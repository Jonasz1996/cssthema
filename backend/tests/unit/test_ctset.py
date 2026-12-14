"""Gedeelde themaset (cssthema.ctset): thema's, WCAG, paletten, NPM-blok."""

from pathlib import Path

import pytest

from cssthema import ctset
from cssthema.domain.palettes.builtin import BUILTIN_PALETTES

REPO = Path(__file__).resolve().parents[3]
FRONTEND_CT = REPO / "frontend" / "src" / "styles" / "ct"

# Paren tekst/achtergrond zoals de contrastcheck van de paletten (frontend/.../contrast.ts).
PAIRS = (
    ("fg", "bg"),
    ("fg", "surface"),
    ("muted", "bg"),
    ("muted", "surface"),
    ("accent-fg", "accent"),
    ("accent", "bg"),
    ("danger", "bg"),
    ("success", "bg"),
    ("warning", "bg"),
    ("info", "bg"),
)


def _ratio(a: str, b: str) -> float:
    la, lb = ctset._luminance(a), ctset._luminance(b)
    assert la is not None and lb is not None, (a, b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


@pytest.mark.parametrize("name", ["ct-tokens.css", "ct-themas.css"])
def test_frontend_bundelt_dezelfde_set(name: str) -> None:
    """De UI van cssthema bundelt de set zelf (werkt zonder plugin); hou de kopie gelijk."""
    assert (FRONTEND_CT / name).read_text() == (ctset.FILES_DIR / name).read_text()


def test_zes_ingebouwde_themas_met_alle_basistokens() -> None:
    themes = ctset.builtin_themes()
    assert [t.slug for t in themes] == list(ctset.BUILTIN_THEMES)
    for theme in themes:
        for token in (*ctset.BASE_TOKENS, "info", "bg-image", "panel-alpha", "blur"):
            assert token in theme.tokens, (theme.slug, token)
    auto = themes[0]
    assert auto.tokens_light is not None and auto.tokens_light["bg"] == "#f3f4f6"


def test_wcag_aa_voor_elk_ingebouwd_thema() -> None:
    for theme in ctset.builtin_themes():
        variants = [theme.tokens] + ([theme.tokens_light] if theme.tokens_light else [])
        for tokens in variants:
            for fg, bg in PAIRS:
                ratio = _ratio(tokens[fg], tokens[bg])
                assert ratio >= 4.5, f"{theme.slug}: --ct-{fg} op --ct-{bg} = {ratio:.2f}"


def test_palet_wordt_ct_thema() -> None:
    nord = next(p for p in BUILTIN_PALETTES if p.slug == "nord")
    theme = ctset.palette_theme(nord.slug, nord.name, nord.tokens)
    assert theme is not None
    assert theme.tokens["font"] == nord.tokens["font-sans"] and "font-sans" not in theme.tokens
    assert theme.tokens["info"] == nord.tokens["accent"]
    assert theme.scheme == "dark"
    assert ctset.palette_slug("terminal") == "palet-terminal"
    light = ctset.palette_theme("x", "X", {"bg": "#fafafa", "fg": "#111"})
    assert light is not None and light.scheme == "light"
    assert ctset.palette_theme("y", "Y", {"bg": "red;}body{x:y"}) is None


def test_themes_css_en_js() -> None:
    themes = ctset.all_themes((p.slug, p.name, p.tokens) for p in BUILTIN_PALETTES)
    css = ctset.themes_css(themes)
    assert css.startswith(ctset._read("ct-themas.css"))
    assert ':root[data-ct-thema="tokyo-night"]' in css
    js = ctset.thema_js([t.slug for t in themes] + ["<x>"])
    assert '"tokyo-night"' in js and "<x>" not in js
    # donker en auto delen een blok, auto licht heeft er een eigen: 6 + de paletten.
    assert css.count("--ct-scheme-max") == len(themes)


def test_npm_blok_vervangt_niets_onveiligs() -> None:
    with pytest.raises(ctset.InvalidSettingError):
        ctset.check_host(
            ctset.HostSetting("a.example.org", extra_js=["a'b"]), themes=[], adapters=[]
        )
    with pytest.raises(ctset.InvalidSettingError):
        ctset.check_domain("evil'.be")
    host = ctset.check_host(
        ctset.HostSetting("A.Example.org", standaard="licht", extra_css=["x", "x"]),
        themes=["licht"],
        adapters=[],
    )
    assert host.hostname == "a.example.org" and host.extra_css == ["x"]
    block = ctset.npm_fragment(host, domein="", bron="", public_base_url="https://css.example.be/")
    assert "proxy_pass https://css.example.be/ct/;" in block
    assert 'data-standaard="licht"' in block and "data-domein" not in block
    assert block.startswith(ctset.FRAGMENT_START) and block.endswith(ctset.FRAGMENT_END + "\n")
    assert "more_set_input_headers" in block


def test_npm_blok_in_de_taal_van_het_request() -> None:
    from cssthema import locales

    host = ctset.HostSetting("a.example.org", standaard="licht")
    try:
        locales.set_current("en")
        en = ctset.npm_fragment(host, domein="", bron="", public_base_url="https://css.example/")
    finally:
        locales.set_current(locales.SOURCE_LANGUAGE)
    nl = ctset.npm_fragment(host, domein="", bron="", public_base_url="https://css.example/")
    assert "(shared theme set)" in en and "Copy this block again" in en
    assert "Vervangt" not in en and "(gedeelde themaset)" in nl


def test_demopagina_gebruikt_alleen_eigen_bestanden() -> None:
    html = ctset.static_file("demo.html")
    assert html is not None and ctset.static_file("demo.js") and ctset.static_file("demo.css")
    assert "<script>" not in html and "<style" not in html and " style=" not in html
    for name in ("ct-tokens.css", "ct-themas.css", "ct-base.css", "ct-thema.js", "demo.js"):
        assert f'"{name}"' in html
