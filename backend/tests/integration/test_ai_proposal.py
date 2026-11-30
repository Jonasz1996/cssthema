"""AI-voorstel voor een thema (/api/v1/themes/{id}/ai-voorstel) met een nagebootste Claude."""

import json
import uuid
from types import SimpleNamespace
from typing import Any

import pytest
from pydantic import SecretStr

from cssthema.services import ai_proposal
from tests.integration.api_helpers import Api

PAGE = (
    "<!doctype html><html><head><title>pve01 - Proxmox Virtual Environment</title>"
    "<style>:root{--pve-bg:#fff}</style></head>"
    '<body class="x-body"><div class="x-viewport"><button class="x-btn">Ok</button></div>'
    "</body></html>"
)


class _Stream:
    def __init__(self, calls: list[dict[str, Any]], kwargs: dict[str, Any], reply: Any) -> None:
        calls.append(kwargs)
        self.reply = reply

    async def __aenter__(self) -> "_Stream":
        return self

    async def __aexit__(self, *args: object) -> None:
        return None

    async def get_final_message(self) -> Any:
        return self.reply


def fake_client(calls: list[dict[str, Any]], reply: Any) -> Any:
    def stream(**kwargs: Any) -> _Stream:
        return _Stream(calls, kwargs, reply)

    return SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(stream=stream)))


def message(text: str, stop_reason: str = "end_turn") -> Any:
    return SimpleNamespace(
        content=[SimpleNamespace(type="text", text=text)],
        stop_reason=stop_reason,
        model="test-model",
        usage=SimpleNamespace(input_tokens=10, output_tokens=20),
    )


async def snapshot(api: Api) -> str:
    response = await api.client.post(
        "/api/v1/pages",
        files={"file": ("index.html", PAGE.encode(), "text/html")},
        data={"hostname": f"ai-{uuid.uuid4().hex[:8]}.example.be"},
    )
    assert response.status_code == 200, response.text
    return str(response.json()["snapshot_id"])


def enable(api: Api) -> None:
    api.app.state.settings = api.app.state.settings.model_copy(
        update={"anthropic_api_key": SecretStr("sk-test")}
    )


async def test_without_key_the_endpoint_says_ai_is_off(api: Api) -> None:
    theme = await api.create_theme()
    meta = (await api.client.get("/api/v1/meta")).json()
    assert meta["ai_enabled"] is False
    response = await api.client.post(
        f"/api/v1/themes/{theme['id']}/ai-voorstel", json={"snapshot_id": str(uuid.uuid4())}
    )
    assert response.status_code == 503
    assert response.json()["code"] == "ai_unavailable"


async def test_proposal_uses_the_analysis_and_returns_css(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(api)
    calls: list[dict[str, Any]] = []
    reply = message(json.dumps({"css": ".x-btn{color:var(--ct-fg,#eee)}", "uitleg": "Knoppen."}))
    monkeypatch.setattr(ai_proposal, "_client", lambda key: fake_client(calls, reply))
    theme = await api.create_theme()
    snapshot_id = await snapshot(api)

    assert (await api.client.get("/api/v1/meta")).json()["ai_enabled"] is True
    response = await api.client.post(
        f"/api/v1/themes/{theme['id']}/ai-voorstel",
        json={"snapshot_id": snapshot_id, "style": "nord", "note": "rustig"},
    )
    assert response.status_code == 200, response.text
    assert response.json() == {
        "css": ".x-btn{color:var(--ct-fg,#eee)}",
        "uitleg": "Knoppen.",
        "model": "test-model",
    }
    brief = json.dumps(calls[0]["messages"])
    assert "x-btn" in brief and "Proxmox VE" in brief and "Nord" in brief and "rustig" in brief
    # De draft wordt niet aangeraakt: het is een voorstel.
    draft = (await api.client.get(f"/api/v1/themes/{theme['id']}/draft")).json()
    assert "x-btn" not in draft["css"]


async def test_refusal_and_garbage_become_a_clear_error(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    enable(api)
    theme = await api.create_theme()
    snapshot_id = await snapshot(api)
    for reply in (message("", "refusal"), message("geen json")):
        monkeypatch.setattr(ai_proposal, "_client", lambda key, r=reply: fake_client([], r))
        response = await api.client.post(
            f"/api/v1/themes/{theme['id']}/ai-voorstel", json={"snapshot_id": snapshot_id}
        )
        assert response.status_code == 503, response.text
        assert response.json()["code"] == "ai_unavailable"
