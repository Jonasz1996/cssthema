from cssthema.discover_cli import parse_list


def test_parse_list_reads_url_host_page_and_skips_comments() -> None:
    text = """
# mijn apps
https://192.168.114.20:8006/ proxmox.jbogaert.be
https://uptime.jbogaert.be/dashboard  uptime.jbogaert.be  dashboard  # na login

http://192.168.114.30/#/home
"""
    assert parse_list(text) == [
        ("https://192.168.114.20:8006/", "proxmox.jbogaert.be", None),
        ("https://uptime.jbogaert.be/dashboard", "uptime.jbogaert.be", "dashboard"),
        ("http://192.168.114.30/#/home", None, None),
    ]
