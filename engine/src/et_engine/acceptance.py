"""The judgements the deployed acceptance harness makes.

Separated from the script that performs the requests, for one reason: a
judgement that cannot be tested is a judgement nobody should trust, and this
module exists because one of them was not.

`verify_deployed.py` previously asserted a retry this way:

    body.get("status") == (accept and (body.get("status")))

`accept` is the proposal dict, which is always truthy, so the right-hand side
collapses to `body.get("status")` and the test compared the response with
itself. It could not fail. It passed against a desk that had answered anything
at all, including a second acceptance that had opened a second position --
precisely the defect Test A2 exists to catch.

Everything here is pure: dictionaries in, verdicts out. No network, no clock,
no file system. The tests in `tests/test_acceptance.py` drive these exact
functions, so a corrected assertion is corrected in the thing production runs
rather than in a copy of it.

Nothing here decides anything about a trade. It reads answers the deployed
desk has already given and says whether they are the answers the brief asks
for. It opens nothing, and it cannot: it performs no I/O.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Iterable, Mapping, Sequence

# Mirrors ENGINE_STALE_SECONDS in src/lib/engine/types.ts. Beyond it a poll is
# stale; beyond twice it the engine is absent.
ENGINE_STALE_SECONDS = 120

ENTRY_SOURCES = frozenset({"proposal", "quote-ask", "quote-bid", "sim-mid"})

#: Desk rejections that mean the proposal was turned away *before* it reached
#: whatever control a test was aiming at. Getting one of these is not a pass
#: and not a failure of the system: it is a blocker, and the harness says so
#: rather than quietly counting an unrelated refusal as the expected one.
UNRELATED_REJECTIONS = frozenset(
    {
        "desk-not-bound",
        "wrong-desk",
        "duplicate",
        "idempotency-conflict",
        "expired",
        "bot-not-running",
        "no-strategy",
        # Master 05.1. The account's strategy type may not open positions.
        "strategy-retired",
        "strategy-not-approved",
        "symbol-not-in-strategy",
        "no-eligible-account",
        "account-not-connected",
        # Master 04G. The account's direction, hours or news blackout.
        "strategy-config-blocked",
        "no-quote",
        "stale-quote",
        "untradeable-quote",
        # Master 04H. A limit or stop the market was not at.
        "price-not-reached",
        # Master 03.3. A control of its own, and unrelated to every other
        # test: a risk test that passed on this would be proving that the
        # engine was away, not that a limit bound.
        "engine-not-connected",
    }
)

#: What the desk calls each connectivity state. Mirrors `connectivity()` in
#: src/lib/desk/engine.ts, and the harness asserts the thresholds against it.
CONNECTIVITY_STATES = frozenset({"never-seen", "connected", "stale", "absent"})

#: Rejections decided by the desk's own trade controls, after binding, the
#: account gate and price resolution. These are what Test D is aiming at.
#:
#: A caution about `risk-blocked`: the desk returns it both for an exposure cap
#: and for a spread wider than the strategy allows, and from outside they are
#: indistinguishable. A test expecting `risk-blocked` therefore cannot prove
#: *which* limit fired, which is why the harness prefers `invalid-take-profit`
#: as its primary D: that one has exactly one cause.
DESK_CONTROL_REJECTIONS = frozenset(
    {
        "stop-on-wrong-side",
        "invalid-take-profit",
        "risk-blocked",
        "limit-halt",
    }
)


@dataclass(frozen=True)
class Verdict:
    """The outcome of one judgement.

    `blocker` is set when the check could not be carried out as intended --
    the proposal never reached the control, the market refused it first, a
    precondition was missing. A blocker is reported as a failure, never as a
    pass, and it names what stopped the test rather than what the test wanted.
    """

    ok: bool
    detail: str
    blocker: str | None = None

    def __bool__(self) -> bool:  # pragma: no cover - convenience only
        return self.ok


def _ok(detail: str) -> Verdict:
    return Verdict(True, detail)


def _no(detail: str, blocker: str | None = None) -> Verdict:
    return Verdict(False, detail, blocker)


@dataclass(frozen=True)
class DeskAnswer:
    """One response from `/api/engine/proposal`, read into named parts.

    `kind` is the first thing every judgement looks at:

      accepted / duplicate / rejected -- the desk decided, and said so
      edge-error                      -- refused before the desk saw it
      malformed                       -- not a shape this protocol defines
    """

    http: int
    kind: str
    proposal_id: str | None = None
    reason: str | None = None
    positions: int | None = None
    entry_price: float | None = None
    entry_source: str | None = None
    detail: str = ""

    @property
    def decided(self) -> bool:
        return self.kind in ("accepted", "duplicate", "rejected")


def read_answer(http: int, body: Any) -> DeskAnswer:
    """Parse a proposal response, refusing to guess at anything missing.

    A malformed answer is a failure of the test, not a detail to be worked
    around: an acceptance harness that tolerates a response it cannot read is
    an acceptance harness that will tolerate the day the route starts
    returning something else.
    """
    if not isinstance(body, Mapping):
        return DeskAnswer(http, "malformed", detail="the body is not a JSON object")

    status = body.get("status")
    if status in ("accepted", "duplicate", "rejected"):
        pid = body.get("proposalId")
        if not isinstance(pid, str) or not pid:
            return DeskAnswer(http, "malformed", detail="no proposalId on a decided answer")

        if status == "accepted":
            count = body.get("positions")
            price = body.get("entryPrice")
            source = body.get("entrySource")
            if not isinstance(count, int) or isinstance(count, bool) or count < 0:
                return DeskAnswer(http, "malformed", proposal_id=pid,
                                  detail="accepted without a usable position count")
            if not isinstance(price, (int, float)) or isinstance(price, bool) or price <= 0:
                return DeskAnswer(http, "malformed", proposal_id=pid,
                                  detail="accepted without a usable entry price")
            if source not in ENTRY_SOURCES:
                return DeskAnswer(http, "malformed", proposal_id=pid,
                                  detail=f"unknown entrySource {source!r}")
            return DeskAnswer(http, "accepted", proposal_id=pid, positions=count,
                              entry_price=float(price), entry_source=source)

        reason = body.get("reason")
        if not isinstance(reason, str) or not reason:
            return DeskAnswer(http, "malformed", proposal_id=pid,
                              detail=f"{status} without a reason")
        return DeskAnswer(http, status, proposal_id=pid, reason=reason,
                          detail=str(body.get("detail", "")))

    if isinstance(body.get("error"), str):
        return DeskAnswer(http, "edge-error", reason=body["error"],
                          detail=str(body.get("detail", "")))

    return DeskAnswer(http, "malformed", detail="neither a decision nor an error")


# ------------------------------------------------------------------ Test A


def judge_acceptance(
    answer: DeskAnswer,
    *,
    proposal_id: str,
    positions_before: int,
    positions_after: int,
) -> Verdict:
    """Test A: a valid proposal was accepted, and opened what it claims.

    The response's own `positions` count is cross-checked against the desk
    snapshot read before and after. That is the part that makes this an
    acceptance test rather than a transcript: the route could report anything,
    and only the desk's own position list says what actually happened.
    """
    if answer.kind == "malformed":
        return _no(f"the answer could not be read: {answer.detail}")
    if answer.kind == "edge-error":
        return _no(
            f"refused at the edge as {answer.reason}; the desk never saw it",
            blocker=f"edge-{answer.reason}",
        )
    if answer.kind == "rejected":
        return _no(f"the desk refused it: {answer.reason}", blocker=answer.reason)
    if answer.kind == "duplicate":
        return _no(
            "this proposal id had already been decided, so nothing new was judged",
            blocker="duplicate",
        )
    if answer.http != 201:
        return _no(f"accepted but answered HTTP {answer.http}, not 201")
    if answer.proposal_id != proposal_id:
        return _no(f"answered for {answer.proposal_id!r}, not the id sent")

    opened = positions_after - positions_before
    if opened < 1:
        return _no(
            f"accepted, but the desk holds {opened} more positions than before",
            blocker="accepted-nothing-opened",
        )
    if answer.positions != opened:
        return _no(
            f"claimed {answer.positions} position(s), the desk gained {opened}"
        )

    return _ok(
        f"accepted, {opened} position(s) opened at {answer.entry_price} "
        f"({answer.entry_source})"
    )


# ----------------------------------------------------------------- Test A2


def judge_retry(
    first: DeskAnswer,
    retry: DeskAnswer,
    *,
    proposal_id: str,
    positions_before: int,
    positions_after: int,
) -> Verdict:
    """Test A2: the identical retry replays the first decision and opens nothing.

    Every comparison here is against `first`, captured before the retry was
    sent. Nothing is compared with itself.
    """
    if not first.decided:
        return _no(
            "there is no first decision to replay",
            blocker="no-accepted-original",
        )
    if first.kind != "accepted":
        return _no(
            f"the original was {first.kind} ({first.reason}), so this is not an "
            "accepted-retry test",
            blocker="original-not-accepted",
        )
    if retry.kind == "malformed":
        return _no(f"the retry could not be read: {retry.detail}")
    if retry.kind == "edge-error":
        return _no(f"the retry was refused at the edge as {retry.reason}")

    if retry.proposal_id != proposal_id or first.proposal_id != proposal_id:
        return _no(
            f"the retry must reuse the original id: sent {proposal_id!r}, "
            f"first answered {first.proposal_id!r}, retry answered {retry.proposal_id!r}"
        )
    if retry.kind != first.kind:
        return _no(f"the retry answered {retry.kind}, the original {first.kind}")
    if retry.http != first.http:
        return _no(f"the retry answered HTTP {retry.http}, the original {first.http}")
    if retry.reason is not None:
        return _no(f"the retry carries a reason the original did not: {retry.reason}")
    if retry.positions != first.positions:
        return _no(
            f"the retry reports {retry.positions} position(s), the original "
            f"{first.positions}"
        )
    if retry.entry_price != first.entry_price or retry.entry_source != first.entry_source:
        return _no(
            f"the retry priced it at {retry.entry_price} ({retry.entry_source}), "
            f"the original {first.entry_price} ({first.entry_source})"
        )

    opened = positions_after - positions_before
    if opened != 0:
        return _no(f"the retry changed the desk's position count by {opened}")

    return _ok(
        f"replayed the original acceptance for {proposal_id}; the desk's position "
        "count is unchanged"
    )


# ------------------------------------------------------------------ Test D


def judge_desk_rejection(
    answer: DeskAnswer,
    *,
    proposal_id: str,
    expected_reason: str,
    positions_before: int,
    positions_after: int,
    snapshot: Any = None,
) -> Verdict:
    """Test D: the desk's own control refused it, for exactly the reason expected.

    An unrelated 400 or 422 is not a pass here. The point of the test is that
    the proposal travelled the whole way to the control under examination, and
    a refusal collected on the way there proves nothing about it.

    `snapshot` is the desk read back afterwards, and it is how an unrelated
    `risk-blocked` gets a name. The route answers the engine with a reason
    and nothing more -- deliberately: `control` is operator-facing wording
    and the engine is a research service, not an operator. So the limit that
    actually fired is read from the desk's own record instead, which turns
    "a different control fired: risk-blocked" into a sentence somebody can
    act on.
    """
    if answer.kind == "malformed":
        return _no(f"the answer could not be read: {answer.detail}")

    if answer.kind == "edge-error":
        return _no(
            f"refused at the edge as {answer.reason} (HTTP {answer.http}); the "
            f"desk never applied {expected_reason}",
            blocker=f"edge-{answer.reason}",
        )
    if answer.kind == "accepted":
        return _no(
            f"the desk ACCEPTED a proposal that {expected_reason} should have refused"
        )
    if answer.kind == "duplicate":
        return _no(
            "this proposal id had already been decided, so no control was applied",
            blocker="duplicate",
        )

    if answer.reason != expected_reason:
        if answer.reason in UNRELATED_REJECTIONS:
            return _no(
                f"refused as {answer.reason}, so it never reached {expected_reason}",
                blocker=answer.reason,
            )
        record = last_record(snapshot) if snapshot is not None else None
        outcome = record.get("outcome") if isinstance(record, Mapping) else None
        control = outcome.get("control") if isinstance(outcome, Mapping) else None
        named = f"{answer.reason} ({control})" if isinstance(control, str) else answer.reason
        return _no(
            f"a different control fired: {named}, not {expected_reason}",
            blocker=answer.reason,
        )
    if answer.http != 422:
        return _no(f"refused as {expected_reason} but answered HTTP {answer.http}, not 422")
    if answer.proposal_id != proposal_id:
        return _no(f"answered for {answer.proposal_id!r}, not the id sent")

    opened = positions_after - positions_before
    if opened != 0:
        return _no(f"refused as {expected_reason}, yet the desk gained {opened} position(s)")

    return _ok(f"refused as {expected_reason}; no position opened")


# ------------------------------------------- Master 03.3: connectivity gate


def judge_connectivity_rejection(
    answer: DeskAnswer,
    *,
    proposal_id: str,
    positions_before: int,
    positions_after: int,
) -> Verdict:
    """The desk refused a proposal because its engine is not checking in.

    A thin wrapper over `judge_desk_rejection`, and it exists to keep the
    three refusals the brief insists on separating from collapsing back into
    one: a schema refusal, a connectivity refusal and a risk-limit refusal are
    three different claims about the system, and one generic "D passed" hides
    which of them was actually demonstrated.
    """
    return judge_desk_rejection(
        answer,
        proposal_id=proposal_id,
        expected_reason="engine-not-connected",
        positions_before=positions_before,
        positions_after=positions_after,
    )


def judge_risk_control_rejection(
    answer: DeskAnswer,
    snapshot: Any,
    *,
    proposal_id: str,
    expected_control: str,
    positions_before: int,
    positions_after: int,
) -> Verdict:
    """A named risk limit refused it -- and the desk's record says which one.

    `risk-blocked` on the wire is a family, not a limit: the desk answers it
    for an exposure cap, a position ceiling, a spread cap and more. Passing
    this on the wire reason alone would let a wide weekend spread stand in for
    a risk control that was never exercised. So the stored record is read back
    and its `control` has to name the limit the test aimed at.
    """
    wire = judge_desk_rejection(
        answer,
        proposal_id=proposal_id,
        expected_reason="risk-blocked",
        positions_before=positions_before,
        positions_after=positions_after,
    )
    if not wire.ok:
        return wire

    record = last_record(snapshot)
    if record is None:
        return _no("the desk kept no record of the refusal", blocker="no-record")
    if record.get("proposalId") != proposal_id:
        return _no(
            f"the desk's last decision is for {record.get('proposalId')!r}",
            blocker="record-is-for-another-proposal",
        )
    outcome = record.get("outcome")
    control = outcome.get("control") if isinstance(outcome, Mapping) else None
    if control != expected_control:
        return _no(
            f"the limit that fired was {control!r}, not {expected_control!r}",
            blocker=f"control-{control}",
        )
    return _ok(f"refused by {expected_control}; no position opened")


def effective_rules(
    snapshot: Any, *, account_id: str | None, strategy_id: str | None
) -> Mapping[str, Any] | None:
    """The rules that actually apply, resolved the way production resolves them.

    Mirrors `resolveRules` in src/lib/risk/resolve.ts for the context the
    account gate uses: no symbol is known yet at that point, so the chain is
    strategy, then account, then global, then the shipped defaults. Reading
    `defaults` alone -- which this harness used to do -- is right only for a
    desk that has never overridden anything, and an acceptance test that is
    right by luck is not a test.
    """
    if not isinstance(snapshot, Mapping):
        return None
    defaults = snapshot.get("defaults")
    if not isinstance(defaults, Mapping):
        return None
    overrides = snapshot.get("overrides")
    overrides = overrides if isinstance(overrides, Mapping) else {}

    chain = []
    if strategy_id:
        chain.append(f"strategy:{strategy_id}")
    if account_id:
        chain.append(f"account:{account_id}")
    chain.append("global")

    rules = dict(defaults)
    for field in defaults:
        for key in chain:
            patch = overrides.get(key)
            if isinstance(patch, Mapping) and patch.get(field) is not None:
                rules[field] = patch[field]
                break
    return rules


def gate_account(snapshot: Any) -> tuple[Mapping[str, Any] | None, str | None]:
    """The account `accountGate` would choose, or why it would refuse first.

    The proposal path passes `allowAnyEligibleAccount: false`, so this is the
    selected account or nothing: an engine proposal must land on the account
    the operator is looking at or on none at all.
    """
    if not isinstance(snapshot, Mapping):
        return None, "no-snapshot"

    strategies = snapshot.get("strategies")
    accounts = snapshot.get("accounts")
    if not isinstance(strategies, Sequence) or not isinstance(accounts, Sequence):
        return None, "no-accounts"

    strategy = next(
        (
            s
            for s in strategies
            if isinstance(s, Mapping) and s.get("id") == snapshot.get("activeStrategyId")
        ),
        None,
    )
    if strategy is None:
        return None, "no-strategy"

    allowed = strategy.get("accountIds")
    allowed = allowed if isinstance(allowed, Sequence) else []

    account = next(
        (
            a
            for a in accounts
            if isinstance(a, Mapping) and a.get("id") == snapshot.get("selectedAccountId")
        ),
        None,
    )
    if account is None:
        return None, "no-eligible-account"
    if (
        account.get("id") not in allowed
        or not account.get("enabled")
        or not account.get("automationEnabled")
    ):
        return None, "no-eligible-account"
    if account.get("status") != "Connected":
        return None, "account-not-connected"
    return account, None


def position_ceiling(snapshot: Any) -> tuple[int, int, int] | None:
    """(positions on the gating account, positionsPerSetup, maxOpenPositions).

    Account-scoped and Pending-excluded, exactly as `accountGate` counts them,
    with the ceiling resolved through any overrides that apply. None when any
    part of that cannot be read.

    Read so the harness can check the precondition for the risk-control test
    instead of creating it. The harness never edits the desk's limits: making
    a limit bind by moving it would test the edit, and an acceptance test that
    arranges its own result is not evidence of anything.
    """
    account, _ = gate_account(snapshot)
    if account is None or not isinstance(snapshot, Mapping):
        return None

    positions = snapshot.get("positions")
    if not isinstance(positions, Sequence) or isinstance(positions, (str, bytes)):
        return None
    held = sum(
        1
        for p in positions
        if isinstance(p, Mapping)
        and p.get("accountId") == account.get("id")
        and p.get("status") != "Pending"
    )

    rules = effective_rules(
        snapshot,
        account_id=account.get("id"),
        strategy_id=snapshot.get("activeStrategyId"),
    )
    if rules is None:
        return None
    ceiling = rules.get("maxOpenPositions")
    per_setup = rules.get("positionsPerSetup")
    if not isinstance(ceiling, int) or isinstance(ceiling, bool):
        return None
    if not isinstance(per_setup, int) or isinstance(per_setup, bool):
        return None
    return held, per_setup, ceiling


def at_position_ceiling(snapshot: Any) -> Verdict:
    """Whether another entry would be refused by the position ceiling.

    The production test, not an approximation of it:

        openCount + positionsPerSetup > maxOpenPositions

    Three limits are checked ahead of this one -- the daily loss, drawdown and
    consecutive-loss halts -- and any of them firing would answer `limit-halt`
    instead. The harness cannot compute those from a snapshot, so it does not
    pretend to: if one of them fires, the test reports the reason the desk
    actually gave as its blocker rather than claiming the ceiling was tested.
    """
    account, refusal = gate_account(snapshot)
    if account is None:
        return _no(
            f"no account would reach the position ceiling: {refusal}",
            blocker=refusal or "no-account",
        )

    read = position_ceiling(snapshot)
    if read is None:
        return _no(
            "the desk's effective position ceiling could not be read",
            blocker="no-position-ceiling",
        )
    held, per_setup, ceiling = read
    if ceiling <= 0:
        return _no(
            "the desk has no position ceiling configured",
            blocker="no-position-ceiling-set",
        )
    if held + per_setup <= ceiling:
        return _no(
            f"{account.get('label', account.get('id'))} holds {held} of {ceiling} "
            f"positions and opens {per_setup} per setup, so the ceiling would "
            "not bind",
            blocker="ceiling-not-reached",
        )
    return _ok(
        f"{held} held + {per_setup} per setup exceeds the ceiling of {ceiling}: "
        "the next entry is refused by max-open-positions"
    )


def judge_positions_managed(before: Any, after: Any) -> Verdict:
    """The open book kept moving while the engine was away.

    Stronger than `judge_still_managed`, which only asks whether the Durable
    Object is ticking. This asks what the tick did to the positions that were
    already there: every one of them is still present or has legitimately
    closed, none is stranded, and nothing new appeared.
    """
    if not isinstance(before, Mapping) or not isinstance(after, Mapping):
        return _no("a desk snapshot could not be read", blocker="no-snapshot")

    ticking = judge_still_managed(before, after)
    if not ticking.ok:
        return ticking

    def keys(snap: Mapping[str, Any], key: str, field: str) -> set:
        rows = snap.get(key)
        if not isinstance(rows, Sequence) or isinstance(rows, (str, bytes)):
            return set()
        return {r.get(field) for r in rows if isinstance(r, Mapping)}

    # Matched on `ticket`, not `id`. A closed trade is a NEW record: see
    # `closedTrade(...)` in src/lib/sim/engine.ts, which is handed a fresh
    # `nextId()` and carries the position's `ticket` across. Matching on id
    # therefore never matched anything, and every position that closed during
    # the absence window read as stranded -- a harness that could only pass
    # while nothing happened, which is the opposite of what G is for.
    was_open = keys(before, "positions", "ticket")
    now_open = keys(after, "positions", "ticket")
    now_closed = keys(after, "closedTrades", "ticket")

    appeared = now_open - was_open
    if appeared:
        return _no(f"{len(appeared)} position(s) opened while the engine was away")

    stranded = was_open - now_open - now_closed
    if stranded:
        return _no(
            f"{len(stranded)} position(s) vanished without being closed",
            blocker="positions-stranded",
        )

    kept = len(was_open & now_open)
    closed = len(was_open & now_closed)
    return _ok(
        f"{kept} position(s) still managed, {closed} closed normally, none opened"
    )


def journal_ids(journal: Any) -> frozenset[str]:
    """The ids of the journal entries a snapshot carries."""
    if not isinstance(journal, Sequence) or isinstance(journal, (str, bytes)):
        return frozenset()
    return frozenset(
        e["id"] for e in journal
        if isinstance(e, Mapping) and isinstance(e.get("id"), str)
    )


# ------------------------------------------- the desk's own record of it all


def count_positions(snapshot: Any) -> int | None:
    """How many simulated positions the desk holds, or None if unreadable."""
    if not isinstance(snapshot, Mapping):
        return None
    positions = snapshot.get("positions")
    if not isinstance(positions, Sequence) or isinstance(positions, (str, bytes)):
        return None
    return len(positions)


def last_record(snapshot: Any) -> Mapping[str, Any] | None:
    """The last proposal the desk decided, as the desk itself stored it."""
    if not isinstance(snapshot, Mapping):
        return None
    engine = snapshot.get("engine")
    if not isinstance(engine, Mapping):
        return None
    record = engine.get("last")
    return record if isinstance(record, Mapping) else None


def judge_record(
    snapshot: Any,
    *,
    proposal_id: str,
    expected_kind: str,
    expected_reason: str | None = None,
    expected_control: str | None = None,
) -> Verdict:
    """The desk's persisted decision agrees with what the route reported.

    This is the journal-side half of A and D. The route's answer is a claim
    about what happened; this is the desk's own record of it, read back
    through the operator's authenticated view.
    """
    record = last_record(snapshot)
    if record is None:
        return _no("the desk snapshot carries no engine record", blocker="no-record")
    if record.get("proposalId") != proposal_id:
        return _no(
            f"the desk's last decision is for {record.get('proposalId')!r}, "
            f"not {proposal_id!r}",
            blocker="record-is-for-another-proposal",
        )
    outcome = record.get("outcome")
    if not isinstance(outcome, Mapping):
        return _no("the stored record has no outcome")
    if outcome.get("kind") != expected_kind:
        return _no(
            f"the desk recorded {outcome.get('kind')!r}, expected {expected_kind!r}"
        )
    if expected_kind == "rejected":
        if outcome.get("reason") != expected_reason:
            return _no(
                f"the desk recorded reason {outcome.get('reason')!r}, "
                f"expected {expected_reason!r}"
            )
    if expected_control is not None and outcome.get("control") != expected_control:
        return _no(
            f"the desk recorded control {outcome.get('control')!r}, "
            f"expected {expected_control!r}"
        )
    if expected_kind == "accepted":
        ids = outcome.get("positionIds")
        if not isinstance(ids, Sequence) or isinstance(ids, (str, bytes)) or not ids:
            return _no("the desk recorded an acceptance with no position ids")
    return _ok(f"the desk's own record agrees: {expected_kind}"
               + (f" / {expected_reason}" if expected_reason else ""))


# ------------------------------------------------------------------ Test G


def connectivity(last_seen_at: int | None, now_ms: int) -> str:
    """The desk's own rule for how it sees its agent. Mirrors engine.ts."""
    if last_seen_at is None:
        return "never-seen"
    seconds = (now_ms - last_seen_at) / 1000
    if seconds <= ENGINE_STALE_SECONDS:
        return "connected"
    if seconds <= ENGINE_STALE_SECONDS * 2:
        return "stale"
    return "absent"


