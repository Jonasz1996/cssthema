"""deploy/debian/cssthema-update.py: zelfupdate met back-up, gezondheid en terugzetten."""

import importlib.util
import json
import os
from collections.abc import Sequence
from pathlib import Path
from types import ModuleType

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "deploy" / "debian" / "cssthema-update.py"
OLD = "1" * 40
NEW = "2" * 40


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("cssthema_update", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


upd = _load()


class FakeServer:
    """Speelt git, cssthema-backup en install.sh na; onthoudt elk commando."""

    def __init__(
        self,
        tmp: Path,
        *,
        install_fails: int = 0,
        backup_fails: bool = False,
        healthy_after: str | None = NEW,
        restore_fails: bool = False,
    ) -> None:
        self.app = tmp / "app"
        (self.app / ".git").mkdir(parents=True)
        (self.app / "deploy/debian").mkdir(parents=True)
        (self.app / "deploy/debian/install.sh").write_text("")
        self.backup = tmp / "cssthema-backup"
        self.backup.write_text("")
        self.head = OLD
        self.calls: list[list[str]] = []
        self.install_fails = install_fails
        self.backup_fails = backup_fails
        self.healthy_after = healthy_after
        self.restore_fails = restore_fails

    def __call__(
        self, cmd: Sequence[str], env: dict[str, str] | None, timeout: int
    ) -> tuple[int, str]:
        cmd = list(cmd)
        self.calls.append(cmd)
        if cmd[0] == "git":
            args = cmd[3:]
            if args[:1] == ["rev-parse"] and args[-1] == "HEAD":
                return 0, self.head + "\n"
            if args[:1] == ["fetch"]:
                return 0, ""
            if args[:2] == ["rev-parse", "--verify"]:
                return (0, NEW + "\n") if "v1.2.0" in args[2] else (128, "fatal: onbekend")
            if args[:2] == ["checkout", "--detach"]:
                self.head = args[2]
                return 0, ""
        if cmd[0] == str(self.backup):
            if cmd[1] == "maak":
                return (
                    (1, "pg_dump faalde")
                    if self.backup_fails
                    else (0, "/b/20261213-voor-zelfupdate\n")
                )
            if cmd[1] == "terugzetten":
                return (1, "kapot") if self.restore_fails else (0, "Teruggezet")
        if cmd[0] == "bash":
            if self.install_fails:
                self.install_fails -= 1
                return 1, "install.sh: mislukt"
            return 0, "cssthema draait."
        return 0, ""

    def ready(self) -> bool:
        return self.healthy_after is not None and self.head in (self.healthy_after, OLD)

    def updater(self, tmp: Path) -> object:
        return upd.Updater(
            app_dir=self.app,
            status_dir=tmp / "status",
            backup=str(self.backup),
            runner=self,
            ready=self.ready,
            sleep=lambda _s: None,
            free_bytes=lambda _p: 10 * 1024**3,
            health_seconds=10,
        )


def _status(tmp: Path) -> dict[str, object]:
    return json.loads((tmp / "status" / "status.json").read_text())


def test_happy_path_backs_up_first_then_updates(tmp_path: Path) -> None:
    server = FakeServer(tmp_path)
    assert server.updater(tmp_path).run("v1.2.0", request_id="r1", by="jonas") == "gelukt"
    kinds = [c[1] if c[0] != "git" else c[3] for c in server.calls]
    assert (
        kinds.index("maak")
        < kinds.index("checkout")
        < kinds.index(str(server.app / "deploy/debian/install.sh"))
    )
    status = _status(tmp_path)
    assert status["state"] == "gelukt"
    assert status["from_commit"] == OLD
    assert status["to_commit"] == NEW
    assert status["backup"] == "/b/20261213-voor-zelfupdate"
    assert server.head == NEW


def test_dry_run_changes_nothing(tmp_path: Path) -> None:
    server = FakeServer(tmp_path)
    assert server.updater(tmp_path).run("v1.2.0", dry_run=True) == "gelukt"
    flat = [" ".join(c) for c in server.calls]
    assert not any("checkout" in c or " maak " in f"{c} " or c.startswith("bash") for c in flat)
    assert server.head == OLD
    assert _status(tmp_path)["dry_run"] is True


def test_unknown_tag_and_invalid_tag_fail_at_check(tmp_path: Path) -> None:
    server = FakeServer(tmp_path)
    assert server.updater(tmp_path).run("v9.0.0") == "mislukt"
    assert server.updater(tmp_path).run("main; rm -rf /") == "mislukt"
    assert "ongeldige tag" in str(_status(tmp_path)["message"])
    assert server.head == OLD
    assert not any(c[0] == "bash" for c in server.calls)


def test_failed_backup_stops_before_anything_changes(tmp_path: Path) -> None:
    server = FakeServer(tmp_path, backup_fails=True)
    assert server.updater(tmp_path).run("v1.2.0") == "mislukt"
    assert server.head == OLD
    assert "back-up mislukt" in str(_status(tmp_path)["message"])


def test_failed_install_rolls_back(tmp_path: Path) -> None:
    server = FakeServer(tmp_path, install_fails=1)
    assert server.updater(tmp_path).run("v1.2.0") == "teruggedraaid"
    assert server.head == OLD
    assert [str(server.backup), "terugzetten", "/b/20261213-voor-zelfupdate", "-y"] in server.calls
    assert _status(tmp_path)["step"] == "terugzetten"


def test_unhealthy_after_update_rolls_back(tmp_path: Path) -> None:
    server = FakeServer(tmp_path, healthy_after=OLD)
    server.ready = lambda: server.head == OLD  # type: ignore[method-assign]
    assert server.updater(tmp_path).run("v1.2.0") == "teruggedraaid"
    assert server.head == OLD


def test_failed_rollback_gives_manual_commands(tmp_path: Path) -> None:
    server = FakeServer(tmp_path, install_fails=1, restore_fails=True)
    assert server.updater(tmp_path).run("v1.2.0") == "terugdraaien_mislukt"
    message = str(_status(tmp_path)["message"])
    assert f"checkout --detach {OLD}" in message
    assert "terugzetten /b/20261213-voor-zelfupdate" in message


def test_read_request_refuses_symlinks_and_removes_the_request(tmp_path: Path) -> None:
    secret = tmp_path / "geheim"
    secret.write_text('{"tag": "v1.2.0"}')
    link = tmp_path / "aanvraag.json"
    os.symlink(secret, link)
    assert upd.read_request(link) is None
    assert not link.exists()
    assert secret.exists()

    link.write_text(json.dumps({"tag": "v1.2.0", "id": "x"}))
    assert upd.read_request(link) == {"tag": "v1.2.0", "id": "x"}
    assert not link.exists()
    assert upd.read_request(link) is None


def test_main_requires_root(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(upd.os, "geteuid", lambda: 1000)
    assert upd.main(["v1.2.0"]) == 1
    assert "root" in capsys.readouterr().err
