#!/usr/bin/env python3
"""cssthema-update: zelfupdate van een installatie zonder Docker en zonder ClusterForge.

install.sh installeert dit als /usr/local/sbin/cssthema-update, met cssthema-update.path en
cssthema-update.service (root). Alleen de standaardbibliotheek van Python: install.sh bouwt de
venv van cssthema tijdens de update opnieuw, dit script mag daar niet van afhangen.

    cssthema-update --aanvraag          de aanvraag van het dashboard uitvoeren
                                        (UPDATE_DIR/aanvraag.json; doet cssthema-update.service)
    cssthema-update [--dry-run] v1.2.0  met de hand bijwerken naar een release-tag
    cssthema-update --status            de laatste status tonen

Stappen:

1. controleren: de tag bestaat op origin, cssthema-backup en install.sh zijn er;
2. back-up: `cssthema-backup maak voor-zelfupdate` (database, css-files, storage, configuratie);
3. bijwerken: `git fetch --tags`, `git checkout --detach <tag>`, `bash install.sh`;
4. gezondheid: /readyz antwoordt binnen 3 minuten en de code staat op de commit van de tag;
5. bij een fout in 3 of 4: terug naar de vorige commit, de back-up terugzetten en install.sh
   opnieuw, dan weer de gezondheid controleren.

Met --dry-run gebeurt alleen stap 1 (en verandert er niets). De voortgang staat in
UPDATE_STATUS_DIR/status.json (alleen root schrijft, de api leest).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from pathlib import Path

APP_DIR = Path("@APP_DIR@")
UPDATE_DIR = Path(os.environ.get("CSSTHEMA_UPDATE_DIR", "/var/lib/cssthema/update"))
STATUS_DIR = Path(os.environ.get("CSSTHEMA_UPDATE_STATUS_DIR", "/var/lib/cssthema/update-status"))
BACKUP = os.environ.get("CSSTHEMA_BACKUP", "/usr/local/sbin/cssthema-backup")
READY_URL = os.environ.get("CSSTHEMA_READY_URL", "http://127.0.0.1/readyz")
HEALTH_SECONDS = 180
MIN_FREE_BYTES = 1024**3
TAG_RE = re.compile(r"^v?\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.-]{1,40})?$")
SHA_RE = re.compile(r"^[0-9a-f]{40}$")
LOG_MAX = 300


class StepError(Exception):
    """Een stap faalde; `step` zegt welke."""

    def __init__(self, step: str, message: str) -> None:
        super().__init__(message)
        self.step = step


Runner = Callable[[Sequence[str], dict[str, str] | None, int], tuple[int, str]]


def run_command(cmd: Sequence[str], env: dict[str, str] | None, timeout: int) -> tuple[int, str]:
    try:
        done = subprocess.run(  # noqa: S603
            list(cmd),
            capture_output=True,
            text=True,
            timeout=timeout,
            env={**os.environ, **(env or {})},
            check=False,
        )
    except subprocess.TimeoutExpired:
        return 124, f"time-out na {timeout} s"
    except OSError as exc:
        return 127, str(exc)
    return done.returncode, (done.stdout + done.stderr)


def http_ready(url: str = READY_URL) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=4) as response:  # noqa: S310
            return bool(response.status == 200)
    except (urllib.error.URLError, OSError, ValueError):
        return False


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


class Updater:
    def __init__(
        self,
        *,
        app_dir: Path = APP_DIR,
        status_dir: Path = STATUS_DIR,
        backup: str = BACKUP,
        runner: Runner = run_command,
        ready: Callable[[], bool] = http_ready,
        sleep: Callable[[float], None] = time.sleep,
        free_bytes: Callable[[Path], int] | None = None,
        health_seconds: int = HEALTH_SECONDS,
    ) -> None:
        self.app_dir = app_dir
        self.status_dir = status_dir
        self.backup = backup
        self.runner = runner
        self.ready = ready
        self.sleep = sleep
        self.free_bytes = free_bytes or (lambda p: shutil.disk_usage(p).free)
        self.health_seconds = health_seconds
        self.status: dict[str, object] = {}

    # --- status ----------------------------------------------------------------------------

    def _write(self) -> None:
        self.status_dir.mkdir(mode=0o755, parents=True, exist_ok=True)
        target = self.status_dir / "status.json"
        tmp = self.status_dir / ".status.json.tmp"
        tmp.unlink(missing_ok=True)
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(self.status, handle, indent=1)
        os.replace(tmp, target)

    def log(self, line: str) -> None:
        print(line, flush=True)
        lines = self.status.setdefault("log", [])
        assert isinstance(lines, list)
        lines.extend(line.splitlines() or [""])
        del lines[:-LOG_MAX]
        self._write()

    def step(self, name: str) -> None:
        self.status["step"] = name
        self.log(f"== {name}")

    def finish(self, state: str, message: str) -> str:
        self.status.update(state=state, message=message, finished_at=now())
        self.log(f"== {state}: {message}")
        return state

    # --- helpers ---------------------------------------------------------------------------

    def sh(
        self,
        step: str,
        cmd: Sequence[str],
        *,
        timeout: int = 600,
        env: dict[str, str] | None = None,
    ) -> str:
        self.log("$ " + " ".join(cmd))
        code, out = self.runner(cmd, env, timeout)
        tail = out.strip().splitlines()[-40:]
        if tail:
            self.log("\n".join(tail))
        if code != 0:
            raise StepError(step, f"{cmd[0]} {' '.join(cmd[1:3])} gaf exitcode {code}")
        return out

    def git(self, step: str, *args: str, timeout: int = 120) -> str:
        return self.sh(step, ["git", "-C", str(self.app_dir), *args], timeout=timeout).strip()

    def healthy(self, commit: str) -> bool:
        waited = 0.0
        while waited <= self.health_seconds:
            if self.ready():
                head = self.runner(["git", "-C", str(self.app_dir), "rev-parse", "HEAD"], None, 30)
                if head[0] == 0 and head[1].strip() == commit:
                    return True
                self.log(f"code staat op {head[1].strip()[:12]}, verwacht {commit[:12]}")
                return False
            self.sleep(5)
            waited += 5
        return False

    # --- de update -------------------------------------------------------------------------

    def run(self, tag: str, *, dry_run: bool = False, request_id: str = "", by: str = "") -> str:
        self.status = {
            "state": "bezig",
            "id": request_id,
            "tag": tag,
            "dry_run": dry_run,
            "by": by,
            "started_at": now(),
            "step": "controleren",
            "log": [],
        }
        self._write()
        try:
            target, previous = self.check(tag)
        except StepError as exc:
            return self.finish("mislukt", str(exc))
        if dry_run:
            self.log(
                f"proef: zou een back-up maken, {previous[:12]} → {target[:12]} uitchecken, "
                "install.sh draaien en de gezondheid controleren"
            )
            return self.finish("gelukt", "dry-run: alles klaar, er is niets veranderd")
        try:
            self.step("back-up")
            out = self.sh("back-up", [self.backup, "maak", "voor-zelfupdate"], timeout=1800)
            backup = out.strip().splitlines()[-1] if out.strip() else ""
            if not backup.startswith("/"):
                raise StepError("back-up", "cssthema-backup gaf geen map terug")
            self.status["backup"] = backup
        except StepError as exc:
            return self.finish("mislukt", f"back-up mislukt, er is niets veranderd: {exc}")
        try:
            self.step("bijwerken")
            self.git("bijwerken", "checkout", "--detach", target)
            self.sh(
                "bijwerken", ["bash", str(self.app_dir / "deploy/debian/install.sh")], timeout=3600
            )
            self.step("gezondheid")
            if not self.healthy(target):
                raise StepError("gezondheid", "cssthema werd niet gezond na de update")
        except StepError as exc:
            self.log(f"fout in {exc.step}: {exc}")
            return self.rollback(previous, backup, str(exc))
        return self.finish("gelukt", f"bijgewerkt naar {tag} ({target[:12]})")

    def check(self, tag: str) -> tuple[str, str]:
        self.step("controleren")
        if not TAG_RE.match(tag):
            raise StepError("controleren", f"ongeldige tag {tag!r}")
        if not (self.app_dir / ".git").exists():
            raise StepError("controleren", f"{self.app_dir} is geen git-checkout")
        for path in (Path(self.backup), self.app_dir / "deploy/debian/install.sh"):
            if not path.exists():
                raise StepError("controleren", f"{path} ontbreekt")
        previous = self.git("controleren", "rev-parse", "HEAD")
        if not SHA_RE.match(previous):
            raise StepError("controleren", "huidige commit onbekend")
        self.status["from_commit"] = previous
        self.git("controleren", "fetch", "--tags", "--force", "origin", timeout=300)
        target = self.git("controleren", "rev-parse", "--verify", f"refs/tags/{tag}^{{commit}}")
        if not SHA_RE.match(target):
            raise StepError("controleren", f"tag {tag} niet gevonden op origin")
        self.status["to_commit"] = target
        if target == previous:
            raise StepError("controleren", f"{tag} draait al")
        free = self.free_bytes(self.app_dir)
        if free < MIN_FREE_BYTES:
            raise StepError("controleren", f"te weinig vrije ruimte ({free // 1024**2} MB)")
        return target, previous

    def rollback(self, previous: str, backup: str, reason: str) -> str:
        self.step("terugzetten")
        try:
            self.git("terugzetten", "checkout", "--detach", previous)
            self.sh("terugzetten", [self.backup, "terugzetten", backup, "-y"], timeout=3600)
            self.sh(
                "terugzetten",
                ["bash", str(self.app_dir / "deploy/debian/install.sh")],
                timeout=3600,
            )
            if not self.healthy(previous):
                raise StepError("terugzetten", "ook na het terugzetten niet gezond")
        except StepError as exc:
            return self.finish(
                "terugdraaien_mislukt",
                f"{reason}; terugzetten mislukt ({exc}). Met de hand: git -C {self.app_dir} "
                f"checkout --detach {previous} && {self.backup} terugzetten {backup} && "
                f"bash {self.app_dir}/deploy/debian/install.sh",
            )
        return self.finish(
            "teruggedraaid", f"{reason}; de vorige versie draait weer ({previous[:12]})"
        )


def read_request(path: Path) -> dict[str, object] | None:
    """De aanvraag van de api lezen en weghalen (geen symlink, klein, een gewoon bestand)."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    except FileNotFoundError:
        return None
    except OSError as exc:
        # Een symlink (ELOOP) of iets anders vreemds: weg ermee, niet volgen.
        print(f"request refused: {exc}", file=sys.stderr)
        path.unlink(missing_ok=True)
        return None
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_size > 4096:
            return None
        with os.fdopen(fd, "r", encoding="utf-8") as handle:
            fd = -1
            value = json.load(handle)
    except (OSError, ValueError):
        return None
    finally:
        if fd >= 0:
            os.close(fd)
        path.unlink(missing_ok=True)
    return value if isinstance(value, dict) else None


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="cssthema-update",
        description="Self-update of an installation without Docker and without ClusterForge.",
    )
    parser.add_argument("tag", nargs="?", help="release tag, e.g. v1.2.0")
    parser.add_argument("--dry-run", action="store_true", help="only check")
    parser.add_argument(
        "--aanvraag",
        "--request",
        dest="aanvraag",
        action="store_true",
        help="carry out the request from the dashboard",
    )
    parser.add_argument("--status", action="store_true", help="show the last status")
    args = parser.parse_args(argv)
    if args.status:
        path = STATUS_DIR / "status.json"
        print(path.read_text(encoding="utf-8") if path.exists() else "no update yet")
        return 0
    if os.geteuid() != 0:
        print("cssthema-update: run this as root", file=sys.stderr)
        return 1
    if args.aanvraag:
        request = read_request(UPDATE_DIR / "aanvraag.json")
        if request is None:
            print("no (valid) request")
            return 0
        state = Updater().run(
            str(request.get("tag") or ""),
            dry_run=bool(request.get("dry_run")),
            request_id=str(request.get("id") or ""),
            by=str(request.get("by") or ""),
        )
    elif args.tag:
        state = Updater().run(args.tag, dry_run=args.dry_run, by="cli")
    else:
        parser.print_help()
        return 2
    return 0 if state == "gelukt" else 1


if __name__ == "__main__":
    sys.exit(main())