def engine_last_seen(snapshot: Any) -> int | None:
    if not isinstance(snapshot, Mapping):
        return None
    engine = snapshot.get("engine")
    if not isinstance(engine, Mapping):
        return None
    seen = engine.get("lastSeenAt")
    return seen if isinstance(seen, int) else None


def judge_connectivity(snapshot: Any, *, now_ms: int, expected: str) -> Verdict:
    if not isinstance(snapshot, Mapping) or not isinstance(snapshot.get("engine"), Mapping):
        return _no("the desk snapshot carries no engine state", blocker="no-engine-state")
    engine = snapshot["engine"]
    if engine.get("bound") is not True:
        return _no("the desk is not bound to an engine", blocker="desk-not-bound")
    seen = engine_last_seen(snapshot)
    actual = connectivity(seen, now_ms)
    if actual != expected:
        return _no(f"the desk sees its engine as {actual}, expected {expected}",
                   blocker=f"connectivity-{actual}")
    return _ok(f"the desk sees its engine as {actual}")


def degraded_events(journal: Any, reason: str) -> list[Mapping[str, Any]]:
    """Every `engine.degraded` entry naming this reason, oldest first."""
    if not isinstance(journal, Sequence) or isinstance(journal, (str, bytes)):
        return []
    found = []
    for event in journal:
        if not isinstance(event, Mapping):
            continue
        if event.get("type") != "engine.degraded":
            continue
        details = event.get("details")
        if isinstance(details, Mapping) and details.get("reason") == reason:
            found.append(event)
    return found


