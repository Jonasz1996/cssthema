"""Proxy hosts uit de NPM-API (cssthema.domain.npm_hosts)."""

from cssthema.domain import npm_hosts as n


def test_rule_state() -> None:
    assert (
        n.rule_state("sub_filter '</head>' '<link href=\"https://c/host/$host.css\">';") == "active"
    )
    assert n.rule_state("sub_filter '</head>' '<link href=\"https://c/proxmox.css\">';") == "old"
    assert n.rule_state("proxy_set_header X 1;") == "none"
    assert n.rule_state("") == "none"


def test_parse_hosts_skips_junk_and_sorts() -> None:
    raw = [
        {
            "id": 2,
            "domain_names": ["Proxmox100.jbogaert.be", "*.wild.be"],
            "enabled": 1,
            "forward_scheme": "https",
            "forward_host": "192.168.114.20",
            "forward_port": 8006,
            "advanced_config": "",
        },
        {"id": 1, "domain_names": ["a..b"], "enabled": True},
        "rommel",
        {"id": 3, "domain_names": ["auth.jbogaert.be"], "enabled": 0, "advanced_config": None},
    ]
    hosts = n.parse_hosts(raw)
    assert [h.hostnames for h in hosts] == [("auth.jbogaert.be",), ("proxmox100.jbogaert.be",)]
    assert hosts[0].enabled is False
    assert hosts[1].forward == "https://192.168.114.20:8006"
    assert n.parse_hosts({"error": 1}) == []


def test_per_app_block_counts_as_active() -> None:
    from cssthema.domain.hosts import snippet_per_app

    block = snippet_per_app("https://css.example.be", "a.example.be", ["huisstijl"], [])
    assert n.rule_state(block) == "active"
    assert n.rule_state(block.replace('data-cssthema="vast-', 'data-x="')) == "old"
