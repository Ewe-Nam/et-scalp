"""Tests for the judgements the deployed acceptance harness makes.

The harness decides whether the production desk behaved. These decide whether
the harness can tell. That second layer exists because the first one was
wrong: Test A2 compared a response with itself and would have passed against a
desk that opened a second position for a retried proposal.

Every test here is offline. Nothing in this file reaches the network, and
nothing in it proves anything about production — it proves that a harness fed
a bad answer calls it bad.
"""

from __future__ import annotations

import pytest

from et_engine import acceptance as acc


# ------------------------------------------------------------- fixtures-ish

PID = "verify-1-accept"


def accepted_body(pid: str = PID, positions: int = 2, price: float = 4000.0) -> dict:
    return {
        "status": "accepted",
        "proposalId": pid,
        "positions": positions,
        "entryPrice": price,
        "entrySource": "proposal",
        "requestId": "req-1",
    }


def rejected_body(reason: str, pid: str = PID) -> dict:
    return {
        "status": "rejected",
        "proposalId": pid,
        "reason": reason,
        "detail": "the desk's own wording",
        "requestId": "req-1",
    }


def accepted(pid: str = PID, positions: int = 2, price: float = 4000.0) -> acc.DeskAnswer:
    return acc.read_answer(201, accepted_body(pid, positions, price))


def snapshot(positions: int = 0, **over) -> dict:
    snap = {
        "positions": [{"id": f"pos-{i}"} for i in range(positions)],
        "botState": "Running",
        "lastHeartbeat": 1_000_000,
        "journal": [],
        "engine": {"bound": True, "lastSeenAt": None, "last": None, "degraded": None},
    }
    snap.update(over)
    return snap


# ----------------------------------------------------------- reading answers


class TestReadingAnAnswer:
    def test_an_acceptance_is_read_into_its_parts(self):
        answer = accepted()
        assert answer.kind == "accepted"
        assert answer.proposal_id == PID
        assert answer.positions == 2
        assert answer.entry_price == 4000.0
        assert answer.entry_source == "proposal"

    def test_a_rejection_carries_its_reason(self):
        answer = acc.read_answer(422, rejected_body("invalid-take-profit"))
        assert answer.kind == "rejected"
        assert answer.reason == "invalid-take-profit"

    def test_an_edge_error_is_not_a_decision(self):
        answer = acc.read_answer(400, {"error": "out-of-range", "detail": "stopLoss"})
        assert answer.kind == "edge-error"
        assert answer.decided is False

    @pytest.mark.parametrize(
        "body",
        [
            "not json at all",
            ["a", "list"],
            {},
            {"status": "accepted"},                                  # no proposalId
            {"status": "accepted", "proposalId": ""},                # empty id
            {"status": "rejected", "proposalId": PID},               # no reason
            {"status": "something-else", "proposalId": PID},         # unknown status
        ],
    )
    def test_anything_unreadable_is_malformed(self, body):
        assert acc.read_answer(200, body).kind == "malformed"

    @pytest.mark.parametrize(
        "patch",
        [
            {"positions": "two"},
            {"positions": -1},
            {"positions": True},      # a bool is not a count
            {"entryPrice": 0},
            {"entryPrice": None},
            {"entrySource": "guesswork"},
        ],
    )
    def test_an_acceptance_missing_its_substance_is_malformed(self, patch):
        body = accepted_body()
        body.update(patch)
        assert acc.read_answer(201, body).kind == "malformed"


# ------------------------------------------------------------------ Test A


class TestJudgingAnAcceptance:
    def test_an_acceptance_that_opened_what_it_claims_passes(self):
        verdict = acc.judge_acceptance(accepted(positions=2), proposal_id=PID,
                                       positions_before=0, positions_after=2)
        assert verdict.ok

    def test_an_acceptance_that_opened_nothing_fails(self):
        verdict = acc.judge_acceptance(accepted(positions=2), proposal_id=PID,
                                       positions_before=3, positions_after=3)
        assert not verdict.ok
        assert verdict.blocker == "accepted-nothing-opened"

    def test_a_claim_that_disagrees_with_the_desk_fails(self):
        verdict = acc.judge_acceptance(accepted(positions=1), proposal_id=PID,
                                       positions_before=0, positions_after=2)
        assert not verdict.ok
        assert "claimed 1" in verdict.detail

    def test_an_answer_for_another_proposal_fails(self):
        verdict = acc.judge_acceptance(accepted(pid="someone-else"), proposal_id=PID,
                                       positions_before=0, positions_after=2)
        assert not verdict.ok

    def test_a_rejection_is_not_an_acceptance(self):
        verdict = acc.judge_acceptance(acc.read_answer(422, rejected_body("stale-quote")),
                                       proposal_id=PID, positions_before=0, positions_after=0)
        assert not verdict.ok
        assert verdict.blocker == "stale-quote"

    def test_an_edge_refusal_is_reported_as_such(self):
        verdict = acc.judge_acceptance(acc.read_answer(400, {"error": "missing-field"}),
                                       proposal_id=PID, positions_before=0, positions_after=0)
        assert not verdict.ok
        assert verdict.blocker == "edge-missing-field"

    def test_a_201_is_required(self):
        verdict = acc.judge_acceptance(acc.read_answer(200, accepted_body()),
                                       proposal_id=PID, positions_before=0, positions_after=2)
        assert not verdict.ok


# ----------------------------------------------------------------- Test A2
#
# The defect this module was written for. The old assertion was
#
#     body.get("status") == (accept and (body.get("status")))
#
# which is `x == x` for any x, because `accept` is a non-empty dict. These
# tests pin down that the replacement compares the retry against the first
# answer and against the desk's position count.


class TestJudgingARetry:
    def test_a_faithful_replay_passes(self):
        first = accepted()
        retry = accepted()
        verdict = acc.judge_retry(first, retry, proposal_id=PID,
                                  positions_before=2, positions_after=2)
        assert verdict.ok

    def test_a_retry_that_opened_another_position_fails(self):
        # The exact case the old tautology could not catch: the desk answered
        # "accepted" twice and the second one really did open something.
        first = accepted()
        retry = accepted()
        verdict = acc.judge_retry(first, retry, proposal_id=PID,
                                  positions_before=2, positions_after=4)
        assert not verdict.ok
        assert "changed the desk's position count by 2" in verdict.detail

    def test_the_old_tautology_would_have_passed_that(self):
        # Kept as a guard rather than as a curiosity: it states, executably,
        # what the previous assertion was worth.
        retry = accepted()
        original_expression = retry.kind == (accepted_body() and retry.kind)
        assert original_expression is True

    def test_a_retry_reporting_a_different_position_count_fails(self):
        verdict = acc.judge_retry(accepted(positions=2), accepted(positions=3),
                                  proposal_id=PID, positions_before=2, positions_after=2)
        assert not verdict.ok

    def test_a_retry_priced_differently_fails(self):
        verdict = acc.judge_retry(accepted(price=4000.0), accepted(price=4001.0),
                                  proposal_id=PID, positions_before=2, positions_after=2)
        assert not verdict.ok

    def test_a_retry_answered_as_a_rejection_fails(self):
        retry = acc.read_answer(422, rejected_body("idempotency-conflict"))
        verdict = acc.judge_retry(accepted(), retry, proposal_id=PID,
                                  positions_before=2, positions_after=2)
        assert not verdict.ok
        assert "idempotency-conflict" in verdict.detail or "rejected" in verdict.detail

    def test_a_retry_under_a_new_id_is_not_a_retry(self):
        verdict = acc.judge_retry(accepted(), accepted(pid="verify-1-accept-2"),
                                  proposal_id=PID, positions_before=2, positions_after=2)
        assert not verdict.ok
        assert "reuse the original id" in verdict.detail

    def test_a_malformed_retry_fails(self):
        verdict = acc.judge_retry(accepted(), acc.read_answer(201, {"status": "accepted"}),
                                  proposal_id=PID, positions_before=2, positions_after=2)
        assert not verdict.ok

    def test_there_is_nothing_to_replay_when_the_first_was_refused(self):
        first = acc.read_answer(422, rejected_body("desk-not-bound"))
        verdict = acc.judge_retry(first, accepted(), proposal_id=PID,
                                  positions_before=0, positions_after=0)
        assert not verdict.ok
        assert verdict.blocker == "original-not-accepted"


# ------------------------------------------------------------------ Test D


