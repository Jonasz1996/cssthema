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


def test_proposal_block_replaces_the_previous_one() -> None:
    from cssthema.domain.version_analysis import UncoveredRule, merge_block, proposal_block

    rules = [
        UncoveredRule(".list-table", "background-color", "#fff", "lichte_achtergrond"),
        UncoveredRule(".list-table", "color", "#1f2c33", "donkere_tekst"),
    ]
    block = proposal_block("zabbix-web", "8.0.0 */ x", rules)
    assert block.startswith("/* cssthema: automatisch na zabbix-web 8.0.0  x */\n")
    assert ".list-table { background-color: var(--alg-vlak" in block
    assert "color: var(--alg-tekst" in block and block.endswith("/* /cssthema: automatisch */\n")
    draft = merge_block(".eigen { color: red }", block)
    assert draft.startswith(".eigen { color: red }\n\n/* cssthema: automatisch na")
    again = merge_block(draft, proposal_block("zabbix-web", "8.0.1", rules[:1]))
    assert again.count("automatisch na") == 1 and "8.0.1" in again
    assert merge_block(again, "") == ".eigen { color: red }\n"


def test_an_empty_proposal_leaves_a_draft_without_block_untouched() -> None:
    from cssthema.domain.version_analysis import merge_block

    assert merge_block(".a{color:red}  ", "") == ".a{color:red}  "
