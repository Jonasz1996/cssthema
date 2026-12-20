"""Crashlog (Beheer > Over & updates): fouten van api en worker, om een bug te melden.

Elke fout die cssthema logt (niveau ERROR, met traceback) komt als één JSON-regel in
`<STORAGE_DIR>/crashlog/<host>-<rol>.jsonl`, met dezelfde maskering van geheimen als de gewone
logs (`cssthema.logging`). Niets verlaat de server: de beheerder bekijkt de fouten, exporteert ze
als bestand en hangt dat aan een bugmelding op GitHub.

- Standaard aan; uit zetten legt het merkteken `crashlog/uit` neer (geldt voor api én worker,
  die dezelfde storage delen).
- Per bestand hoogstens `MAX_BYTES`: daarboven blijft de nieuwste helft staan.
- Schrijven mag nooit iets breken: elke fout bij het schrijven wordt ingeslikt.
"""

import json
import logging
import os
import socket
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

MAX_BYTES = 512 * 1024
MAX_ENTRIES = 500
MAX_FIELD = 8000
OFF_MARKER = "uit"
_lock = threading.Lock()


def directory(storage_dir: Path) -> Path:
    return storage_dir / "crashlog"


def enabled(storage_dir: Path) -> bool:
    return not (directory(storage_dir) / OFF_MARKER).exists()


def set_enabled(storage_dir: Path, on: bool) -> None:
    folder = directory(storage_dir)
    folder.mkdir(parents=True, exist_ok=True)
    marker = folder / OFF_MARKER
    if on:
        marker.unlink(missing_ok=True)
    else:
        marker.write_text("crashlog uit\n", encoding="utf-8")


def _trim(path: Path) -> None:
    """Houdt de nieuwste helft van een te groot bestand (op hele regels)."""
    data = path.read_bytes()
    if len(data) <= MAX_BYTES:
        return
    keep = data[-MAX_BYTES // 2 :]
    keep = keep[keep.find(b"\n") + 1 :]
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(keep)
    os.replace(tmp, path)


class CrashLogHandler(logging.Handler):
    """Schrijft elke fout als JSON-regel; de formatter maskeert geheimen (zie logging.py)."""

    def __init__(self, folder: Path, role: str) -> None:
        super().__init__(level=logging.ERROR)
        self.folder = folder
        host = "".join(c if c.isalnum() or c in "-." else "-" for c in socket.gethostname())
        self.path = folder / f"{host[:60] or 'host'}-{role}.jsonl"
        self.host = host
        self.role = role

    def emit(self, record: logging.LogRecord) -> None:
        try:
            if (self.folder / OFF_MARKER).exists():
                return
            rendered = self.format(record)
            try:
                entry: dict[str, Any] = json.loads(rendered)
            except ValueError:
                entry = {"event": rendered}
            entry.setdefault("timestamp", datetime.now(UTC).isoformat())
            entry["host"] = self.host
            entry["rol"] = self.role
            for key, value in list(entry.items()):
                if isinstance(value, str) and len(value) > MAX_FIELD:
                    entry[key] = value[:MAX_FIELD] + " …"
            line = json.dumps(entry, ensure_ascii=False, default=str) + "\n"
            with _lock:
                self.folder.mkdir(parents=True, exist_ok=True)
                with self.path.open("a", encoding="utf-8") as handle:
                    handle.write(line)
                if self.path.stat().st_size > MAX_BYTES:
                    _trim(self.path)
        except Exception:  # noqa: S110 - het crashlog mag zelf nooit crashen
            pass


class CrashEntry(BaseModel):
    timestamp: str
    level: str = "error"
    logger: str | None = None
    event: str
    exception: str | None = Field(default=None, description="Traceback, geheimen gemaskeerd.")
    host: str | None = None
    rol: str | None = Field(default=None, description="api of worker.")
    request_id: str | None = None
    extra: dict[str, Any] = Field(default_factory=dict, description="Overige logvelden.")


_KNOWN = {"timestamp", "level", "logger", "event", "exception", "host", "rol", "request_id"}


def _entry(raw: dict[str, Any]) -> CrashEntry | None:
    if not isinstance(raw.get("event"), str):
        return None
    return CrashEntry(
        timestamp=str(raw.get("timestamp") or ""),
        level=str(raw.get("level") or "error"),
        logger=str(raw["logger"]) if raw.get("logger") else None,
        event=raw["event"],
        exception=str(raw["exception"]) if raw.get("exception") else None,
        host=str(raw["host"]) if raw.get("host") else None,
        rol=str(raw["rol"]) if raw.get("rol") else None,
        request_id=str(raw["request_id"]) if raw.get("request_id") else None,
        extra={k: v for k, v in raw.items() if k not in _KNOWN},
    )


def read_entries(storage_dir: Path, limit: int = MAX_ENTRIES) -> list[CrashEntry]:
    """Alle fouten van alle processen, nieuwste eerst."""
    folder = directory(storage_dir)
    entries: list[CrashEntry] = []
    try:
        paths = sorted(folder.glob("*.jsonl"))
    except OSError:
        return []
    for path in paths:
        try:
            lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue
        for line in lines[-MAX_ENTRIES:]:
            try:
                raw = json.loads(line)
            except ValueError:
                continue
            if isinstance(raw, dict) and (entry := _entry(raw)) is not None:
                entries.append(entry)
    entries.sort(key=lambda e: e.timestamp, reverse=True)
    return entries[:limit]


def clear(storage_dir: Path) -> int:
    """Gooit alle fouten weg; geeft het aantal verwijderde bestanden."""
    removed = 0
    for path in directory(storage_dir).glob("*.jsonl"):
        try:
            path.unlink()
            removed += 1
        except OSError:
            continue
    return removed
