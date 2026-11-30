import pytest

from cssthema.domain.export.userstyle import build_userstyle, valid_domain


def test_userstyle_header_and_domain_block() -> None:
    text = build_userstyle(
        name="Proxmox */ donker",
        slug="proxmox",
        version=3,
        domain="proxmox.jbogaert.be",
        css='@charset "utf-8";\n@import url("https://x/f.css");\n.x-btn{color:red}',
    )
    assert text.startswith("/* ==UserStyle==\n")
    assert "@name           Proxmox * / donker (proxmox.jbogaert.be)" in text
    assert "@namespace      cssthema/proxmox" in text
    assert "@version        3.0.0" in text
    assert text.count("*/") == 1  # alleen het einde van de kop
    head, block = text.split('@-moz-document domain("proxmox.jbogaert.be") {')
    assert '@import url("https://x/f.css");' in head
    assert "@charset" not in text
    assert block.strip() == ".x-btn{color:red}\n}"


@pytest.mark.parametrize(
    ("value", "ok"),
    [
        ("proxmox.jbogaert.be", True),
        ("localhost", True),
        ('evil") { } /*', False),
        ("Proxmox.be", False),
        ("", False),
    ],
)
def test_valid_domain(value: str, ok: bool) -> None:
    assert valid_domain(value) is ok
