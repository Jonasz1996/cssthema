"""Crashlog (services/crashlog.py): fouten als JSON-regels, aan/uit, inkorten en lezen."""

import json
import logging
from collections.abc import Iterator
from pathlib import Path

import pytest

from cssthema.services import crashlog


@pytest.fixture
def logger(tmp_path: Path) -> Iterator[logging.Logger]:
    handler = crashlog.CrashLogHandler(crashlog.directory(tmp_path), "worker")
    handler.setFormatter(
        logging.Formatter('{"event": "%(message)s", "level": "error", "logger": "%(name)s"}')
    )
    log = logging.getLogger(f"crashlog-test-{tmp_path.name}")
    log.propagate = False
    log.addHandler(handler)
    yield log
    log.removeHandler(handler)


def test_only_errors_are_kept_newest_first(tmp_path: Path, logger: logging.Logger) -> None:
    logger.warning("geen fout")
    logger.error("eerste")
    logger.error("tweede")
    entries = crashlog.read_entries(tmp_path)
    assert [e.event for e in entries] == ["tweede", "eerste"]
    assert entries[0].rol == "worker" and entries[0].host


def test_off_marker_stops_writing(tmp_path: Path, logger: logging.Logger) -> None:
    assert crashlog.enabled(tmp_path)
    crashlog.set_enabled(tmp_path, False)
    assert not crashlog.enabled(tmp_path)
    logger.error("niet bewaard")
    assert crashlog.read_entries(tmp_path) == []
    crashlog.set_enabled(tmp_path, True)
    logger.error("wel bewaard")
    assert [e.event for e in crashlog.read_entries(tmp_path)] == ["wel bewaard"]


def test_a_full_file_keeps_its_newest_half(
    tmp_path: Path, logger: logging.Logger, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(crashlog, "MAX_BYTES", 2000)
    for number in range(100):
        logger.error("x" * 40 + str(number))
    (path,) = crashlog.directory(tmp_path).glob("*.jsonl")
    assert path.stat().st_size <= 2000
    lines = path.read_text().splitlines()
    assert all(json.loads(line) for line in lines)  # alleen hele regels
    assert json.loads(lines[-1])["event"].endswith("99")


def test_long_fields_are_cut(tmp_path: Path, logger: logging.Logger) -> None:
    logger.error("y" * (crashlog.MAX_FIELD + 500))
    (entry,) = crashlog.read_entries(tmp_path)
    assert len(entry.event) == crashlog.MAX_FIELD + 2


def test_writing_never_raises(tmp_path: Path) -> None:
    blocked = tmp_path / "bestand"
    blocked.write_text("geen map")
    handler = crashlog.CrashLogHandler(blocked / "crashlog", "api")
    handler.emit(logging.makeLogRecord({"msg": "boem", "levelno": logging.ERROR}))


def test_read_skips_junk_and_clear_removes_everything(tmp_path: Path) -> None:
    folder = crashlog.directory(tmp_path)
    folder.mkdir()
    (folder / "a-api.jsonl").write_text(
        '{"timestamp": "2", "event": "b", "x": 1}\nrommel\n[1]\n{"geen": "event"}\n'
    )
    (folder / "b-worker.jsonl").write_text('{"timestamp": "1", "event": "a"}\n')
    entries = crashlog.read_entries(tmp_path)
    assert [e.event for e in entries] == ["b", "a"]
    assert entries[0].extra == {"x": 1}
    assert crashlog.clear(tmp_path) == 2
    assert crashlog.read_entries(tmp_path) == []
