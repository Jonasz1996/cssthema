"""Een thema van ± 500 KB moet vlot door linter, compiler en diff (docs/11 A3.6).

De grenzen zijn ruim (CI-runners zijn trager dan een pc); ze vangen een terugval naar
kwadratisch gedrag, geen kleine vertraging.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from datetime import UTC, datetime

from cssthema.domain.css.compiler import compile_css
from cssthema.domain.css.diff import unified_diff
from cssthema.domain.css.linter import lint

BUDGET_SECONDS = 5.0


def _large_css(target_bytes: int = 500 * 1024) -> str:
    parts: list[str] = [":root { --ct-bg: #111; --ct-text: #e5e5e5; }\n"]
    size = len(parts[0])
    i = 0
    while size < target_bytes:
        block = (
            f"/* blok {i} */\n"
            f'.app-{i} .x-panel-body > .item-{i}:hover, #id-{i} [data-state="open"] {{\n'
            f"  color: var(--ct-text);\n"
            f"  background: linear-gradient(180deg, rgba(20, 20, 20, .85), #{i % 4096:03x});\n"
            f"  border: 1px solid #333;\n"
            f"  padding: {i % 17}px {i % 9}px;\n"
            f"}}\n"
            f"@media (max-width: {600 + i % 400}px) {{ .app-{i} {{ display: none; }} }}\n"
        )
        parts.append(block)
        size += len(block)
        i += 1
    return "".join(parts)


def _timed[T](fn: Callable[[], T]) -> tuple[T, float]:
    start = time.perf_counter()
    result = fn()
    return result, time.perf_counter() - start


def test_large_css_lints_compiles_and_diffs_in_time() -> None:
    css = _large_css()
    assert len(css.encode()) >= 500 * 1024

    result, seconds = _timed(lambda: lint(css, allowed_hosts=(), max_bytes=1024 * 1024))
    assert seconds < BUDGET_SECONDS, f"lint duurde {seconds:.2f} s"
    assert result.ok, result.errors[:3]

    compiled, seconds = _timed(
        lambda: compile_css(
            css,
            slug="groot",
            version_number=1,
            published_at=datetime(2026, 12, 1, tzinfo=UTC),
            palette_tokens={"bg": "#111"},
        )
    )
    assert seconds < BUDGET_SECONDS, f"compileren duurde {seconds:.2f} s"
    assert compiled.size_bytes < len(css.encode())

    changed = css.replace("padding: 3px", "padding: 4px")
    _, seconds = _timed(lambda: unified_diff(css, changed, from_label="v1", to_label="v2"))
    assert seconds < BUDGET_SECONDS, f"diff duurde {seconds:.2f} s"
