from cssthema.domain.host_lint import lint_stack


def test_a_clean_stack_has_no_findings() -> None:
    assert (
        lint_stack(["alg-kern", "alg-zabbix"], {"alg-kern": ":root{}", "alg-zabbix": "a{}"}) == []
    )


def test_two_base_themes_are_reported_once() -> None:
    found = lint_stack(["algemeen", "alg-zabbix", "alg-kern"], {})
    assert [(f.code, f.style) for f in found] == [("dubbele_basis", "alg-kern")]


def test_scanlines_and_overlays_are_found_but_not_in_comments() -> None:
    contents = {
        "oud": "body::after{content:'';background:repeating-linear-gradient(0deg,#000 0 1px)}",
        "uitleg": "/* geen repeating-linear-gradient en geen body::after */ a{}",
        "kader": "html > body:before{content:''}",
        "ander": ".card::after{content:''}",
        "wegzetten": "html::after, body::after{background-image:none !important}",
    }
    found = lint_stack(list(contents), contents)
    assert sorted((f.code, f.style) for f in found) == [
        ("overlay", "kader"),
        ("overlay", "oud"),
        ("scanlijnen", "oud"),
    ]
