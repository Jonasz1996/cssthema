from cssthema.domain.dom_analysis import analyse
from cssthema.domain.fingerprints import detect, service_type


def test_proxmox_and_pbs_are_told_apart() -> None:
    body = '<body class="x-body"><div class="x-viewport"></div></body></html>'
    pve = "<html><head><title>pve01 - Proxmox Virtual Environment</title></head>" + body
    pbs = "<html><head><title>pbs - Proxmox Backup Server</title></head>" + body
    found = detect(pve, "https://192.168.114.20:8006/", analyse(pve))
    assert found is not None and found.key == "proxmox" and found.pitfalls
    assert service_type(found.key) == "proxmox"
    found = detect(pbs, "", analyse(pbs))
    assert found is not None and found.key == "pbs"
    assert service_type("pbs") == "generic"


def test_shadow_dom_apps_and_unknown_pages() -> None:
    ak = "<html><body><ak-flow-executor></ak-flow-executor></body></html>"
    found = detect(ak)
    assert found is not None and found.key == "authentik"
    assert any("Shadow DOM" in p for p in found.pitfalls)
    assert (
        detect("<html><title>Mijn app</title><body><div class='card'></div></body></html>") is None
    )