def judge_absence(
    snapshot: Any,
    *,
    now_ms: int,
    positions_before: int,
    expected_reason: str = "engine-absent",
    journal_before: Any = None,
) -> Verdict:
    """Test G, the absence half.

    Three things at once, because they are only meaningful together: the desk
    knows the engine is gone, it opened nothing while it was, and it said so
    once rather than once per tick.

    `journal_before` is the journal as it stood when the episode began, and
    without it the "once" is counted across the desk's whole history. A test
    desk that has been through four outages today has four entries, each one
    correct, and the count read as a desk logging one episode four times. The
    entries present before the episode are excluded by id.
    """
    state = judge_connectivity(snapshot, now_ms=now_ms, expected="absent")
    if not state.ok:
        return state

    now_holding = count_positions(snapshot)
    if now_holding is None:
        return _no("the desk snapshot carries no position list", blocker="no-positions")
    if now_holding > positions_before:
        return _no(
            f"the desk opened {now_holding - positions_before} position(s) while "
            "its engine was absent"
        )

    events = degraded_events(snapshot.get("journal"), expected_reason)
    if journal_before is not None:
        already = journal_ids(journal_before)
        events = [e for e in events if e.get("id") not in already]
    if not events:
        return _no(
            f"the desk never journalled {expected_reason}",
            blocker="no-degraded-entry",
        )
    if len(events) > 1:
        return _no(
            f"the desk journalled {expected_reason} {len(events)} times; one "
            "episode must be logged once"
        )

    return _ok(
        f"engine absent, {now_holding} position(s) held and none opened, "
        f"{expected_reason} journalled exactly once"
    )


