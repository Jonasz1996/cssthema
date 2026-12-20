import json
import logging
import logging.config
from pathlib import Path

import pytest
from uvicorn.config import LOGGING_CONFIG

from cssthema.logging import configure_logging, get_logger
from cssthema.services import crashlog


def _json_lines(out: str) -> list[dict[str, object]]:
    return [json.loads(line) for line in out.splitlines() if line.strip()]


def test_uvicorn_logs_go_through_structlog_once(capsys: pytest.CaptureFixture[str]) -> None:
    # Uvicorn configureert zijn loggers vóór de app geïmporteerd wordt; wij nemen ze daarna over.
    logging.config.dictConfig(LOGGING_CONFIG)
    configure_logging("info", json=True)

    logging.getLogger("uvicorn.error").info("Started server process")
    logging.getLogger("uvicorn.access").info("dubbele access-regel")
    logging.getLogger("arq.worker").info("Starting worker")
    get_logger("cssthema.test").info("eigen_event", sleutel="waarde")

    captured = capsys.readouterr()
    lines = _json_lines(captured.out)
    assert [line["event"] for line in lines] == [
        "Started server process",
        "Starting worker",
        "eigen_event",
    ]
    assert lines[0]["logger"] == "uvicorn.error"
    assert lines[2]["sleutel"] == "waarde"
    assert captured.err == ""
    # Uvicorn logt alleen access-regels als deze logger (via propagate) een handler heeft.
    assert not logging.getLogger("uvicorn.access").hasHandlers()


def test_debug_is_filtered_at_info(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("INFO", json=True)
    get_logger("cssthema.test").debug("onzichtbaar")
    assert capsys.readouterr().out == ""


def test_secrets_never_reach_the_log(capsys: pytest.CaptureFixture[str]) -> None:
    configure_logging("INFO", json=True)
    token = "ct_0123abcd_" + "s" * 43
    get_logger("cssthema.test").info(
        f"call met Bearer {token}",
        password="hunter2",
        client_secret="abc",
        dsn_url="postgresql://cssthema:geheimpje@localhost/cssthema",
        query="code=1&token=xyz",
        tokens=["a", "b"],
    )
    logging.getLogger("uvicorn.error").info("api_key=%s", token)
    out = capsys.readouterr().out
    for secret in ("hunter2", "geheimpje", "xyz", "s" * 43, '"abc"'):
        assert secret not in out
    lines = _json_lines(out)
    assert lines[0]["password"] == "***"
    assert lines[0]["tokens"] == ["a", "b"]


def test_errors_also_go_to_the_crashlog(tmp_path: Path) -> None:
    folder = crashlog.directory(tmp_path)
    configure_logging("info", json=False, crash_dir=folder, role="worker")
    try:
        log = get_logger("cssthema.test")
        log.info("geen_fout")
        try:
            raise ValueError("kapot met token=geheim123")
        except ValueError:
            log.exception("job_failed", job="hostcontrole", password="hunter2")
        (entry,) = crashlog.read_entries(tmp_path)
        assert entry.event == "job_failed"
        assert entry.rol == "worker" and entry.logger == "cssthema.test"
        assert entry.exception and "ValueError" in entry.exception
        assert "geheim123" not in entry.exception
        assert entry.extra["job"] == "hostcontrole"
        assert entry.extra["password"] == "***"
    finally:
        configure_logging("info", json=True)
