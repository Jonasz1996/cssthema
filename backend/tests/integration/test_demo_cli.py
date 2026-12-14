"""`cssthema-demo`: demothema's gepubliceerd en demohosts, idempotent, niets van jou geraakt."""

import argparse
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from cssthema import demo_cli
from cssthema.config import Settings


async def _clean(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM themes WHERE slug LIKE 'demo-%'"))
        await conn.execute(text("DELETE FROM services WHERE slug LIKE 'demo-%'"))
        await conn.execute(
            text("DELETE FROM host_bindings WHERE hostname LIKE '%.demo.example.com'")
        )


@pytest.fixture
async def clean(
    engine: AsyncEngine, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[None]:
    monkeypatch.setattr(demo_cli, "get_settings", lambda: settings)
    await _clean(engine)
    yield
    await _clean(engine)


async def test_demo_seed_publishes_themes_and_hosts(
    engine: AsyncEngine, clean: None, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await demo_cli._run(argparse.Namespace(lijst=True, opnieuw=False)) == 0
    async with engine.connect() as conn:
        assert (
            await conn.execute(text("SELECT count(*) FROM themes WHERE slug LIKE 'demo-%'"))
        ).scalar() == 0

    assert await demo_cli._run(argparse.Namespace(lijst=False, opnieuw=False)) == 0
    async with engine.connect() as conn:
        live = (
            await conn.execute(
                text(
                    "SELECT count(*) FROM themes"
                    " WHERE slug LIKE 'demo-%' AND published_version_id IS NOT NULL"
                )
            )
        ).scalar()
        hosts = (
            await conn.execute(
                text(
                    "SELECT hostname, styles FROM host_bindings"
                    " WHERE hostname LIKE '%.demo.example.com'"
                )
            )
        ).all()
    assert live == 1 + len(demo_cli.APPS)
    assert len(hosts) == len(demo_cli.APPS)
    assert all(styles for _, styles in hosts)  # geen host zonder thema
    async with engine.connect() as conn:
        linked = (
            await conn.execute(
                text(
                    "SELECT count(*) FROM themes t JOIN services s ON s.id = t.service_id"
                    " WHERE t.slug = s.slug AND s.base_url LIKE 'https://%.demo.example.com/'"
                )
            )
        ).scalar()
    assert linked == len(demo_cli.APPS)  # elke app een demodienst met zijn thema
    assert ("grafana.demo.example.com", ["demo-huisstijl", "demo-grafana"]) in [
        tuple(h) for h in hosts
    ]

    capsys.readouterr()
    assert await demo_cli._run(argparse.Namespace(lijst=False, opnieuw=False)) == 0
    assert "0 added" in capsys.readouterr().out
    async with engine.connect() as conn:
        without_palette = (
            await conn.execute(
                text("SELECT count(*) FROM themes WHERE slug LIKE 'demo-%' AND palette_id IS NULL")
            )
        ).scalar()
    assert without_palette == 0


async def test_demo_seed_opnieuw_resets_demo_data_only(
    engine: AsyncEngine, clean: None, capsys: pytest.CaptureFixture[str]
) -> None:
    assert await demo_cli._run(argparse.Namespace(lijst=False, opnieuw=False)) == 0
    async with engine.begin() as conn:
        await conn.execute(text("UPDATE themes SET draft_css = 'x{}' WHERE slug = 'demo-grafana'"))
        # Een oudere versie maakte ook een lege host vault.demo.example.com.
        await conn.execute(
            text(
                "INSERT INTO host_bindings (id, hostname, styles, scripts, enabled, note)"
                " VALUES (gen_random_uuid(), 'vault.demo.example.com', '[]', '[]', false, 'Demo')"
            )
        )
    capsys.readouterr()
    assert await demo_cli._run(argparse.Namespace(lijst=False, opnieuw=True)) == 0
    out = capsys.readouterr().out
    assert "demo data wiped" in out and "19 added" in out
    async with engine.connect() as conn:
        draft = (
            await conn.execute(text("SELECT draft_css FROM themes WHERE slug = 'demo-grafana'"))
        ).scalar()
    assert draft is not None and "panel-container" in draft
    async with engine.connect() as conn:
        vault = (
            await conn.execute(
                text("SELECT count(*) FROM host_bindings WHERE hostname = 'vault.demo.example.com'")
            )
        ).scalar()
    assert vault == 0