def judge_still_managed(
    before: Any,
    after: Any,
) -> Verdict:
    """Test G: the desk kept running its own loop while the engine was away.

    Evidence that the Durable Object is still ticking: its heartbeat moved.
    Positions are *managed* by that tick -- marked, trailed, closed on a
    target -- so a heartbeat that has not moved means nothing is managing
    anything, whatever the position list says.
    """
    if not isinstance(before, Mapping) or not isinstance(after, Mapping):
        return _no("a desk snapshot could not be read", blocker="no-snapshot")
    first = before.get("lastHeartbeat")
    second = after.get("lastHeartbeat")
    if not isinstance(first, int) or not isinstance(second, int):
        return _no("the desk reports no heartbeat", blocker="no-heartbeat")
    if second <= first:
        return _no(
            f"the desk's heartbeat has not advanced ({first} -> {second}): "
            "nothing is managing the open positions"
        )
    held = count_positions(after)
    return _ok(
        f"the desk is still ticking (heartbeat +{second - first} ms) with "
        f"{held} position(s) open"
    )


def judge_recovery(
    snapshot: Any,
    *,
    now_ms: int,
    accepted: DeskAnswer | None = None,
    proposal_id: str | None = None,
    positions_before: int | None = None,
    positions_after: int | None = None,
) -> Verdict:
    """Test G: the agent came back and the desk is taking proposals again.

    A reconnection that is not followed by an accepted proposal proves only
    that polling resumed, so the proposal half is checked too when one was
    sent.
    """
    state = judge_connectivity(snapshot, now_ms=now_ms, expected="connected")
    if not state.ok:
        return state
    if accepted is None:
        return _ok("the engine is connected again")
    if proposal_id is None or positions_before is None or positions_after is None:
        return _no("a recovery proposal was judged without its position counts")
    return judge_acceptance(
        accepted,
        proposal_id=proposal_id,
        positions_before=positions_before,
        positions_after=positions_after,
    )


# --------------------------------- Master 03.3.1: the operator's own journal


#: The journal line a refused engine proposal writes.
REJECTION_EVENT = "engine.proposal-rejected"


def journal_events(snapshot: Any, *, proposal_id: str, event_type: str | None = None) -> list:
    """Journal entries about one proposal, newest first.

    Read from the operator-authenticated desk snapshot, which is where the
    journal lives -- it is D1 beside the Durable Object rather than inside it,
    and nothing about it is exposed to the engine or to the proposal response.
    """
    if not isinstance(snapshot, Mapping):
        return []
    rows = snapshot.get("journal")
    if not isinstance(rows, Sequence) or isinstance(rows, (str, bytes)):
        return []

    found = []
    for row in rows:
        if not isinstance(row, Mapping):
            continue
        if event_type is not None and row.get("type") != event_type:
            continue
        details = row.get("details")
        if not isinstance(details, Mapping):
            continue
        if details.get("proposalId") == proposal_id:
            found.append(row)
    return found


def judge_journalled_rejection(
    snapshot: Any,
    *,
    proposal_id: str,
    expected_reason: str,
    expected_control: str | None = None,
) -> Verdict:
    """The refusal is in the operator's journal, once, and says what it was.

    `engine.last` is not evidence of this. It holds exactly one decision, it
    is overwritten by the next proposal, and it lives in the Durable Object's
    own state; the journal is a separate store with a separate write, which is
    precisely why it is worth asserting separately. An unrelated event that
    happens to be nearby is not accepted either: the entry has to name this
    proposal.
    """
    if not isinstance(snapshot, Mapping):
        return _no("the desk snapshot could not be read", blocker="no-snapshot")
    if "journal" not in snapshot:
        return _no(
            "this desk view carries no journal to check",
            blocker="no-journal-in-snapshot",
        )

    about = journal_events(snapshot, proposal_id=proposal_id)
    if not about:
        return _no(
            f"nothing in the journal mentions {proposal_id}",
            blocker="not-journalled",
        )

    rejections = [row for row in about if row.get("type") == REJECTION_EVENT]
    if not rejections:
        kinds = sorted({str(row.get("type")) for row in about})
        return _no(
            f"the journal has {kinds} for this proposal, not a refusal",
            blocker="wrong-event-type",
        )
    if len(rejections) != 1:
        return _no(
            f"{len(rejections)} refusal entries for one proposal",
            blocker="duplicate-journal-entry",
        )

    entry = rejections[0]
    if entry.get("severity") != "warning":
        return _no(
            f"the refusal was journalled at severity {entry.get('severity')!r}",
            blocker="wrong-severity",
        )

    details = entry.get("details")
    details = details if isinstance(details, Mapping) else {}
    if details.get("reason") != expected_reason:
        return _no(
            f"the journal says {details.get('reason')!r}, not {expected_reason!r}",
            blocker=f"journal-reason-{details.get('reason')}",
        )
    if expected_control is not None and details.get("control") != expected_control:
        return _no(
            f"the journal names {details.get('control')!r} as the limit, "
            f"not {expected_control!r}",
            blocker=f"journal-control-{details.get('control')}",
        )

    named = f" ({expected_control})" if expected_control else ""
    return _ok(f"journalled once as {expected_reason}{named}")


def judge_journal_unchanged_by_retry(
    before: Any,
    after: Any,
    *,
    proposal_id: str,
) -> Verdict:
    """A retry replayed the first decision and wrote nothing new.

    The duplicate is answered from the ledger claim without the desk deciding
    again, so a second journal entry would mean the claim had been missed --
    the same failure that, on an acceptance, would be a second position.
    """
    first = journal_events(before, proposal_id=proposal_id)
    second = journal_events(after, proposal_id=proposal_id)
    if not first:
        return _no(
            f"nothing was journalled for {proposal_id} to begin with",
            blocker="not-journalled",
        )
    if len(second) != len(first):
        return _no(
            f"the retry took the journal from {len(first)} to {len(second)} "
            "entries for one proposal",
            blocker="journal-grew-on-retry",
        )

    ids_before = [row.get("id") for row in first]
    ids_after = [row.get("id") for row in second]
    if ids_before != ids_after:
        return _no("the journal entries changed identity on retry",
                   blocker="journal-rewritten")
    return _ok(f"{len(first)} journal entry unchanged by the retry")


def judge_rejection_retry(
    first: DeskAnswer,
    retry: DeskAnswer,
    *,
    proposal_id: str,
    positions_before: int,
    positions_after: int,
) -> Verdict:
    """A refused proposal, sent again, gets the first refusal back verbatim.

    `judge_retry` is for an accepted original and refuses to judge anything
    else, which is right: "the retry matched" means something different when
    the first answer opened positions. This is the rejected half of the same
    guarantee -- the ledger claim replays the stored decision without the desk
    deciding again, so the answer must be identical and nothing may be opened.

    Every comparison is against `first`, captured before the retry was sent.
    """
    if not first.decided:
        return _no("there is no first decision to replay", blocker="no-original")
    if first.kind != "rejected":
        return _no(
            f"the original was {first.kind}, so this is not a rejected-retry test",
            blocker="original-not-rejected",
        )
    if retry.kind == "malformed":
        return _no(f"the retry could not be read: {retry.detail}")
    if retry.kind == "edge-error":
        return _no(f"the retry was refused at the edge as {retry.reason}")
    if retry.proposal_id != proposal_id or first.proposal_id != proposal_id:
        return _no(
            f"the retry must reuse the original id: sent {proposal_id!r}, "
            f"first answered {first.proposal_id!r}, retry answered {retry.proposal_id!r}"
        )
    if retry.kind != first.kind:
        return _no(f"the retry answered {retry.kind}, the original {first.kind}")
    if retry.reason != first.reason:
        return _no(f"the retry says {retry.reason!r}, the original {first.reason!r}")
    if retry.http != first.http:
        return _no(f"the retry answered HTTP {retry.http}, the original {first.http}")

    opened = positions_after - positions_before
    if opened != 0:
        return _no(f"the retry of a refused proposal gained {opened} position(s)")
    return _ok(f"the refusal was replayed as {retry.reason}; nothing opened")


# ------------------------- Master 03.3.2: a retry is the same request again


def replay_of(payload: Any) -> dict:
    """The original request, to send again, unchanged.

    A deep copy rather than the same object, so that whatever the harness
    does with the payload afterwards -- logging it, annotating it, reusing the
    dict for another check -- cannot reach back and alter what the replay
    sends.

    This exists because of a real defect. The D3 retry used to call the
    proposal builder a second time with the same id, and that builder stamps
    `createdAt` and `expiresAt` from the clock. The desk fingerprints the
    whole proposal, not its id, so the second request was a *different*
    proposal wearing the same name: the ledger answered
    `idempotency-conflict`, which is the correct production behaviour and the
    wrong thing for the test to have asked. A retry has to be the same
    request again, byte for byte, or it is not testing idempotency at all.
    """
    if not isinstance(payload, Mapping):
        raise TypeError("a proposal payload must be a mapping")
    return deepcopy(dict(payload))