class TestJudgingARiskRejection:
    def test_the_expected_control_firing_passes(self):
        verdict = acc.judge_desk_rejection(
            acc.read_answer(422, rejected_body("invalid-take-profit")),
            proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=1, positions_after=1)
        assert verdict.ok

    @pytest.mark.parametrize("reason", sorted(acc.UNRELATED_REJECTIONS))
    def test_an_unrelated_desk_refusal_cannot_pass(self, reason):
        # Every one of these is a 422 from the desk. Under the old test —
        # `status in (400, 422)` — all of them passed.
        verdict = acc.judge_desk_rejection(
            acc.read_answer(422, rejected_body(reason)),
            proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=1, positions_after=1)
        assert not verdict.ok
        assert verdict.blocker == reason

    @pytest.mark.parametrize(
        "error", ["missing-field", "wrong-type", "out-of-range", "stop-on-wrong-side",
                  "malformed-id", "expired"])
    def test_an_edge_400_cannot_pass(self, error):
        verdict = acc.judge_desk_rejection(
            acc.read_answer(400, {"error": error, "detail": "schema"}),
            proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=1, positions_after=1)
        assert not verdict.ok
        assert verdict.blocker == f"edge-{error}"

    def test_a_different_control_firing_is_named_not_accepted(self):
        verdict = acc.judge_desk_rejection(
            acc.read_answer(422, rejected_body("risk-blocked")),
            proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=1, positions_after=1)
        assert not verdict.ok
        assert verdict.blocker == "risk-blocked"

    def test_an_acceptance_fails_loudly(self):
        verdict = acc.judge_desk_rejection(
            accepted(), proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=1, positions_after=3)
        assert not verdict.ok
        assert "ACCEPTED" in verdict.detail

    def test_a_refusal_that_somehow_opened_something_fails(self):
        verdict = acc.judge_desk_rejection(
            acc.read_answer(422, rejected_body("invalid-take-profit")),
            proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=1, positions_after=2)
        assert not verdict.ok
        assert "gained 1" in verdict.detail

    def test_the_right_reason_with_the_wrong_status_fails(self):
        verdict = acc.judge_desk_rejection(
            acc.read_answer(400, rejected_body("invalid-take-profit")),
            proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=1, positions_after=1)
        assert not verdict.ok

    def test_a_malformed_refusal_fails(self):
        verdict = acc.judge_desk_rejection(
            acc.read_answer(422, {"status": "rejected"}),
            proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=1, positions_after=1)
        assert not verdict.ok


# ------------------------------------------------- the desk's own record


class TestTheDesksOwnRecord:
    def test_an_agreeing_record_passes(self):
        snap = snapshot(positions=2, engine={
            "bound": True, "lastSeenAt": 1, "degraded": None,
            "last": {"proposalId": PID,
                     "outcome": {"kind": "accepted", "positionIds": ["p1", "p2"]}},
        })
        assert acc.judge_record(snap, proposal_id=PID, expected_kind="accepted").ok

    def test_a_record_for_another_proposal_is_a_blocker(self):
        snap = snapshot(engine={"bound": True, "lastSeenAt": 1, "degraded": None,
                                "last": {"proposalId": "other",
                                         "outcome": {"kind": "accepted",
                                                     "positionIds": ["p1"]}}})
        verdict = acc.judge_record(snap, proposal_id=PID, expected_kind="accepted")
        assert not verdict.ok
        assert verdict.blocker == "record-is-for-another-proposal"

    def test_a_recorded_reason_must_match(self):
        snap = snapshot(engine={"bound": True, "lastSeenAt": 1, "degraded": None,
                                "last": {"proposalId": PID,
                                         "outcome": {"kind": "rejected",
                                                     "reason": "risk-blocked"}}})
        verdict = acc.judge_record(snap, proposal_id=PID, expected_kind="rejected",
                                   expected_reason="invalid-take-profit")
        assert not verdict.ok

    def test_an_acceptance_with_no_position_ids_fails(self):
        snap = snapshot(engine={"bound": True, "lastSeenAt": 1, "degraded": None,
                                "last": {"proposalId": PID,
                                         "outcome": {"kind": "accepted",
                                                     "positionIds": []}}})
        assert not acc.judge_record(snap, proposal_id=PID, expected_kind="accepted").ok

    def test_no_record_at_all_is_a_blocker(self):
        assert acc.judge_record(snapshot(), proposal_id=PID,
                                expected_kind="accepted").blocker == "no-record"


# ------------------------------------------------------------------ Test G


class TestConnectivity:
    NOW = 1_000_000_000

    @pytest.mark.parametrize(
        "ago_seconds,expected",
        [(0, "connected"), (119, "connected"), (120, "connected"),
         (121, "stale"), (240, "stale"), (241, "absent"), (10_000, "absent")],
    )
    def test_the_thresholds_match_the_desks_own_rule(self, ago_seconds, expected):
        assert acc.connectivity(self.NOW - ago_seconds * 1000, self.NOW) == expected

    def test_never_seen_is_its_own_state(self):
        assert acc.connectivity(None, self.NOW) == "never-seen"

    def test_an_unbound_desk_blocks_every_g_check(self):
        snap = snapshot(engine={"bound": False, "lastSeenAt": None, "last": None,
                                "degraded": None})
        verdict = acc.judge_connectivity(snap, now_ms=self.NOW, expected="connected")
        assert verdict.blocker == "desk-not-bound"


class TestJudgingAnAbsence:
    NOW = 1_000_000_000

    def absent_snapshot(self, positions: int = 2, events: int = 1) -> dict:
        return snapshot(
            positions=positions,
            engine={"bound": True, "lastSeenAt": self.NOW - 400_000, "last": None,
                    "degraded": {"reason": "engine-absent", "since": self.NOW}},
            journal=[{"type": "engine.degraded", "details": {"reason": "engine-absent"}}
                     for _ in range(events)],
        )

    def test_an_absent_engine_holding_its_positions_passes(self):
        verdict = acc.judge_absence(self.absent_snapshot(), now_ms=self.NOW,
                                    positions_before=2)
        assert verdict.ok

    def test_a_position_opened_during_the_absence_fails(self):
        verdict = acc.judge_absence(self.absent_snapshot(positions=3), now_ms=self.NOW,
                                    positions_before=2)
        assert not verdict.ok
        assert "opened 1 position" in verdict.detail

    def test_an_unlogged_absence_fails(self):
        verdict = acc.judge_absence(self.absent_snapshot(events=0), now_ms=self.NOW,
                                    positions_before=2)
        assert verdict.blocker == "no-degraded-entry"

    def test_journal_flooding_fails(self):
        verdict = acc.judge_absence(self.absent_snapshot(events=7), now_ms=self.NOW,
                                    positions_before=2)
        assert not verdict.ok
        assert "7 times" in verdict.detail

    def test_an_engine_that_is_merely_stale_is_not_absent_yet(self):
        snap = self.absent_snapshot()
        snap["engine"]["lastSeenAt"] = self.NOW - 200_000
        verdict = acc.judge_absence(snap, now_ms=self.NOW, positions_before=2)
        assert verdict.blocker == "connectivity-stale"


class TestStillManaged:
    def test_an_advancing_heartbeat_is_the_evidence(self):
        before = snapshot(positions=2)
        after = snapshot(positions=2, lastHeartbeat=before["lastHeartbeat"] + 2_500)
        assert acc.judge_still_managed(before, after).ok

    def test_a_frozen_heartbeat_fails(self):
        before = snapshot(positions=2)
        assert not acc.judge_still_managed(before, snapshot(positions=2)).ok

    def test_a_missing_heartbeat_is_a_blocker(self):
        before = snapshot(positions=2)
        after = snapshot(positions=2)
        del after["lastHeartbeat"]
        assert acc.judge_still_managed(before, after).blocker == "no-heartbeat"


class TestRecovery:
    NOW = 1_000_000_000

    def connected(self) -> dict:
        return snapshot(engine={"bound": True, "lastSeenAt": self.NOW - 1000,
                                "last": None, "degraded": None})

    def test_reconnection_alone_is_reported_as_reconnection(self):
        assert acc.judge_recovery(self.connected(), now_ms=self.NOW).ok

    def test_recovery_is_not_claimed_while_the_engine_is_still_absent(self):
        snap = snapshot(engine={"bound": True, "lastSeenAt": self.NOW - 400_000,
                                "last": None, "degraded": None})
        assert not acc.judge_recovery(snap, now_ms=self.NOW).ok

    def test_a_recovery_proposal_must_also_have_opened_something(self):
        verdict = acc.judge_recovery(self.connected(), now_ms=self.NOW,
                                     accepted=accepted(), proposal_id=PID,
                                     positions_before=0, positions_after=2)
        assert verdict.ok

    def test_a_recovery_proposal_that_opened_nothing_fails(self):
        verdict = acc.judge_recovery(self.connected(), now_ms=self.NOW,
                                     accepted=accepted(), proposal_id=PID,
                                     positions_before=2, positions_after=2)
        assert not verdict.ok


# --------------------------------------------------- counting, defensively


class TestCountingPositions:
    def test_a_normal_snapshot_counts(self):
        assert acc.count_positions(snapshot(positions=3)) == 3

    @pytest.mark.parametrize("snap", [None, "text", {"positions": "two"}, {}, 42])
    def test_anything_unreadable_counts_as_nothing_knowable(self, snap):
        assert acc.count_positions(snap) is None


# ------------------------------------------ Master 03.3: connectivity gate


