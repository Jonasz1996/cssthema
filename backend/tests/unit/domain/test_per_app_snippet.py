"""Het vaste Advanced-blok per host (knop "NPM-config kopiëren", regel.py --per-app)."""

import pytest

from cssthema.domain import host_health
from cssthema.domain import hosts as domain

BASE = "https://cssthema.jbogaert.be"


def test_block_links_every_theme_in_order() -> None:
    block = domain.snippet_per_app(
        BASE + "/", "proxmox100.jbogaert.be", ["alg-kern", "huisstijl", "hs-proxmox"], ["algemeen"]
    )
    fp = domain.per_app_fingerprint(["alg-kern", "huisstijl", "hs-proxmox"], ["algemeen"])
    assert block.startswith("# cssthema: proxmox100.jbogaert.be (vaste links)\n")
    assert block.endswith("# /cssthema\n")
    assert (
        "sub_filter '</head>' '"
        f'<link rel="stylesheet" href="{BASE}/alg-kern.css" data-cssthema="vast-{fp}">'
        f'<link rel="stylesheet" href="{BASE}/huisstijl.css">'
        f'<link rel="stylesheet" href="{BASE}/hs-proxmox.css">'
        f'<script src="{BASE}/algemeen.js" defer></script>'
        "</head>';\n"
    ) in block
    assert "more_set_input_headers" in block
    assert "location" not in block


def test_own_domain_drops_scripts_unless_asked() -> None:
    block = domain.snippet_per_app(
        BASE, "vault.jbogaert.be", ["huisstijl"], ["algemeen"], variant="own_domain"
    )
    assert 'href="/alg-thema/huisstijl.css"' in block
    assert "<script" not in block
    assert f"proxy_pass {BASE}/;" in block
    assert "eigen domein, alleen CSS" in block.splitlines()[0]
    with_script = domain.snippet_per_app(
        BASE, "x.jbogaert.be", ["huisstijl"], ["algemeen"], variant="own_domain_script"
    )
    assert '<script src="/alg-thema/algemeen.js" defer></script>' in with_script


def test_nothing_to_load_is_empty_and_bad_variant_raises() -> None:
    assert domain.snippet_per_app(BASE, "a.be", [], ["algemeen"], variant="own_domain") == ""
    only_script = domain.snippet_per_app(BASE, "a.be", [], ["algemeen"])
    assert (
        '<script src="https://cssthema.jbogaert.be/algemeen.js" defer data-cssthema=' in only_script
    )
    with pytest.raises(ValueError):
        domain.snippet_per_app(BASE, "a.be", ["x"], [], variant="anders")


def test_fingerprint_follows_order_and_scripts() -> None:
    a = domain.per_app_fingerprint(["a", "b"], [])
    assert a != domain.per_app_fingerprint(["b", "a"], [])
    assert a != domain.per_app_fingerprint(["a", "b"], ["x"])
    assert len(a) == 8


def test_health_recognises_the_block() -> None:
    block = domain.snippet_per_app(BASE, "a.jbogaert.be", ["huisstijl"], [])
    html = "<html><head>" + block.split("'")[3].removesuffix("</head>") + "</head></html>"
    assert domain.per_app_marker(html) == domain.per_app_fingerprint(["huisstijl"], [])
    verdict = host_health.classify(
        "a.jbogaert.be", BASE, status=200, content_type="text/html", csp=None, html=html
    )
    assert verdict.code is host_health.Code.PER_APP_RULE
    assert verdict.level is host_health.Level.OK
    assert host_health.has_theme("a.jbogaert.be", BASE, html)


def test_health_csp_warning_only_without_own_domain() -> None:
    csp = "style-src 'self'"
    main = domain.snippet_per_app(BASE, "a.be", ["huisstijl"], []).split("'")[3]
    own = domain.snippet_per_app(BASE, "a.be", ["huisstijl"], [], variant="own_domain").split("'")[
        3
    ]
    for tags, code in ((main, host_health.Code.CSP_BLOCKED), (own, host_health.Code.PER_APP_RULE)):
        verdict = host_health.classify(
            "a.be", BASE, status=200, content_type="text/html", csp=csp, html=tags
        )
        assert verdict.code is code
