"""`cssthema-demo`: demodata voor screenshots, een demo-installatie of om rond te kijken.

    cssthema-demo            # demothema's (gepubliceerd) en demohosts toevoegen
    cssthema-demo --lijst    # tonen wat het zou toevoegen, niets veranderen
    cssthema-demo --opnieuw  # eerst alle demodata wissen (demo-* en *.demo.example.com)

Alles is verzonnen: thema's met slug `demo-*` en hosts onder `demo.example.com` (RFC 2606),
zonder eigen gegevens, IP's of hostnamen. Opnieuw draaien voegt alleen toe wat ontbreekt; een
bestaand thema of een bestaande host blijft ongemoeid, en `*` (elke host) raakt het nooit.
Draait op de server zelf (Docker: `docker compose exec api cssthema-demo`), geen login nodig.
"""

import argparse
import asyncio
import sys
from dataclasses import dataclass

from redis.asyncio import Redis
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from cssthema.config import get_settings
from cssthema.db.models import HostBinding, Theme
from cssthema.db.session import create_engine, create_sessionmaker
from cssthema.repositories import hosts as host_repo
from cssthema.repositories import themes as theme_repo
from cssthema.repositories import users as user_repo
from cssthema.schemas.hosts import HostBindingInput
from cssthema.schemas.themes import ThemeCreate
from cssthema.services import host_service, publish_service, theme_service
from cssthema.services.context import Actor, ServiceContext
from cssthema.services.css_delivery import CssDelivery
from cssthema.services.errors import ServiceError

DEMO_DOMAIN = "demo.example.com"


@dataclass(frozen=True)
class DemoTheme:
    slug: str
    name: str
    description: str
    css: str


HOUSE = DemoTheme(
    slug="demo-huisstijl",
    name="Demo house style",
    description="Dark house style for every app (demo).",
    css="""/* Demo house style: one look for every app. */
:root {
  --ct-bg: #0f1420;
  --ct-surface: #161d2e;
  --ct-text: #e6e9f2;
  --ct-muted: #9aa3b8;
  --ct-accent: #7aa2f7;
  --ct-radius: 10px;
  --ct-font: "Inter", system-ui, sans-serif;
}
body {
  background: var(--ct-bg);
  color: var(--ct-text);
  font-family: var(--ct-font);
}
a { color: var(--ct-accent); }
button, input, select, textarea { border-radius: var(--ct-radius); }
""",
)

APPS: tuple[DemoTheme, ...] = (
    DemoTheme(
        "demo-proxmox",
        "Proxmox",
        "Virtualisation dashboard (demo).",
        ".x-panel-header { background: var(--ct-surface); }\n"
        ".x-grid-item-selected {\n"
        "  background: color-mix(in srgb, var(--ct-accent) 25%, transparent);\n}\n",
    ),
    DemoTheme(
        "demo-grafana",
        "Grafana",
        "Metrics dashboards (demo).",
        ".panel-container { border-radius: var(--ct-radius); background: var(--ct-surface); }\n",
    ),
    DemoTheme(
        "demo-jellyfin",
        "Jellyfin",
        "Media server (demo).",
        ".skinHeader { backdrop-filter: blur(8px); background: rgb(15 20 32 / 70%); }\n",
    ),
    DemoTheme(
        "demo-uptime-kuma",
        "Uptime Kuma",
        "Status monitoring (demo).",
        ".shadow-box { border: 1px solid #2a3147; background: var(--ct-surface); }\n",
    ),
    DemoTheme(
        "demo-home-assistant",
        "Home Assistant",
        "Home automation (demo).",
        "ha-card { border-radius: var(--ct-radius); background: var(--ct-surface); }\n",
    ),
    DemoTheme(
        "demo-nextcloud",
        "Nextcloud",
        "Files and calendar (demo).",
        "#header { background: var(--ct-surface) !important; }\n",
    ),
)