def record_snapshot(pid: str, outcome: dict, **over) -> dict:
    return snapshot(
        engine={"bound": True, "lastSeenAt": 1, "degraded": None,
                "last": {"proposalId": pid, "outcome": outcome}},
        **over,
    )


class TestJudgingAConnectivityRefusal:
    def test_the_expected_refusal_passes(self):
        verdict = acc.judge_connectivity_rejection(
            acc.read_answer(422, rejected_body("engine-not-connected")),
            proposal_id=PID, positions_before=1, positions_after=1)
        assert verdict.ok

    def test_an_acceptance_fails(self):
        verdict = acc.judge_connectivity_rejection(
            accepted(), proposal_id=PID, positions_before=1, positions_after=3)
        assert not verdict.ok

    def test_a_position_opened_anyway_fails(self):
        verdict = acc.judge_connectivity_rejection(
            acc.read_answer(422, rejected_body("engine-not-connected")),
            proposal_id=PID, positions_before=1, positions_after=2)
        assert not verdict.ok

    @pytest.mark.parametrize("reason", ["stale-quote", "risk-blocked", "desk-not-bound"])
    def test_another_refusal_cannot_stand_in_for_it(self, reason):
        verdict = acc.judge_connectivity_rejection(
            acc.read_answer(422, rejected_body(reason)),
            proposal_id=PID, positions_before=1, positions_after=1)
        assert not verdict.ok
        assert verdict.blocker == reason

    def test_an_edge_refusal_cannot_stand_in_for_it(self):
        verdict = acc.judge_connectivity_rejection(
            acc.read_answer(400, {"error": "missing-field"}),
            proposal_id=PID, positions_before=1, positions_after=1)
        assert not verdict.ok

    def test_a_connectivity_refusal_cannot_pass_a_risk_test(self):
        # The separation the brief insists on, stated as a test: proving the
        # engine was away is not proving a limit bound.
        verdict = acc.judge_desk_rejection(
            acc.read_answer(422, rejected_body("engine-not-connected")),
            proposal_id=PID, expected_reason="risk-blocked",
            positions_before=1, positions_after=1)
        assert not verdict.ok
        assert verdict.blocker == "engine-not-connected"


class TestJudgingARiskControlRefusal:
    def blocked(self, control: str | None = "max-open-positions", pid: str = PID) -> dict:
        outcome: dict = {"kind": "rejected", "reason": "risk-blocked",
                         "detail": "An existing risk limit refused the entry."}
        if control is not None:
            outcome["control"] = control
        return record_snapshot(pid, outcome, positions=1)

    def answer(self, reason: str = "risk-blocked", pid: str = PID) -> acc.DeskAnswer:
        return acc.read_answer(422, rejected_body(reason, pid))

    def test_the_named_limit_firing_passes(self):
        verdict = acc.judge_risk_control_rejection(
            self.answer(), self.blocked(), proposal_id=PID,
            expected_control="max-open-positions",
            positions_before=1, positions_after=1)
        assert verdict.ok

    def test_a_different_limit_firing_fails(self):
        # The case the wire reason cannot catch: a weekend spread answers
        # `risk-blocked` too, and would otherwise have passed.
        verdict = acc.judge_risk_control_rejection(
            self.answer(), self.blocked("spread-too-wide"), proposal_id=PID,
            expected_control="max-open-positions",
            positions_before=1, positions_after=1)
        assert not verdict.ok
        assert verdict.blocker == "control-spread-too-wide"

    def test_a_record_with_no_control_at_all_fails(self):
        verdict = acc.judge_risk_control_rejection(
            self.answer(), self.blocked(None), proposal_id=PID,
            expected_control="max-open-positions",
            positions_before=1, positions_after=1)
        assert not verdict.ok

    def test_an_unrelated_wire_reason_fails_before_the_record_is_read(self):
        verdict = acc.judge_risk_control_rejection(
            self.answer("stale-quote"), self.blocked(), proposal_id=PID,
            expected_control="max-open-positions",
            positions_before=1, positions_after=1)
        assert not verdict.ok
        assert verdict.blocker == "stale-quote"

    def test_an_acceptance_fails(self):
        verdict = acc.judge_risk_control_rejection(
            accepted(), self.blocked(), proposal_id=PID,
            expected_control="max-open-positions",
            positions_before=1, positions_after=3)
        assert not verdict.ok

    def test_a_position_created_during_the_refusal_fails(self):
        verdict = acc.judge_risk_control_rejection(
            self.answer(), self.blocked(), proposal_id=PID,
            expected_control="max-open-positions",
            positions_before=1, positions_after=2)
        assert not verdict.ok

    def test_a_record_for_another_proposal_fails(self):
        verdict = acc.judge_risk_control_rejection(
            self.answer(), self.blocked(pid="someone-else"), proposal_id=PID,
            expected_control="max-open-positions",
            positions_before=1, positions_after=1)
        assert not verdict.ok
        assert verdict.blocker == "record-is-for-another-proposal"

    def test_the_record_judge_can_assert_the_control_too(self):
        assert acc.judge_record(self.blocked(), proposal_id=PID, expected_kind="rejected",
                                expected_reason="risk-blocked",
                                expected_control="max-open-positions").ok
        assert not acc.judge_record(self.blocked("exposure-cap"), proposal_id=PID,
                                    expected_kind="rejected",
                                    expected_reason="risk-blocked",
                                    expected_control="max-open-positions").ok


class TestJudgingTheBookDuringAnOutage:
    def book(self, ids: list[str], closed: list[str] | None = None,
             heartbeat: int = 1_000_000) -> dict:
        # A closed trade gets a FRESH id and keeps the position's ticket --
        # what `closedTrade(...)` in src/lib/sim/engine.ts actually does. The
        # old fixture reused the position's id for the closed trade, which no
        # desk ever produces, and that is why id-matching looked correct here
        # while matching nothing in production.
        return {
            "positions": [{"id": f"pos-{i}", "ticket": i} for i in ids],
            "closedTrades": [{"id": f"trade-{i}", "ticket": i} for i in (closed or [])],
            "journal": [],
            "lastHeartbeat": heartbeat,
            "botState": "Running",
            "engine": {"bound": True, "lastSeenAt": 1, "last": None, "degraded": None},
        }

    def test_a_book_that_kept_ticking_passes(self):
        before = self.book(["p1", "p2"])
        after = self.book(["p1", "p2"], heartbeat=1_002_500)
        verdict = acc.judge_positions_managed(before, after)
        assert verdict.ok
        assert "2 position(s) still managed" in verdict.detail

    def test_a_position_closing_normally_is_management_not_loss(self):
        before = self.book(["p1", "p2"])
        after = self.book(["p1"], closed=["p2"], heartbeat=1_002_500)
        assert acc.judge_positions_managed(before, after).ok

    def test_a_new_position_during_the_outage_fails(self):
        before = self.book(["p1"])
        after = self.book(["p1", "p2"], heartbeat=1_002_500)
        verdict = acc.judge_positions_managed(before, after)
        assert not verdict.ok
        assert "1 position(s) opened" in verdict.detail

    def test_a_position_that_vanished_fails(self):
        before = self.book(["p1", "p2"])
        after = self.book(["p1"], heartbeat=1_002_500)
        verdict = acc.judge_positions_managed(before, after)
        assert not verdict.ok
        assert verdict.blocker == "positions-stranded"

    def test_a_closed_trade_is_matched_by_ticket_not_by_its_new_id(self):
        before = self.book(["p1", "p2"])
        after = self.book(["p1"], closed=["p2"], heartbeat=1_002_500)
        # The closed trade's id is "trade-p2" and the position's was "pos-p2".
        assert after["closedTrades"][0]["id"] != before["positions"][1]["id"]
        assert after["closedTrades"][0]["ticket"] == before["positions"][1]["ticket"]
        verdict = acc.judge_positions_managed(before, after)
        assert verdict.ok
        assert "1 closed normally" in verdict.detail

    def test_a_frozen_desk_fails_before_anything_else_is_judged(self):
        before = self.book(["p1"])
        after = self.book(["p1"])
        assert not acc.judge_positions_managed(before, after).ok

    def test_an_unreadable_snapshot_is_a_blocker(self):
        assert acc.judge_positions_managed(None, self.book(["p1"])).blocker == "no-snapshot"


