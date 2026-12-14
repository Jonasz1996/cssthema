"""Breekt een app-update het thema? (domain/theme_drift.py)"""

from cssthema.domain import theme_drift as d
from cssthema.domain.theme_drift import (
    DriftStatus,
    Page,
    compare,
    first,
    next_baseline,
    parse_page,
    theme_tokens,
    tokens_in_text,
)

V1 = """<html><head>
<meta name="generator" content="App 1.0">
<script src="/static/main.aaa.js"></script>
<link rel="stylesheet" href="/static/app.aaa.css">
<link rel="stylesheet" href="https://css.example.com/host/app.example.com.css">
</head><body><div id="login" class="login-box card"><button class="btn primary">x</button>
</div></body></html>"""

V2_SAME_CLASSES = V1.replace("aaa", "bbb").replace("App 1.0", "App 1.1")
V2_RENAMED = V2_SAME_CLASSES.replace("login-box", "auth-panel")

THEME = """
.login-box { background: #111; }
@media (max-width: 600px) { #login .btn { padding: 0; } }
a[href="x.nietklasse"] { color: red; }
.alleen-in-spa { color: blue; }
"""


def test_parse_page_ignores_cssthema_and_reads_tokens() -> None:
    page = parse_page(V1, "css.example.com")
    assert page.assets == ("/static/app.aaa.css", "/static/main.aaa.js")
    assert page.generator == "App 1.0"
    assert {".login-box", ".card", "#login", ".btn", ".primary"} <= page.tokens


def test_theme_tokens_reads_nested_rules_and_skips_strings() -> None:
    tokens = theme_tokens(THEME)
    assert {".login-box", "#login", ".btn", ".alleen-in-spa"} <= tokens
    assert ".nietklasse" not in tokens


def test_same_page_is_same_and_update_is_noticed() -> None:
    theme = theme_tokens(THEME)
    base = parse_page(V1)
    assert first(base, theme).status is DriftStatus.NEW
    assert compare(base, parse_page(V1), theme).status is DriftStatus.SAME
    updated = compare(base, parse_page(V2_SAME_CLASSES), theme)
    assert updated.status is DriftStatus.UPDATED
    assert updated.missing == []
    assert updated.generator == "App 1.1"


def test_renamed_class_breaks_the_theme_and_baseline_stays() -> None:
    theme = theme_tokens(THEME)
    base = parse_page(V1)
    current = parse_page(V2_RENAMED)
    drift = compare(base, current, theme)
    assert drift.status is DriftStatus.BROKEN
    assert drift.missing == [".login-box"]
    # Klassen die de pagina nooit had (SPA) tellen niet mee.
    assert ".alleen-in-spa" not in drift.missing
    assert next_baseline(base, current, drift) is base
    updated = compare(base, parse_page(V2_SAME_CLASSES), theme)
    assert next_baseline(base, current, updated) is current


def test_page_round_trips_through_json() -> None:
    page = parse_page(V1)
    assert Page.from_json(page.to_json()) == page
    assert Page.from_json(page.to_json()).fingerprint == page.fingerprint


def test_tokens_in_text_finds_whole_names_only() -> None:
    theme = frozenset({".btn", ".login-box", "#app", ".nergens"})
    js = 'h("div",{className:"login-box btn-primary"});document.getElementById("app")'
    assert tokens_in_text(theme, [js]) == {".login-box", "#app"}


def test_spa_class_gone_from_bundles_breaks_the_theme() -> None:
    theme = frozenset({".sidebar", ".login-box"})
    shell_v1 = parse_page('<script src="/app.1.js"></script><div id="root"></div>')
    shell_v2 = parse_page('<script src="/app.2.js"></script><div id="root"></div>')
    base = shell_v1.with_asset_tokens(tokens_in_text(theme, ['cls("sidebar")']))
    same = shell_v2.with_asset_tokens(tokens_in_text(theme, ['cls("sidebar")']))
    gone = shell_v2.with_asset_tokens(tokens_in_text(theme, ['cls("nav-rail")']))
    assert compare(base, same, theme).status is DriftStatus.UPDATED
    drift = compare(base, gone, theme)
    assert drift.status is DriftStatus.BROKEN
    assert drift.missing == [".sidebar"]
    # Zonder bundels in een van beide: alleen de HTML telt (zoals voorheen).
    assert compare(shell_v1, gone, theme).status is DriftStatus.UPDATED


def test_app_version_from_generator_or_asset_urls() -> None:
    assert d.app_version("Grafana v11.2.0", []) == "11.2.0"
    assert (
        d.app_version("WordPress", ["/a.js?ver=3.7.1", "/b.css?ver=6.4.2", "/c.js?ver=6.4.2"])
        == "6.4.2"
    )
    assert d.app_version(None, ["https://192.0.2.1/web/10.10.3/main.js"]) == "10.10.3"
    assert d.app_version(None, ["/static/js/main.4f2a9c.js", "/js/v2/app.js"]) is None


def test_version_change_lands_in_drift_and_webhook_text() -> None:
    old = d.parse_page('<script src="/web/10.10.3/main.js"></script><div class="login"></div>')
    new = d.parse_page('<script src="/web/10.11.0/main.js"></script><div class="aanmelden"></div>')
    drift = d.compare(old, new, frozenset({".login"}))
    assert (drift.baseline_version, drift.version) == ("10.10.3", "10.11.0")
    text = d.summary_text("jellyfin.example.be", drift.to_json())
    assert text == "jellyfin.example.be: app-update 10.10.3 → 10.11.0 breekt het thema (.login)"
    same = d.compare(old, old, frozenset())
    assert d.version_change(same.to_json()) is None


def test_version_from_an_agent_wins_and_survives_json() -> None:
    page = d.parse_page('<script src="/web/10.10.3/main.js"></script>')
    assert page.version == "10.10.3"
    reported = page.with_reported_version("10.10.4")
    assert reported.version == "10.10.4"
    assert reported.fingerprint == page.fingerprint  # telt niet mee in de vingerafdruk
    assert d.Page.from_json(reported.to_json()).version == "10.10.4"
    assert page.with_reported_version("").version == "10.10.3"