def judge_identical_payload(first: Any, retry: Any) -> Verdict:
    """The retry is the original request, field for field.

    Asserted by the harness itself, immediately before the retry is sent, and
    not only in the unit tests: the defect this guards against is an edit that
    rebuilds the payload instead of resending it, and an edit like that would
    otherwise be caught only by a confusing failure three steps later.
    """
    if not isinstance(first, Mapping) or not isinstance(retry, Mapping):
        return _no("a payload could not be read", blocker="payload-not-a-mapping")

    missing = sorted(set(first) - set(retry))
    added = sorted(set(retry) - set(first))
    if missing or added:
        return _no(
            f"the retry's fields differ: missing {missing}, added {added}",
            blocker="payload-fields-differ",
        )

    for field in sorted(first):
        if first[field] != retry[field]:
            return _no(
                f"{field} changed between the request and the retry: "
                f"{first[field]!r} then {retry[field]!r}",
                blocker=f"payload-differs-{field}",
            )
    return _ok(f"the retry resends all {len(first)} fields unchanged")


# ---------------------------------------------------------------------------
# Master 03.3.3: reading the desk's own conditions before asserting anything.
#
# The three corrections below all answer the same mistake. The harness used to
# describe the desk instead of reading it: it assumed the desk was unbound, it
# assumed gold traded near 4000, and it assumed its own fills were free. Each
# assumption was true when it was written and silently false later, and a test
# built on a stale assumption reports a product fault that is really its own.
# ---------------------------------------------------------------------------


def desk_bound(snapshot: Any) -> bool | None:
    """Whether the desk is bound to an engine, or None if unreadable.

    Binding decides which tests are even meaningful. `F` asserts that an
    UNBOUND desk refuses a proposal with `desk-not-bound`; run against a bound
    desk it fails while the desk is behaving perfectly, which is the worst
    kind of test result -- a true statement about the wrong system.
    """
    if not isinstance(snapshot, Mapping):
        return None
    engine = snapshot.get("engine")
    if not isinstance(engine, Mapping):
        return None
    bound = engine.get("bound")
    return bound if isinstance(bound, bool) else None


def live_mid(snapshot: Any, symbol: str = "XAUUSD") -> float | None:
    """The mid the DESK is currently marking `symbol` against, or None.

    Only a live feed counts. A simulated or failed feed gives a number the
    desk is not pricing against, and a position opened away from the price the
    desk marks is closed by its own stop within a tick -- which is exactly
    what happened to Test A when the harness's hard-coded 4000 drifted 300
    away from the market.
    """
    if not isinstance(snapshot, Mapping):
        return None
    feed = snapshot.get("feed")
    if not isinstance(feed, Mapping) or feed.get("status") != "live":
        return None
    quotes = feed.get("quotes")
    if not isinstance(quotes, Mapping):
        return None
    quote = quotes.get(symbol)
    if not isinstance(quote, Mapping) or quote.get("tradeable") is False:
        return None
    mid = quote.get("mid")
    if not isinstance(mid, (int, float)) or isinstance(mid, bool):
        return None
    mid = float(mid)
    if mid != mid or mid in (float("inf"), float("-inf")) or mid <= 0:
        return None
    return mid


def price_levels(mid: float) -> dict[str, float]:
    """Entry, stop and targets for a long, placed around the live mid.

    Proportional rather than absolute, so the distances stay sensible whatever
    the instrument is quoting. The stop sits 1% away: far enough that ordinary
    drift during a run cannot reach it, which is what makes the retry in A2 a
    test of idempotency rather than a race against the market.

    `wrong_side_target` is below the entry of a long, so it is invalid by
    construction -- that is Test D1's whole subject.
    """
    if not isinstance(mid, (int, float)) or isinstance(mid, bool):
        raise TypeError("mid must be a number")
    mid = float(mid)
    if mid != mid or mid in (float("inf"), float("-inf")) or mid <= 0:
        raise ValueError("mid must be finite and positive")
    return {
        "entry": round(mid, 2),
        "stop": round(mid * 0.99, 2),
        "target": round(mid * 1.015, 2),
        "wrong_side_target": round(mid * 0.995, 2),
    }


def position_ids(snapshot: Any) -> frozenset[str] | None:
    """The ids of the positions the desk holds, or None if unreadable.

    Counts cannot tell "nothing opened" from "one opened and one closed", and
    a desk managing a live book does the second all the time. Identities can.
    """
    if not isinstance(snapshot, Mapping):
        return None
    positions = snapshot.get("positions")
    if not isinstance(positions, Sequence) or isinstance(positions, (str, bytes)):
        return None
    ids: list[str] = []
    for p in positions:
        if not isinstance(p, Mapping):
            return None
        pid = p.get("id")
        if not isinstance(pid, str):
            return None
        ids.append(pid)
    return frozenset(ids)


def judge_opened_nothing_new(before: Any, after: Any) -> Verdict:
    """Nothing in `after` is a position that was not already in `before`.

    Immune to a position closing underneath the check, which a count-based
    assertion is not. A position that *disappears* is the desk managing its
    book and is not this judgement's business.
    """
    if not isinstance(before, frozenset) or not isinstance(after, frozenset):
        return _no("the desk's positions could not be read", blocker="positions-unreadable")
    opened = sorted(after - before)
    if opened:
        return _no(
            f"{len(opened)} position(s) appeared that were not held before: {opened[:3]}",
            blocker="position-opened",
        )
    closed = len(before - after)
    tail = f" ({closed} closed meanwhile, which is the desk managing its book)" if closed else ""
    return _ok(f"no new position appeared{tail}")


def has_entry_room(snapshot: Any) -> Verdict:
    """Whether another entry would get PAST the position ceiling.

    The exact inverse of `at_position_ceiling`, and needed for the same
    reason that one is: `accountGate` reaches `max-open-positions` before it
    reaches the stop-side and take-profit rules, so a full book turns D1 and
    D2 away as `risk-blocked` before they ever reach the validation they
    exist to test. That is a blocked test, not a passing one, and the harness
    says so rather than letting a full desk read as a clean run.

    Like the ceiling check, this is read and never arranged. Clearing the
    book is the operator's action on their own test desk, taken deliberately
    between phases, not something a test does to itself on the way past.
    """
    account, refusal = gate_account(snapshot)
    if account is None:
        return _no(
            f"no account would take an entry: {refusal}",
            blocker=refusal or "no-account",
        )

    read = position_ceiling(snapshot)
    if read is None:
        return _no(
            "the desk's effective position ceiling could not be read",
            blocker="no-position-ceiling",
        )
    held, per_setup, ceiling = read
    if ceiling > 0 and held + per_setup > ceiling:
        return _no(
            f"{account.get('label') or account.get('id')} holds {held} of "
            f"{ceiling} positions and opens {per_setup} per setup, so the "
            f"ceiling refuses another entry before any other rule is reached",
            blocker="max-open-positions",
        )
    return _ok(
        f"holds {held} of {ceiling} positions and opens {per_setup} per setup, "
        f"so an entry reaches the rules under test"
    )


def _opened_within(rows: Any, account_id: Any, now_ms: int, window_ms: int) -> int:
    """How many of `rows` were opened on this account inside the window."""
    if not isinstance(rows, Sequence) or isinstance(rows, (str, bytes)):
        return 0
    count = 0
    for r in rows:
        if not isinstance(r, Mapping) or r.get("accountId") != account_id:
            continue
        opened = r.get("openedAt")
        if not isinstance(opened, str):
            continue
        try:
            stamp = datetime.fromisoformat(opened.replace("Z", "+00:00"))
        except ValueError:
            continue
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=timezone.utc)
        if 0 <= now_ms - int(stamp.timestamp() * 1000) <= window_ms:
            count += 1
    return count


def will_take_an_entry(snapshot: Any, *, now_ms: int) -> Verdict:
    """Whether a valid proposal would reach the rules a test is aiming at.

    `has_entry_room` covers only the position ceiling, and that was not
    enough: `accountGate` checks four frequency and concurrency limits, any
    of which answers `risk-blocked` before the stop-side and take-profit
    rules are ever reached. A test desk three acceptance runs into an hour
    has spent its hourly budget, and D1, D2 and G6 then failed against a desk
    enforcing exactly the control it was configured to enforce.

    Checked in production's own order, so the limit named here is the one the
    desk would name. The halts that precede them -- daily loss, drawdown,
    consecutive losses -- cannot be computed from a snapshot and are not
    guessed at; if one of those fires the desk answers `limit-halt` and the
    judgement reports that as the blocker instead.
    """
    room = has_entry_room(snapshot)
    if not room.ok:
        return room

    account, _ = gate_account(snapshot)
    if account is None or not isinstance(snapshot, Mapping):
        return _no("no account would take an entry", blocker="no-account")
    account_id = account.get("id")

    rules = effective_rules(
        snapshot,
        account_id=account_id,
        strategy_id=snapshot.get("activeStrategyId"),
    )
    if rules is None:
        return _no("the desk's effective rules could not be read", blocker="no-rules")

    positions = snapshot.get("positions")
    mine = [
        p for p in (positions if isinstance(positions, Sequence)
                    and not isinstance(positions, (str, bytes)) else [])
        if isinstance(p, Mapping) and p.get("accountId") == account_id
    ]

    # A setup is the orders opened together on one symbol, so distinct
    # (symbol, openedAt) pairs -- the same count production takes.
    setups = len({(p.get("symbol"), p.get("openedAt")) for p in mine})
    max_setups = rules.get("maxOpenSetups")
    if isinstance(max_setups, int) and max_setups > 0 and setups >= max_setups:
        return _no(
            f"the account holds {setups} open setup(s), at its limit of {max_setups}",
            blocker="max-open-setups",
        )

    closed = snapshot.get("closedTrades")
    for field, window_ms, blocker in (
        ("maxTradesPerHour", 3_600_000, "max-trades-per-hour"),
        ("maxOrdersPerMinute", 60_000, "max-orders-per-minute"),
    ):
        limit = rules.get(field)
        if not isinstance(limit, int) or limit <= 0:
            continue
        recent = (_opened_within(mine, account_id, now_ms, window_ms)
                  + _opened_within(closed, account_id, now_ms, window_ms))
        if recent >= limit:
            return _no(
                f"{recent} entries opened on this account inside the window, "
                f"at its {field} limit of {limit}",
                blocker=blocker,
            )

    return _ok("no concurrency or frequency limit would refuse an entry first")


