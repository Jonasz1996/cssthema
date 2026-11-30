"""Authentik-blueprint (B5): geldige YAML die klopt met wat cssthema verwacht."""

from pathlib import Path
from typing import Any

import pytest

from cssthema.config import Settings

yaml = pytest.importorskip("yaml")

BLUEPRINT = Path(__file__).resolve().parents[3] / "deploy" / "authentik" / "cssthema-blueprint.yaml"


class _Loader(yaml.SafeLoader):  # type: ignore[misc,name-defined]
    pass


def _tag(loader: Any, node: Any) -> dict[str, Any]:
    value = (
        loader.construct_sequence(node, deep=True)
        if isinstance(node, yaml.SequenceNode)
        else loader.construct_scalar(node)
    )
    return {"tag": node.tag, "value": value}


for _name in ("!Find", "!KeyOf", "!Context"):
    _Loader.add_constructor(_name, _tag)


def _entries(model: str) -> list[dict[str, Any]]:
    data = yaml.load(BLUEPRINT.read_text(), Loader=_Loader)
    assert data["version"] == 1
    return [e for e in data["entries"] if e["model"] == model]


def test_groups_match_the_default_role_groups() -> None:
    settings = Settings()
    expected = {
        *settings.oidc_admin_groups,
        *settings.oidc_editor_groups,
        *settings.oidc_viewer_groups,
    }
    groups = {e["attrs"]["name"] for e in _entries("authentik_core.group")}
    assert groups == expected


def test_provider_uses_the_scopes_and_callback_of_cssthema() -> None:
    (provider,) = _entries("authentik_providers_oauth2.oauth2provider")
    attrs = provider["attrs"]
    assert attrs["client_type"] == "confidential"
    scopes = {m["value"][1][1] for m in attrs["property_mappings"]}
    assert scopes == set(Settings().oidc_scopes.split())
    assert attrs["redirect_uris"][0]["url"] == {"tag": "!Context", "value": "redirect_uri"}
    data = yaml.load(BLUEPRINT.read_text(), Loader=_Loader)
    assert data["context"]["redirect_uri"].endswith("/api/v1/auth/oidc/callback")


def test_every_group_is_bound_to_the_application() -> None:
    bindings = _entries("authentik_policies.policybinding")
    bound = {b["identifiers"]["group"]["value"][1][1] for b in bindings}
    assert bound == {e["attrs"]["name"] for e in _entries("authentik_core.group")}
    assert len({b["attrs"]["order"] for b in bindings}) == len(bindings)


BRAND_BLUEPRINT = (
    BLUEPRINT.parents[2] / "themes" / "pakket" / "authentik" / "cssthema-brand-blueprint.yaml"
)
HS_AUTHENTIK = BLUEPRINT.parents[2] / "themes" / "huisstijl" / "hs-authentik.css"


def test_brand_blueprint_puts_the_huisstijl_in_custom_css() -> None:
    """R2-10: alleen `branding_custom_css` van de brand, met precies hs-authentik.css."""
    data = yaml.load(BRAND_BLUEPRINT.read_text(), Loader=_Loader)
    assert data["version"] == 1
    assert data["context"]["brand_domain"] == "authentik-default"
    [entry] = data["entries"]
    assert entry["model"] == "authentik_brands.brand"
    assert entry["state"] == "present"
    assert entry["identifiers"] == {"domain": {"tag": "!Context", "value": "brand_domain"}}
    assert set(entry["attrs"]) == {"branding_custom_css"}
    assert entry["attrs"]["branding_custom_css"].strip() == HS_AUTHENTIK.read_text().strip()
