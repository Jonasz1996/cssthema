"""`cssthema-account`: manage local accounts on the server (AUTH_MODE=lokaal).

    cssthema-account new <email> [--role admin|editor|viewer] [--name "Name"]   (or: nieuw)
    cssthema-account reset <email>
    cssthema-account list                                                       (or: lijst)
    cssthema-account disable <email>                                            (or: uitschakelen)
    cssthema-account enable <email>                                             (or: inschakelen)

`new` and `reset` print a one-time password. At the first sign-in the user chooses their
own password and sets up MFA (again). On the Debian install this is
/usr/local/sbin/cssthema-account (reads /etc/cssthema/cssthema.env, run as root).
"""

import argparse
import asyncio
import sys

from cssthema.config import get_settings
from cssthema.db.models import User
from cssthema.db.models.enums import UserRole
from cssthema.db.session import create_engine, create_sessionmaker
from cssthema.services import accounts
from cssthema.services.errors import ServiceError

# English names next to the original Dutch ones; both keep working.
ALIASES = {
    "new": "nieuw",
    "list": "lijst",
    "local": "lokaal",
    "unlink": "ontkoppel",
    "disable": "uitschakelen",
    "enable": "inschakelen",
}


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="cssthema-account", description="Local accounts of the cssthema dashboard."
    )
    sub = parser.add_subparsers(dest="command", required=True, metavar="command")
    new = sub.add_parser(
        "nieuw", aliases=["new"], help="create an account with a one-time password"
    )
    new.add_argument("email")
    new.add_argument(
        "--rol",
        "--role",
        dest="rol",
        choices=[r.value for r in UserRole],
        default=UserRole.ADMIN.value,
    )
    new.add_argument(
        "--naam", "--name", dest="naam", default=None, help="display name (default: part before @)"
    )
    reset = sub.add_parser(
        "reset", help="give a one-time password and clear MFA (for 'cannot sign in')"
    )
    reset.add_argument("email")
    local = sub.add_parser(
        "lokaal",
        aliases=["local"],
        help="let an Authentik account also sign in locally (one-time password, then MFA)",
    )
    local.add_argument("email")
    unlink = sub.add_parser(
        "ontkoppel",
        aliases=["unlink"],
        help="remove the Authentik link of a local account (password and MFA stay)",
    )
    unlink.add_argument("email")
    sub.add_parser("lijst", aliases=["list"], help="all local accounts")
    off = sub.add_parser("uitschakelen", aliases=["disable"], help="block an account (signs out)")
    off.add_argument("email")
    on = sub.add_parser("inschakelen", aliases=["enable"], help="allow a blocked account again")
    on.add_argument("email")
    return parser


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    args = _parser().parse_args(argv)
    args.command = ALIASES.get(args.command, args.command)
    return args


def describe(user: User) -> str:
    """One line for `cssthema-account list`."""
    local = user.oidc_subject.startswith(accounts.LOCAL_PREFIX)
    flags = [user.role.value]
    if local:
        flags.append("MFA on" if user.totp_secret else "MFA not set up yet")
        if user.must_change_password:
            flags.append("one-time password")
        if user.sso_subject is not None:
            flags.append("Authentik linked")
    if not user.is_active:
        flags.append("DISABLED")
    return f"{user.email or user.display_name}  ({', '.join(flags)})"


def listing(local: list[User], sso_only: list[User]) -> list[str]:
    """The local accounts, and separately the Authentik accounts without a password (R15-2)."""
    lines = [describe(user) for user in local]
    if not local:
        lines.append("No local accounts yet. Create one with: cssthema-account new <email>")
    if sso_only:
        lines.append("")
        lines.append(
            "Only through Authentik (no password of their own; when Authentik is down they cannot "
            "sign in. Fix: cssthema-account local <email>):"
        )
        lines.extend(describe(user) for user in sso_only)
    return lines


def _print_temp(user: User, temp: str, hours: int, what: str) -> None:
    print(f"{what}: {user.email}")
    print()
    print(f"  Email:               {user.email}")
    print(f"  One-time password:   {temp}")
    print(f"  Valid for:           {hours} hours (shown only now)")
    print()
    print("At the first sign-in the user chooses a new password and sets up MFA with an")
    print("authenticator app.")
    if what != "Account created":
        print("All earlier sessions have been signed out.")


async def _run(args: argparse.Namespace) -> int:
    settings = get_settings()
    engine = create_engine(settings)
    maker = create_sessionmaker(engine)
    hours = settings.temp_password_hours
    try:
        async with maker() as session:
            if args.command == "nieuw":
                user, temp = await accounts.create_local(
                    session,
                    args.email,
                    role=UserRole(args.rol),
                    display_name=args.naam,
                    hours=hours,
                )
                await session.commit()
                _print_temp(user, temp, hours, "Account created")
            elif args.command == "reset":
                user, temp = await accounts.reset_local(session, args.email, hours=hours)
                await session.commit()
                _print_temp(user, temp, hours, "Account reset")
            elif args.command == "lokaal":
                user, temp = await accounts.enable_local_temporary(session, args.email, hours=hours)
                await session.commit()
                _print_temp(user, temp, hours, "Local sign-in on (Authentik link stays)")
            elif args.command == "ontkoppel":
                user = await accounts.unlink_sso(session, args.email)
                await session.commit()
                print(
                    f"{user.email}: Authentik unlinked. Local sign-in still works; "
                    "all sessions have been signed out."
                )
            elif args.command == "lijst":
                for line in listing(
                    await accounts.list_local(session), await accounts.list_sso_only(session)
                ):
                    print(line)
            else:
                active = args.command == "inschakelen"
                user = await accounts.set_active(session, args.email, active)
                await session.commit()
                print(f"{user.email}: {'enabled' if active else 'disabled'}")
            if settings.auth_mode == "geen" and args.command in {"nieuw", "reset", "lokaal"}:
                print()
                print(
                    "Note: AUTH_MODE is geen; the dashboard does not ask for a sign-in yet "
                    "(set AUTH_MODE=lokaal or AUTH_MODE=oidc)."
                )
    except ServiceError as exc:
        print(
            f"cssthema-account: {exc.title}" + (f" ({exc.detail})" if exc.detail else ""),
            file=sys.stderr,
        )
        return 1
    finally:
        await engine.dispose()
    return 0


def main(argv: list[str] | None = None) -> int:
    return asyncio.run(_run(parse_args(argv)))


if __name__ == "__main__":
    sys.exit(main())
