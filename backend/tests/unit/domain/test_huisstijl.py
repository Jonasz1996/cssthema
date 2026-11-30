"""Huisstijl op alle hosts: de planning per host (cssthema.domain.huisstijl)."""

from pathlib import Path

from cssthema.domain import hosts as host_domain
from cssthema.domain import huisstijl as h
from cssthema.domain.css.linter import lint

THEMES = Path(__file__).resolve().parents[4] / "themes"


def stack(styles: list[str], scripts: list[str] | None = None) -> h.Stack:
    return h.Stack(styles, ["algemeen"] if scripts is None else scripts)


def test_proxmox_gets_base_after_kern_and_app_theme_last() -> None:
    plan = h.plan_host(
        "proxmox100.jbogaert.be",
        current=stack(["alg-kern", "alg-fw-extjs", "alg-proxmox"]),
    )
    assert plan.action == "update"
    assert plan.app == "Proxmox VE"
    assert plan.after is not None
    assert plan.after.styles == [
        "alg-kern",
        "huisstijl",
        "alg-fw-extjs",
        "alg-proxmox",
        "hs-proxmox",
    ]
    assert plan.after.scripts == ["algemeen"]


def test_running_twice_changes_nothing() -> None:
    first = h.plan_host("proxmox150.jbogaert.be", current=stack(["alg-kern", "alg-proxmox"]))
    assert first.after is not None
    second = h.plan_host("proxmox150.jbogaert.be", current=first.after)
    assert second.action == "unchanged"


def test_proxmox_without_extjs_gets_the_framework() -> None:
    plan = h.plan_host("pve2.example.be", current=stack(["alg-kern"]))
    assert plan.after is not None
    assert plan.after.styles == ["alg-kern", "huisstijl", "alg-fw-extjs", "hs-proxmox"]


def test_backup_before_proxmox_rule() -> None:
    plan = h.plan_host("piproxmoxbackup.jbogaert.be", current=None, baseline=stack(["alg-kern"]))
    assert plan.action == "create"
    assert plan.after is not None
    assert plan.after.styles[-2:] == ["hs-proxmox", "hs-proxmox-backup"]


def test_full_theme_keeps_algemeen_and_gets_no_extra_framework() -> None:
    plan = h.plan_host("proxmox200.jbogaert.be", current=stack(["algemeen", "alg-proxmox"]))
    assert plan.after is not None
    assert plan.after.styles == ["algemeen", "huisstijl", "alg-proxmox", "hs-proxmox"]


def test_stack_without_kern_gets_kern_and_base_first_and_never_algemeen() -> None:
    plan = h.plan_host("onbekend.example.be", current=stack(["oud-thema"]))
    assert plan.after is not None
    assert plan.after.styles == ["alg-kern", "huisstijl", "oud-thema"]
    assert "algemeen" not in plan.after.styles


def test_default_host_gets_only_the_base() -> None:
    plan = h.plan_host("*", current=stack(["alg-kern", "alg-fw-bootstrap"]))
    assert plan.app is None
    assert plan.after is not None
    assert plan.after.styles == ["alg-kern", "huisstijl", "alg-fw-bootstrap"]


def test_vaults_lose_the_script() -> None:
    for name in ("vaultx.jbogaert.be", "vaultwarden.jbogaert.be"):
        plan = h.plan_host(name, current=stack(["alg-kern"]))
        assert plan.after is not None
        assert plan.after.scripts == [], name
    vaultx = h.plan_host("vaultx.jbogaert.be", current=stack(["alg-kern"]))
    assert vaultx.after is not None and vaultx.after.styles[-1] == "hs-vaultx"


def test_skips() -> None:
    assert h.plan_host("authentik.jbogaert.be", current=None).action == "skip"
    assert h.plan_host("nginx105.jbogaert.be", current=None).action == "skip"
    assert h.plan_host("allow.jbogaert.be", current=stack(["x"])).action == "skip"
    excluded = h.plan_host("proxmox100.jbogaert.be", current=stack(["alg-kern"]), excluded=True)
    assert excluded.action == "skip"
    disabled = h.plan_host("www.jbogaert.be", current=stack(["alg-kern"]), enabled=False)
    assert disabled.action == "skip"
    empty = h.plan_host("www.jbogaert.be", current=stack([], []))
    assert empty.action == "skip"


