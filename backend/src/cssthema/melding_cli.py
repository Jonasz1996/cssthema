"""`cssthema-melding`: meldingen van scripts op de server naar ntfy (plugin ntfy).

    cssthema-melding backup-mislukt [reden]   back-up mislukt (high), max 1x per dag
    cssthema-melding backup-ok                "opgelost", alleen als een back-up eerder mislukte
    cssthema-melding test                     testmelding met de huidige instellingen

De back-up van ClusterForge (cssthema-ctl.sh backup) roept dit aan met de env van cssthema.
Geeft altijd exit 0 behalve bij verkeerd gebruik: een melding laat nooit een back-up falen.
Staat de plugin uit of is er geen token, dan gebeurt er niets.
"""

import argparse
import asyncio
import sys

from cssthema.config import get_settings
from cssthema.db.session import create_engine, create_sessionmaker
from cssthema.services import ntfy


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="cssthema-melding", description="Meldingen van cssthema naar ntfy."
    )
    sub = parser.add_subparsers(dest="command", required=True, metavar="commando")
    failed = sub.add_parser("backup-mislukt", help="de back-up is mislukt")
    failed.add_argument("reden", nargs="*", help="korte reden, zonder geheimen")
    sub.add_parser("backup-ok", help="de back-up is gelukt (opgelost-melding indien nodig)")
    sub.add_parser("test", help="testmelding sturen")
    return parser


async def _run(args: argparse.Namespace) -> str:
    settings = get_settings()
    engine = create_engine(settings)
    maker = create_sessionmaker(engine)
    try:
        if args.command == "backup-mislukt":
            sent = await ntfy.report(
                maker, settings, problems=ntfy.backup_failed(" ".join(args.reden))
            )
            return f"{sent} melding(en) verstuurd"
        if args.command == "backup-ok":
            sent = await ntfy.report(maker, settings, resolved=["backup"])
            return f"{sent} melding(en) verstuurd"
        async with maker() as session:
            config = await ntfy.load_config(session, settings)
        ok, error = await ntfy.send(
            config,
            "cssthema: testmelding",
            "Testmelding vanaf de server (cssthema-melding test).",
            tags="white_check_mark,cssthema",
            path="/settings",
        )
        return "testmelding verstuurd" if ok else f"niet verstuurd: {error}"
    finally:
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        print(asyncio.run(_run(args)))
    except Exception as exc:  # nooit de back-up laten falen op een melding
        print(f"cssthema-melding: niet gemeld ({type(exc).__name__})", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
