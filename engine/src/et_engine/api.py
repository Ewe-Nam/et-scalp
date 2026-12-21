"""The local service.

Loopback only. It exists for the operator's own tooling and for the backtest
interface a later master will need; it is **not** how the desk talks to the
engine. The desk never calls this, the Worker never calls this, and no browser
on a hosted page calls this.

That is the whole of why there is no CORS middleware here. CORS exists so a
page from one origin can call another; nothing is meant to, so there is
nothing to permit. Adding a permissive policy "just in case" would hand every
page the operator visits an unauthenticated API on their own machine.
"""

from __future__ import annotations

import logging

from fastapi import FastAPI

from . import __version__
from .agent import AgentState
from .config import EngineConfig

logger = logging.getLogger(__name__)


def create_app(config: EngineConfig, state: AgentState) -> FastAPI:
    app = FastAPI(
        title="ET Scalp engine (local)",
        version=__version__,
        # No docs endpoints. Nothing should be browsing this, and an OpenAPI
        # page is a map of the service for anything that does.
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )

    @app.get("/health")
    def health() -> dict[str, object]:
        """Service health. Deliberately dull.

        No token, no URL, no configuration beyond what the operator can see by
        looking at the window: a health endpoint that leaks the Worker it talks
        to is a health endpoint that tells anything on this machine where to
        point a stolen credential.
        """
        return {
            "service": "et-engine",
            "version": __version__,
            "agentState": state.state,
            "connected": state.connected,
            "successfulPolls": state.polls_ok,
            "lastError": state.last_error,
            # Whether the desk itself heard from this agent, which is a
            # different question from whether the poll succeeded. A desk id
            # naming a desk the operator is not looking at polls perfectly
            # and reports "recorded" — against the wrong desk — so this is a
            # diagnostic, not a guarantee.
            "deskCheckIn": state.desk_check_in,
            # Stated rather than implied, so the answer is in the response
            # itself and not only in a document.
            "proposalsSubmitted": 0,
            "brokerConnected": False,
            "executionEnabled": False,
        }

    return app


def serve(config: EngineConfig, state: AgentState) -> None:
    import uvicorn

    if config.local_host not in ("127.0.0.1", "localhost", "::1"):
        # Belt and braces. `config.py` already refuses this, and it is checked
        # again at the moment of binding because this is the line that would
        # actually expose the service.
        raise RuntimeError("the local service may only bind loopback")

    uvicorn.run(
        create_app(config, state),
        host=config.local_host,
        port=config.local_port,
        log_level=config.log_level.lower(),
    )