def test_new_host_follows_default_stack() -> None:
    plan = h.plan_host(
        "clusterforge.jbogaert.be",
        current=None,
        default=stack(["alg-kern", "alg-fw-bootstrap"]),
    )
    assert plan.action == "create"
    assert plan.after is not None
    assert plan.after.styles == ["alg-kern", "huisstijl", "alg-fw-bootstrap", "hs-clusterforge"]


def test_media_apps_share_one_theme() -> None:
    for first in ("plex", "jellyfin", "tautulli", "readarr", "sonarr", "photoprism", "metube"):
        assert h.app_for(f"{first}.jbogaert.be") == h.app_for("plex.jbogaert.be")
    assert h.wants_binding("jellyfin.jbogaert.be")
    assert not h.wants_binding("gitea.jbogaert.be")
    assert not h.wants_binding("authentik.jbogaert.be")


def test_every_theme_file_exists_and_lints_clean() -> None:
    for name in h.theme_files():
        path = THEMES / "huisstijl" / f"{name}.css"
        assert path.is_file(), name
        result = lint(path.read_text(encoding="utf-8"), allowed_hosts=[], max_bytes=1_000_000)
        assert result.ok, (name, result.errors)


def test_every_baseline_host_gets_a_plan_with_known_names() -> None:
    text = (THEMES / "hosts-modules.conf").read_text(encoding="utf-8")
    hosts, _ = host_domain.parse_npm_config(text)
    known = {
        p.stem for sub in ("modules", "apps", "huisstijl") for p in (THEMES / sub).glob("*.css")
    }
    for host in hosts:
        plan = h.plan_host(host.hostname, current=None, baseline=h.Stack(host.styles, host.scripts))
        if plan.after is not None:
            unknown = set(plan.after.styles) - known
            assert not unknown, (host.hostname, unknown)


def test_removal_takes_out_only_huisstijl() -> None:
    current = h.Stack(
        ["alg-kern", "huisstijl", "alg-fw-extjs", "alg-proxmox", "hs-proxmox"], ["algemeen"]
    )
    plan = h.plan_removal("proxmox100.jbogaert.be", current=current)
    assert plan.action == "update"
    assert plan.after is not None
    assert plan.after.styles == ["alg-kern", "alg-fw-extjs", "alg-proxmox"]
    assert plan.after.scripts == ["algemeen"]
    again = h.plan_removal("proxmox100.jbogaert.be", current=plan.after)
    assert again.action == "unchanged"


def test_light_auto_comes_last_and_can_be_switched_or_removed() -> None:
    current = stack(["alg-kern", "alg-proxmox"])
    auto = h.plan_host("proxmox100.jbogaert.be", current=current, light="auto")
    assert auto.after is not None
    assert auto.after.styles[-1] == "alg-var-auto"
    # Zonder keuze blijft de variant staan, ook achter het app-thema.
    kept = h.plan_host("proxmox100.jbogaert.be", current=auto.after)
    assert kept.action == "unchanged"
    forced = h.plan_host("proxmox100.jbogaert.be", current=auto.after, light="licht")
    assert forced.after is not None
    assert forced.after.styles[-1] == "alg-var-licht"
    assert "alg-var-auto" not in forced.after.styles
    off = h.plan_host("proxmox100.jbogaert.be", current=auto.after, light="uit")
    assert off.after is not None
    assert not any(n.startswith("alg-var-") for n in off.after.styles)
    assert off.after.styles[-1] == "hs-proxmox"


def test_light_variants_lint_clean_and_auto_uses_the_media_query() -> None:
    for name in h.LIGHT_STYLES.values():
        text = (THEMES / "varianten" / f"{name}.css").read_text()
        assert not lint(text, allowed_hosts=(), max_bytes=500_000).errors, name
        assert "--alg-tekst:" in text and "--hs-kaart:" in text
    auto = (THEMES / "varianten" / "alg-var-auto.css").read_text()
    assert "@media (prefers-color-scheme: light)" in auto