class TestThePositionCeilingPrecondition:
    """The precondition for D3, read the way production reads it.

    Mirrors `accountGate` in src/lib/sim/admit.ts: the selected account only,
    positions belonging to it, Pending excluded, and the ceiling resolved
    through whatever overrides apply rather than taken off `defaults`.
    """

    def desk_at(
        self,
        held: int,
        ceiling: int,
        *,
        per_setup: int = 1,
        overrides: dict | None = None,
        status: str = "Connected",
        other_account: int = 0,
        pending: int = 0,
    ) -> dict:
        positions = [{"id": f"p{i}", "accountId": "acc-1", "status": "Open"}
                     for i in range(held)]
        positions += [{"id": f"pend{i}", "accountId": "acc-1", "status": "Pending"}
                      for i in range(pending)]
        positions += [{"id": f"other{i}", "accountId": "acc-2", "status": "Open"}
                      for i in range(other_account)]
        snap = snapshot()
        snap.update(
            {
                "positions": positions,
                "accounts": [
                    {"id": "acc-1", "label": "Test", "enabled": True,
                     "automationEnabled": True, "status": status},
                    {"id": "acc-2", "label": "Other", "enabled": True,
                     "automationEnabled": True, "status": "Connected"},
                ],
                "strategies": [{"id": "str-1", "accountIds": ["acc-1", "acc-2"]}],
                "activeStrategyId": "str-1",
                "selectedAccountId": "acc-1",
                "defaults": {"maxOpenPositions": ceiling, "positionsPerSetup": per_setup},
                "overrides": overrides or {},
            }
        )
        return snap

    def test_a_full_book_binds(self):
        assert acc.at_position_ceiling(self.desk_at(2, 2)).ok

    def test_more_than_the_ceiling_still_binds(self):
        assert acc.at_position_ceiling(self.desk_at(3, 2)).ok

    def test_room_to_spare_is_a_blocker_not_a_pass(self):
        verdict = acc.at_position_ceiling(self.desk_at(1, 4))
        assert not verdict.ok
        assert verdict.blocker == "ceiling-not-reached"

    def test_the_production_sum_is_what_decides(self):
        # openCount + positionsPerSetup > maxOpenPositions. Two held against a
        # ceiling of four does not bind on its own, and does bind for a desk
        # that opens three orders per setup.
        assert not acc.at_position_ceiling(self.desk_at(2, 4, per_setup=1)).ok
        assert acc.at_position_ceiling(self.desk_at(2, 4, per_setup=3)).ok

    def test_pending_orders_do_not_count_toward_the_ceiling(self):
        # Production counts `status !== "Pending"`, so a desk kept at the
        # ceiling only by unfilled orders is NOT at the ceiling.
        verdict = acc.at_position_ceiling(self.desk_at(1, 2, pending=3))
        assert verdict.blocker == "ceiling-not-reached"

    def test_another_account_s_positions_do_not_count(self):
        verdict = acc.at_position_ceiling(self.desk_at(1, 3, other_account=5))
        assert verdict.blocker == "ceiling-not-reached"

    def test_an_account_override_beats_the_default(self):
        # The desk's default would leave room; the account's own override is
        # the number production would apply.
        snap = self.desk_at(2, 9, overrides={"account:acc-1": {"maxOpenPositions": 2}})
        assert acc.at_position_ceiling(snap).ok

    def test_a_strategy_override_beats_an_account_one(self):
        snap = self.desk_at(
            2, 2,
            overrides={
                "strategy:str-1": {"maxOpenPositions": 9},
                "account:acc-1": {"maxOpenPositions": 2},
            },
        )
        assert acc.at_position_ceiling(snap).blocker == "ceiling-not-reached"

    def test_a_global_override_beats_the_shipped_default(self):
        snap = self.desk_at(2, 9, overrides={"global": {"maxOpenPositions": 2}})
        assert acc.at_position_ceiling(snap).ok

    def test_no_ceiling_configured_is_a_blocker(self):
        assert acc.at_position_ceiling(self.desk_at(3, 0)).blocker == "no-position-ceiling-set"

    def test_an_ineligible_account_is_named_as_the_blocker(self):
        snap = self.desk_at(2, 2)
        snap["selectedAccountId"] = "acc-missing"
        assert acc.at_position_ceiling(snap).blocker == "no-eligible-account"

    def test_a_disconnected_account_would_be_refused_before_the_ceiling(self):
        snap = self.desk_at(2, 2, status="Disconnected")
        assert acc.at_position_ceiling(snap).blocker == "account-not-connected"

    def test_an_account_the_strategy_does_not_trade_is_a_blocker(self):
        snap = self.desk_at(2, 2)
        snap["strategies"] = [{"id": "str-1", "accountIds": ["acc-2"]}]
        assert acc.at_position_ceiling(snap).blocker == "no-eligible-account"

    def test_automation_turned_off_is_a_blocker(self):
        snap = self.desk_at(2, 2)
        snap["accounts"][0]["automationEnabled"] = False
        assert acc.at_position_ceiling(snap).blocker == "no-eligible-account"

    @pytest.mark.parametrize("defaults", [{}, {"maxOpenPositions": "two"},
                                          {"maxOpenPositions": True},
                                          {"maxOpenPositions": 2, "positionsPerSetup": "one"}])
    def test_an_unreadable_ceiling_is_a_blocker(self, defaults):
        snap = self.desk_at(1, 2)
        snap["defaults"] = defaults
        assert acc.at_position_ceiling(snap).blocker == "no-position-ceiling"

    def test_the_numbers_are_reported_for_the_log(self):
        assert acc.position_ceiling(self.desk_at(2, 5, per_setup=2)) == (2, 2, 5)

    def test_the_resolved_rules_are_what_apply(self):
        snap = self.desk_at(0, 9, overrides={"account:acc-1": {"maxOpenPositions": 3}})
        rules = acc.effective_rules(snap, account_id="acc-1", strategy_id="str-1")
        assert rules["maxOpenPositions"] == 3


# ------------------------------- Master 03.3.1: the operator's own journal


def journal_row(pid: str, *, reason: str = "risk-blocked",
                control: str | None = "max-open-positions",
                event: str = "engine.proposal-rejected",
                severity: str = "warning", rid: str = "ev-1") -> dict:
    details = {"proposalId": pid, "reason": reason}
    if control is not None:
        details["control"] = control
    return {"id": rid, "type": event, "severity": severity, "details": details}


def journalled(*rows) -> dict:
    snap = snapshot()
    snap["journal"] = list(rows)
    return snap


class TestJudgingTheJournalledRefusal:
    def test_one_entry_naming_the_control_passes(self):
        verdict = acc.judge_journalled_rejection(
            journalled(journal_row(PID)),
            proposal_id=PID,
            expected_reason="risk-blocked",
            expected_control="max-open-positions",
        )
        assert verdict.ok

    def test_nothing_journalled_is_a_blocker(self):
        verdict = acc.judge_journalled_rejection(
            journalled(), proposal_id=PID, expected_reason="risk-blocked"
        )
        assert verdict.blocker == "not-journalled"

    def test_another_proposal_s_entry_is_not_evidence(self):
        verdict = acc.judge_journalled_rejection(
            journalled(journal_row("some-other-proposal")),
            proposal_id=PID,
            expected_reason="risk-blocked",
        )
        assert verdict.blocker == "not-journalled"

    def test_a_fill_for_the_same_proposal_is_not_a_refusal(self):
        verdict = acc.judge_journalled_rejection(
            journalled(journal_row(PID, event="order.filled", severity="info")),
            proposal_id=PID,
            expected_reason="risk-blocked",
        )
        assert verdict.blocker == "wrong-event-type"

    def test_two_entries_for_one_proposal_fail(self):
        verdict = acc.judge_journalled_rejection(
            journalled(journal_row(PID, rid="ev-1"), journal_row(PID, rid="ev-2")),
            proposal_id=PID,
            expected_reason="risk-blocked",
        )
        assert verdict.blocker == "duplicate-journal-entry"

    def test_the_wrong_reason_fails(self):
        verdict = acc.judge_journalled_rejection(
            journalled(journal_row(PID, reason="engine-not-connected", control=None)),
            proposal_id=PID,
            expected_reason="risk-blocked",
        )
        assert verdict.blocker == "journal-reason-engine-not-connected"

    def test_the_wrong_control_fails(self):
        verdict = acc.judge_journalled_rejection(
            journalled(journal_row(PID, control="spread-too-wide")),
            proposal_id=PID,
            expected_reason="risk-blocked",
            expected_control="max-open-positions",
        )
        assert verdict.blocker == "journal-control-spread-too-wide"

    def test_a_missing_control_fails_when_one_is_expected(self):
        verdict = acc.judge_journalled_rejection(
            journalled(journal_row(PID, control=None)),
            proposal_id=PID,
            expected_reason="risk-blocked",
            expected_control="max-open-positions",
        )
        assert verdict.blocker == "journal-control-None"

    def test_the_wrong_severity_fails(self):
        verdict = acc.judge_journalled_rejection(
            journalled(journal_row(PID, severity="info")),
            proposal_id=PID,
            expected_reason="risk-blocked",
        )
        assert verdict.blocker == "wrong-severity"

    def test_a_view_without_a_journal_is_a_blocker_not_a_pass(self):
        snap = snapshot()
        del snap["journal"]
        verdict = acc.judge_journalled_rejection(
            snap, proposal_id=PID, expected_reason="risk-blocked"
        )
        assert verdict.blocker == "no-journal-in-snapshot"

    def test_a_connectivity_refusal_is_judged_the_same_way(self):
        verdict = acc.judge_journalled_rejection(
            journalled(journal_row(PID, reason="engine-not-connected", control=None)),
            proposal_id=PID,
            expected_reason="engine-not-connected",
        )
        assert verdict.ok


