"""Plugin "Over & updates": versie-info, herkenning van de installatie, releases, aanvraag."""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from cssthema.config import Settings
from cssthema.services import over

SHA = "a" * 40
TAG_SHA = "b" * 40


def _settings(settings: Settings, tmp_path: Path, **kw: object) -> Settings:
    return settings.model_copy(
        update={
            "update_dir": tmp_path / "update",
            "update_status_dir": tmp_path / "update-status",
            **kw,
        }
    )


def test_parse_version_orders_prereleases_before_release() -> None:
    assert over.parse_version("v1.2.3") == (1, 2, 3, 1, "")
    assert over.parse_version("1.2.3-rc.1") == (1, 2, 3, 0, "rc.1")
    assert over.parse_version("main") is None
    v123, rc = over.parse_version("1.2.3"), over.parse_version("1.2.3-rc.1")
    assert v123 and rc and rc < v123


def test_build_info_from_environment(settings: Settings, tmp_path: Path) -> None:
    info = over.build_info(
        settings.model_copy(update={"build_commit": SHA, "build_date": "2026-12-13T10:00:00Z"}),
        tmp_path,
    )
    assert info.commit == SHA
    assert info.commit_short == "aaaaaaa"
    assert info.built_at == datetime(2026, 12, 13, 10, tzinfo=UTC)
    assert info.built_at_source == "build"


def test_build_info_reads_head_without_git(settings: Settings, tmp_path: Path) -> None:
    git = tmp_path / "repo" / ".git"
    (git / "refs" / "heads").mkdir(parents=True)
    (git / "HEAD").write_text("ref: refs/heads/main\n")
    (git / "packed-refs").write_text(f"# pack-refs\n{SHA} refs/heads/main\n")
    info = over._head_from_files(tmp_path / "repo")
    assert info == SHA
    assert over.build_info(settings, tmp_path / "geen-repo").commit is None


@pytest.mark.parametrize(
    ("files", "mode", "self_update"),
    [
        (["etc/cf-cssthema/cssthema.env", "etc/cssthema/cssthema.env"], "clusterforge", False),
        (["usr/local/lib/clusterforge/cssthema-ctl.sh"], "clusterforge", False),
        ([".dockerenv"], "docker", False),
        (["etc/cssthema/cssthema.env"], "debian", False),
        (
            [
                "etc/cssthema/cssthema.env",
                "usr/local/sbin/cssthema-update",
                "etc/systemd/system/cssthema-update.path",
            ],
            "debian",
            True,
        ),
        ([], "handmatig", False),
    ],
)
def test_detect_install(
    settings: Settings, tmp_path: Path, files: list[str], mode: str, self_update: bool
) -> None:
    for name in files:
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text("")
    info = over.detect_install(settings, tmp_path)
    assert info.mode == mode
    assert info.self_update is self_update
    assert info.source == "detectie"
    if mode == "debian" and not self_update:
        assert "/usr/local/sbin/cssthema-update" in info.missing


def test_detect_install_environment_wins(settings: Settings, tmp_path: Path) -> None:
    (tmp_path / "etc/cssthema").mkdir(parents=True)
    (tmp_path / "etc/cssthema/cssthema.env").write_text("")
    info = over.detect_install(
        settings.model_copy(update={"install_beheer": "clusterforge"}), tmp_path
    )
    assert (info.mode, info.source, info.self_update) == ("clusterforge", "omgeving", False)


def _config(**kw: object) -> over.Config:
    base: dict[str, object] = {
        "repo": "acme/cssthema",
        "repo_source": "standaard",
        "api_url": "https://gh.test",
        "api_url_source": "standaard",
        "docs_url": "",
        "docs_url_source": "standaard",
        "coffee_url": "",
        "coffee_url_source": "standaard",
        "sponsor_url": "",
        "sponsor_url_source": "standaard",
        "prerelease": False,
    }
    base.update(kw)
    return over.Config(**base)  # type: ignore[arg-type]


def _github(releases: list[dict[str, object]], status: int = 200) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["User-Agent"].startswith("cssthema/")
        if request.url.path.endswith("/releases"):
            return httpx.Response(status, json=releases)
        if "/commits/" in request.url.path:
            return httpx.Response(200, text=TAG_SHA)
        return httpx.Response(404)

    return httpx.MockTransport(handler)


