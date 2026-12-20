"""Meegeleverde thema's en scripts: wat bij het starten aangeboden wordt."""

from pathlib import Path

from cssthema.config import Settings
from cssthema.services import bundled_themes
from cssthema.services.huisstijl_service import _repo_styles

THEMES = Path(__file__).resolve().parents[3] / "themes"


def test_repo_scripts_finds_algemeen_gloed_and_effects() -> None:
    scripts = bundled_themes.repo_scripts(THEMES)
    assert "algemeen.js" in scripts
    assert "eigen-gloed.js" in scripts
    effects = {name for name in scripts if name.startswith("eff-")}
    assert {"eff-sneeuw.js", "eff-vuurwerk.js", "eff-kompas.js"} <= effects
    assert all(path.is_file() for path in scripts.values())


def test_repo_scripts_first_folder_wins(tmp_path: Path) -> None:
    (tmp_path / "eigen").mkdir()
    (tmp_path / "a.js").write_text("// top")
    (tmp_path / "eigen" / "a.js").write_text("// eigen")
    (tmp_path / "eigen" / "b.js").write_text("// b")
    scripts = bundled_themes.repo_scripts(tmp_path)
    assert scripts["a.js"] == tmp_path / "a.js"
    assert scripts["b.js"] == tmp_path / "eigen" / "b.js"


def test_every_kind_of_bundled_theme_is_offered() -> None:
    styles = _repo_styles(THEMES)
    for name in ("alg-kern", "alg-var-nord", "alg-var-koraal", "eigen-media", "eigen-var-nord"):
        assert name in styles


def test_bundled_themes_on_by_default() -> None:
    assert Settings.model_fields["bundled_themes"].default is True