class TestJudgingTheJournalAfterARetry:
    def test_an_unchanged_journal_passes(self):
        before = journalled(journal_row(PID))
        after = journalled(journal_row(PID))
        assert acc.judge_journal_unchanged_by_retry(before, after, proposal_id=PID).ok

    def test_a_second_entry_fails(self):
        before = journalled(journal_row(PID, rid="ev-1"))
        after = journalled(journal_row(PID, rid="ev-1"), journal_row(PID, rid="ev-2"))
        verdict = acc.judge_journal_unchanged_by_retry(before, after, proposal_id=PID)
        assert verdict.blocker == "journal-grew-on-retry"

    def test_a_rewritten_entry_fails(self):
        before = journalled(journal_row(PID, rid="ev-1"))
        after = journalled(journal_row(PID, rid="ev-9"))
        verdict = acc.judge_journal_unchanged_by_retry(before, after, proposal_id=PID)
        assert verdict.blocker == "journal-rewritten"

    def test_nothing_to_compare_is_a_blocker(self):
        verdict = acc.judge_journal_unchanged_by_retry(
            journalled(), journalled(), proposal_id=PID
        )
        assert verdict.blocker == "not-journalled"

    def test_another_proposal_s_entries_are_ignored(self):
        before = journalled(journal_row(PID), journal_row("other"))
        after = journalled(journal_row(PID), journal_row("other"), journal_row("other2"))
        assert acc.judge_journal_unchanged_by_retry(before, after, proposal_id=PID).ok


class TestJudgingTheRetryOfARefusal:
    def first(self, reason: str = "risk-blocked"):
        return acc.read_answer(422, rejected_body(reason))

    def test_the_same_refusal_again_passes(self):
        verdict = acc.judge_rejection_retry(
            self.first(), self.first(), proposal_id=PID,
            positions_before=2, positions_after=2)
        assert verdict.ok

    def test_an_accepted_original_is_not_this_test(self):
        verdict = acc.judge_rejection_retry(
            accepted(), self.first(), proposal_id=PID,
            positions_before=2, positions_after=2)
        assert verdict.blocker == "original-not-rejected"

    def test_a_different_reason_on_the_retry_fails(self):
        verdict = acc.judge_rejection_retry(
            self.first(), self.first("engine-not-connected"), proposal_id=PID,
            positions_before=2, positions_after=2)
        assert not verdict.ok

    def test_an_acceptance_on_the_retry_fails(self):
        verdict = acc.judge_rejection_retry(
            self.first(), accepted(), proposal_id=PID,
            positions_before=2, positions_after=2)
        assert not verdict.ok

    def test_a_position_appearing_on_the_retry_fails(self):
        verdict = acc.judge_rejection_retry(
            self.first(), self.first(), proposal_id=PID,
            positions_before=2, positions_after=3)
        assert not verdict.ok

    def test_a_retry_answered_for_another_id_fails(self):
        verdict = acc.judge_rejection_retry(
            self.first(), acc.read_answer(422, {"status": "rejected",
                                                "proposalId": "other",
                                                "reason": "risk-blocked"}),
            proposal_id=PID, positions_before=2, positions_after=2)
        assert not verdict.ok

    def test_an_edge_refusal_on_the_retry_fails(self):
        verdict = acc.judge_rejection_retry(
            self.first(), acc.read_answer(400, {"error": "out-of-range"}),
            proposal_id=PID, positions_before=2, positions_after=2)
        assert not verdict.ok


# ------------------------- Master 03.3.2: a retry is the same request again


def payload(**over) -> dict:
    body = {
        "proposalId": PID,
        "deskId": "desk-1",
        "symbol": "XAUUSD",
        "direction": "long",
        "entryType": "limit",
        "entryPrice": 4000.0,
        "stopLoss": 3995.5,
        "takeProfits": [4009.0],
        "strategyId": "verify-deployed",
        "regime": "verification",
        "setupScore": 0.5,
        "createdAt": 1_797_000_000_000,
        "expiresAt": 1_797_000_120_000,
    }
    body.update(over)
    return body


class TestReplayingTheOriginalRequest:
    def test_the_replay_is_identical_field_for_field(self):
        original = payload()
        assert acc.replay_of(original) == original

    def test_the_identity_judgement_passes_a_genuine_replay(self):
        original = payload()
        assert acc.judge_identical_payload(original, acc.replay_of(original)).ok

    @pytest.mark.parametrize(
        "field, value",
        [
            # The defect: the builder stamps both from the clock, so calling
            # it again for the retry changes the fingerprint the desk takes.
            ("createdAt", 1_797_000_000_001),
            ("expiresAt", 1_797_000_120_001),
            ("proposalId", "another-id"),
            ("symbol", "EURUSD"),
            ("direction", "short"),
            ("entryPrice", 4000.5),
            ("stopLoss", 3995.0),
            ("takeProfits", [4010.0]),
            ("setupScore", 0.6),
            ("deskId", "desk-2"),
            ("entryType", "market"),
            ("strategyId", "other"),
            ("regime", "other"),
        ],
    )
    def test_any_altered_field_is_not_a_replay(self, field, value):
        verdict = acc.judge_identical_payload(payload(), payload(**{field: value}))
        assert not verdict.ok
        assert verdict.blocker == f"payload-differs-{field}"

    def test_a_dropped_field_is_not_a_replay(self):
        short = payload()
        del short["expiresAt"]
        assert acc.judge_identical_payload(payload(), short).blocker == "payload-fields-differ"

    def test_an_added_field_is_not_a_replay(self):
        assert (
            acc.judge_identical_payload(payload(), payload(lastSeenAt=1)).blocker
            == "payload-fields-differ"
        )

    def test_the_replay_does_not_share_mutable_state_with_the_original(self):
        original = payload()
        copy = acc.replay_of(original)
        copy["takeProfits"].append(9999.0)
        original["symbol"] = "EURUSD"
        assert copy["takeProfits"] != original["takeProfits"]
        assert copy["symbol"] == "XAUUSD"

    def test_something_that_is_not_a_payload_is_refused(self):
        with pytest.raises(TypeError):
            acc.replay_of(["not", "a", "mapping"])
        assert acc.judge_identical_payload(None, payload()).blocker == "payload-not-a-mapping"

    def test_a_replayed_refusal_is_still_judged_on_its_answer(self):
        # Payload identity is necessary, not sufficient: the desk still has to
        # answer with the original decision, and `judge_rejection_retry` is
        # what says so. Both are asserted, separately.
        first = acc.read_answer(422, rejected_body("risk-blocked"))
        assert acc.judge_rejection_retry(
            first, first, proposal_id=PID, positions_before=2, positions_after=2
        ).ok

    def test_an_idempotency_conflict_on_the_retry_is_not_a_replay(self):
        # What the deployed desk answered a retry built from a fresh payload:
        # the correct production behaviour, and the wrong question to ask.
        first = acc.read_answer(422, rejected_body("risk-blocked"))
        conflict = acc.read_answer(422, rejected_body("idempotency-conflict"))
        verdict = acc.judge_rejection_retry(
            first, conflict, proposal_id=PID, positions_before=2, positions_after=2
        )
        assert not verdict.ok
        assert "idempotency-conflict" in verdict.detail


# ------------------------------------------- reading the desk's own conditions


def live_feed(mid: float = 3702.94, status: str = "live", **over) -> dict:
    numeric = isinstance(mid, (int, float)) and not isinstance(mid, bool)
    quote = {"symbol": "XAUUSD",
             "bid": mid - 0.26 if numeric else mid,
             "ask": mid + 0.26 if numeric else mid,
             "mid": mid, "spread": 0.52, "tradeable": True}
    quote.update(over)
    return {"status": status, "quotes": {"XAUUSD": quote}}


class TestWhetherTheDeskIsBound:
    def test_a_bound_desk_reads_as_bound(self):
        assert acc.desk_bound(snapshot()) is True

    def test_an_unbound_desk_reads_as_unbound(self):
        snap = snapshot()
        snap["engine"] = {**snap["engine"], "bound": False}
        assert acc.desk_bound(snap) is False

    @pytest.mark.parametrize("snap", [None, 7, "desk", [], {}, {"engine": None},
                                      {"engine": {}}, {"engine": {"bound": "yes"}}])
    def test_anything_unreadable_is_not_guessed(self, snap):
        assert acc.desk_bound(snap) is None


