from cssthema.discover_cli import parse_list


def test_parse_list_reads_url_host_page_and_skips_comments() -> None:
    text = """
# mijn apps
https://192.0.2.20:8006/ proxmox.example.com
https://uptime.example.com/dashboard  uptime.example.com  dashboard  # na login

http://192.0.2.30/#/home
"""
    assert parse_list(text) == [
        ("https://192.0.2.20:8006/", "proxmox.example.com", None),
        ("https://uptime.example.com/dashboard", "uptime.example.com", "dashboard"),
        ("http://192.0.2.30/#/home", None, None),
    ]
