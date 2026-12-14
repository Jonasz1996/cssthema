"""`cssthema-demo`: demodata voor screenshots, een demo-installatie of om rond te kijken.

    cssthema-demo                       # add demo themes (published) and demo hosts
    cssthema-demo --list    (--lijst)   # show what it would add, change nothing
    cssthema-demo --reset   (--opnieuw) # first wipe all demo data (demo-* and *.demo.example.com)

Alles is verzonnen: diensten en thema's met slug `demo-*` (elk thema met een ingebouwd palet en
gekoppeld aan zijn dienst) en hosts onder `demo.example.com` (RFC 2606), elk met een thema,
zonder eigen gegevens, IP's of hostnamen. Opnieuw draaien voegt alleen toe wat ontbreekt; een
bestaand thema of een bestaande host blijft ongemoeid, en `*` (elke host) raakt het nooit.
Draait op de server zelf (Docker: `docker compose exec api cssthema-demo`), geen login nodig.
"""

import argparse
import asyncio
import sys
import uuid
from dataclasses import dataclass

from redis.asyncio import Redis
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from cssthema.config import get_settings
from cssthema.db.models import HostBinding, Service, Theme
from cssthema.db.models.enums import ServiceType
from cssthema.db.session import create_engine, create_sessionmaker
from cssthema.repositories import hosts as host_repo
from cssthema.repositories import palettes as palette_repo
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
    palette: str = "tokyo-night"  # slug van een ingebouwd palet (migratie 0002)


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
        "nord",
    ),
    DemoTheme(
        "demo-grafana",
        "Grafana",
        "Metrics dashboards (demo).",
        ".panel-container { border-radius: var(--ct-radius); background: var(--ct-surface); }\n",
        "dracula",
    ),
    DemoTheme(
        "demo-jellyfin",
        "Jellyfin",
        "Media server (demo).",
        ".skinHeader { backdrop-filter: blur(8px); background: rgb(15 20 32 / 70%); }\n",
        "catppuccin-mocha",
    ),
    DemoTheme(
        "demo-uptime-kuma",
        "Uptime Kuma",
        "Status monitoring (demo).",
        ".shadow-box { border: 1px solid #2a3147; background: var(--ct-surface); }\n",
        "gruvbox-dark",
    ),
    DemoTheme(
        "demo-home-assistant",
        "Home Assistant",
        "Home automation (demo).",
        "ha-card { border-radius: var(--ct-radius); background: var(--ct-surface); }\n",
        "solarized-dark",
    ),
    DemoTheme(
        "demo-nextcloud",
        "Nextcloud",
        "Files and calendar (demo).",
        "#header { background: var(--ct-surface) !important; }\n",
        "terminal",
    ),
)


# Oudere versies maakten ook deze host zonder thema; --reset ruimt hem mee op.
LEGACY_HOSTS = (f"vault.{DEMO_DOMAIN}",)


def _service_type(app: DemoTheme) -> ServiceType:
    value = app.slug.removeprefix("demo-").replace("-", "_")
    return ServiceType(value) if value in ServiceType._value2member_map_ else ServiceType.GENERIC


def demo_services() -> list[Service]:
    """Per app een dienst op https://<app>.demo.example.com (pagina Services)."""
    return [
        Service(
            slug=app.slug,
            name=app.name,
            type=_service_type(app),
            base_url=f"https://{app.slug.removeprefix('demo-')}.{DEMO_DOMAIN}/",
            tags=["demo"],
            notes=app.description,
        )
        for app in APPS
    ]


def demo_hosts() -> list[HostBindingInput]:
    """Per app een host met de huisstijl en het eigen thema erboven (geen host zonder thema:
    het dashboard telt die als 'Hosts without a theme')."""
    return [
        HostBindingInput(
            hostname=f"{app.slug.removeprefix('demo-')}.{DEMO_DOMAIN}",
            styles=[HOUSE.slug, app.slug],
            scripts=[],
            note="Demo",
        )
        for app in APPS
    ]


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="cssthema-demo",
        description="Add demo themes and demo hosts (made up, under demo.example.com).",
    )
    parser.add_argument(
        "--list",
        "--lijst",
        dest="lijst",
        action="store_true",
        help="only show what would be added, change nothing",
    )
    parser.add_argument(
        "--reset",
        "--opnieuw",
        dest="opnieuw",
        action="store_true",
        help="first wipe the demo themes (demo-*) and demo hosts, then add them again",
    )
    return parser


async def _wipe(maker: async_sessionmaker[AsyncSession], delivery: CssDelivery) -> None:
    """Alleen demodata: thema's `demo-*` (met hun versies) en hosts onder DEMO_DOMAIN."""
    slugs = [theme.slug for theme in (HOUSE, *APPS)]
    hosts = [host.hostname for host in demo_hosts()] + list(LEGACY_HOSTS)
    async with maker() as session:
        await session.execute(delete(HostBinding).where(HostBinding.hostname.in_(hosts)))
        await session.execute(delete(Theme).where(Theme.slug.in_(slugs)))
        await session.execute(delete(Service).where(Service.slug.in_(slugs)))
        await session.commit()
    await delivery.invalidate(slugs)
    await delivery.refresh_hosts(hosts)
    print(f"- demo data wiped ({len(slugs)} themes, {len(hosts)} hosts)")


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
        service_ids: dict[str, uuid.UUID] = {}
        for service in demo_services():
            async with maker() as session:
                existing = (
                    await session.execute(
                        select(Service.id).where(
                            Service.slug == service.slug, Service.deleted_at.is_(None)
                        )
                    )
                ).scalar_one_or_none()
                if existing is not None:
                    service_ids[service.slug] = existing
                    skipped += 1
                    print(f"= service {service.slug} already exists")
                    continue
                if args.lijst:
                    print(f"+ service {service.slug} ({service.base_url})")
                    continue
                session.add(service)
                await session.commit()
                service_ids[service.slug] = service.id
                added += 1
                print(f"✓ service {service.slug}")
        for theme in (HOUSE, *APPS):
            async with maker() as session:
                if await theme_repo.active_theme_id_by_slug(session, theme.slug) is not None:
                    skipped += 1
                    print(f"= theme {theme.slug} already exists")
                    continue
                if args.lijst:
                    print(f"+ theme {theme.slug} ({theme.name}, palette {theme.palette})")
                    continue
                ctx = ServiceContext(session, settings, actor, delivery)
                palette = await palette_repo.get_palette_by_slug(session, theme.palette)
                try:
                    created = await theme_service.create_theme(
                        ctx,
                        ThemeCreate(
                            name=theme.name,
                            slug=theme.slug,
                            description=theme.description,
                            tags=["demo"],
                            css=theme.css,
                            palette_id=palette.id if palette is not None else None,
                            service_id=service_ids.get(theme.slug),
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
                    print(f"✗ theme {theme.slug}: {exc.detail or exc.title}")
                    continue
                added += 1
                print(f"✓ theme {theme.slug} published")
        for host in demo_hosts():
            async with maker() as session:
                if await host_repo.get_by_hostname(session, host.hostname) is not None:
                    skipped += 1
                    print(f"= host {host.hostname} already exists")
                    continue
                if args.lijst:
                    print(f"+ host {host.hostname}: {', '.join(host.styles)}")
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
        print(f"\n{added} added, {skipped} already existed, {failed} failed.")
    return 1 if failed else 0


def main() -> None:
    sys.exit(asyncio.run(_run(_parser().parse_args())))


if __name__ == "__main__":
    main()