class TestTheMidTheDeskIsMarkingAgainst:
    def test_a_live_quote_is_read(self):
        assert acc.live_mid(snapshot(feed=live_feed())) == 3702.94

    def test_a_simulated_feed_is_not_a_live_mid(self):
        assert acc.live_mid(snapshot(feed=live_feed(status="simulated"))) is None

    def test_a_failed_feed_is_not_a_live_mid(self):
        assert acc.live_mid(snapshot(feed=live_feed(status="failed"))) is None

    def test_an_untradeable_quote_is_refused(self):
        assert acc.live_mid(snapshot(feed=live_feed(tradeable=False))) is None

    def test_a_symbol_the_feed_does_not_carry_is_none(self):
        assert acc.live_mid(snapshot(feed=live_feed()), symbol="US30") is None

    @pytest.mark.parametrize("mid", [None, "3702", True, float("nan"),
                                     float("inf"), float("-inf"), 0, -1.0])
    def test_a_mid_that_is_not_a_usable_price_is_refused(self, mid):
        assert acc.live_mid(snapshot(feed=live_feed(mid=mid))) is None

    @pytest.mark.parametrize("snap", [None, 7, {}, {"feed": None}, {"feed": {}},
                                      {"feed": {"status": "live"}},
                                      {"feed": {"status": "live", "quotes": 3}}])
    def test_anything_unreadable_is_not_guessed(self, snap):
        assert acc.live_mid(snap) is None


class TestPlacingLevelsAroundTheMid:
    def test_the_entry_is_the_mid(self):
        assert acc.price_levels(3702.94)["entry"] == 3702.94

    def test_the_stop_is_below_the_entry_and_the_target_above(self):
        lv = acc.price_levels(3702.94)
        assert lv["stop"] < lv["entry"] < lv["target"]

    def test_the_wrong_side_target_is_below_the_entry(self):
        lv = acc.price_levels(3702.94)
        assert lv["wrong_side_target"] < lv["entry"]

    def test_the_stop_is_far_enough_that_drift_will_not_reach_it(self):
        lv = acc.price_levels(3702.94)
        assert lv["entry"] - lv["stop"] > 30

    def test_the_levels_scale_with_the_instrument(self):
        cheap = acc.price_levels(1.0855)
        assert cheap["stop"] < cheap["entry"] < cheap["target"]

    @pytest.mark.parametrize("mid", [0, -1.0, float("nan"), float("inf")])
    def test_an_unusable_mid_is_refused(self, mid):
        with pytest.raises(ValueError):
            acc.price_levels(mid)

    @pytest.mark.parametrize("mid", [None, "3702", True])
    def test_a_mid_that_is_not_a_number_is_refused(self, mid):
        with pytest.raises(TypeError):
            acc.price_levels(mid)


class TestWhetherAnythingNewWasOpened:
    def test_an_unchanged_book_opened_nothing(self):
        ids = acc.position_ids(snapshot(positions=2))
        assert acc.judge_opened_nothing_new(ids, ids).ok

    def test_a_new_position_is_caught(self):
        before = acc.position_ids(snapshot(positions=1))
        after = acc.position_ids(snapshot(positions=3))
        verdict = acc.judge_opened_nothing_new(before, after)
        assert not verdict.ok
        assert verdict.blocker == "position-opened"

    def test_a_position_closing_underneath_is_not_a_failure(self):
        before = acc.position_ids(snapshot(positions=3))
        after = acc.position_ids(snapshot(positions=1))
        verdict = acc.judge_opened_nothing_new(before, after)
        assert verdict.ok
        assert "2 closed" in verdict.detail

    def test_one_closing_while_another_opens_is_still_caught(self):
        before = frozenset({"pos-0", "pos-1"})
        after = frozenset({"pos-1", "pos-9"})
        assert not acc.judge_opened_nothing_new(before, after).ok

    def test_ids_are_read_from_the_snapshot(self):
        assert acc.position_ids(snapshot(positions=2)) == frozenset({"pos-0", "pos-1"})

    @pytest.mark.parametrize("snap", [None, 7, {}, {"positions": None},
                                      {"positions": "two"}, {"positions": [1]},
                                      {"positions": [{"id": 3}]}])
    def test_unreadable_positions_are_not_guessed(self, snap):
        assert acc.position_ids(snap) is None

    @pytest.mark.parametrize("before,after", [(None, frozenset()), (frozenset(), None),
                                              (None, None), (set(), frozenset())])
    def test_an_unreadable_book_blocks_rather_than_passes(self, before, after):
        verdict = acc.judge_opened_nothing_new(before, after)
        assert not verdict.ok
        assert verdict.blocker == "positions-unreadable"


class TestWhetherAnEntryHasRoom:
    # The same desk builder the ceiling tests use, so the two
    # judgements are proved inverse on identical inputs.
    desk_at = TestThePositionCeilingPrecondition.desk_at

    def test_an_empty_book_has_room(self):
        assert acc.has_entry_room(self.desk_at(held=0, ceiling=6, per_setup=2)).ok

    def test_a_book_one_setup_short_still_has_room(self):
        assert acc.has_entry_room(self.desk_at(held=4, ceiling=6, per_setup=2)).ok

    def test_a_full_book_has_none(self):
        verdict = acc.has_entry_room(self.desk_at(held=6, ceiling=6, per_setup=2))
        assert not verdict.ok
        assert verdict.blocker == "max-open-positions"

    def test_it_is_the_exact_inverse_of_the_ceiling_check(self):
        for held in range(0, 9):
            snap = self.desk_at(held=held, ceiling=6, per_setup=2)
            assert acc.has_entry_room(snap).ok != acc.at_position_ceiling(snap).ok

    def test_no_eligible_account_blocks_rather_than_passes(self):
        verdict = acc.has_entry_room(snapshot())
        assert not verdict.ok
        assert verdict.blocker


class TestCountingOnlyThisEpisodesEntries:
    NOW = 1_000_000_000

    def snap(self, ids: list[str]) -> dict:
        return snapshot(
            positions=2,
            engine={"bound": True, "lastSeenAt": self.NOW - 400_000, "last": None,
                    "degraded": {"reason": "engine-absent", "since": self.NOW}},
            journal=[{"id": i, "type": "engine.degraded",
                      "details": {"reason": "engine-absent"}} for i in ids],
        )

    def test_earlier_outages_are_not_counted_against_this_one(self):
        # Four entries, three of them from outages earlier in the day. Each
        # one is correct; only the newest belongs to the episode under test.
        before = self.snap(["e1", "e2", "e3"])
        after = self.snap(["e1", "e2", "e3", "e4"])
        verdict = acc.judge_absence(after, now_ms=self.NOW, positions_before=2,
                                    journal_before=before["journal"])
        assert verdict.ok, verdict.detail

    def test_flooding_within_the_episode_is_still_caught(self):
        before = self.snap(["e1"])
        after = self.snap(["e1", "e2", "e3"])
        verdict = acc.judge_absence(after, now_ms=self.NOW, positions_before=2,
                                    journal_before=before["journal"])
        assert not verdict.ok
        assert "2 times" in verdict.detail

    def test_an_episode_that_logged_nothing_new_is_still_a_blocker(self):
        before = self.snap(["e1"])
        verdict = acc.judge_absence(before, now_ms=self.NOW, positions_before=2,
                                    journal_before=before["journal"])
        assert verdict.blocker == "no-degraded-entry"

    def test_without_a_baseline_the_whole_journal_is_counted_as_before(self):
        verdict = acc.judge_absence(self.snap(["e1", "e2"]), now_ms=self.NOW,
                                    positions_before=2)
        assert not verdict.ok
        assert "2 times" in verdict.detail

    def test_journal_ids_reads_what_it_can_and_ignores_the_rest(self):
        assert acc.journal_ids([{"id": "a"}, {"id": 3}, "x", {}]) == frozenset({"a"})
        assert acc.journal_ids(None) == frozenset()


class TestWhetherTheDeskWouldTakeAnEntryAtAll:
    NOW = 1_700_000_000_000
    desk_at = TestThePositionCeilingPrecondition.desk_at

    def busy(self, *, opened: int = 0, closed: int = 0, minutes_ago: int = 5,
             **rules) -> dict:
        from datetime import datetime, timezone, timedelta
        when = (datetime.fromtimestamp(self.NOW / 1000, timezone.utc)
                - timedelta(minutes=minutes_ago)).isoformat().replace("+00:00", "Z")
        snap = self.desk_at(held=opened, ceiling=20, per_setup=1)
        for i, p in enumerate(snap["positions"]):
            p.update({"symbol": f"S{i}", "openedAt": when})
        snap["closedTrades"] = [{"id": f"t{i}", "accountId": "acc-1", "openedAt": when}
                                for i in range(closed)]
        snap["defaults"].update(rules)
        return snap

    def test_a_quiet_desk_would_take_an_entry(self):
        assert acc.will_take_an_entry(self.busy(), now_ms=self.NOW).ok

    def test_the_position_ceiling_is_still_reported_first(self):
        snap = self.desk_at(held=6, ceiling=6, per_setup=2)
        verdict = acc.will_take_an_entry(snap, now_ms=self.NOW)
        assert verdict.blocker == "max-open-positions"

    def test_a_spent_hourly_budget_is_named(self):
        verdict = acc.will_take_an_entry(
            self.busy(closed=12, maxTradesPerHour=12), now_ms=self.NOW)
        assert not verdict.ok
        assert verdict.blocker == "max-trades-per-hour"

    def test_trades_outside_the_hour_do_not_count(self):
        verdict = acc.will_take_an_entry(
            self.busy(closed=12, minutes_ago=90, maxTradesPerHour=12), now_ms=self.NOW)
        assert verdict.ok, verdict.detail

    def test_the_per_minute_budget_is_named(self):
        verdict = acc.will_take_an_entry(
            self.busy(closed=4, minutes_ago=0, maxOrdersPerMinute=4,
                      maxTradesPerHour=0), now_ms=self.NOW)
        assert verdict.blocker == "max-orders-per-minute"

    def test_open_setups_at_their_limit_are_named(self):
        verdict = acc.will_take_an_entry(
            self.busy(opened=3, maxOpenSetups=3), now_ms=self.NOW)
        assert verdict.blocker == "max-open-setups"

    def test_a_limit_of_zero_is_off_rather_than_instantly_breached(self):
        verdict = acc.will_take_an_entry(
            self.busy(closed=5, maxTradesPerHour=0, maxOrdersPerMinute=0,
                      maxOpenSetups=0), now_ms=self.NOW)
        assert verdict.ok, verdict.detail

    def test_no_eligible_account_blocks_rather_than_passes(self):
        verdict = acc.will_take_an_entry(snapshot(), now_ms=self.NOW)
        assert not verdict.ok
        assert verdict.blocker


