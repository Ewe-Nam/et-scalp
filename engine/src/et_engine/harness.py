"""A fixed proposal, for proving the path and nothing else.

This exists so an operator can answer one question end to end: does a proposal
leave this laptop, authenticate, reach the right desk, pass every check and
open one simulated paper position? Nothing in here decides anything about
markets. There is no price model, no indicator, no randomness and no strategy,
because a test fixture that generated its own levels would be a trading signal
with a disclaimer on it.

It is off unless switched on. `ET_TEST_PROPOSAL` must be exactly "1"; any other
value, including "true", "yes" and "on", leaves it off. A fixture that could be
enabled by a plausible-looking typo is a fixture that will eventually be
enabled by one.

The proposal id is constant. That is the point of it: submitting the fixture
twice must be refused the second time by the desk's own deduplication, and a
fixture that invented a new id each time would never exercise that path. The
timestamps are the only moving parts, because a proposal carries its own expiry
and a fixed one would simply be stale.

One consequence worth knowing before it surprises someone. Since Master 03.1
the desk fingerprints a proposal's whole contents, timestamps included, so:

  - the first run of the fixture is decided normally;
  - an immediate resend of the *same* body is answered `duplicate`, replaying
    whatever was decided the first time;
  - a *later run*, which keeps the id but refreshes the timestamps, is
    answered `idempotency-conflict`.

The third is correct rather than a defect: it is a different proposal wearing a
used name, and the desk refuses to guess which one was meant. If you need a
clean run, the desk forgets a decided id after 24 hours — or use a different
id. Nothing about any of these answers opens a position.
"""

from __future__ import annotations

from dataclasses import dataclass

# Deliberately constant, and deliberately obvious in a journal, a log line or a
# database row. An operator who finds this id in their desk's history should be
# in no doubt about where it came from.
FIXTURE_PROPOSAL_ID = "test-fixture-0001"

# Calibrated to the desk's modelled EURUSD base price of 1.0872, with a stop
# and a target far enough either side that the fixture survives a normal day's
# movement. Wide on purpose: a tight bracket would make the fixture fail for
# market reasons and send an operator hunting for a bug in the channel.
FIXTURE_SYMBOL = "EURUSD"
FIXTURE_DIRECTION = "long"
FIXTURE_STOP_LOSS = 1.0000
FIXTURE_TAKE_PROFIT = 1.2000

# How long the fixture is valid for. Short enough that a forgotten one expires
# rather than lingering, long enough to survive a slow round trip.
FIXTURE_TTL_MS = 120_000


@dataclass(frozen=True)
class Fixture:
    """The fixed proposal, with timestamps filled in at send time."""

    desk_id: str
    now_ms: int

    def payload(self) -> dict[str, object]:
        """The proposal body, exactly as the Worker's validator expects it."""
        return {
            "proposalId": FIXTURE_PROPOSAL_ID,
            "deskId": self.desk_id,
            "symbol": FIXTURE_SYMBOL,
            "direction": FIXTURE_DIRECTION,
            "entryType": "market",
            # Market: the desk reads its own price and records where it came
            # from. The engine naming a price it did not observe would be a
            # fabrication travelling under an authenticated token.
            "entryPrice": None,
            "stopLoss": FIXTURE_STOP_LOSS,
            "takeProfits": [FIXTURE_TAKE_PROFIT],
            # Labelled so nothing downstream can mistake this for research.
            "strategyId": "test-harness",
            "regime": "test-fixture",
            # Not a confidence. A constant, because the fixture has no opinion.
            "setupScore": 0.5,
            "createdAt": self.now_ms,
            "expiresAt": self.now_ms + FIXTURE_TTL_MS,
        }


def fixture_enabled(raw: str | None) -> bool:
    """Whether the harness is switched on.

    Exact match on "1". Not truthiness, not a case-insensitive list of friendly
    words: one value, so that enabling it is always deliberate.

    Named `fixture_enabled` rather than `test_mode_enabled` because pytest
    collects any imported callable whose name begins with `test_` as a test
    case, and this one takes an argument — so the suite failed at collection
    with a missing-fixture error that had nothing to do with its subject.
    """
    return raw == "1"


def build_fixture(desk_id: str, now_ms: int) -> dict[str, object]:
    """The fixture's request body, ready to post."""
    return {"proposal": Fixture(desk_id=desk_id, now_ms=now_ms).payload()}
