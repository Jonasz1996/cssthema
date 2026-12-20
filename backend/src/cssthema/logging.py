"""Gestructureerde logging met structlog (JSON in productie, leesbaar in development)."""

import logging
import logging.config
import re
import sys
from collections.abc import MutableMapping
from pathlib import Path
from typing import Any

import structlog

# Loggers die uvicorn en arq zelf configureren (eigen handlers, deels propagate=False).
# We nemen ze over zodat alles als één stroom via structlog naar stdout gaat.
_FOREIGN_LOGGERS = ("uvicorn", "uvicorn.error", "arq")

# Geheimen nooit in de logs (hardening, docs/09): velden met zo'n naam worden `***`, en een
# API-key, Bearer-token of `wachtwoord=…` in vrije tekst ook.
REDACTED = "***"
_SECRET_KEY_RE = re.compile(
    r"pass(word)?|wachtwoord|secret|geheim|token|authorization|cookie|api_?key|"
    r"client_secret|encryption_key|totp|dsn",
    re.IGNORECASE,
)
_SECRET_TEXT_RE = re.compile(
    r"(ct_[0-9a-f]{8}_)[A-Za-z0-9_-]+"
    r"|(Bearer\s+)[^\s\"',]+"
    r"|((?:password|passwd|wachtwoord|secret|token|client_secret)=)[^\s&\"',]+"
    r"|(://[^/\s:@]+:)[^@\s/]+(@)",
    re.IGNORECASE,
)


def _redact_text(text: str) -> str:
    def repl(match: re.Match[str]) -> str:
        if match.group(1):
            return f"{match.group(1)}{REDACTED}"
        if match.group(2):
            return f"{match.group(2)}{REDACTED}"
        if match.group(3):
            return f"{match.group(3)}{REDACTED}"
        return f"{match.group(4)}{REDACTED}{match.group(5)}"

    return _SECRET_TEXT_RE.sub(repl, text)


def _redact_value(key: str, value: Any) -> Any:
    if _SECRET_KEY_RE.search(key) and isinstance(value, str | bytes) and value:
        return REDACTED
    if isinstance(value, str):
        return _redact_text(value)
    if isinstance(value, dict):
        return {k: _redact_value(str(k), v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_redact_value("", v) for v in value]
    return value


def redact_secrets(
    _logger: Any, _method: str, event_dict: MutableMapping[str, Any]
) -> MutableMapping[str, Any]:
    """structlog-processor: maskeert geheimen in elk veld en in de boodschap zelf."""
    for key, value in list(event_dict.items()):
        if key == "event":
            if isinstance(value, str):
                event_dict[key] = _redact_text(value)
            continue
        event_dict[key] = _redact_value(key, value)
    return event_dict


def configure_logging(
    level: str = "INFO", *, json: bool = True, crash_dir: Path | None = None, role: str = "api"
) -> None:
    """`crash_dir`: daar komen ook de fouten als JSON-regels (services/crashlog.py)."""
    level = level.upper()
    shared: list[structlog.types.Processor] = [
        structlog.contextvars.merge_contextvars,
        structlog.stdlib.add_log_level,
        structlog.stdlib.add_logger_name,
        structlog.processors.TimeStamper(fmt="iso", utc=True),
        structlog.processors.StackInfoRenderer(),
        redact_secrets,
    ]
    renderer: structlog.types.Processor = (
        structlog.processors.JSONRenderer() if json else structlog.dev.ConsoleRenderer()
    )
    structlog.configure(
        processors=[
            structlog.stdlib.filter_by_level,
            *shared,
            structlog.stdlib.PositionalArgumentsFormatter(),
            structlog.stdlib.ProcessorFormatter.wrap_for_formatter,
        ],
        wrapper_class=structlog.stdlib.BoundLogger,
        logger_factory=structlog.stdlib.LoggerFactory(),
        cache_logger_on_first_use=True,
    )
    logging.config.dictConfig(
        {
            "version": 1,
            "disable_existing_loggers": False,
            "formatters": {
                "structlog": {
                    "()": structlog.stdlib.ProcessorFormatter,
                    "processors": [
                        structlog.stdlib.ProcessorFormatter.remove_processors_meta,
                        structlog.processors.format_exc_info,
                        _redact_exception,
                        renderer,
                    ],
                    "foreign_pre_chain": shared,
                },
                # Altijd JSON: het crashlog leest elke regel terug.
                "crashlog": {
                    "()": structlog.stdlib.ProcessorFormatter,
                    "processors": [
                        structlog.stdlib.ProcessorFormatter.remove_processors_meta,
                        structlog.processors.format_exc_info,
                        _redact_exception,
                        structlog.processors.JSONRenderer(),
                    ],
                    "foreign_pre_chain": shared,
                },
            },
            "handlers": {
                "stdout": {
                    "class": "logging.StreamHandler",
                    "stream": sys.stdout,
                    "formatter": "structlog",
                },
                **(
                    {
                        "crashlog": {
                            "()": "cssthema.services.crashlog.CrashLogHandler",
                            "folder": crash_dir,
                            "role": role,
                            "formatter": "crashlog",
                        }
                    }
                    if crash_dir is not None
                    else {}
                ),
            },
            "root": {
                "level": level,
                "handlers": ["stdout", *(["crashlog"] if crash_dir is not None else [])],
            },
            "loggers": {
                **{
                    name: {"handlers": [], "propagate": True, "level": level}
                    for name in _FOREIGN_LOGGERS
                },
                # De access-log komt uit RequestContextMiddleware (met request_id). Zonder
                # handlers en zonder propagate slaat uvicorn zijn eigen access-log over.
                "uvicorn.access": {"handlers": [], "propagate": False},
            },
        }
    )


def _redact_exception(
    _logger: Any, _method: str, event_dict: MutableMapping[str, Any]
) -> MutableMapping[str, Any]:
    """Een traceback kan een DSN of token in de foutmelding hebben."""
    exc = event_dict.get("exception")
    if isinstance(exc, str):
        event_dict["exception"] = _redact_text(exc)
    return event_dict


def get_logger(name: str | None = None) -> structlog.stdlib.BoundLogger:
    return structlog.get_logger(name)  # type: ignore[no-any-return]