RELEASES: list[dict[str, object]] = [
    {"tag_name": "v1.0.0", "name": "1.0.0", "body": "oud", "html_url": "u0"},
    {
        "tag_name": "v1.2.0",
        "name": "1.2",
        "body": "## Nieuw\n- x",
        "html_url": "u2",
        "target_commitish": "main",
        "published_at": "2026-12-12T08:00:00Z",
    },
    {"tag_name": "v1.3.0-rc.1", "prerelease": True, "body": "rc"},
    {"tag_name": "v9.9.9", "draft": True},
]


async def test_check_releases_newest_first_without_drafts_or_prereleases() -> None:
    over.forget()
    result = await over.check_releases(_config(), transport=_github(RELEASES), version="1.0.0")
    assert result.error is None
    assert [r.tag for r in result.releases] == ["v1.2.0", "v1.0.0"]
    assert result.latest and result.latest.tag == "v1.2.0"
    assert result.latest.notes.startswith("## Nieuw")
    assert result.latest.branch == "main"
    assert result.latest_commit == TAG_SHA
    assert result.update_available
    assert result.releases[1].newer is False


async def test_check_releases_with_prereleases_and_cache() -> None:
    over.forget()
    config = _config(prerelease=True)
    first = await over.check_releases(config, transport=_github(RELEASES), version="1.2.0")
    assert first.latest and first.latest.tag == "v1.3.0-rc.1"
    # Uit de cache: een transport dat faalt, wordt niet gebruikt (ook niet met vernieuwen).
    again = await over.check_releases(
        config, refresh=True, transport=_github([], status=500), version="1.2.0"
    )
    assert again is first


@pytest.mark.parametrize(
    ("status", "code"), [(404, "niet_gevonden"), (403, "limiet"), (500, "antwoord")]
)
async def test_check_releases_errors_are_codes(status: int, code: str) -> None:
    over.forget()
    result = await over.check_releases(_config(), transport=_github([], status=status))
    assert result.error == code
    assert result.releases == []
    assert not result.update_available


async def test_check_releases_unreachable() -> None:
    over.forget()

    def boom(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("plat", request=request)

    result = await over.check_releases(_config(), transport=httpx.MockTransport(boom))
    assert result.error == "onbereikbaar"


def test_request_update_writes_one_request(settings: Settings, tmp_path: Path) -> None:
    s = _settings(settings, tmp_path)
    s.update_dir.mkdir()
    assert over.update_status(s).state == "geen"
    status = over.request_update(s, tag="v1.2.0", dry_run=True, by="jonas@example.be")
    assert status.state == "aangevraagd"
    request = json.loads((s.update_dir / "aanvraag.json").read_text())
    assert request["tag"] == "v1.2.0"
    assert request["dry_run"] is True
    with pytest.raises(over.UpdateBusyError):
        over.request_update(s, tag="v1.2.0", dry_run=False, by="x")
    with pytest.raises(ValueError, match="ongeldige tag"):
        over.request_update(s, tag="main; rm -rf /", dry_run=False, by="x")


def test_update_status_reads_status_and_allows_new_after_stale(
    settings: Settings, tmp_path: Path
) -> None:
    s = _settings(settings, tmp_path)
    s.update_dir.mkdir()
    s.update_status_dir.mkdir()
    started = (datetime.now(UTC) - timedelta(hours=2)).isoformat()
    (s.update_status_dir / "status.json").write_text(
        json.dumps({"state": "bezig", "tag": "v1.1.0", "started_at": started, "log": ["x"]})
    )
    status = over.update_status(s)
    assert (status.state, status.tag, status.log) == ("bezig", "v1.1.0", ["x"])
    # Twee uur "bezig": de service is weg, een nieuwe aanvraag mag.
    assert over.request_update(s, tag="v1.2.0", dry_run=False, by="x").state == "aangevraagd"


def test_valid_url() -> None:
    assert over.valid_url("https://buymeacoffee.com/jonas")
    assert not over.valid_url("javascript:alert(1)")
    assert not over.valid_url("ftp://x")


def test_docker_update_command_uses_compose_dir(settings: Settings, tmp_path: Path) -> None:
    (tmp_path / ".dockerenv").write_text("")
    repo = over.detect_install(settings, tmp_path)
    assert repo.update_command is not None
    assert "docker/compose/docker-compose.yml --env-file .env pull" in repo.update_command
    standalone = over.detect_install(
        settings.model_copy(update={"compose_dir": "/opt/cssthema"}), tmp_path
    )
    assert standalone.update_command == (
        "cd /opt/cssthema && docker compose pull && docker compose up -d"
    )