class TestNamingTheControlThatActuallyFired:
    def blocked(self, control: str | None) -> dict:
        outcome = {"reason": "risk-blocked"}
        if control is not None:
            outcome["control"] = control
        return snapshot(engine={"bound": True, "lastSeenAt": 1, "degraded": None,
                                "last": {"proposalId": PID, "outcome": outcome}})

    def answer(self):
        return acc.read_answer(422, rejected_body("risk-blocked"))

    def test_the_limit_is_named_from_the_desks_own_record(self):
        verdict = acc.judge_desk_rejection(
            self.answer(), proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=0, positions_after=0,
            snapshot=self.blocked("max-trades-per-hour"))
        assert not verdict.ok
        assert "risk-blocked (max-trades-per-hour)" in verdict.detail
        assert verdict.blocker == "risk-blocked"

    def test_without_a_snapshot_it_says_what_it_knows(self):
        verdict = acc.judge_desk_rejection(
            self.answer(), proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=0, positions_after=0)
        assert "a different control fired: risk-blocked," in verdict.detail

    def test_a_record_without_a_control_is_not_embellished(self):
        verdict = acc.judge_desk_rejection(
            self.answer(), proposal_id=PID, expected_reason="invalid-take-profit",
            positions_before=0, positions_after=0, snapshot=self.blocked(None))
        assert "a different control fired: risk-blocked," in verdict.detail


class TestAPositionClosingWhileTheEngineIsAway:
    """
    The half of G3 that Master 03.3.3 could not demonstrate.

    That phase proved a bound desk keeps *holding* its book through an outage.
    It never proved a position can still reach its close, land in history under
    the right ticket, and be journalled once -- because nothing closed inside
    the window, and the ticket matching went to production carried by unit
    tests alone. These are those tests, plus the ones for what the harness now
    asks of the deployed desk.
    """

    def book(self, open_tickets, closed=(), journal=()):
        return {
            "positions": [{"id": f"pos-{t}", "ticket": t} for t in open_tickets],
            "closedTrades": [
                {
                    "id": f"trade-{t}-fresh",
                    "ticket": t,
                    "exitPrice": 3703.9,
                    "closedAt": "2026-12-14T16:40:00.000Z",
                    "pnl": 4.2,
                    "exitReason": "take-profit",
                }
                for t in closed
            ],
            "journal": list(journal),
        }

    def closure(self, ticket, jid=None, kind="order.closed"):
        return {
            "id": jid or f"j-{ticket}",
            "type": kind,
            "message": f"Simulated position {ticket} on XAUUSD closed by take profit",
        }

    # -- did anything close at all ------------------------------------------

    def test_a_position_that_closed_during_the_window_is_recognised(self):
        before = self.book([11, 12])
        after = self.book([12], closed=[11], journal=[self.closure(11)])
        assert acc.judge_closed_through_lifecycle(before, after).ok

    def test_nothing_closing_is_a_blocker_and_not_a_failure(self):
        # The market not travelling far enough is not a defect in the desk.
        # Reporting it as one would be the harness lying in the other
        # direction from a false pass.
        before = self.book([11, 12])
        verdict = acc.judge_closed_through_lifecycle(before, self.book([11, 12]))
        assert not verdict.ok
        assert verdict.blocker == "no-close-in-window"

    def test_a_position_that_vanished_without_a_trade_is_not_a_close(self):
        # This is the shape of a genuine bug: the book lost a position and
        # history has nothing to account for it.
        before = self.book([11, 12])
        verdict = acc.judge_closed_through_lifecycle(before, self.book([12]))
        assert not verdict.ok
        assert verdict.blocker == "position-vanished"

    def test_an_empty_book_cannot_demonstrate_anything(self):
        verdict = acc.judge_closed_through_lifecycle(self.book([]), self.book([]))
        assert not verdict.ok
        assert verdict.blocker == "no-position-to-close"

    # -- history -------------------------------------------------------------

    def test_history_is_joined_to_the_book_by_ticket_not_by_id(self):
        # closedTrade() in src/lib/sim/engine.ts is handed a fresh nextId(),
        # so the closed trade's id is not the position's. The ticket is the
        # only thing that survives the close, and the only thing to match on.
        after = self.book([], closed=[11])
        assert after["closedTrades"][0]["id"] != after["closedTrades"][0]["ticket"]
        assert acc.judge_closure_history(after, [11]).ok

    def test_a_ticket_closed_twice_in_history_is_refused(self):
        after = self.book([], closed=[11])
        after["closedTrades"].append(dict(after["closedTrades"][0], id="trade-11-again"))
        verdict = acc.judge_closure_history(after, [11])
        assert not verdict.ok
        assert verdict.blocker == "duplicate-trade"

    def test_a_closed_trade_missing_its_outcome_is_refused(self):
        after = self.book([], closed=[11])
        after["closedTrades"][0]["pnl"] = None
        verdict = acc.judge_closure_history(after, [11])
        assert not verdict.ok
        assert verdict.blocker == "incomplete-trade"

    def test_a_close_with_no_history_row_is_refused(self):
        verdict = acc.judge_closure_history(self.book([]), [11])
        assert not verdict.ok
        assert verdict.blocker == "missing-trade"

    # -- the journal ---------------------------------------------------------

    def test_a_closure_is_journalled_once(self):
        after = self.book([], closed=[11], journal=[self.closure(11)])
        assert acc.judge_closure_journalled(after, [], [11]).ok

    def test_each_kind_the_desk_writes_on_a_close_is_recognised(self):
        for kind in acc.CLOSE_EVENT_TYPES:
            after = self.book([], closed=[11], journal=[self.closure(11, kind=kind)])
            assert acc.judge_closure_journalled(after, [], [11]).ok, kind

    def test_a_closure_journalled_twice_is_refused(self):
        after = self.book([], closed=[11],
                          journal=[self.closure(11, "j-a"), self.closure(11, "j-b")])
        verdict = acc.judge_closure_journalled(after, [], [11])
        assert not verdict.ok
        assert verdict.blocker == "duplicate-closure-event"

    def test_a_close_the_operator_was_never_told_about_is_refused(self):
        after = self.book([], closed=[11], journal=[])
        verdict = acc.judge_closure_journalled(after, [], [11])
        assert not verdict.ok
        assert verdict.blocker == "closure-not-journalled"

    def test_earlier_closures_in_the_journal_are_not_counted(self):
        # The defect Master 03.3.3 corrected in the absence judgement, in the
        # place it would next have appeared. A desk that has traded all day
        # carries closure entries for this very ticket from earlier episodes.
        old = self.closure(11, "j-old")
        after = self.book([], closed=[11], journal=[old, self.closure(11, "j-new")])
        assert acc.judge_closure_journalled(after, [old], [11]).ok

    def test_another_ticket_closing_does_not_stand_in_for_this_one(self):
        after = self.book([], closed=[11], journal=[self.closure(99)])
        verdict = acc.judge_closure_journalled(after, [], [11])
        assert not verdict.ok
        assert verdict.blocker == "closure-not-journalled"

    # -- duplication ---------------------------------------------------------

    def test_a_clean_outage_duplicates_nothing(self):
        before = self.book([11, 12])
        after = self.book([12], closed=[11], journal=[self.closure(11)])
        assert acc.judge_no_duplicate_book(before, after).ok

    def test_a_ticket_open_twice_is_refused(self):
        before = self.book([11])
        after = self.book([11, 11])
        verdict = acc.judge_no_duplicate_book(before, after)
        assert not verdict.ok
        assert verdict.blocker == "duplicate-position"

    def test_a_ticket_both_open_and_closed_is_refused(self):
        # A retry or a restarted Durable Object closing a position it had
        # already closed would look exactly like this.
        before = self.book([11])
        after = self.book([11], closed=[11], journal=[self.closure(11)])
        verdict = acc.judge_no_duplicate_book(before, after)
        assert not verdict.ok
        assert verdict.blocker == "open-and-closed"

    def test_a_position_opened_during_the_outage_is_refused(self):
        # The desk must reject new entries with the engine absent. A book that
        # grew during the window is that rule failing, whatever else held.
        before = self.book([11])
        after = self.book([11, 12])
        verdict = acc.judge_no_duplicate_book(before, after)
        assert not verdict.ok
        assert verdict.blocker == "position-opened"


