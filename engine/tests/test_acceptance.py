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