# --------------------------------------------------------------------------
# Master 03.4 — a position reaching its close while the engine is absent.
#
# Master 03.3.3 proved the desk keeps *holding* a book through an outage. It
# never proved the other half: that a position can still reach its close, be
# written to history under the right ticket, and be journalled once. That half
# was not provable then because nothing closed during the window, and the
# judgement that matches closed trades by ticket went to production carried by
# a unit test alone.
#
# These judge the real thing. None of them manufactures a close: the desk's own
# lifecycle has to do it, and if it does not, they say so instead.
# --------------------------------------------------------------------------

#: The journal entries `src/lib/sim/engine.ts` writes when a position closes.
CLOSE_EVENT_TYPES = ("stop.loss-hit", "order.partial-tp", "order.closed")


def _rows(snapshot: Any, key: str) -> list[Mapping]:
    rows = snapshot.get(key) if isinstance(snapshot, Mapping) else None
    if not isinstance(rows, Sequence) or isinstance(rows, (str, bytes)):
        return []
    return [r for r in rows if isinstance(r, Mapping)]


def open_tickets(snapshot: Any) -> set:
    """The tickets the desk is holding open."""
    return {r.get("ticket") for r in _rows(snapshot, "positions") if r.get("ticket") is not None}


def closed_rows_for(snapshot: Any, ticket: Any) -> list[Mapping]:
    """Every closed-trade row carrying `ticket`."""
    return [r for r in _rows(snapshot, "closedTrades") if r.get("ticket") == ticket]


def judge_closed_through_lifecycle(before: Any, after: Any) -> Verdict:
    """
    Did a position the desk held before the outage reach its close during it?

    This is the precondition for everything after it, and the one thing the
    harness cannot arrange. A proposal can ask for a take-profit a few tenths
    away from the mark, but whether the market travels that far inside the
    window is the market's business. When it does not, this reports a blocker
    rather than a failure: nothing is broken, the evidence simply is not there.
    """
    was_open = open_tickets(before)
    if not was_open:
        return _no("the desk held no position when the outage began",
                   blocker="no-position-to-close")

    still_open = open_tickets(after)
    closed_now = {t for t in was_open - still_open if closed_rows_for(after, t)}

    if not closed_now:
        vanished = was_open - still_open
        if vanished:
            return _no(
                f"{len(vanished)} position(s) left the book with no closed trade to show "
                f"for them", blocker="position-vanished")
        return _no(
            f"nothing closed in the window: all {len(was_open)} position(s) are still open, "
            f"so the close path was not exercised", blocker="no-close-in-window")

    return _ok(f"{len(closed_now)} position(s) reached a close while the engine was absent "
                f"(ticket{'s' if len(closed_now) > 1 else ''} "
                f"{', '.join(str(t) for t in sorted(closed_now, key=str))})")


def judge_closure_history(after: Any, tickets: Iterable) -> Verdict:
    """
    Each closed position appears in history exactly once, under its own ticket.

    The ticket is the whole point. `closedTrade()` gives a closing position a
    fresh `id`, so history and the book can only be joined on the ticket the
    position carried. A second row under one ticket would be a double close.
    """
    wanted = list(tickets)
    if not wanted:
        return _no("no ticket to look for", blocker="no-close-in-window")

    for ticket in wanted:
        rows = closed_rows_for(after, ticket)
        if not rows:
            return _no(f"ticket {ticket} closed but is not in history", blocker="missing-trade")
        if len(rows) > 1:
            return _no(f"ticket {ticket} appears {len(rows)} times in history",
                       blocker="duplicate-trade")
        row = rows[0]
        missing = [f for f in ("exitPrice", "closedAt", "pnl", "exitReason") if row.get(f) is None]
        if missing:
            return _no(f"ticket {ticket} is in history without {', '.join(missing)}",
                       blocker="incomplete-trade")
        if row.get("id") == ticket:
            return _no(f"ticket {ticket} was written with its ticket as its id",
                       blocker="id-is-ticket")

    return _ok(f"{len(wanted)} closed trade(s) in history, one row each, "
                f"joined to the book by ticket")


def closure_events(journal: Any, tickets: Iterable) -> list[Mapping]:
    """Journal entries that record one of `tickets` closing."""
    wanted = {str(t) for t in tickets}
    found = []
    for entry in _rows({"journal": journal}, "journal"):
        if entry.get("type") not in CLOSE_EVENT_TYPES:
            continue
        text = " ".join(
            str(entry.get(field, "")) for field in ("message", "detail", "summary"))
        if any(t in text for t in wanted):
            found.append(entry)
    return found


def judge_closure_journalled(snapshot: Any, journal_before: Any, tickets: Iterable) -> Verdict:
    """
    The operator's journal records each closure once, and only once.

    Counted within the episode. A desk that has traded all day has closure
    entries for other tickets and earlier outages; neither is evidence about
    this one, and counting them was the defect Master 03.3.3 corrected in the
    absence judgement.
    """
    wanted = list(tickets)
    if not wanted:
        return _no("no ticket to look for", blocker="no-close-in-window")

    already = journal_ids(journal_before)
    events = [e for e in closure_events(snapshot.get("journal"), wanted)
              if e.get("id") not in already]

    for ticket in wanted:
        mine = [e for e in events
                if str(ticket) in " ".join(
                    str(e.get(f, "")) for f in ("message", "detail", "summary"))]
        if not mine:
            return _no(f"ticket {ticket} closed without a journal entry",
                       blocker="closure-not-journalled")
        if len(mine) > 1:
            return _no(f"ticket {ticket} was journalled as closing {len(mine)} times",
                       blocker="duplicate-closure-event")

    kinds = sorted({str(e.get("type")) for e in events})
    return _ok(f"{len(events)} closure entr{'y' if len(events) == 1 else 'ies'} "
                f"({', '.join(kinds)}), one per ticket")


def judge_no_duplicate_book(before: Any, after: Any) -> Verdict:
    """
    Nothing was duplicated by the outage: not a position, not a trade.

    An outage is exactly the situation that produces doubles — a retry, an
    alarm that fires twice, a Durable Object restarted mid-step. The book
    should come out of it with every ticket appearing once in one place.
    """
    open_now = [r.get("ticket") for r in _rows(after, "positions")]
    dup_open = {t for t in open_now if open_now.count(t) > 1}
    if dup_open:
        return _no(f"ticket(s) {sorted(dup_open, key=str)} are open more than once",
                   blocker="duplicate-position")

    closed_now = [r.get("ticket") for r in _rows(after, "closedTrades")]
    dup_closed = {t for t in closed_now if closed_now.count(t) > 1}
    if dup_closed:
        return _no(f"ticket(s) {sorted(dup_closed, key=str)} are closed more than once",
                   blocker="duplicate-trade")

    both = set(open_now) & set(closed_now)
    if both:
        return _no(f"ticket(s) {sorted(both, key=str)} are open and closed at once",
                   blocker="open-and-closed")

    gained = len(open_tickets(after) - open_tickets(before))
    if gained:
        return _no(f"{gained} position(s) opened while the engine was absent",
                   blocker="position-opened")

    return _ok(f"no ticket duplicated: {len(open_now)} open, {len(closed_now)} closed, "
                f"none in both")


# ---------------------------------------------------------------------------
# Master 03.4.1. Isolating G3.
#
# The deployed G3 run of Master 03.4 was refused `limit-halt` on every
# proposal, including the one opened for the outage to close. That proposal
# was already gated on `will_take_an_entry`, which returned ok, so the
# harness spent an entry against a desk that was never going to take one.
#
# The reason is written in that function's own docstring: the halts -- daily
# loss, drawdown, consecutive losses -- "cannot be computed from a snapshot
# and are not guessed at". That is not true, and the Master 03.4 report
# computed all three from the deployed snapshot to explain the failure. The
# snapshot carries `closedTrades` with `pnl` and `closedAt`, which is exactly
# what `computeMetrics` reads. What follows mirrors that function rather than
# approximating it, so the limit named here is the one the desk would name.
# ---------------------------------------------------------------------------

DAY_MS = 24 * 60 * 60 * 1000


