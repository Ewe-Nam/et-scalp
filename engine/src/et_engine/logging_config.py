"""Logging, with the token redacted at the handler.

Redaction belongs here rather than at each call site. A rule that every log
line has to remember is a rule that one line will forget, and the line that
forgets will be the exception handler added at 2 a.m. that logs the whole
request. Filtering centrally means a careless `logger.info(headers)` is still
safe.
"""

from __future__ import annotations

import logging
from typing import Iterable

REDACTED = "[redacted]"


class RedactingFilter(logging.Filter):
    """Replaces known secrets anywhere in a formatted record."""

    def __init__(self, secrets: Iterable[str]) -> None:
        super().__init__()
        # Short values are not redacted: a two-character "secret" would turn
        # every log line into confetti, and anything that short is not one.
        self._secrets = [s for s in secrets if s and len(s) >= 8]

    def filter(self, record: logging.LogRecord) -> bool:
        if not self._secrets:
            return True

        message = record.getMessage()
        redacted = message
        for secret in self._secrets:
            redacted = redacted.replace(secret, REDACTED)

        if redacted != message:
            # Replace the whole message and drop args, so formatting cannot
            # reintroduce the secret further down the handler chain.
            record.msg = redacted
            record.args = ()
        return True


def configure_logging(level: str, secrets: Iterable[str] = ()) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(
        logging.Formatter("%(asctime)s %(levelname)-7s %(name)s  %(message)s")
    )
    handler.addFilter(RedactingFilter(secrets))

    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(level)
