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