def _account_rows(snapshot: Any, key: str, account_id: Any) -> list[Mapping]:
    """Rows of `key` belonging to one account, as `accountGate` filters them."""
    return [r for r in _rows(snapshot, key) if r.get("accountId") == account_id]


def _closed_at_ms(row: Mapping) -> float:
    """`closedAt` as epoch milliseconds, whatever shape the desk sent it in."""
    value = row.get("closedAt")
    if isinstance(value, (int, float)):
        return float(value)
    try:
        text = str(value).replace("Z", "+00:00")
        return datetime.fromisoformat(text).timestamp() * 1000
    except Exception:
        return 0.0


def _unrealized(position: Mapping) -> float:
    """
    One open position's unrealized P&L, by `unrealizedPnl` in `metrics.ts`.

    Pending orders contribute nothing, which production states outright. When
    the snapshot does not carry the fields the formula needs, this returns
    zero rather than inventing a number; the caller says so in its detail,
    because a missing unrealized loss can only make this judgement more
    permissive, never less, and a reader should know which they are looking at.
    """
    if position.get("status") == "Pending":
        return 0.0
    try:
        pip_size = float(position["pipSize"])
        if pip_size == 0:
            return 0.0
        direction = 1.0 if position.get("direction") == "long" else -1.0
        pips = ((float(position["currentPrice"]) - float(position["entryPrice"]))
                / pip_size) * direction
        return pips * float(position["pipValue"]) * float(position["lots"])
    except (KeyError, TypeError, ValueError):
        return 0.0


def judge_entry_halts(snapshot: Any, *, now_ms: int) -> Verdict:
    """
    Would one of the three day-stopping halts refuse an entry right now?

    `accountGate` checks these before anything else, and answers `limit-halt`
    for all three. They are computed here the way `computeMetrics` computes
    them, including the details that are easy to get wrong:

      * The daily figures are a **rolling 24 hours**, not a calendar day.
      * `dailyLossUsed` includes unrealized loss on open positions, but only
        when it is a loss -- `min(0, unrealized)`.
      * Drawdown runs over the account's **entire** closed history, not the
        day, and is a percentage of **current equity**, not starting equity.
        It therefore never decays.
      * A consecutive loss is `pnl <= 0`. A flat trade breaks no streak.

    Reporting this as a blocker before a proposal is sent is the whole point.
    Master 03.4 sent one and was refused, which spent an entry and left G3a
    with nothing to watch.
    """
    account, _ = gate_account(snapshot)
    if account is None:
        return _no("no account would take an entry", blocker="no-account")
    account_id = account.get("id")

    rules = effective_rules(
        snapshot,
        account_id=account_id,
        strategy_id=snapshot.get("activeStrategyId") if isinstance(snapshot, Mapping) else None,
    )
    if rules is None:
        return _no("the desk's effective rules could not be read", blocker="no-rules")

    closed = _account_rows(snapshot, "closedTrades", account_id)
    positions = _account_rows(snapshot, "positions", account_id)
    today = [t for t in closed if now_ms - _closed_at_ms(t) <= DAY_MS]

    def pnl(row: Mapping) -> float:
        value = row.get("pnl")
        return float(value) if isinstance(value, (int, float)) else 0.0

    realized = sum(pnl(t) for t in today)
    unreal = sum(_unrealized(p) for p in positions)
    used = max(0.0, -(realized + min(0.0, unreal)))

    limit = rules.get("dailyLossLimit")
    if isinstance(limit, (int, float)) and limit > 0 and limit - used <= 0:
        return _no(
            f"the account has used {used:.2f} of its {limit:g} daily loss limit "
            f"over {len(today)} trade(s) in the last 24h, so entries are halted",
            blocker="daily-loss",
        )

    equity = account.get("equity")
    max_dd_pct = rules.get("maxDrawdownPct")
    if (isinstance(equity, (int, float)) and equity > 0
            and isinstance(max_dd_pct, (int, float)) and max_dd_pct > 0):
        curve = sorted(closed, key=lambda t: str(t.get("closedAt")))
        running = peak = worst = 0.0
        for trade in curve:
            running += pnl(trade)
            peak = max(peak, running)
            worst = max(worst, peak - running)
        pct = (worst / equity) * 100
        if pct >= max_dd_pct:
            return _no(
                f"drawdown over the account's whole closed history is {pct:.2f}%, "
                f"at or beyond its {max_dd_pct:g}% limit, so entries are halted. "
                f"This figure does not decay with time",
                blocker="max-drawdown",
            )

    max_streak = rules.get("maxConsecutiveLosses")
    if isinstance(max_streak, int) and max_streak > 0:
        streak = 0
        for trade in sorted(today, key=lambda t: str(t.get("closedAt")), reverse=True):
            if pnl(trade) <= 0:
                streak += 1
            else:
                break
        if streak >= max_streak:
            return _no(
                f"the account has {streak} simulated loss(es) in a row, at its "
                f"limit of {max_streak}, so entries are halted",
                blocker="consecutive-losses",
            )

    note = "" if positions else " (no open positions, so no unrealized loss to carry)"
    return _ok(
        f"no day-stopping halt is in force: {used:.2f} of "
        f"{limit if isinstance(limit, (int, float)) else '?'} daily loss used{note}"
    )


#: What each `--only` mode is allowed to execute. The isolated G3 mode exists
#: because the tests before it each submit a proposal, and on a bound desk
#: every accepted one spends risk budget the outage test then needs. Master
#: 03.4's run opened positions through A, D1 and D2 before G3 ever started.
MODE_TESTS: Mapping[str, tuple[str, ...]] = {
    "main": ("E1", "E2", "E3", "A0", "F", "B", "C", "A", "A1", "A2", "A2a",
             "D1", "D2", "G1", "G0", "G2", "G3", "G3a", "G3b", "G3c", "G3d",
             "G4", "G4a", "G5", "G6"),
    "d3": ("E1", "E2", "E3", "A0", "F", "B", "C", "D3", "D3a", "D3b", "D3c", "D3d"),
    "g3": ("G1", "G0", "G2", "G3", "G3a", "G3b", "G3c", "G3d", "G4", "G4a", "G5"),
}

#: Tests that submit a proposal which may be ACCEPTED, and so consume the
#: desk's risk budget. G0 is the isolated mode's one deliberate entry; G4's
#: probe is here too because it is a proposal, though it is expected to be
#: refused and asserts that nothing opened.
ENTRY_SPENDING_TESTS = frozenset({"A", "A1", "A2", "D1", "D2", "D3", "G0", "G6"})


def tests_for_mode(only: str) -> tuple[str, ...]:
    """The tests a mode runs. Unknown modes run nothing, rather than everything."""
    return MODE_TESTS.get(only, ())


def judge_mode_isolation(only: str) -> Verdict:
    """
    Does `--only g3` really leave the unrelated acceptance tests alone?

    Asserted rather than assumed, because the cost of being wrong is not a
    failed test: it is an entry opened on a desk whose budget the outage test
    was supposed to inherit.
    """
    running = set(tests_for_mode(only))
    if only != "g3":
        return _ok(f"{only} runs {len(running)} test(s)")
    forbidden = {"A", "A1", "A2", "A2a", "C", "D1", "D2", "D3",
                 "D3a", "D3b", "D3c", "D3d", "F", "B", "E1", "E2", "E3", "A0", "G6"}
    overlap = sorted(running & forbidden)
    if overlap:
        return _no(
            f"g3-only would also run {', '.join(overlap)}, which it must not",
            blocker="mode-not-isolated",
        )
    spending = sorted(running & ENTRY_SPENDING_TESTS)
    if spending != ["G0"]:
        return _no(
            f"g3-only would spend entries on {', '.join(spending) or 'nothing'}; "
            f"exactly one deliberate entry (G0) is allowed",
            blocker="mode-spends-extra-entries",
        )
    return _ok("g3-only runs the outage sequence and opens exactly one position (G0)")


def judge_g3_arguments(
    *, only: str, bound: bool, session_file: str | None,
    g_tp: float | None = None,
) -> Verdict:
    """
    The isolated mode's argument contract, refused before anything is sent.

    It must never fall back to the main run. A g3-only invocation that
    quietly becomes a full acceptance pass would open positions the operator
    did not ask for, on a desk chosen for having room for exactly one.
    """
    if only != "g3":
        return _ok("not the isolated mode")
    if not bound:
        return _no(
            "g3-only asserts what a BOUND desk does during an outage; pass --bound",
            blocker="needs-bound",
        )
    if not session_file:
        return _no(
            "g3-only reads the desk through the operator's session, because the "
            "engine's own view cannot show a closed trade; pass --session-file",
            blocker="needs-session-file",
        )
    if g_tp is not None:
        # Checked here, with the other arguments, so a mispriced run is
        # refused before it reads the desk rather than by the desk itself.
        offset = judge_entry_offset(g_tp)
        if not offset.ok:
            return offset
    return _ok("g3-only has the desk, the binding and the operator session it needs")


