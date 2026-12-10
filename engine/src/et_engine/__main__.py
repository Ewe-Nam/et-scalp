"""`python -m et_engine` — run the agent, with the local service beside it.

Kept thin. Everything it does is wiring: load configuration, fail loudly if it
is wrong, start the loop, and stop cleanly when asked.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import signal
import sys
import threading

from .agent import Agent
from .api import serve
from .client import WorkerClient
from .config import ConfigError, load_config
from .logging_config import configure_logging

logger = logging.getLogger("et_engine")


async def _run() -> int:
    try:
        config = load_config()
    except ConfigError as error:
        # Before logging is configured, so this goes to stderr plainly. A
        # laptop agent that fails at 6 a.m. has to leave a readable reason.
        print(f"Configuration error: {error}", file=sys.stderr)
        return 2

    configure_logging(config.log_level, secrets=[config.agent_token])

    agent = Agent(config, WorkerClient(config))

    # The local service is for the operator's own tools; it is not on the path
    # between the laptop and the Worker, so it runs beside the loop rather
    # than in front of it.
    threading.Thread(
        target=serve, args=(config, agent.state), name="et-engine-local", daemon=True
    ).start()

    loop = asyncio.get_running_loop()
    for name in ("SIGINT", "SIGTERM"):
        sig = getattr(signal, name, None)
        if sig is None:
            continue
        with contextlib.suppress(NotImplementedError):
            # Not implemented on Windows for SIGTERM; KeyboardInterrupt below
            # covers the case that matters there.
            loop.add_signal_handler(sig, agent.request_stop)

    try:
        await agent.run()
    except KeyboardInterrupt:
        agent.request_stop()
    return 0


def main() -> int:
    try:
        return asyncio.run(_run())
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
