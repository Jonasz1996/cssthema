"""V2: analyse van een versiewissel (puur)."""

from cssthema.domain.version_analysis import analyse, color, luminance

OLD = """
.table { background: #1e1e1e; color: #ddd }
.oud-menu { background: #222 }
"""
NEW = """
.table { background: #1e1e1e; color: #ddd }
.list-table { background-color: #fff; color: #1f2c33 }
@media (min-width: 600px) { .panel-head { background: rgb(250 250 250) } }
.zichtbaar { background: rgba(255,255,255,.1) }
.thema-kent-dit { background: white }
"""
THEME = ".table, .oud-menu { background: var(--bg) } .thema-kent-dit { color: red }"


def test_missing_and_uncovered() -> None:
    result = analyse(THEME, [OLD], [NEW], ["oud-menu", "table"], ["table"])
    assert result.theme_missing == [".oud-menu"]
    got = {(rule.selector, rule.property, rule.kind) for rule in result.uncovered}
    assert got == {
        (".list-table", "background-color", "lichte_achtergrond"),
        (".list-table", "color", "donkere_tekst"),
        (".panel-head", "background", "lichte_achtergrond"),
    }


def test_same_css_is_nothing_new() -> None:
    result = analyse(THEME, [NEW], [NEW])
    assert result.uncovered == [] and result.theme_missing == []


def test_colors() -> None:
    assert color("#FFF") == (255, 255, 255, 1.0)
    assert color("linear-gradient(#fafafa, #eee)") == (250, 250, 250, 1.0)
    assert color("rgb(0 0 0 / 50%)") == (0, 0, 0, 0.5)
    assert color("var(--x)") is None
    assert luminance((255, 255, 255, 1)) > 0.99 and luminance((0, 0, 0, 1)) == 0
