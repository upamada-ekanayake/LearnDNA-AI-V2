import logging
import re

REDACTED = "[REDACTED]"
_secrets: set[str] = set()
_PATTERNS = [
    re.compile(r"(?i)(bearer\s+)[A-Za-z0-9._\-]+"),
    re.compile(r"\bsk-[A-Za-z0-9._\-]{8,}"),
]
_installed = False


def redact(text: str) -> str:
    for secret in _secrets:
        text = text.replace(secret, REDACTED)
    text = _PATTERNS[0].sub(r"\1" + REDACTED, text)
    return _PATTERNS[1].sub(REDACTED, text)


def configure_logging(settings, level: int = logging.INFO) -> None:
    """Register secrets for redaction on every log record. Request bodies are never logged."""
    global _installed
    _secrets.update(s for s in settings.secret_values() if s)
    if not _installed:
        old_factory = logging.getLogRecordFactory()

        def factory(*args, **kwargs):
            record = old_factory(*args, **kwargs)
            # Redact the template and each argument but keep args as a tuple, because
            # formatters such as uvicorn's access formatter unpack record.args.
            record.msg = redact(str(record.msg))
            if isinstance(record.args, tuple):
                record.args = tuple(redact(a) if isinstance(a, str) else a for a in record.args)
            elif isinstance(record.args, dict):
                record.args = {k: redact(v) if isinstance(v, str) else v for k, v in record.args.items()}
            return record

        logging.setLogRecordFactory(factory)
        _installed = True
    logging.getLogger("learndna").setLevel(level)
