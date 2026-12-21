"""The wire envelope, built on this side.

The authority is `docs/ENGINE-PROTOCOL.md` and `src/lib/engine/types.ts`. This
module is the Python half and is kept deliberately free of HTTP: it builds
headers and reads responses, so the rules can be tested without a socket, a
server or a mock.

Nothing here proposes anything. `Proposal` is not even defined on this side in
Master 02 — the agent has nothing to propose, and a dataclass sitting ready for
one is an invitation.
"""

from __future__ import annotations

import secrets
import time
from dataclasses import dataclass
from typing import Any

#: Matches NONCE_PATTERN in src/lib/engine/types.ts: 32 lowercase hex chars.
NONCE_BYTES = 16

#: Matches CLOCK_SKEW_MS. Used to warn before the Worker starts refusing.
CLOCK_SKEW_MS = 120_000

#: The agent warns above this drift, well before requests begin to fail.
DRIFT_WARN_MS = CLOCK_SKEW_MS // 2


def new_nonce() -> str:
    """128 bits from the system CSPRNG, lowercase hex.

    One per *attempt*, never reused on a retry. That is not an optimisation: the
    Worker refuses a repeated nonce as a replay, so a retry carrying its
    predecessor's nonce is rejected rather than retried. Deduplication of
    anything meaningful is the job of the payload's own id — a proposal id in a
    later phase — not of the envelope.
    """
    return secrets.token_hex(NONCE_BYTES)


def new_request_id() -> str:
    """URL-safe, inside REQUEST_ID_PATTERN's 8..64. For correlating logs."""
    return f"req-{secrets.token_urlsafe(12)}"


def now_ms() -> int:
    return int(time.time() * 1000)


@dataclass(frozen=True)
class Envelope:
    timestamp_ms: int
    nonce: str
    request_id: str

    def headers(self, token: str) -> dict[str, str]:
        return {
            "authorization": f"Bearer {token}",
            "x-engine-timestamp": str(self.timestamp_ms),
            "x-engine-nonce": self.nonce,
            "x-engine-request-id": self.request_id,
            "content-type": "application/json",
        }


def new_envelope(timestamp_ms: int | None = None) -> Envelope:
    return Envelope(
        timestamp_ms=now_ms() if timestamp_ms is None else timestamp_ms,
        nonce=new_nonce(),
        request_id=new_request_id(),
    )


@dataclass(frozen=True)
class PollOutcome:
    """A successful poll, parsed."""

    work: str
    server_time_ms: int
    next_poll_seconds: float
    request_id: str
    ingestion_enabled: bool
    #: The desk the Worker accepted this agent as serving, or None.
    #:
    #: Not an echo of what we sent. The Worker returns null when it did not
    #: take the claim, so a configured desk id with None here means the claim
    #: was dropped rather than honoured.
    desk_id: str | None = None
    #: What the Worker did with the desk check-in: "recorded", "unavailable",
    #: or "not-requested" when no desk was named. Unknown values are passed
    #: through rather than rejected, so a newer Worker does not break an
    #: older agent.
    desk_check_in: str = "not-requested"

    @property
    def has_work(self) -> bool:
        return self.work != "none"

    @property
    def desk_reachable(self) -> bool:
        """True only when the desk actually recorded the check-in."""
        return self.desk_check_in == "recorded"


def parse_poll_response(payload: Any) -> PollOutcome:
    """Reads the Worker's answer, defensively.

    The Worker is ours, which is not a reason to trust its shape. A response
    that has changed underneath a laptop agent nobody has updated in six months
    should produce a clear parse error, not an attribute error twelve frames
    down inside the loop.
    """
    if not isinstance(payload, dict):
        raise ValueError("poll response was not a JSON object")

    work = payload.get("work")
    if not isinstance(work, str):
        raise ValueError("poll response has no work field")

    server_time = payload.get("serverTime")
    if not isinstance(server_time, int) or isinstance(server_time, bool):
        raise ValueError("poll response has no serverTime")

    next_poll = payload.get("nextPollSeconds")
    if not isinstance(next_poll, (int, float)) or isinstance(next_poll, bool):
        raise ValueError("poll response has no nextPollSeconds")
    if next_poll != next_poll or next_poll <= 0:
        raise ValueError("poll response has a nonsensical nextPollSeconds")

    # Both are optional and neither is allowed to fail a poll. A desk check-in
    # that did not happen is worth saying loudly, but it is not a reason to
    # treat an otherwise good poll as unreadable.
    raw_desk = payload.get("deskId")
    desk_id = raw_desk if isinstance(raw_desk, str) and raw_desk else None

    raw_check_in = payload.get("deskCheckIn")
    desk_check_in = raw_check_in if isinstance(raw_check_in, str) and raw_check_in else "not-requested"

    return PollOutcome(
        work=work,
        server_time_ms=server_time,
        next_poll_seconds=float(next_poll),
        request_id=str(payload.get("requestId", "")),
        ingestion_enabled=bool(payload.get("ingestionEnabled", False)),
        desk_id=desk_id,
        desk_check_in=desk_check_in,
    )


def clock_drift_ms(outcome: PollOutcome, local_ms: int | None = None) -> int:
    """How far this laptop's clock is from the Worker's.

    Measured every poll and warned about at half the permitted skew, because a
    clock drifting toward the limit produces intermittent 401s that look
    exactly like a token problem and send the operator hunting in the wrong
    place entirely.
    """
    return (now_ms() if local_ms is None else local_ms) - outcome.server_time_ms
