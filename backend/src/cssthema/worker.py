"""arq-worker: asynchrone jobs (snapshots, crawls, screenshots, AI) vanaf fase 2.

Start met: `arq cssthema.worker.WorkerSettings`
"""

from typing import Any, ClassVar

from arq import cron
from arq.connections import RedisSettings
from redis.asyncio import Redis

from cssthema import __version__, plugins
from cssthema.config import get_settings
from cssthema.db.session import create_engine, create_sessionmaker
from cssthema.logging import configure_logging, get_logger
from cssthema.services import audit, host_health

log = get_logger(__name__)


async def ping(ctx: dict[str, Any]) -> str:
    """Rooktest-job: bevestigt dat de worker jobs oppakt."""
    return "pong"


async def check_hosts(ctx: dict[str, Any]) -> int:
    """Controle van alle hosts (stappenplan C3 + thema-drift), elke HOST_CHECK_INTERVAL_MINUTES;
    ook via het dashboard te starten. Niet als de plugin hostcontrole uit staat."""
    if not await plugins.job_allowed(ctx["sessionmaker"], ctx["settings"], "check_hosts"):
        return 0
    return await host_health.run_check_if_due(
        ctx["sessionmaker"], ctx["app_redis"], ctx["settings"]
    )


async def prune_audit(ctx: dict[str, Any]) -> int:
    """Elke nacht: audit-rijen ouder dan AUDIT_RETENTION_DAYS weg (docs/08 § 6)."""
    async with ctx["sessionmaker"]() as session:
        removed = await audit.prune(session, ctx["settings"].audit_retention_days)
    if removed:
        log.info("audit_pruned", removed=removed, days=ctx["settings"].audit_retention_days)
    return removed


async def startup(ctx: dict[str, Any]) -> None:
    settings = get_settings()
    configure_logging(settings.log_level, json=settings.log_json)
    ctx["settings"] = settings
    ctx["engine"] = create_engine(settings)
    ctx["sessionmaker"] = create_sessionmaker(ctx["engine"])
    ctx["app_redis"] = Redis.from_url(str(settings.redis_url), socket_connect_timeout=2)
    log.info("worker_startup", version=__version__)


async def shutdown(ctx: dict[str, Any]) -> None:
    await ctx["app_redis"].aclose()
    await ctx["engine"].dispose()
    log.info("worker_shutdown")


class WorkerSettings:
    functions: ClassVar[list[Any]] = [ping, check_hosts, prune_audit]
    cron_jobs: ClassVar[list[Any]] = [
        cron(check_hosts, minute={5, 20, 35, 50}, run_at_startup=False),
        cron(prune_audit, hour={4}, minute={10}, run_at_startup=False),
    ]
    on_startup = startup
    on_shutdown = shutdown
    redis_settings = RedisSettings.from_dsn(str(get_settings().redis_url))
    max_jobs = 10
    job_timeout = 900
    health_check_interval = 30
