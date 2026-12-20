"""`cssthema-melding`: meldingen van scripts op de server naar ntfy (plugin ntfy).

    cssthema-melding test     testmelding (prioriteit 2) met de huidige instellingen

Infra (back-ups, dienst plat, ...) meldt ClusterForge zelf, niet cssthema (centraal meldingsplan
8/12); de oude commando's backup-mislukt en backup-ok doen daarom niets meer en geven exit 0,
zodat een oudere ClusterForge-template die ze nog aanroept niet faalt.
Geeft altijd exit 0 behalve bij verkeerd gebruik. Staat de plugin uit of is er geen token, dan
gebeurt er niets.
"""

import argparse
import asyncio
import sys

from cssthema.config import get_settings
from cssthema.db.session import create_engine, create_sessionmaker
from cssthema.services import ntfy


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="cssthema-melding", description="Notifications from cssthema to ntfy."
    )
    sub = parser.add_subparsers(dest="command", required=True, metavar="command")
    # Vervallen (8/12): infra meldt ClusterForge. Blijven bestaan als no-op.
    failed = sub.add_parser("backup-mislukt", help=argparse.SUPPRESS)
    failed.add_argument("reden", nargs="*", help=argparse.SUPPRESS)
    sub.add_parser("backup-ok", help=argparse.SUPPRESS)
    sub.add_parser("test", help="send a test notification")
    return parser


async def _run(args: argparse.Namespace) -> str:
    if args.command in ("backup-mislukt", "backup-ok"):
        return "nothing sent: ClusterForge reports backups"
    settings = get_settings()
    engine = create_engine(settings)
    maker = create_sessionmaker(engine)
    try:
        async with maker() as session:
            config = await ntfy.load_config(session, settings)
        ok, error = await ntfy.send(
            config,
            "cssthema: testmelding",
            "Testmelding vanaf de server (cssthema-melding test).",
            priority=ntfy.INFO,
            tags="white_check_mark,cssthema",
            path="/settings",
        )
        return "test notification sent" if ok else f"not sent: {error}"
    finally:
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        print(asyncio.run(_run(args)))
    except Exception as exc:  # een melding laat nooit een script falen
        print(f"cssthema-melding: not sent ({type(exc).__name__})", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
