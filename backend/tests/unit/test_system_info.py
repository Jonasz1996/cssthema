"""R6-6: tijdstippen van cssthema-backup lezen."""

from datetime import datetime
from pathlib import Path

from cssthema.services.system_info import disk_info, read_marker


def test_read_marker(tmp_path: Path) -> None:
    marker = tmp_path / "laatste-backup"
    assert read_marker(marker) is None
    marker.write_text("2026-11-30T03:15:02+01:00\n")
    assert read_marker(marker) == datetime.fromisoformat("2026-11-30T03:15:02+01:00")
    marker.write_text("onzin")
    assert read_marker(marker) is None
    marker.write_text("")
    assert read_marker(marker) is None


def test_disk_info_missing_folder(tmp_path: Path) -> None:
    assert disk_info("storage", tmp_path / "weg").exists is False
    info = disk_info("storage", tmp_path)
    assert info.exists and info.total_bytes and info.free_bytes is not None


def test_collect_backup_by_clusterforge(tmp_path: Path) -> None:
    """Webcheck 13/12: onder ClusterForge geen "proefterugzetting nog nooit"."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from cssthema.config import Settings
    from cssthema.services import system_info

    session = MagicMock()
    session.execute = AsyncMock(side_effect=RuntimeError("geen databank"))
    redis = MagicMock()
    redis.info = AsyncMock(side_effect=RuntimeError("geen redis"))
    for mode, expected in (("clusterforge", True), ("debian", False)):
        settings = Settings(install_beheer=mode, state_dir=tmp_path, css_files_dir=tmp_path)
        info = asyncio.run(system_info.collect(session, redis, settings, None))
        assert info.backup_clusterforge is expected


def test_collect_reports_commit(tmp_path: Path) -> None:
    """Webcheck 13/12: Beheer toont naast 1.0.0 ook de commit (BUILD_COMMIT of de checkout)."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock

    from cssthema.config import Settings
    from cssthema.services import system_info

    sha = "1daad6fbc357ec61ec6bf51ddaf22d3bda7b139a"
    settings = Settings(build_commit=sha, state_dir=tmp_path, css_files_dir=tmp_path)
    session = MagicMock()
    session.execute = AsyncMock(side_effect=RuntimeError("geen databank"))
    redis = MagicMock()
    redis.info = AsyncMock(side_effect=RuntimeError("geen redis"))
    info = asyncio.run(system_info.collect(session, redis, settings, None))
    assert info.commit == sha
    assert info.commit_short == "1daad6f"
