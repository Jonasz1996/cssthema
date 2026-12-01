"""Demo-inhoud voor de Zabbix-testopstelling (scripts/themes/zabbix/compose.yml).

Maakt de agent bereikbaar voor "Zabbix server", drie hosts met tags en een probleem van
elke ernst (Not classified tot Disaster). BASE=http://host:poort/ voor een andere Zabbix.
"""

import json
import os
import urllib.request

URL = os.environ.get("BASE", "http://localhost:8089/") + "api_jsonrpc.php"

PROBLEMEN = [  # (host, naam), index = ernst 0..5
    ("nas.lab", "Not classified test"),
    ("nas.lab", "Schijf /data bijna vol"),
    ("web01.lab", "Certificaat verloopt binnen 14 dagen"),
    ("db01.lab", "Trage queries in PostgreSQL"),
    ("web01.lab", "HTTP 502 op nextcloud"),
    ("db01.lab", "PostgreSQL is down"),
]
SCOPES = ["availability", "capacity", "security", "performance", "availability", "availability"]


def call(method: str, params: dict, token: str | None = None):
    headers = {"Content-Type": "application/json-rpc"}
    if token:
        headers["Authorization"] = "Bearer " + token
    body = json.dumps({"jsonrpc": "2.0", "method": method, "params": params, "id": 1}).encode()
    with urllib.request.urlopen(urllib.request.Request(URL, body, headers)) as resp:  # noqa: S310
        antwoord = json.load(resp)
    if "error" in antwoord:
        print(method, antwoord["error"])
    return antwoord.get("result")


def main() -> None:
    token = call("user.login", {"username": "Admin", "password": "zabbix"})
    # host.update met interfaces werkt op 7.0 tot 8.0 (8.0 heeft geen hostinterface.update)
    host = call("host.get", {"hostids": "10084", "selectInterfaces": "extend"}, token)[0]
    agent = {**host["interfaces"][0], "useip": 0, "dns": "zabbix-agent"}
    agent = {k: agent[k] for k in ("interfaceid", "type", "main", "useip", "ip", "dns", "port")}
    call("host.update", {"hostid": "10084", "interfaces": [agent]}, token)
    groep = call("hostgroup.get", {"filter": {"name": ["Linux servers"]}}, token)[0]["groupid"]
    for naam, rol in (("web01.lab", "web"), ("db01.lab", "db"), ("nas.lab", "opslag")):
        tags = [{"tag": "omgeving", "value": "lab"}, {"tag": "rol", "value": rol}]
        host = call(
            "host.create", {"host": naam, "groups": [{"groupid": groep}], "tags": tags}, token
        )
        item = {
            "hostid": host["hostids"][0],
            "name": "Uptime server",
            "key_": "zabbix[uptime]",
            "type": 5,  # Zabbix internal: werkt zonder agent
            "value_type": 3,
            "delay": "30s",
        }
        call("item.create", item, token)
    for ernst, (host, naam) in enumerate(PROBLEMEN):
        trigger = {
            "description": naam,
            "expression": f"last(/{host}/zabbix[uptime])>0",
            "priority": ernst,
            "tags": [
                {"tag": "scope", "value": SCOPES[ernst]},
                {"tag": "component", "value": "test"},
            ],
        }
        call("trigger.create", trigger, token)
    print("ok: problemen verschijnen binnen een minuut")


if __name__ == "__main__":
    main()
