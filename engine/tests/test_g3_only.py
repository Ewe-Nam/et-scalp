"""Master 03.4.1. The isolated G3 run, and what it refuses to do.

Everything here is offline. Nothing reaches the network and nothing waits out
an outage: the sequence is driven through injected transport, so the tests
assert what it SENT as much as what it concluded.

That matters more than usual for this mode. Its whole reason to exist is that
the tests before it spend the desk's risk budget, so a regression that let it
submit one extra proposal would not fail loudly -- it would quietly reproduce
the Master 03.4 run, where G3 arrived at a desk its own suite had halted.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

from et_engine import acceptance as acc

ROOT = Path(__file__).resolve().parents[2]


def load_script():
    """The harness script, imported as a module without running it."""
    path = ROOT / "engine" / "scripts" / "verify_deployed.py"
    spec = importlib.util.spec_from_file_location("verify_deployed", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


vd = load_script()

NOW = 1_700_000_000_000
DESK = "d809bf82-02df-49ff-8db4-31d605f28ae1"


def desk_snapshot(
    *,
    bound: bool = True,
    bot_state: str = "Running",
    feed: str = "live",
    seen_ms: int | None = NOW - 5_000,
    closed: list | None = None,
    positions: list | None = None,
    daily_limit: float = 250,
    journal: list | None = None,
) -> dict:
    """A desk that would take an entry, unless a keyword says otherwise."""
    return {
        "botState": bot_state,
        "engine": {"bound": bound, "lastSeenAt": seen_ms, "last": None, "degraded": None},
        "feed": {"status": feed, "quotes": {"XAUUSD": {"mid": 3660.0, "tradeable": True}}},
        "selectedAccountId": "acct-1",
        "activeStrategyId": "strat-1",
        "strategies": [{"id": "strat-1", "accountIds": ["acct-1"]}],
        "accounts": [{
            "id": "acct-1", "enabled": True, "automationEnabled": True,
            "status": "Connected", "equity": 10_000.0, "currency": "USD",
        }],
        "defaults": {
            "dailyLossLimit": daily_limit, "maxDrawdownPct": 8,
            "maxConsecutiveLosses": 4, "maxOpenPositions": 6,
            "maxOpenSetups": 3, "maxTradesPerHour": 20, "maxOrdersPerMinute": 4,
            "positionsPerSetup": 1,
        },
        "overrides": {},
        "positions": positions if positions is not None else [],
        "closedTrades": closed if closed is not None else [],
        "journal": journal if journal is not None else [],
    }


def loss(pnl: float, at_ms: int = NOW - 60_000, ticket: str = "t") -> dict:
    from datetime import datetime, timezone
    stamp = datetime.fromtimestamp(at_ms / 1000, timezone.utc).isoformat().replace("+00:00", "Z")
    return {"accountId": "acct-1", "pnl": pnl, "closedAt": stamp, "ticket": ticket}


# --------------------------------------------------------------- the contract


class TestTheModeRunsOnlyWhatItShould:
    def test_g3_only_enters_the_isolated_path(self):
        assert "G3a" in acc.tests_for_mode("g3")
        assert acc.judge_mode_isolation("g3").ok

    @pytest.mark.parametrize("unrelated", [
        "A", "A1", "A2", "A2a", "C", "D1", "D2", "D3", "D3a", "D3b", "D3c",
        "D3d", "F", "B", "E1", "E2", "E3", "A0",
    ])
    def test_unrelated_acceptance_tests_are_not_in_the_mode(self, unrelated):
        assert unrelated not in acc.tests_for_mode("g3"), unrelated

    def test_exactly_one_test_in_the_mode_can_open_a_position(self):
        spending = set(acc.tests_for_mode("g3")) & acc.ENTRY_SPENDING_TESTS
        assert spending == {"G0"}

    def test_g6_is_excluded_because_it_opens_a_position_to_prove_a_read(self):
        assert "G6" not in acc.tests_for_mode("g3")
        assert "G5" in acc.tests_for_mode("g3")

    def test_the_main_mode_is_unchanged(self):
        for name in ("E1", "A", "A2", "C", "D1", "D2", "G1", "G6"):
            assert name in acc.tests_for_mode("main"), name

    def test_the_d3_mode_is_unchanged(self):
        assert "D3" in acc.tests_for_mode("d3")
        for name in ("A", "D1", "D2", "G1", "G3a"):
            assert name not in acc.tests_for_mode("d3"), name

    def test_an_unknown_mode_runs_nothing_rather_than_everything(self):
        assert acc.tests_for_mode("not-a-mode") == ()


class TestTheArgumentContract:
    def test_missing_bound_is_refused(self):
        v = acc.judge_g3_arguments(only="g3", bound=False, session_file="c.txt")
        assert not v.ok and v.blocker == "needs-bound"

    def test_missing_session_file_is_refused(self):
        v = acc.judge_g3_arguments(only="g3", bound=True, session_file=None)
        assert not v.ok and v.blocker == "needs-session-file"

    def test_a_complete_invocation_is_accepted(self):
        assert acc.judge_g3_arguments(only="g3", bound=True, session_file="c.txt").ok

    def test_other_modes_are_not_held_to_this_contract(self):
        assert acc.judge_g3_arguments(only="main", bound=False, session_file=None).ok


# ------------------------------------------------------------- preconditions


class TestPreconditionsStopItBeforeItSends:
    def test_a_session_that_returns_no_desk_blocks(self):
        v = acc.judge_g3_preconditions(None, now_ms=NOW)
        assert not v.ok and v.blocker == "no-desk"

    def test_an_unbound_desk_blocks(self):
        v = acc.judge_g3_preconditions(desk_snapshot(bound=False), now_ms=NOW)
        assert not v.ok and v.blocker == "desk-not-bound"

    def test_a_desk_whose_bot_is_not_running_blocks(self):
        v = acc.judge_g3_preconditions(desk_snapshot(bot_state="Paused"), now_ms=NOW)
        assert not v.ok and v.blocker == "bot-not-running"

    def test_a_feed_that_is_not_live_blocks(self):
        v = acc.judge_g3_preconditions(desk_snapshot(feed="simulated"), now_ms=NOW)
        assert not v.ok and v.blocker == "feed-not-live"

    def test_an_engine_absent_at_the_start_blocks(self):
        stale = NOW - (acc.ENGINE_STALE_SECONDS * 3 * 1000)
        v = acc.judge_g3_preconditions(desk_snapshot(seen_ms=stale), now_ms=NOW)
        assert not v.ok and v.blocker.startswith("connectivity-")

    def test_a_healthy_desk_passes(self):
        assert acc.judge_g3_preconditions(desk_snapshot(), now_ms=NOW).ok


class TestTheHaltsThatMasterThreePointFourMissed:
    def test_a_spent_daily_loss_limit_blocks(self):
        snap = desk_snapshot(closed=[loss(-200, ticket="a"), loss(-300, ticket="b")])
        v = acc.judge_entry_halts(snap, now_ms=NOW)
        assert not v.ok and v.blocker == "daily-loss"
        assert "500.00" in v.detail and "250" in v.detail

    def test_the_daily_window_rolls_rather_than_resetting_at_midnight(self):
        old = loss(-400, at_ms=NOW - (25 * 60 * 60 * 1000), ticket="old")
        assert acc.judge_entry_halts(desk_snapshot(closed=[old]), now_ms=NOW).ok

    def test_an_unrealized_loss_counts_toward_the_daily_limit(self):
        # production: dailyLossUsed = max(0, -(realized + min(0, unrealized)))
        open_loser = {
            "accountId": "acct-1", "status": "Open", "direction": "long",
            "entryPrice": 3700.0, "currentPrice": 3600.0,
            "pipSize": 0.1, "pipValue": 1.0, "lots": 0.3,
        }
        snap = desk_snapshot(closed=[loss(-10)], positions=[open_loser])
        v = acc.judge_entry_halts(snap, now_ms=NOW)
        assert not v.ok and v.blocker == "daily-loss"

    def test_an_unrealized_profit_does_not_offset_the_daily_loss(self):
        winner = {
            "accountId": "acct-1", "status": "Open", "direction": "long",
            "entryPrice": 3600.0, "currentPrice": 3700.0,
            "pipSize": 0.1, "pipValue": 1.0, "lots": 0.3,
        }
        snap = desk_snapshot(closed=[loss(-300)], positions=[winner])
        v = acc.judge_entry_halts(snap, now_ms=NOW)
        assert not v.ok and v.blocker == "daily-loss"

    def test_a_pending_order_contributes_no_unrealized_loss(self):
        pending = {
            "accountId": "acct-1", "status": "Pending", "direction": "long",
            "entryPrice": 3700.0, "currentPrice": 3600.0,
            "pipSize": 0.1, "pipValue": 1.0, "lots": 50.0,
        }
        assert acc.judge_entry_halts(
            desk_snapshot(closed=[loss(-10)], positions=[pending]), now_ms=NOW).ok

    def test_drawdown_runs_over_the_whole_history_and_does_not_decay(self):
        ancient = NOW - (400 * 24 * 60 * 60 * 1000)
        snap = desk_snapshot(closed=[loss(-900, at_ms=ancient, ticket="x")])
        v = acc.judge_entry_halts(snap, now_ms=NOW)
        assert not v.ok and v.blocker == "max-drawdown"
        assert "does not decay" in v.detail

    def test_consecutive_losses_halt_and_a_flat_trade_does_not_break_the_run(self):
        rows = [loss(0.0, at_ms=NOW - 40_000, ticket="flat"),
                loss(-1, at_ms=NOW - 30_000, ticket="a"),
                loss(-1, at_ms=NOW - 20_000, ticket="b"),
                loss(-1, at_ms=NOW - 10_000, ticket="c")]
        v = acc.judge_entry_halts(desk_snapshot(closed=rows), now_ms=NOW)
        assert not v.ok and v.blocker == "consecutive-losses"

    def test_a_win_breaks_the_losing_run(self):
        rows = [loss(-1, at_ms=NOW - 40_000, ticket="a"),
                loss(-1, at_ms=NOW - 30_000, ticket="b"),
                loss(-1, at_ms=NOW - 20_000, ticket="c"),
                loss(5.0, at_ms=NOW - 10_000, ticket="win")]
        assert acc.judge_entry_halts(desk_snapshot(closed=rows), now_ms=NOW).ok

    def test_a_halted_desk_blocks_the_whole_precondition_check(self):
        snap = desk_snapshot(closed=[loss(-500, ticket="a")])
        v = acc.judge_g3_preconditions(snap, now_ms=NOW)
        assert not v.ok and v.blocker == "daily-loss"

    def test_this_is_the_check_the_old_one_did_not_make(self):
        # The regression Master 03.4 hit: the gate the harness actually used
        # said yes to a desk that refused every proposal it then sent.
        snap = desk_snapshot(closed=[loss(-500, ticket="a")])
        assert acc.will_take_an_entry(snap, now_ms=NOW).ok
        assert not acc.judge_entry_halts(snap, now_ms=NOW).ok


# ------------------------------------------------------- driving the sequence
#
# `g3_only` reads the real clock, so these fixtures are stamped against it.
# The judgement tests above freeze time instead, because they are handed the
# instant they should judge against; the sequence is not.

import time


def real_now() -> int:
    return int(time.time() * 1000)


def fresh(**kw) -> dict:
    kw.setdefault("seen_ms", real_now() - 5_000)
    return desk_snapshot(**kw)


def absent() -> int:
    return real_now() - (acc.ENGINE_STALE_SECONDS * 3 * 1000)


def fresh_loss(pnl: float, ticket: str = "t") -> dict:
    return loss(pnl, at_ms=real_now() - 60_000, ticket=ticket)


class Args:
    """Just the attributes g3_only reads."""
    def __init__(self, g_tp: float = 0.40, g_wait: int = 260):
        self.base = "https://example.invalid"
        self.g_tp = g_tp
        self.g_wait = g_wait


class Transport:
    """Records every call, and answers from a script.

    The point of recording is that this mode's contract is about restraint:
    what it must NOT send matters as much as what it concludes.
    """

    def __init__(self, snapshots: list, answers: list):
        self.snapshots = list(snapshots)
        self.answers = list(answers)
        self.sent: list[tuple[str, dict]] = []
        self.reads = 0
        self.slept: list[int] = []
        self.sends_before_sleep = 0

    def send(self, path: str, body: dict):
        self.sent.append((path, body))
        return self.answers.pop(0) if self.answers else (200, {})

    def read(self):
        self.reads += 1
        return self.snapshots.pop(0) if self.snapshots else {}

    def nap(self, seconds):
        self.sends_before_sleep = len(self.sent)
        self.slept.append(seconds)

    @property
    def polls(self):
        return [b for p, b in self.sent if p.endswith("/poll")]

    @property
    def proposals(self):
        return [b for p, b in self.sent if p.endswith("/proposal")]

    def polls_after_sleep(self) -> int:
        return sum(1 for p, _ in self.sent[self.sends_before_sleep:] if p.endswith("/poll"))


def run_g3(transport, args=None) -> int:
    for bucket in (vd.passed, vd.failed, vd.blockers, vd.skipped):
        bucket.clear()
    return vd.g3_only(
        args or Args(), token="t", desk_id=DESK, run="1", cookie="c",
        send=transport.send, read=transport.read, nap=transport.nap,
    )


def accepted(pid: str, positions: int = 1):
    return (201, {"status": "accepted", "proposalId": pid, "positions": positions,
                  "entryPrice": 3660.0, "entrySource": "proposal", "requestId": "r"})


def rejected(pid: str, reason: str):
    return (422, {"status": "rejected", "proposalId": pid, "reason": reason,
                  "detail": "the desk's own wording", "requestId": "r"})


def held(ticket: str = "T-1") -> dict:
    return {"id": "pos-1", "accountId": "acct-1", "ticket": ticket, "status": "Open",
            "symbol": "XAUUSD", "openedAt": "2026-12-15T10:00:00Z",
            "direction": "long", "entryPrice": 3660.0, "currentPrice": 3660.0,
            "pipSize": 0.1, "pipValue": 1.0, "lots": 0.01}


class TestItStopsWhenThePreconditionsFail:
    def test_nothing_at_all_is_sent_when_the_desk_is_halted(self):
        t = Transport([fresh(closed=[fresh_loss(-500, "a")])], [])
        run_g3(t)
        assert t.sent == []
        assert any("daily-loss" in b for b in vd.blockers)

    def test_nothing_is_sent_when_the_session_returns_no_desk(self):
        t = Transport([None], [])
        run_g3(t)
        assert t.sent == []

    def test_nothing_is_sent_when_the_bot_is_not_running(self):
        t = Transport([fresh(bot_state="Paused")], [])
        run_g3(t)
        assert t.sent == []

    def test_nothing_is_sent_when_the_feed_is_not_live(self):
        t = Transport([fresh(feed="simulated")], [])
        run_g3(t)
        assert t.sent == []


def sequence(*, closes: bool) -> Transport:
    """A full run. `closes` decides whether G3a has its evidence."""
    start = fresh()
    open_snap = fresh(positions=[held()])
    if closes:
        gone = fresh(
            seen_ms=absent(), positions=[],
            closed=[{"accountId": "acct-1", "pnl": 1.5, "ticket": "T-1",
                     "closedAt": "2026-12-15T10:05:00Z", "exitPrice": 3660.4,
                     "exitReason": "take-profit"}],
            journal=[{"id": "j1", "type": "order.partial-tp",
                      "message": "Ticket T-1 closed at its take-profit",
                      "details": {"ticket": "T-1"}}])
    else:
        gone = fresh(seen_ms=absent(), positions=[held()])
    return Transport(
        [start, start, open_snap, gone, dict(gone), fresh()],
        [(200, {}), accepted("verify-1-g3-open"),
         rejected("verify-1-g3-absent", "engine-not-connected"), (200, {})],
    )


class TestItSendsExactlyWhatItPromised:
    def test_it_opens_exactly_one_position(self):
        t = sequence(closes=True)
        run_g3(t)
        opening = [b for b in t.proposals
                   if str(b["proposal"]["proposalId"]).endswith("g3-open")]
        assert len(opening) == 1

    def test_it_sends_no_heartbeat_once_the_outage_has_begun(self):
        t = sequence(closes=True)
        run_g3(t)
        assert t.slept == [260]
        # one poll after the outage -- G5's reconnection -- and none before it
        assert t.polls_after_sleep() == 1

    def test_it_polls_once_before_the_outage_and_once_to_recover(self):
        t = sequence(closes=True)
        run_g3(t)
        assert len(t.polls) == 2

    def test_it_never_sends_a_proposal_after_reconnecting(self):
        t = sequence(closes=True)
        run_g3(t)
        last_poll = max(i for i, (p, _) in enumerate(t.sent) if p.endswith("/poll"))
        assert not any(p.endswith("/proposal") for p, _ in t.sent[last_poll:])

    def test_the_whole_run_sends_four_requests_and_no_more(self):
        t = sequence(closes=True)
        run_g3(t)
        assert len(t.sent) == 4, [p for p, _ in t.sent]

    def test_g3a_passes_only_when_a_held_position_actually_closed(self):
        t = sequence(closes=True)
        run_g3(t)
        assert any("G3a" in p for p in vd.passed)

    def test_g3a_fails_when_the_position_was_still_open_at_the_end(self):
        t = sequence(closes=False)
        run_g3(t)
        assert not any("G3a" in p for p in vd.passed)
        assert any("G3b-G3d" in s for s in vd.skipped)

    def test_the_closure_is_checked_against_history_under_its_own_ticket(self):
        t = sequence(closes=True)
        run_g3(t)
        assert any("G3b" in p for p in vd.passed)

    def test_the_journal_is_checked_for_the_episode(self):
        t = sequence(closes=True)
        run_g3(t)
        assert any("G3c" in p for p in vd.passed)


class TestARefusedOpeningStopsTheRun:
    def refused(self) -> Transport:
        start = fresh()
        return Transport([start, start, start],
                         [(200, {}), rejected("verify-1-g3-open", "limit-halt")])

    def test_it_does_not_try_a_second_proposal(self):
        t = self.refused()
        run_g3(t)
        assert len(t.proposals) == 1
        assert t.slept == []

    def test_it_reports_a_blocker_rather_than_inventing_a_pass(self):
        t = self.refused()
        run_g3(t)
        assert any("G0" in b for b in vd.blockers)
        assert any("G2-G5" in s for s in vd.skipped)


class TestItEstablishesTheContactItThenInterrupts:
    """The defect the first live invocation found.

    During this test the harness IS the engine: its own G1 poll is the only
    thing recording contact. A preflight that demanded a connected engine
    before polling could never be satisfied by a run that had not already
    been started by something else, which is not how the mode is meant to be
    used and is not how the operator will use it.
    """

    def test_the_preflight_does_not_demand_contact_it_has_not_made_yet(self):
        cold = fresh(seen_ms=absent())
        assert not acc.judge_g3_preconditions(cold, now_ms=real_now()).ok
        assert acc.judge_g3_preconditions(
            cold, now_ms=real_now(), require_connected=False).ok

    def test_a_cold_desk_still_reaches_g1_and_opens_its_position(self):
        cold = fresh(seen_ms=absent())
        warm = fresh()
        open_snap = fresh(positions=[held()])
        gone = fresh(seen_ms=absent(), positions=[held()])
        t = Transport(
            [cold, warm, open_snap, gone, dict(gone), fresh()],
            [(200, {}), accepted("verify-1-g3-open"),
             rejected("verify-1-g3-absent", "engine-not-connected"), (200, {})],
        )
        run_g3(t)
        assert any("G1" in p for p in vd.passed)
        assert len(t.proposals) == 2

    def test_a_desk_that_stays_absent_after_the_poll_blocks_before_g0(self):
        cold = fresh(seen_ms=absent())
        t = Transport([cold, cold], [(200, {})])
        run_g3(t)
        assert t.proposals == []
        assert any("G1" in b for b in vd.blockers)
        assert t.slept == []
