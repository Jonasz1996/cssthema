"""Zabbix-items per host (R2-5): de python-stukjes in zabbix-cssthema.conf op voorbeelddata."""

import json
import re
import subprocess
import sys
from pathlib import Path

CONF = Path(__file__).resolve().parents[3] / "deploy" / "debian" / "zabbix-cssthema.conf"

HEALTH = {
    "hosts": [
        {"hostname": "*", "check": None},
        {
            "hostname": "jellyfin.example.be",
            "check": {"drift": {"status": "broken", "version": "10.11.0"}},
        },
        {"hostname": "grafana.example.be", "check": {"drift": None}},
    ]
}


def _snippet(key: str) -> str:
    for line in CONF.read_text().splitlines():
        if line.startswith(f"UserParameter={key},"):
            match = re.search(r"python3 -c '(.*?)'", line)
            assert match, line
            return match.group(1)
    raise AssertionError(f"{key} ontbreekt")


def _run(key: str, *args: str) -> str:
    result = subprocess.run(  # noqa: S603 (vaste code uit de repo)
        [sys.executable, "-c", _snippet(key), *args],
        input=json.dumps(HEALTH),
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout.strip()


def test_discovery_lists_checked_hosts() -> None:
    found = json.loads(_run("cssthema.thema.discovery"))
    assert found == [{"{#HOST}": "jellyfin.example.be"}, {"{#HOST}": "grafana.example.be"}]


def test_status_and_version_per_host() -> None:
    assert _run("cssthema.thema.status[*]", "jellyfin.example.be") == "broken"
    assert _run("cssthema.thema.versie[*]", "jellyfin.example.be") == "10.11.0"
    assert _run("cssthema.thema.status[*]", "grafana.example.be") == "-"
    assert _run("cssthema.thema.versie[*]", "onbekend.example.be") == "-"


BEHEER = CONF.with_name("zabbix-cssthema-beheer.conf")
SYSTEM = {
    "database_bytes": 12345678,
    "disks": [
        {"name": "storage", "exists": True, "total_bytes": 200, "free_bytes": 15},
        {"name": "css-files", "exists": False, "total_bytes": None, "free_bytes": None},
    ],
}


def _run_beheer(key: str, data: object, *args: str) -> str:
    for line in BEHEER.read_text().splitlines():
        if line.startswith(f"UserParameter={key},"):
            match = re.search(r"python3 -c '(.*?)'", line)
            assert match, line
            break
    else:
        raise AssertionError(f"{key} ontbreekt")
    result = subprocess.run(  # noqa: S603 (vaste code uit de repo)
        [sys.executable, "-c", match.group(1), *args],
        input=json.dumps(data),
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout.strip()


def test_system_items_from_api_system() -> None:
    """R5-10: databasegrootte en % vrij per map uit GET /api/v1/system."""
    assert _run_beheer("cssthema.systeem.database", SYSTEM) == "12345678"
    assert _run_beheer("cssthema.systeem.database", {"database_bytes": None}) == "-1"
    assert _run_beheer("cssthema.systeem.vrij[*]", SYSTEM, "storage") == "7.5"
    assert _run_beheer("cssthema.systeem.vrij[*]", SYSTEM, "css-files") == "-1"
