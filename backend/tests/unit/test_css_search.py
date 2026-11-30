"""R4-9: regels met de zoekterm kiezen (zonder database)."""

from cssthema.services.css_search import MAX_LINE_CHARS, matching_lines


def test_counts_all_lines_and_shortens_long_ones() -> None:
    css = "a { color: RED }\nb {}\n" + "  .red { x: " + "y" * 300 + " }\n"
    count, lines = matching_lines(css, "red")
    assert count == 2
    assert lines[0].line == 1 and lines[0].text == "a { color: RED }"
    assert lines[1].line == 3
    assert len(lines[1].text) == MAX_LINE_CHARS and lines[1].text.endswith("…")


def test_no_match() -> None:
    assert matching_lines("a {}\n", "zzz") == (0, [])
