"""The outbound polling loop.

What it does in Master 02, in full: asks the Worker whether there is anything
to do, is told there is not, waits, and asks again. That is the deliverable —
two components that can talk and have nothing to say to each other.

What it deliberately does not contain: any strategy, any indicator, any random
or placeholder signal, and any path to a broker. A loop with a stub strategy in
it is a loop that gets switched on by accident, and "it was only a placeholder"
is not a thing anyone can say afterwards to a filled order.
"""

from __future__ import annotations

import asyncio
import logging
import random
from dataclasses import dataclass, field

from . import __version__
from .client import (
    ProposalOutcome,
    AuthFailure,
    MalformedResponse,
    NetworkFailure,
    RateLimited,
    ServerFailure,
    Success,
    WorkerClient,
)
from .config import EngineConfig
from .protocol import DRIFT_WARN_MS, PollOutcome, clock_drift_ms, now_ms

logger = logging.getLogger(__name__)

#: Where backoff starts after the first failure, in seconds.
BASE_BACKOFF_SECONDS = 5.0

#: Multiplier per consecutive failure.
BACKOFF_FACTOR = 2.0

#: Proportion of the delay that is randomised.
#:
#: Jitter matters even with one agent: without it, an agent that fails during a
#: Worker restart retries on an exact cadence and keeps hitting the same
#: moment in every subsequent restart.
JITTER = 0.2


def backoff_delay(failures: int, base: float, ceiling: float, rand: float) -> float:
    """Exponential, capped, jittered. Pure, so the schedule can be asserted."""
    if failures <= 0:
        return base
    raw = base * (BACKOFF_FACTOR ** (failures - 1))
    capped = min(raw, ceiling)
    # Jitter is subtractive only, so the delay never exceeds the ceiling.
    return capped * (1 - JITTER * rand)


@dataclass
class AgentState:
    """What the agent knows about itself. Reported to the Worker, display only."""

    state: str = "starting"
    consecutive_failures: int = 0
    last_poll_ok_ms: int | None = None
    last_error: str | None = None
    polls_ok: int = 0
    started_at_ms: int = field(default_factory=now_ms)
    #: What the Worker last said it did with the desk check-in.
    desk_check_in: str = "not-requested"

    @property
    def connected(self) -> bool:
        return self.state in ("idle", "working")