def demo_hosts() -> list[HostBindingInput]:
    """Per app een host met de huisstijl en het eigen thema erboven, plus een host zonder."""
    hosts = [
        HostBindingInput(
            hostname=f"{app.slug.removeprefix('demo-')}.{DEMO_DOMAIN}",
            styles=[HOUSE.slug, app.slug],
            scripts=[],
            note="Demo",
        )
        for app in APPS
    ]
    hosts.append(
        HostBindingInput(
            hostname=f"vault.{DEMO_DOMAIN}",
            styles=[],
            scripts=[],
            enabled=False,
            note="Demo: a password vault gets no theme",
        )
    )
    return hosts


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="cssthema-demo",
        description="Demothema's en demohosts toevoegen (verzonnen, onder demo.example.com).",
    )
    parser.add_argument(
        "--lijst", action="store_true", help="alleen tonen wat er zou bijkomen, niets veranderen"
    )
    parser.add_argument(
        "--opnieuw",
        action="store_true",
        help="eerst de demothema's (demo-*) en demohosts wissen, dan opnieuw toevoegen",
    )
    return parser


async def _wipe(maker: async_sessionmaker[AsyncSession], delivery: CssDelivery) -> None:
    """Alleen demodata: thema's `demo-*` (met hun versies) en hosts onder DEMO_DOMAIN."""
    slugs = [theme.slug for theme in (HOUSE, *APPS)]
    hosts = [host.hostname for host in demo_hosts()]
    async with maker() as session:
        await session.execute(delete(HostBinding).where(HostBinding.hostname.in_(hosts)))
        await session.execute(delete(Theme).where(Theme.slug.in_(slugs)))
        await session.commit()
    await delivery.invalidate(slugs)
    await delivery.refresh_hosts(hosts)
    print(f"- demodata gewist ({len(slugs)} thema's, {len(hosts)} hosts)")


async def _run(args: argparse.Namespace) -> int:
    settings = get_settings()
    engine = create_engine(settings)
    maker = create_sessionmaker(engine)
    redis = Redis.from_url(str(settings.redis_url), socket_connect_timeout=2)
    # Geen refresh-client: nginx haalt de nieuwe CSS hooguit 60 s later zelf op.
    delivery = CssDelivery(redis, None, "", maker)
    actor = Actor(user_id=user_repo.DEV_USER_ID, display_name="cssthema-demo")
    added = skipped = failed = 0
    try:
        if args.opnieuw and not args.lijst:
            await _wipe(maker, delivery)
        for theme in (HOUSE, *APPS):
            async with maker() as session:
                if await theme_repo.active_theme_id_by_slug(session, theme.slug) is not None:
                    skipped += 1
                    print(f"= thema {theme.slug} bestaat al")
                    continue
                if args.lijst:
                    print(f"+ thema {theme.slug} ({theme.name})")
                    continue
                ctx = ServiceContext(session, settings, actor, delivery)
                try:
                    created = await theme_service.create_theme(
                        ctx,
                        ThemeCreate(
                            name=theme.name,
                            slug=theme.slug,
                            description=theme.description,
                            tags=["demo"],
                            css=theme.css,
                        ),
                    )
                    await publish_service.publish(
                        ctx,
                        created.id,
                        message="Demo",
                        expected_lock_version=created.lock_version,
                    )
                except ServiceError as exc:
                    failed += 1
                    print(f"✗ thema {theme.slug}: {exc.detail or exc.title}")
                    continue
                added += 1
                print(f"✓ thema {theme.slug} gepubliceerd")
        for host in demo_hosts():
            async with maker() as session:
                if await host_repo.get_by_hostname(session, host.hostname) is not None:
                    skipped += 1
                    print(f"= host {host.hostname} bestaat al")
                    continue
                if args.lijst:
                    print(f"+ host {host.hostname}: {', '.join(host.styles) or '(geen thema)'}")
                    continue
                try:
                    await host_service.create_binding(
                        ServiceContext(session, settings, actor, delivery), host
                    )
                except ServiceError as exc:
                    failed += 1
                    print(f"✗ host {host.hostname}: {exc.detail or exc.title}")
                    continue
                added += 1
                print(f"✓ host {host.hostname}")
    finally:
        await delivery.aclose()
        await redis.aclose()
        await engine.dispose()
    if not args.lijst:
        print(f"\n{added} toegevoegd, {skipped} bestond al, {failed} mislukt.")
    return 1 if failed else 0


def main() -> None:
    sys.exit(asyncio.run(_run(_parser().parse_args())))


if __name__ == "__main__":
    main()
