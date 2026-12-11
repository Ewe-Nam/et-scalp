"""Configuration, validated at startup rather than discovered at runtime.

Every value is checked here so that a misconfigured agent fails on the first
line of `main` with a message naming the variable, instead of three hours later
inside a request. A laptop agent is unattended by definition; the failure it
gives has to be readable the next morning.

No dependency on anything third-party. A `.env` parser is twenty lines and the
alternative is another package to keep patched on the operator's machine.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

from .harness import fixture_enabled

#: The token's floor, matching MIN_TOKEN_LENGTH in src/lib/engine/verify.ts.
#: A shorter token is refused by the Worker, so refusing it here turns a
#: confusing 503 into a clear startup error.
MIN_TOKEN_LENGTH = 32


class ConfigError(ValueError):
    """Configuration that cannot be used. Always names the variable."""


@dataclass(frozen=True)
class EngineConfig:
    worker_base_url: str
    agent_token: str
    poll_interval_seconds: float
    max_poll_interval_seconds: float
    request_timeout_seconds: float
    log_level: str
    local_host: str
    local_port: int
    # The desk this agent serves. Sent on every poll so that desk can show its
    # own connectivity, and required before the test fixture can be addressed
    # anywhere. Empty means the agent is not attached to a desk, which is a
    # perfectly ordinary way to run it.
    desk_id: str
    # Whether the fixed test proposal may be sent at all. Off unless the value
    # is exactly "1".
    test_proposal: bool

    @property
    def poll_url(self) -> str:
        return f"{self.worker_base_url}/api/engine/poll"

    @property
    def proposal_url(self) -> str:
        return f"{self.worker_base_url}/api/engine/proposal"


def parse_env_file(text: str) -> dict[str, str]:
    """Reads KEY=value lines. Ignores blanks and comments; strips one layer of
    surrounding quotes, because a token pasted from a password manager often
    arrives wearing them."""
    values: dict[str, str] = {}
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, _, value = stripped.partition("=")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        values[key.strip()] = value
    return values


def load_env(path: Path | None, environ: dict[str, str] | None = None) -> dict[str, str]:
    """Process environment wins over the file.

    That order matters for a laptop: it lets the operator override one value
    for a single run without editing a file they will forget they edited.
    """
    merged: dict[str, str] = {}
    if path is not None and path.is_file():
        merged.update(parse_env_file(path.read_text(encoding="utf-8")))
    merged.update(os.environ if environ is None else environ)
    return merged


def _require(values: dict[str, str], key: str) -> str:
    value = values.get(key, "").strip()
    if not value:
        raise ConfigError(f"{key} is not set. Copy engine/.env.example to engine/.env.")
    return value


def _number(values: dict[str, str], key: str, default: float, *, minimum: float) -> float:
    raw = values.get(key, "").strip()
    if not raw:
        return default
    try:
        number = float(raw)
    except ValueError as error:
        raise ConfigError(f"{key} must be a number, not {raw!r}.") from error
    if number != number or number in (float("inf"), float("-inf")):
        raise ConfigError(f"{key} must be a finite number.")
    if number < minimum:
        raise ConfigError(f"{key} must be at least {minimum}.")
    return number


LOG_LEVELS = {"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}


def build_config(values: dict[str, str]) -> EngineConfig:
    base = _require(values, "ET_WORKER_BASE_URL").rstrip("/")
    parsed = urlparse(base)

    # HTTPS only, with one exception for a local Worker during development.
    # The token is a bearer credential: over plain HTTP to a remote host it is
    # readable by anything on the path, and the agent should refuse rather than
    # leave that to the operator to notice.
    local_hosts = {"127.0.0.1", "localhost", "::1"}
    hostname = parsed.hostname or ""
    if parsed.scheme == "http" and hostname not in local_hosts:
        raise ConfigError(
            "ET_WORKER_BASE_URL must use https. Plain HTTP would put the agent "
            "token on the wire in clear text."
        )
    if parsed.scheme not in ("https", "http"):
        raise ConfigError(f"ET_WORKER_BASE_URL must be an http(s) URL, not {base!r}.")
    if not hostname:
        raise ConfigError(f"ET_WORKER_BASE_URL has no host: {base!r}.")

    token = _require(values, "ET_ENGINE_AGENT_TOKEN")
    if len(token) < MIN_TOKEN_LENGTH:
        raise ConfigError(
            f"ET_ENGINE_AGENT_TOKEN must be at least {MIN_TOKEN_LENGTH} characters. "
            "The Worker refuses anything shorter."
        )
    if token.startswith("replace-me"):
        raise ConfigError("ET_ENGINE_AGENT_TOKEN is still the placeholder from .env.example.")

    poll = _number(values, "ET_POLL_INTERVAL_SECONDS", 30.0, minimum=1.0)
    maximum = _number(values, "ET_MAX_POLL_INTERVAL_SECONDS", 300.0, minimum=1.0)
    if maximum < poll:
        raise ConfigError(
            "ET_MAX_POLL_INTERVAL_SECONDS must not be below ET_POLL_INTERVAL_SECONDS."
        )

    level = values.get("ET_LOG_LEVEL", "INFO").strip().upper() or "INFO"
    if level not in LOG_LEVELS:
        raise ConfigError(f"ET_LOG_LEVEL must be one of {sorted(LOG_LEVELS)}, not {level!r}.")

    host = values.get("ET_LOCAL_HOST", "127.0.0.1").strip() or "127.0.0.1"
    if host not in local_hosts:
        # The one rule in this file that is about security rather than sanity.
        # Binding the local service to anything routable would put an
        # unauthenticated API on whatever network the laptop is attached to.
        raise ConfigError(
            "ET_LOCAL_HOST must be a loopback address. The local service is not "
            "authenticated and must never be reachable from the network."
        )

    port = int(_number(values, "ET_LOCAL_PORT", 8787.0, minimum=1.0))
    if port > 65535:
        raise ConfigError("ET_LOCAL_PORT must be a valid port.")

    desk_id = values.get("ET_DESK_ID", "").strip()
    if len(desk_id) > 64:
        raise ConfigError("ET_DESK_ID is longer than any desk id the Worker will accept.")

    test_proposal = fixture_enabled(values.get("ET_TEST_PROPOSAL"))
    if test_proposal and not desk_id:
        # Refused at startup rather than at send time. An operator who switched
        # the harness on and got silence would reasonably conclude the channel
        # was broken.
        raise ConfigError(
            "ET_TEST_PROPOSAL is on but ET_DESK_ID is not set. The fixture has no "
            "desk to address."
        )

    return EngineConfig(
        worker_base_url=base,
        agent_token=token,
        poll_interval_seconds=poll,
        max_poll_interval_seconds=maximum,
        request_timeout_seconds=_number(
            values, "ET_REQUEST_TIMEOUT_SECONDS", 10.0, minimum=0.5
        ),
        log_level=level,
        local_host=host,
        local_port=port,
        desk_id=desk_id,
        test_proposal=test_proposal,
    )


def load_config(path: Path | None = None) -> EngineConfig:
    """The ordinary entry point: read `engine/.env`, then the environment."""
    if path is None:
        path = Path(__file__).resolve().parents[2] / ".env"
    return build_config(load_env(path))
