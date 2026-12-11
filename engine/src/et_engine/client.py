"""The outbound HTTPS client.

Every exchange with the Worker starts here, and every one of them is initiated
by this process. There is no server side to this module: nothing listens, and
the Worker has no address for this laptop.

The failure taxonomy is the point of the file. A loop that can only tell
"worked" from "did not work" either hammers a rate limiter or gives up on a
transient blip; the outcomes below are what let the agent respond differently
to a wrong token, a busy Worker and a closed lid.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

import httpx

from .config import EngineConfig
from .protocol import Envelope, PollOutcome, new_envelope, parse_poll_response

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Success:
    outcome: PollOutcome


@dataclass(frozen=True)
class AuthFailure:
    """401 or 403. The token, the clock or the nonce. Never retried blindly."""

    status: int
    reason: str


@dataclass(frozen=True)
class RateLimited:
    retry_after_seconds: float | None


@dataclass(frozen=True)
class ServerFailure:
    status: int


@dataclass(frozen=True)
class NetworkFailure:
    detail: str


@dataclass(frozen=True)
class MalformedResponse:
    detail: str


@dataclass(frozen=True)
class ProposalOutcome:
    """What the desk decided, as the Worker reported it.

    `status` is the desk's own word: "accepted", "rejected" or "duplicate".
    The agent records it and does nothing else with it. There is deliberately
    no retry on a rejection and no second payload to try — a desk that refused
    a proposal has answered, and an agent that argued would be an agent
    looking for a yes.
    """

    status: str
    reason: str | None
    detail: str | None
    http_status: int


PollResult = (
    Success | AuthFailure | RateLimited | ServerFailure | NetworkFailure | MalformedResponse
)

ProposalResult = (
    ProposalOutcome | AuthFailure | RateLimited | ServerFailure | NetworkFailure | MalformedResponse
)


def _retry_after(response: httpx.Response) -> float | None:
    raw = response.headers.get("retry-after")
    if not raw:
        return None
    try:
        value = float(raw)
    except ValueError:
        return None
    return value if value >= 0 else None


def _reason(response: httpx.Response) -> str:
    """The Worker's own refusal code, which names the protocol rule broken.

    Read defensively and bounded: this goes into a log line, and a Worker
    returning an unexpected body should not be able to write an essay into it.
    """
    try:
        body = response.json()
    except Exception:  # noqa: BLE001 - any parse failure means no reason
        return "unknown"
    if isinstance(body, dict) and isinstance(body.get("error"), str):
        return body["error"][:64]
    return "unknown"


class WorkerClient:
    """Talks to the Worker. One instance per agent; holds the connection pool."""

    def __init__(self, config: EngineConfig, transport: httpx.AsyncBaseTransport | None = None):
        self._config = config
        self._client = httpx.AsyncClient(
            timeout=httpx.Timeout(config.request_timeout_seconds),
            transport=transport,
            # Redirects are refused rather than followed. A redirect would
            # re-send the bearer token to wherever it pointed, and the Worker
            # has no legitimate reason to issue one here.
            follow_redirects=False,
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    async def poll(self, agent_version: str, state: str, started_at_ms: int) -> PollResult:
        """Ask whether there is work. Safe to repeat: it changes nothing.

        A fresh envelope per attempt, always. The nonce is single-use by
        design, so a retry reusing one is refused as a replay — which is why
        this builds a new envelope rather than accepting one from the caller.
        """
        envelope: Envelope = new_envelope()
        payload: dict[str, Any] = {
            "agentVersion": agent_version,
            "state": state,
            "startedAt": started_at_ms,
        }
        # Only when the agent has been told which desk it serves. The Worker
        # checks the desk exists; naming one is a claim, not a permission.
        if self._config.desk_id:
            payload["deskId"] = self._config.desk_id

        try:
            response = await self._client.post(
                self._config.poll_url,
                headers=envelope.headers(self._config.agent_token),
                json=payload,
            )
        except httpx.TimeoutException as error:
            return NetworkFailure(f"timeout after {self._config.request_timeout_seconds}s: {error}")
        except httpx.HTTPError as error:
            # Covers DNS failure, refused connections, TLS errors and a closed
            # lid. All of them mean the same thing to the loop: try later.
            return NetworkFailure(str(error)[:200])

        if response.status_code in (401, 403):
            return AuthFailure(response.status_code, _reason(response))
        if response.status_code == 409:
            # A replayed nonce. Ours are single-use and random, so this means
            # something is wrong with the agent rather than with the Worker.
            return AuthFailure(409, _reason(response))
        if response.status_code == 429:
            return RateLimited(_retry_after(response))
        if response.status_code >= 500:
            return ServerFailure(response.status_code)
        if response.status_code != 200:
            return MalformedResponse(f"unexpected status {response.status_code}")

        try:
            return Success(parse_poll_response(response.json()))
        except ValueError as error:
            return MalformedResponse(str(error))
        except Exception as error:  # noqa: BLE001 - a non-JSON body lands here
            return MalformedResponse(f"unreadable body: {type(error).__name__}")

    async def submit_proposal(self, body: dict[str, Any]) -> ProposalResult:
        """Send one proposal and report what the desk decided.

        NOT safe to repeat blindly, and deliberately so. The proposal id is the
        desk's deduplication key, so a resend of the same body is answered
        "duplicate" rather than opening a second position. That is the desired
        behaviour after a timeout, where the agent cannot know whether the
        first attempt landed — and it is why this method does not retry on its
        own. Retrying is the caller's decision to make with its eyes open.

        This method cannot place an order. What it posts is a suggestion to a
        route that hands it to a desk, and the desk is free to refuse it.
        """
        envelope: Envelope = new_envelope()

        try:
            response = await self._client.post(
                self._config.proposal_url,
                headers=envelope.headers(self._config.agent_token),
                json=body,
            )
        except httpx.TimeoutException as error:
            return NetworkFailure(f"timeout after {self._config.request_timeout_seconds}s: {error}")
        except httpx.HTTPError as error:
            return NetworkFailure(str(error)[:200])

        if response.status_code in (401, 403):
            return AuthFailure(response.status_code, _reason(response))
        if response.status_code == 409:
            return AuthFailure(409, _reason(response))
        if response.status_code == 429:
            return RateLimited(_retry_after(response))
        if response.status_code >= 500:
            return ServerFailure(response.status_code)

        try:
            payload = response.json()
        except Exception as error:  # noqa: BLE001 - a non-JSON body lands here
            return MalformedResponse(f"unreadable body: {type(error).__name__}")

        if not isinstance(payload, dict):
            return MalformedResponse("proposal response was not an object")

        status = payload.get("status")
        if not isinstance(status, str):
            # A 400 from schema validation has no `status`, only an `error`.
            # Reported as a rejection, because that is what it is.
            error_code = payload.get("error")
            return ProposalOutcome(
                status="rejected",
                reason=error_code if isinstance(error_code, str) else None,
                detail=payload.get("detail") if isinstance(payload.get("detail"), str) else None,
                http_status=response.status_code,
            )

        reason = payload.get("reason")
        detail = payload.get("detail")
        return ProposalOutcome(
            status=status,
            reason=reason if isinstance(reason, str) else None,
            detail=detail if isinstance(detail, str) else None,
            http_status=response.status_code,
        )