def _quoted(bid=3659.8, ask=3660.2, *, status="live", tradeable=True, drop=()):
    quote = {"bid": bid, "ask": ask, "mid": (bid + ask) / 2,
             "spread": ask - bid, "tradeable": tradeable}
    for key in drop:
        quote.pop(key, None)
    return {"feed": {"status": status, "quotes": {"XAUUSD": quote}}}


class TestTheEntrySideTheDeskWillOpenAt:
    def test_a_long_opens_at_the_ask(self):
        assert acc.entry_side(_quoted()) == 3660.2

    def test_a_short_opens_at_the_bid(self):
        assert acc.entry_side(_quoted(), direction="short") == 3659.8

    def test_the_mid_is_not_the_entry(self):
        snap = _quoted()
        assert acc.entry_side(snap) != acc.live_mid(snap)

    def test_a_feed_that_is_not_live_has_no_entry_side(self):
        assert acc.entry_side(_quoted(status="simulated")) is None

    def test_an_untradeable_quote_has_no_entry_side(self):
        assert acc.entry_side(_quoted(tradeable=False)) is None

    def test_a_quote_without_an_ask_has_no_entry_side(self):
        assert acc.entry_side(_quoted(drop=("ask",))) is None

    def test_a_nonsense_ask_is_refused_rather_than_used(self):
        assert acc.entry_side(_quoted(ask=0)) is None

    def test_nothing_is_read_out_of_a_non_mapping(self):
        assert acc.entry_side(None) is None


class TestTheTargetSitsBeyondTheEntry:
    def test_a_long_target_is_above_the_entry(self):
        assert acc.take_profit_for(3660.2, 0.40) == pytest.approx(3660.6)

    def test_a_short_target_is_below_the_entry(self):
        assert acc.take_profit_for(3659.8, 0.40, direction="short") == pytest.approx(3659.4)


class TestAnOffsetWorthSending:
    def test_a_sane_offset_passes(self):
        assert acc.judge_entry_offset(0.40).ok

    def test_an_offset_inside_the_noise_is_refused(self):
        verdict = acc.judge_entry_offset(0.05)
        assert not verdict.ok
        assert verdict.blocker == "g-tp-below-drift-margin"

    def test_a_zero_offset_is_refused(self):
        assert acc.judge_entry_offset(0).blocker == "g-tp-not-positive"

    def test_a_negative_offset_is_refused(self):
        assert acc.judge_entry_offset(-1).blocker == "g-tp-not-positive"

    def test_something_that_is_not_a_number_is_refused(self):
        assert acc.judge_entry_offset("0.4").blocker == "g-tp-not-a-number"

    def test_a_true_is_not_a_number(self):
        assert acc.judge_entry_offset(True).blocker == "g-tp-not-a-number"

    def test_the_margin_is_the_half_spread_that_defeated_the_first_run(self):
        # ask 3696.55, mid 3696.345 -> 0.205 of any offset is spent before
        # the target clears the entry at all.
        assert acc.ENTRY_DRIFT_MARGIN > 3696.55 - 3696.345


class TestWhoseFaultTheRefusalWas:
    def test_an_invalid_take_profit_is_the_harness(self):
        assert acc.refusal_origin("invalid-take-profit") == "harness"

    def test_an_invalid_stop_is_the_harness(self):
        assert acc.refusal_origin("invalid-stop-loss") == "harness"

    def test_a_limit_halt_is_the_desk_doing_its_job(self):
        assert acc.refusal_origin("limit-halt") == "desk"

    def test_an_unknown_reason_is_attributed_to_the_desk(self):
        assert acc.refusal_origin("something-new") == "desk"

    def test_no_reason_at_all_is_attributed_to_the_desk(self):
        assert acc.refusal_origin(None) == "desk"


class TestTheArgumentContractChecksTheOffsetToo:
    def test_a_mispriced_offset_is_refused_with_the_other_arguments(self):
        verdict = acc.judge_g3_arguments(
            only="g3", bound=True, session_file="c.txt", g_tp=0.05)
        assert verdict.blocker == "g-tp-below-drift-margin"

    def test_a_sane_offset_passes_the_contract(self):
        assert acc.judge_g3_arguments(
            only="g3", bound=True, session_file="c.txt", g_tp=0.40).ok

    def test_the_offset_is_optional_so_existing_callers_are_unchanged(self):
        assert acc.judge_g3_arguments(
            only="g3", bound=True, session_file="c.txt").ok


def _iso(ms: int) -> str:
    from datetime import datetime, timezone
    return datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat().replace("+00:00", "Z")


def _book(tickets, *, closed=()):
    return {
        "selectedAccountId": "acct-1",
        "accounts": [{"id": "acct-1"}],
        "positions": [{"ticket": t, "status": "Open", "accountId": "acct-1"}
                      for t in tickets],
        "closedTrades": [dict(accountId="acct-1", pnl=1.0, **row) for row in closed],
    }


class TestAClosureDuringAnActualOutage:
    """Master 03.4.4. G3a used to pass on a close 2.5s after the last poll."""

    BEGAN = 1_700_000_000_000
    LATE = BEGAN + 300_000   # past the 240s absence threshold
    EARLY = BEGAN + 2_500    # the deployed run that prompted this

    def _after(self, when):
        return _book([], closed=[{"ticket": "T-1", "closedAt": _iso(when)}])

    def test_a_close_after_the_absence_threshold_passes(self):
        verdict = acc.judge_closed_while_absent(
            _book(["T-1"]), self._after(self.LATE), outage_began_ms=self.BEGAN)
        assert verdict.ok

    def test_a_close_moments_after_the_last_heartbeat_is_not_run(self):
        verdict = acc.judge_closed_while_absent(
            _book(["T-1"]), self._after(self.EARLY), outage_began_ms=self.BEGAN)
        assert not verdict.ok
        assert verdict.blocker == "closed-before-absence"

    def test_the_old_judgement_would_have_passed_that_same_close(self):
        # The exact regression: this is why the run was reported as a pass.
        assert acc.judge_closed_through_lifecycle(
            _book(["T-1"]), self._after(self.EARLY)).ok

    def test_a_close_exactly_on_the_threshold_counts(self):
        exactly = acc.absent_from_ms(self.BEGAN)
        assert acc.judge_closed_while_absent(
            _book(["T-1"]), self._after(exactly), outage_began_ms=self.BEGAN).ok

    def test_one_late_close_is_enough_even_if_another_was_early(self):
        after = _book([], closed=[{"ticket": "T-1", "closedAt": _iso(self.EARLY)},
                                  {"ticket": "T-2", "closedAt": _iso(self.LATE)}])
        verdict = acc.judge_closed_while_absent(
            _book(["T-1", "T-2"]), after, outage_began_ms=self.BEGAN)
        assert verdict.ok
        assert "T-2" in verdict.detail and "T-1" not in verdict.detail

    def test_a_closure_with_no_timestamp_cannot_be_placed(self):
        after = _book([], closed=[{"ticket": "T-1", "closedAt": None}])
        verdict = acc.judge_closed_while_absent(
            _book(["T-1"]), after, outage_began_ms=self.BEGAN)
        assert verdict.blocker == "closure-not-timestamped"

    def test_nothing_held_is_still_reported_as_nothing_held(self):
        assert acc.judge_closed_while_absent(
            _book([]), _book([]), outage_began_ms=self.BEGAN
        ).blocker == "no-position-to-close"

    def test_a_position_still_open_is_still_no_close_in_window(self):
        assert acc.judge_closed_while_absent(
            _book(["T-1"]), _book(["T-1"]), outage_began_ms=self.BEGAN
        ).blocker == "no-close-in-window"

    def test_a_vanished_position_is_still_reported_as_vanished(self):
        assert acc.judge_closed_while_absent(
            _book(["T-1"]), _book([]), outage_began_ms=self.BEGAN
        ).blocker == "position-vanished"

    def test_the_threshold_is_twice_the_stale_window(self):
        assert acc.absent_from_ms(0) == acc.ENGINE_STALE_SECONDS * 2 * 1000

    def test_the_threshold_follows_the_desks_own_constant(self):
        assert acc.absent_from_ms(0, stale_seconds=10) == 20_000

