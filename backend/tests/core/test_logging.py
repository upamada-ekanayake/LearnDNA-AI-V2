import logging
from types import SimpleNamespace

from app.core.logging import REDACTED, configure_logging


def _install(secret: str) -> None:
    configure_logging(SimpleNamespace(secret_values=lambda: [secret]))


def test_records_keep_their_args_for_formatters_that_unpack_them() -> None:
    _install("s3cret-value")
    record = logging.getLogRecordFactory()(
        "uvicorn.access", logging.INFO, __file__, 1,
        '%s - "%s %s HTTP/%s" %d', ("127.0.0.1:1", "GET", "/x", "1.1", 200), None,
    )
    client, method, path, version, status = record.args  # uvicorn's access formatter unpacks five values
    assert (method, path, status) == ("GET", "/x", 200)
    assert record.getMessage().endswith("200")


def test_secret_in_message_and_args_is_redacted() -> None:
    _install("s3cret-value")
    record = logging.getLogRecordFactory()("learndna.x", logging.INFO, __file__, 1, "key=%s", ("s3cret-value",), None)
    assert "s3cret-value" not in record.getMessage()
    assert REDACTED in record.getMessage()