def judge_g3_preconditions(
    snapshot: Any, *, now_ms: int, require_connected: bool = True
) -> Verdict:
    """
    Everything that must hold before the isolated run sends its one proposal.

    Checked in the order the desk itself would reach them, and every failure
    is a BLOCKER rather than a FAIL: a halted or unbound desk has not failed
    the outage test, it has prevented it from starting. The distinction is
    the difference between a defect report and a scheduling note.

    `require_connected` is false for the preflight, and that is not a
    loosening. During this test the harness IS the engine -- its own G1 poll
    is the only thing recording contact -- so a preflight that demanded a
    connected engine before polling could never be satisfied by a run that
    had not already been started by something else. That is not a thought
    experiment: the first live invocation of this mode blocked on
    `connectivity-absent` against a desk that was otherwise ready. Contact is
    established by G1 and asserted there, before anything is proposed.
    """
    if not isinstance(snapshot, Mapping):
        return _no("the operator session did not return a desk", blocker="no-desk")

    engine = snapshot.get("engine")
    if not (isinstance(engine, Mapping) and engine.get("bound")):
        return _no("the test desk is not bound to an engine", blocker="desk-not-bound")

    state = snapshot.get("botState")
    if state != "Running":
        return _no(
            f"the desk's bot is {state!r}, not 'Running', so it manages nothing",
            blocker="bot-not-running",
        )

    if live_mid(snapshot) is None:
        return _no(
            "the desk's feed is not live, so there is no mark to place an entry "
            "against and nothing for a take-profit to be reached by",
            blocker="feed-not-live",
        )

    if require_connected:
        connected = judge_connectivity(snapshot, now_ms=now_ms, expected="connected")
        if not connected.ok:
            return _no(
                f"the desk does not see a connected engine to begin with, so an "
                f"outage would prove nothing: {connected.detail}",
                blocker=connected.blocker or "engine-not-connected",
            )

    halts = judge_entry_halts(snapshot, now_ms=now_ms)
    if not halts.ok:
        return halts

    room = will_take_an_entry(snapshot, now_ms=now_ms)
    if not room.ok:
        return room

    return _ok("the desk is bound, running, marking live, connected and taking entries")


# ---------------------------------------------------------------------------
# Master 03.4.3: pricing an entry the desk will actually accept.
#
# The first deployed g3-only run was refused `invalid-take-profit` with a
# target of 3695.55 against a mark of 3695.15. Nothing was wrong with the
# desk. `resolveEntryPrice` (src/lib/desk/engine.ts:186) opens a long at the
# ASK whenever the feed is live -- not at the mid -- and
# `targetsFromProposal` (src/lib/desk/engine.ts:238) then requires every
# take-profit strictly above THAT entry. The harness was offsetting from the
# mid, so the whole of its offset had to cover the half-spread before any of
# it counted as distance for the market to travel.
#
# At the quote read straight after that run -- bid 3696.14, ask 3696.55,
# spread 0.41 -- the half-spread was 0.205 of the 0.40 offset, leaving about
# 0.195. Gold moves further than that between ticks, so the target was behind
# the ask by the time the Durable Object resolved the entry.
#
# Unit tests could not have found this: they mock the transport, so there is
# no spread and no drift. It took a live run.
# ---------------------------------------------------------------------------

#: The least an offset may be before it is pricing a take-profit inside the
#: noise. Not a safety margin that gets added silently -- an argument the
#: harness refuses rather than send a proposal it can predict the desk will
#: reject. Derived from the observed XAUUSD spread of 0.41: half of it is
#: 0.205, and an offset at or below that cannot clear the ask at all.
ENTRY_DRIFT_MARGIN = 0.25

#: Rejections that mean the HARNESS computed a price the desk could not take,
#: as opposed to the desk declining an entry it was entitled to decline. The
#: distinction matters in a report: one is a defect to fix here, the other is
#: evidence the desk works.
HARNESS_PRICING_REJECTIONS = frozenset({
    "invalid-take-profit",
    "invalid-stop-loss",
})


def live_quote(snapshot: Any, symbol: str = "XAUUSD") -> Mapping | None:
    """The whole tradeable quote the desk is marking `symbol` against."""
    if not isinstance(snapshot, Mapping):
        return None
    feed = snapshot.get("feed")
    if not isinstance(feed, Mapping) or feed.get("status") != "live":
        return None
    quotes = feed.get("quotes")
    if not isinstance(quotes, Mapping):
        return None
    quote = quotes.get(symbol)
    if not isinstance(quote, Mapping) or quote.get("tradeable") is False:
        return None
    return quote


def _price(value: Any) -> float | None:
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return None
    value = float(value)
    if value != value or value in (float("inf"), float("-inf")) or value <= 0:
        return None
    return value


def entry_side(
    snapshot: Any, symbol: str = "XAUUSD", *, direction: str = "long"
) -> float | None:
    """The price the desk will OPEN at: the ask for a long, the bid for a short.

    This mirrors `resolveEntryPrice`, and it is the number a take-profit has
    to clear. Reading the mid instead -- which this harness used to do -- is
    right only for a feed with no spread, and there is no such feed.
    """
    quote = live_quote(snapshot, symbol)
    if quote is None:
        return None
    return _price(quote.get("ask" if direction == "long" else "bid"))


def take_profit_for(
    side: float, offset: float, *, direction: str = "long"
) -> float:
    """A target `offset` away from the side the desk opens at, in its favour."""
    return side + offset if direction == "long" else side - offset


def judge_entry_offset(offset: float, *, margin: float = ENTRY_DRIFT_MARGIN) -> Verdict:
    """Whether an offset is far enough from the entry to be worth sending.

    Refusing here costs nothing. The same offset discovered by the desk costs
    the run: g3-only is allowed one proposal, and a refusal ends it.
    """
    if not isinstance(offset, (int, float)) or isinstance(offset, bool):
        return _no("the take-profit offset is not a number", blocker="g-tp-not-a-number")
    offset = float(offset)
    if offset != offset or offset <= 0:
        return _no(
            "the take-profit offset must be positive; a target at or behind the "
            "entry is refused by the desk as invalid-take-profit",
            blocker="g-tp-not-positive",
        )
    if offset < margin:
        return _no(
            f"a take-profit {offset} from the entry is inside the price's own "
            f"noise; at least {margin} is needed for the proposal to be worth "
            f"sending",
            blocker="g-tp-below-drift-margin",
        )
    return _ok(f"a take-profit {offset} from the entry clears the drift margin")


def refusal_origin(blocker: Any) -> str:
    """`'harness'` if the harness mispriced the proposal, else `'desk'`.

    A refusal is evidence of something either way. Which thing depends
    entirely on who got the arithmetic wrong, and a report that does not say
    so invites the reader to conclude the desk is broken.
    """
    return "harness" if blocker in HARNESS_PRICING_REJECTIONS else "desk"


# ---------------------------------------------------------------------------
# Master 03.4.4: a closure that happened while the engine was ACTUALLY absent.
#
# The deployed run of 2026-12-15 passed G3a with two positions that closed
# 2.5 seconds into a 260-second window. The desk does not mark an engine
# absent until ENGINE_STALE_SECONDS * 2 of silence, so when they closed it
# still saw the engine as connected. The run proved the desk closes a
# position with no engine instruction -- which is the substance -- but not
# the thing G3a's wording claims, because
# `judge_closed_through_lifecycle` compares the open tickets in two
# snapshots and never reads `closedAt`.
#
# Third defect of the same family in this harness, after the G1 ordering
# fault and the mid-versus-ask mispricing: an assertion whose English is
# stronger than its code. This closes it.
# ---------------------------------------------------------------------------


def absent_from_ms(outage_began_ms: int, *, stale_seconds: int = ENGINE_STALE_SECONDS) -> int:
    """The moment the desk would first regard the engine as absent."""
    return int(outage_began_ms) + stale_seconds * 2 * 1000


def judge_closed_while_absent(
    before: Any,
    after: Any,
    *,
    outage_began_ms: int,
    stale_seconds: int = ENGINE_STALE_SECONDS,
) -> Verdict:
    """Did a held position close AFTER the desk had marked the engine absent?

    Strictly more than `judge_closed_through_lifecycle`, which this still
    calls first: a closure that happened in the seconds after the last
    heartbeat is a closure the desk made while it believed the engine was
    there, and it demonstrates nothing about an outage.

    An early close is NOT RUN, not a failure. Nothing is broken when the
    market reaches a target quickly -- the evidence simply is not evidence
    of the thing being asserted.
    """
    base = judge_closed_through_lifecycle(before, after)
    if not base.ok:
        return base

    threshold = absent_from_ms(outage_began_ms, stale_seconds=stale_seconds)
    closed_now = sorted(
        {t for t in open_tickets(before) - open_tickets(after) if closed_rows_for(after, t)},
        key=str,
    )

    stamps: dict = {}
    for ticket in closed_now:
        times = [_closed_at_ms(row) for row in closed_rows_for(after, ticket)]
        times = [t for t in times if t]
        if not times:
            return _no(
                f"ticket {ticket} closed with no usable closedAt, so when it "
                f"closed cannot be established",
                blocker="closure-not-timestamped",
            )
        stamps[ticket] = min(times)

    late = sorted((t for t, when in stamps.items() if when >= threshold), key=str)
    if not late:
        earliest = min(stamps.values())
        early_by = (threshold - earliest) / 1000.0
        return _no(
            f"{len(stamps)} position(s) closed {early_by:.1f}s before the desk "
            f"would have marked the engine absent, so the desk still saw the "
            f"engine as connected when they closed; this shows a close without "
            f"an engine instruction, not a close during an outage",
            blocker="closed-before-absence",
        )

    return _ok(
        f"{len(late)} position(s) closed after the desk had marked the engine "
        f"absent (ticket{'s' if len(late) > 1 else ''} "
        f"{', '.join(str(t) for t in late)})"
    )