class Agent:
    """Polls the Worker until it is asked to stop."""

    def __init__(self, config: EngineConfig, client: WorkerClient, rand=random.random):
        self._config = config
        self._client = client
        self._rand = rand
        self._stopping = asyncio.Event()
        # The last desk status actually logged, so a steady state is not
        # repeated every poll. None until the first poll reports one.
        self._last_desk_report: str | None = None
        # Whether this run has already sent the test fixture. Per run, not
        # persisted: a restart may legitimately re-send it, and the desk's own
        # deduplication is what stops a second position, not this flag.
        self._fixture_sent = False
        self.state = AgentState()

    def request_stop(self) -> None:
        """Asks the loop to finish the current wait and return.

        Setting an event rather than cancelling: a cancellation mid-request
        leaves the Worker having done work whose answer nobody read, and on a
        later phase's proposal that is the difference between a clean shutdown
        and an ambiguous one.
        """
        self._stopping.set()

    async def _sleep(self, seconds: float) -> None:
        """Waits, but wakes immediately on shutdown."""
        try:
            await asyncio.wait_for(self._stopping.wait(), timeout=seconds)
        except asyncio.TimeoutError:
            return

    async def _send_fixture(self) -> None:
        """Send the fixed test proposal once, and report what the desk said.

        Sent once per run, not once per poll. The desk deduplicates by proposal
        id, so repeating it would be harmless to the book and still wrong: a
        refusal every thirty seconds in the journal is noise an operator would
        have to learn to ignore.

        No strategy ran to produce this. It is a constant, defined in
        `harness.py`, and it exists to prove that a proposal can travel.
        """
        from .harness import FIXTURE_PROPOSAL_ID, build_fixture

        logger.warning(
            "TEST MODE: sending the fixed test proposal %s to desk %s. "
            "This is not a trading signal.",
            FIXTURE_PROPOSAL_ID,
            self._config.desk_id,
        )

        outcome = await self._client.submit_proposal(
            build_fixture(self._config.desk_id, now_ms())
        )

        if isinstance(outcome, ProposalOutcome):
            logger.warning(
                "TEST MODE: the desk answered %s (HTTP %s)%s",
                outcome.status,
                outcome.http_status,
                f": {outcome.detail}" if outcome.detail else "",
            )
        else:
            logger.warning("TEST MODE: the proposal did not reach a decision: %r", outcome)

    def _report_desk_check_in(self, outcome: PollOutcome) -> None:
        """Say what became of the desk check-in, once per change.

        Every poll carries this, so logging it each time would bury it under
        one line every thirty seconds. Logging only transitions means a desk
        that stops recording check-ins says so at the moment it stops.

        This exists because the field was previously parsed away and never
        looked at. A desk id naming the wrong desk produced a textbook-healthy
        agent — polls succeeding, no errors — while the operator's desk showed
        no engine at all, and nothing anywhere said why.
        """
        # Reported on a derived status, not on the raw field. The Worker
        # answers "not-requested" both when no desk was named and when it
        # refused the one that was — and the second of those is the failure
        # this method exists to catch. Deduplicating on the raw string made
        # it indistinguishable from the starting state and swallowed it.
        if not self._config.desk_id:
            status = "not-claimed"
        elif outcome.desk_id is None:
            status = "claim-rejected"
        else:
            status = outcome.desk_check_in

        self.state.desk_check_in = status
        if status == self._last_desk_report:
            return
        self._last_desk_report = status

        # Nothing was claimed, which is a configuration, not an event.
        if status == "not-claimed":
            return

        if outcome.desk_reachable:
            logger.info("desk check-in recorded")
        elif status == "claim-rejected":
            # The Worker returns a null desk id when it did not take the
            # claim. Polling still succeeds, which is what makes this worth
            # shouting about.
            logger.warning(
                "the Worker did not accept this agent's desk claim, so the desk "
                "will show no engine. Check that ET_DESK_ID names a desk this "
                "engine has been granted."
            )
        else:
            logger.warning(
                "the desk did not record the check-in (%s); it will show the "
                "engine as absent even though polling is succeeding",
                outcome.desk_check_in,
            )

    async def poll_once(self) -> float:
        """One exchange. Returns how long to wait before the next."""
        result = await self._client.poll(
            agent_version=__version__,
            state=self.state.state,
            started_at_ms=self.state.started_at_ms,
        )

        if isinstance(result, Success):
            self.state.consecutive_failures = 0
            self.state.last_error = None
            self.state.last_poll_ok_ms = now_ms()
            self.state.polls_ok += 1
            self.state.state = "working" if result.outcome.has_work else "idle"

            self._report_desk_check_in(result.outcome)

            drift = clock_drift_ms(result.outcome)
            if abs(drift) > DRIFT_WARN_MS:
                # Said loudly and early, because a clock drifting toward the
                # limit produces intermittent 401s that look exactly like a
                # bad token and send the operator hunting in the wrong place.
                logger.warning(
                    "this machine's clock is %.1fs from the Worker's; "
                    "requests will start being refused past %.0fs",
                    drift / 1000,
                    DRIFT_WARN_MS * 2 / 1000,
                )

            # The test fixture, if the operator switched it on. Once per run,
            # after a poll has proved the channel works, so a failure here is
            # unambiguously about the proposal rather than about connectivity.
            if self._config.test_proposal and not self._fixture_sent:
                self._fixture_sent = True
                await self._send_fixture()

            if result.outcome.has_work:
                # Unreachable in Master 02: the Worker only answers "none".
                # Logged rather than handled, because inventing a handler for
                # work that cannot arrive is how a stub becomes a behaviour.
                logger.info("the Worker offered work; this build cannot act on it")
            else:
                logger.debug("no work")
            return max(result.outcome.next_poll_seconds, self._config.poll_interval_seconds)

        self.state.consecutive_failures += 1
        self.state.state = "degraded"

        if isinstance(result, AuthFailure):
            self.state.last_error = f"auth {result.status}: {result.reason}"
            # Never retried quickly. A wrong token does not become right by
            # being sent again, and a fast loop against an auth failure is
            # indistinguishable from a brute-force attempt against our own
            # Worker's rate limiter.
            logger.error(
                "the Worker refused this agent (%s: %s). Check ET_ENGINE_AGENT_TOKEN "
                "matches the Worker secret, and that this machine's clock is correct.",
                result.status,
                result.reason,
            )
            return self._config.max_poll_interval_seconds

        if isinstance(result, RateLimited):
            self.state.last_error = "rate limited"
            # The server's own number wins where it gave one.
            wait = result.retry_after_seconds
            if wait is None:
                wait = backoff_delay(
                    self.state.consecutive_failures,
                    BASE_BACKOFF_SECONDS,
                    self._config.max_poll_interval_seconds,
                    self._rand(),
                )
            logger.warning("rate limited; waiting %.1fs", wait)
            return min(max(wait, 1.0), self._config.max_poll_interval_seconds)

        if isinstance(result, ServerFailure):
            self.state.last_error = f"server {result.status}"
            logger.warning("the Worker returned %s", result.status)
        elif isinstance(result, NetworkFailure):
            self.state.last_error = f"network: {result.detail}"
            logger.info("the Worker is unreachable: %s", result.detail)
        elif isinstance(result, MalformedResponse):
            self.state.last_error = f"malformed: {result.detail}"
            # Not retried fast either: a Worker answering in a shape this agent
            # does not understand is a version mismatch, and hammering it will
            # not resolve one.
            logger.error("the Worker answered in an unexpected shape: %s", result.detail)

        return backoff_delay(
            self.state.consecutive_failures,
            BASE_BACKOFF_SECONDS,
            self._config.max_poll_interval_seconds,
            self._rand(),
        )

    async def run(self) -> None:
        logger.info("agent %s starting; polling %s", __version__, self._config.poll_url)
        try:
            while not self._stopping.is_set():
                delay = await self.poll_once()
                if self._stopping.is_set():
                    break
                await self._sleep(delay)
        finally:
            self.state.state = "starting"
            await self._client.aclose()
            logger.info(
                "agent stopped after %d successful polls; it proposed nothing, "
                "because this build has nothing to propose",
                self.state.polls_ok,
            )
