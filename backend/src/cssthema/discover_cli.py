"""`cssthema-ontdek`: een lijst URL's importeren als diensten en snapshots (fase 2.12).

    cssthema-ontdek https://192.168.114.20:8006/ https://192.168.114.21:8007/
    cssthema-ontdek --lijst /root/apps.txt [--onveilig]

Een lijst heeft per regel `URL [hostnaam] [pagina]`; lege regels en `#` worden overgeslagen.
Geef de hostnaam mee als je een app via haar LAN-adres ophaalt (langs Authentik heen), dan
komt de snapshot bij de juiste dienst. Elke URL gaat door dezelfde import als de knop
"Pagina via URL importeren" op Services (HTML, CSS, afbeeldingen, geen scripts) en krijgt
de DOM-analyse en app-herkenning. Draait op de server zelf: geen login nodig.
Op de Debian-installatie staat dit als /usr/local/sbin/cssthema-ontdek.
"""

import argparse
import asyncio
import sys
from pathlib import Path
from typing import cast

from cssthema.config import get_settings
from cssthema.db.models import DomSnapshot
from cssthema.db.session import create_engine, create_sessionmaker
from cssthema.repositories import users as user_repo
from cssthema.services import url_import
from cssthema.services.context import Actor, ServiceContext
from cssthema.services.css_delivery import CssDelivery
from cssthema.services.errors import ServiceError


def parse_list(text: str) -> list[tuple[str, str | None, str | None]]:
    """Regels `URL [hostnaam] [pagina]` → (url, hostnaam, pagina)."""
    out: list[tuple[str, str | None, str | None]] = []
    for raw in text.splitlines():
        # `#` aan het begin of na een spatie is commentaar (in een URL kan `#` voorkomen).
        line = raw.split(" #", 1)[0].strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split()
        out.append(
            (parts[0], parts[1] if len(parts) > 1 else None, parts[2] if len(parts) > 2 else None)
        )
    return out


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="cssthema-ontdek",
        description="Pagina's via hun URL importeren als diensten en snapshots.",
    )
    parser.add_argument("urls", nargs="*", help="URL's (of gebruik --lijst)")
    parser.add_argument("--lijst", type=Path, help="bestand met per regel: URL [hostnaam] [pagina]")
    parser.add_argument(
        "--onveilig", action="store_true", help="certificaten niet controleren (zelfondertekend)"
    )
    return parser


async def _run(args: argparse.Namespace) -> int:
    items: list[tuple[str, str | None, str | None]] = [(url, None, None) for url in args.urls]
    if args.lijst:
        items += parse_list(args.lijst.read_text(encoding="utf-8"))
    if not items:
        print("cssthema-ontdek: geef URL's of --lijst <bestand>", file=sys.stderr)
        return 2
    settings = get_settings()
    engine = create_engine(settings)
    maker = create_sessionmaker(engine)
    failed = 0
    try:
        for url, hostname, page in items:
            async with maker() as session:
                ctx = ServiceContext(
                    session=session,
                    settings=settings,
                    actor=Actor(user_id=user_repo.DEV_USER_ID, display_name="cssthema-ontdek"),
                    # Importeren publiceert niets: geen CSS-levering nodig.
                    delivery=cast(CssDelivery, None),
                )
                try:
                    result = await url_import.import_url(
                        ctx, url, hostname, page, verify_tls=not args.onveilig
                    )
                except ServiceError as exc:
                    failed += 1
                    print(f"✗ {url}: {exc.detail or exc.title}")
                    continue
                snapshot = await session.get(DomSnapshot, result.snapshot_id)
                app = (snapshot.capture_info or {}).get("app") if snapshot else None
                notes = []
                if app:
                    notes.append(f"herkend als {app}")
                if result.login_page:
                    notes.append(f"LET OP: loginpagina ({result.final_url})")
                if result.failed_stylesheets:
                    notes.append(f"{len(result.failed_stylesheets)} css niet op te halen")
                extra = f" · {', '.join(notes)}" if notes else ""
                print(
                    f"✓ {result.hostname}/{result.page}: {result.stylesheets} css, "
                    f"{result.inlined_files} afbeeldingen/fonts{extra}"
                )
    finally:
        await engine.dispose()
    print(f"\n{len(items) - failed} van {len(items)} geïmporteerd.")
    return 1 if failed else 0


def main() -> None:
    sys.exit(asyncio.run(_run(_parser().parse_args())))


if __name__ == "__main__":
    main()
