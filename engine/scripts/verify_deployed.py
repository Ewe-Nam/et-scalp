"""Exercise the deployed Worker's engine routes and report what it answered.

Run by hand, never by the agent. It opens no real order and cannot: every
proposal it sends travels the same paper-only path as any other, and the desk
is free to refuse all of them.

    cd engine
    ./.venv/Scripts/python.exe scripts/verify_deployed.py --desk <desk-id>

Credentials come from `engine/.env` and are never printed. Desk ids are
abbreviated in the output, because an operator's user id is not something to
paste into a report.

Tests needing a *bound* desk are skipped unless `--bound` is passed, since
binding is an operator action taken in the browser and cannot be performed
with an agent token — which is the entire point of the Master 03.1
authorization work.

The bound tests also need `--session-file`: a file holding the test operator's
own `Cookie` header, so the harness can read `GET /api/desk` and see what the
desk actually holds. That is not a convenience. A proposal route's answer is a
*claim* about what happened; only the desk's position list and its own stored
record say what did. Every bound test here cross-checks the two, and without
the session they are reported as NOT RUN rather than run blind.

The session is the test operator's, used through the ordinary sign-in it
already has. Nothing here bypasses authentication, and the cookie is read from
a file so it never reaches a command line, a log or this script's output.

From Master 03.3.3 the script reads the desk's own conditions instead of
describing them. It asks whether the desk is bound before running a test that
only means something on an unbound one, it takes its price levels from the
feed the desk is marking against rather than from constants typed when gold
was near 4000, and it waits out the desk's per-minute order limit rather than
meeting it in the middle of a test aimed at something else. Each of those was
a stale assumption reporting a product fault that did not exist.

Each judgement lives in `et_engine.acceptance`, which is pure and has its own
unit tests. The A2 assertion this script carried until Master 03.2.1 compared
a response with itself and could not fail; that is the reason for the split.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from et_engine import acceptance as acc  # noqa: E402
from et_engine.config import parse_env_file  # noqa: E402
from et_engine.protocol import new_envelope  # noqa: E402

PROD = "https://et-scalp.stowentechnologies.workers.dev"

passed: list[str] = []
failed: list[str] = []
blockers: list[str] = []
skipped: list[str] = []


def short(desk: str) -> str:
    return f"{desk[:6]}…{desk[-4:]}" if len(desk) > 12 else desk


def post(base: str, token: str, path: str, body: dict) -> tuple[int, dict | str]:
    envelope = new_envelope()
    response = httpx.post(
        f"{base}{path}",
        headers=envelope.headers(token),
        json=body,
        timeout=30.0,
    )
    try:
        return response.status_code, response.json()
    except Exception:
        return response.status_code, response.text[:200]


def check(label: str, condition: bool, detail: str) -> None:
    (passed if condition else failed).append(label)
    print(f"{'PASS' if condition else 'FAIL'}  {label}\n        {detail}")


def say(label: str, verdict: acc.Verdict, status: int) -> None:
    """Report one judged check, and keep its blocker if it has one.

    A blocker means the check could not be carried out as intended — the
    proposal never reached the control, the market refused it first. It is
    counted as a failure and named separately, because "this did not prove
    what it set out to prove" and "the system is wrong" are different things
    and a report that blurs them is worthless.
    """
    (passed if verdict.ok else failed).append(label)
    if verdict.blocker:
        blockers.append(f"{label}: {verdict.blocker}")
    prefix = "PASS" if verdict.ok else "FAIL"
    http = f"HTTP {status} " if status else ""
    print(f"{prefix}  {label}\n        {http}{verdict.detail}")


def not_applicable(label: str, why: str) -> None:
    """A test whose precondition this desk does not have.

    Not a pass and not a failure. A test that asserts what an UNBOUND desk
    answers has nothing to say about a bound one, and counting it either way
    is a lie in one direction or the other.
    """
    skipped.append(f"{label}: {why}")
    print(f"N/A   {label}\n        {why}")


def read_cookie(path: str | None) -> str | None:
    """The operator's `Cookie` header, from a file. Never printed, never logged."""
    if not path:
        return None
    raw = Path(path).read_text("utf-8").strip()
    return raw or None


def desk(base: str, cookie: str) -> dict | None:
    """The desk as its owner sees it: positions, journal, engine state.

    The one read in this script that is *not* made with the agent token. An
    engine has no business reading a desk's contents, and this harness is not
    pretending otherwise — it is standing in for the operator, with the
    operator's own session, to check the engine's claims against the truth.
    """
    try:
        response = httpx.get(f"{base}/api/desk", headers={"cookie": cookie}, timeout=30.0)
    except Exception:
        return None
    if response.status_code != 200:
        return None
    try:
        body = response.json()
    except Exception:
        return None
    return body if isinstance(body, dict) else None


def proposal(desk: str, pid: str, **over) -> dict:
    now = int(time.time() * 1000)
    body = {
        "proposalId": pid,
        "deskId": desk,
        "symbol": "XAUUSD",
        "direction": "long",
        "entryType": "market",
        "entryPrice": None,
        "stopLoss": 3000.0,
        "takeProfits": [4200.0],
        "strategyId": "verify-deployed",
        "regime": "verification",
        "setupScore": 0.5,
        "createdAt": now,
        "expiresAt": now + 120_000,
    }
    body.update(over)
    return body


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--desk", required=True, help="The authorized desk id.")
    ap.add_argument("--base", default=PROD)
    ap.add_argument("--bound", action="store_true", help="Run tests needing a bound desk.")
    ap.add_argument("--session-file", dest="session_file",
                    help="File holding the test operator's Cookie header. Required by --bound.")
    ap.add_argument("--g", action="store_true",
                    help="Run Test G. It waits out the engine's absence window.")
    ap.add_argument("--only", choices=["main", "d3", "g3"], default="main",
                    help="Which phase to run. `d3` runs only the position-ceiling "
                         "test, for a desk the operator has tightened so the "
                         "ceiling binds; the other bound tests need room and "
                         "would be refused by that same ceiling. `g3` runs only "
                         "the outage sequence, which needs the room every other "
                         "bound test spends.")
    ap.add_argument("--pace", type=int, default=65,
                    help="Seconds to wait after A's fills so the desk's "
                         "per-minute order limit does not refuse D. 0 to skip.")
    ap.add_argument("--g-tp", dest="g_tp", type=float, default=0.40,
                    help="How far above the ENTRY the desk resolves -- the ask "
                         "for a long, not the mid -- to put the take-profit on "
                         "the position opened for G3, in price units. Must clear "
                         "the drift margin. Formerly measured from the mid, which "
                         "spent most of the offset on the half-spread and had the "
                         "desk refuse the proposal as invalid-take-profit. "
                         "position opened for G3, in price units. Small enough "
                         "that the desk's own marking should reach it inside the "
                         "outage window; 0 opens no such position and leaves G3 "
                         "to whatever the book already holds.")
    ap.add_argument("--g-wait", dest="g_wait", type=int, default=600,
                    help="Seconds of silence before G reads the desk. Must leave "
                         "a real interval AFTER the desk marks the engine absent "
                         "(240s) for a closure to happen in: the old 260s default "
                         "left 20s, and the one deployed run that passed closed "
                         "2.5s in, while the desk still saw the engine. Default "
                         "600 leaves about six minutes of genuine absence.")
    args = ap.parse_args()

    # The deployed Worker reads the agent token from the engine's own .env;
    # a local `vite dev` run reads the same secret from the repository's
    # .dev.vars, under its unprefixed name. Same credential, two homes.
    root = Path(__file__).resolve().parents[2]
    if args.base.startswith("http://localhost") or args.base.startswith("http://127."):
        token = parse_env_file((root / ".dev.vars").read_text("utf-8"))["ENGINE_AGENT_TOKEN"]
    else:
        token = parse_env_file((root / "engine" / ".env").read_text("utf-8"))["ET_ENGINE_AGENT_TOKEN"]
    desk_id = args.desk
    run = str(int(time.time()))

    print(f"target {args.base}")
    print(f"desk   {short(desk_id)}  (authorized)")
    print(f"run    {run}\n")

    # ---------------------------------------------------------------- g3
    # Master 03.4.1. The isolated outage run. It branches here, ahead of
    # every other test, because each of them submits a proposal and an
    # accepted one spends the risk budget G3 needs. In Master 03.4 the run
    # reached G3 having already opened positions through A, D1 and D2.
    if args.only == "g3":
        contract = acc.judge_g3_arguments(
            only=args.only, bound=args.bound, session_file=args.session_file,
            g_tp=args.g_tp)
        if not contract.ok:
            print(f"BLOCKED  g3-only cannot start\n         {contract.detail}")
            blockers.append(f"g3-only: {contract.blocker}")
            failed.append("g3-only could not be run: its arguments are incomplete")
            return report()
        cookie = read_cookie(args.session_file)
        if cookie is None:
            print("BLOCKED  g3-only cannot start\n"
                  "         the session file holds no Cookie header")
            blockers.append("g3-only: unreadable-session-file")
            failed.append("g3-only could not be run: the session file is unusable")
            return report()
        return g3_only(args, token=token, desk_id=desk_id, run=run, cookie=cookie)

    # ---------------------------------------------------------------- E
    # An existing desk this engine was never granted. The id is well formed
    # and syntactically indistinguishable from a real one.
    other = "00000000-0000-4000-8000-000000000000"
    status, body = post(args.base, token, "/api/engine/poll",
                        {"agentVersion": "verify", "state": "idle", "startedAt": 0,
                         "deskId": other})
    check("E1 poll against an unauthorized desk is refused",
          status == 403 and isinstance(body, dict) and body.get("error") == "desk-not-authorized",
          f"HTTP {status} {json.dumps(body)[:120]}")

    status, body = post(args.base, token, "/api/engine/proposal",
                        {"proposal": proposal(other, f"verify-{run}-e2")})
    check("E2 proposal to an unauthorized desk is refused",
          status == 403 and isinstance(body, dict) and body.get("error") == "desk-not-authorized",
          f"HTTP {status} {json.dumps(body)[:120]}")

    status, body = post(args.base, token, "/api/engine/proposal",
                        {"proposal": proposal("desk-that-never-existed", f"verify-{run}-e3")})
    check("E3 an unknown desk gets the SAME answer, leaking nothing",
          status == 403 and isinstance(body, dict) and body.get("error") == "desk-not-authorized",
          f"HTTP {status} {json.dumps(body)[:120]}")

    # ---------------------------------------------------------------- auth
    status, body = post(args.base, token, "/api/engine/poll",
                        {"agentVersion": "verify", "state": "idle", "startedAt": 0,
                         "deskId": desk_id})
    check("A0 poll against the authorized desk succeeds",
          status == 200 and isinstance(body, dict) and body.get("deskId") == desk_id,
          f"HTTP {status} work={body.get('work') if isinstance(body, dict) else body}")

    # ---------------------------------------------------------------- F / B / C
    # B and C need a desk that has already DECIDED something under this id, so
    # that a replay has a decision to replay and a different trade has one to
    # conflict with. The decision must not open anything, or the idempotency
    # tests spend the desk's order budget on their own setup.
    #
    # Which refusal serves that purpose depends on the desk, so the desk is
    # read rather than assumed. That assumption is the defect this block is
    # correcting: F asserts the answer an UNBOUND desk gives, and was still
    # being run — and failed — against a desk the operator had since bound,
    # reporting a fault in a desk that was behaving exactly as specified.
    pre_cookie = read_cookie(args.session_file)
    pre = desk(args.base, pre_cookie) if pre_cookie else None
    bound_now = acc.desk_bound(pre) if pre is not None else None

    pid = f"verify-{run}-idem"
    if bound_now:
        not_applicable(
            "F  proposal to an UNBOUND authorized desk is refused by the desk",
            "this desk is bound, so `desk-not-bound` is not an answer it can "
            "give; F is only meaningful before the operator binds it")
        not_applicable(
            "B  the identical proposal replays the original decision",
            "B replays a REFUSAL, and a bound desk has none to offer that does "
            "not either open something first or depend on the day's limits. An "
            "expired proposal does not serve: the route's schema rejects it "
            "with 400 before the desk decides anything, so there is no ledger "
            "entry to replay. A2 replays an acceptance and D3c replays a "
            "refusal, so both halves are asserted on a bound desk")
        # C needs an id the desk has already decided. On a bound desk the
        # honest one is the acceptance A is about to make, so C runs after A
        # rather than inventing a decision here.
    else:
        first = proposal(desk_id, pid)
        status, body = post(args.base, token, "/api/engine/proposal", {"proposal": first})
        reason = body.get("reason") if isinstance(body, dict) else None
        check("F  proposal to an UNBOUND authorized desk is refused by the desk",
              status == 422 and reason == "desk-not-bound",
              f"HTTP {status} reason={reason}")
        first_body = body

        status, body = post(args.base, token, "/api/engine/proposal", {"proposal": first})
        check("B  the identical proposal replays the original decision",
              status in (200, 422)
              and isinstance(body, dict)
              and body.get("reason") == (first_body.get("reason") if isinstance(first_body, dict) else None),
              f"HTTP {status} reason={body.get('reason') if isinstance(body, dict) else body}")

        status, body = post(args.base, token, "/api/engine/proposal",
                            {"proposal": proposal(desk_id, pid, direction="short",
                                                  stopLoss=4200.0, takeProfits=[3000.0])})
        check("C  the same id with a different trade is an idempotency conflict",
              status == 422 and isinstance(body, dict) and body.get("reason") == "idempotency-conflict",
              f"HTTP {status} reason={body.get('reason') if isinstance(body, dict) else body}")

    # ---------------------------------------------------------------- bound
    if not args.bound:
        print("\nSkipped (need a desk bound by the operator in the browser):")
        print("  A  accepted proposal opens exactly one paper position")
        print("  D  a proposal violating a desk control is refused")
        print("  G  an absent engine opens nothing, open positions keep being managed")
        return report()

    cookie = read_cookie(args.session_file)
    if cookie is None:
        print("\nNOT RUN (A, D, G): no operator session was supplied.")
        print("  These tests assert what the DESK holds, not what the route said.")
        print("  Pass --session-file <path> holding the test operator's Cookie header.")
        failed.append("A/D/G could not be run: no --session-file")
        return report()

    snap = desk(args.base, cookie)
    if snap is None:
        print("\nNOT RUN (A, D, G): the operator session did not return a desk.")
        failed.append("A/D/G could not be run: the session is not valid")
        return report()

    state = acc.judge_connectivity(snap, now_ms=int(time.time() * 1000), expected="connected")
    print(f"desk   bound={isinstance(snap.get('engine'), dict) and snap['engine'].get('bound')}"
          f"  positions={acc.count_positions(snap)}  botState={snap.get('botState')}")
    if not state.ok and state.blocker == "desk-not-bound":
        print("\nNOT RUN (A, D, G): the test desk is not bound to an engine.")
        failed.append("A/D/G could not be run: the test desk is not bound")
        return report()

    # Levels come from the price the DESK is marking against, not from this
    # file. They used to be written here as 4000/3995.5/4009, which was the
    # market when they were typed; gold has since moved several hundred away,
    # and a limit filled that far from the mark is closed by its own stop on
    # the next tick. Test A still passed — the proposal WAS accepted — and A2
    # then failed, because by the time it looked the position was gone. The
    # product was right both times. The numbers were a year old.
    mid = acc.live_mid(snap)
    if mid is None:
        print("\nNOT RUN (A, D, G): the desk's feed is not live, so there is no "
              "price to place a test entry against.")
        print("  A hard-coded level is not a substitute: the desk marks every "
              "position against its own feed, so an entry placed away from that "
              "feed is stopped out within a tick and the tests after it measure "
              "a book that has already emptied.")
        failed.append("A/D/G could not be run: the desk's feed is not live")
        return report()
    lv = acc.price_levels(mid)
    print(f"levels entry={lv['entry']}  stop={lv['stop']}  target={lv['target']}"
          f"  (from the desk's own live mid)")

    # A, A1, A2, D1 and D2 need ROOM on the account; D3 needs the account to
    # have none. `accountGate` reaches max-open-positions before it reaches
    # the take-profit and stop-side rules, so a ceiling tight enough for D3
    # turns D1 and D2 away before they arrive. They cannot share a desk
    # state, and pretending otherwise is what left D3 permanently NOT RUN:
    # the only ceiling that let the run reach it was one that could not bind.
    # So the ceiling test gets its own run, against a desk the operator has
    # tightened in between. --only d3 is how.
    if args.only != "d3":
        # ------------------------------------------------------------------ A
        # Build the body ONCE. Rebuilding it per call refreshes createdAt and
        # expiresAt, and the fingerprint covers those, so a "retry" built that way
        # is a different proposal wearing a used id -- correctly answered
        # idempotency-conflict, which is not what a retry is meant to test.
        #
        # A limit entry carries its own price, so the desk resolves it from the
        # proposal rather than from a quote. That keeps A and D independent of
        # whether the market is open, which a market order cannot be.
        # From Master 03.3 the desk refuses a proposal from an engine it has not
        # heard from inside the freshness window, so A begins with a check-in.
        # The poll is the only thing that records contact; a proposal cannot
        # vouch for its own sender.
        post(args.base, token, "/api/engine/poll",
             {"agentVersion": "verify", "state": "idle", "startedAt": 0, "deskId": desk_id})

        pid_a = f"verify-{run}-accept"
        accept_body = proposal(desk_id, pid_a, entryType="limit",
                               entryPrice=lv["entry"], stopLoss=lv["stop"],
                               takeProfits=[lv["target"]])

        before = acc.count_positions(snap) or 0
        status, body = post(args.base, token, "/api/engine/proposal", {"proposal": accept_body})
        first = acc.read_answer(status, body)
        snap_a = desk(args.base, cookie) or {}
        after = acc.count_positions(snap_a)
        verdict = acc.judge_acceptance(first, proposal_id=pid_a, positions_before=before,
                                       positions_after=after if after is not None else before)
        say("A  a valid proposal to a BOUND desk is accepted", verdict, status)

        if verdict.ok:
            say("A1 the desk's own record agrees with the answer",
                acc.judge_record(snap_a, proposal_id=pid_a, expected_kind="accepted"), status)

        # ----------------------------------------------------------------- A2
        # Every comparison is against `first`, captured above, and the position
        # count is read from the desk before and after. The retry must replay the
        # original decision and change nothing.
        before_retry = acc.count_positions(snap_a)
        ids_before_retry = acc.position_ids(snap_a)
        status, body = post(args.base, token, "/api/engine/proposal", {"proposal": accept_body})
        retry = acc.read_answer(status, body)
        snap_r = desk(args.base, cookie) or {}
        after_retry = acc.count_positions(snap_r)
        say("A2 the identical retry replays the acceptance, opening nothing new",
            acc.judge_retry(first, retry, proposal_id=pid_a,
                            positions_before=before_retry if before_retry is not None else -1,
                            positions_after=after_retry if after_retry is not None else -2),
            status)

        # The same question asked of identities rather than of a count. A count
        # cannot tell "nothing opened" from "one opened while another closed", and
        # a desk managing a live book does the second whenever a stop is touched.
        say("A2a the retry opened no position the desk was not already holding",
            acc.judge_opened_nothing_new(ids_before_retry, acc.position_ids(snap_r)), 0)

        if bound_now:
            # The id A just used, carrying a different trade. A conflict is
            # refused outright, so this opens nothing.
            status, body = post(args.base, token, "/api/engine/proposal",
                                {"proposal": proposal(desk_id, pid_a, direction="short",
                                                      stopLoss=lv["target"],
                                                      takeProfits=[lv["stop"]])})
            check("C  the same id with a different trade is an idempotency conflict",
                  status == 422 and isinstance(body, dict)
                  and body.get("reason") == "idempotency-conflict",
                  f"HTTP {status} reason={body.get('reason') if isinstance(body, dict) else body}")

        # Pacing, not padding. `maxOrdersPerMinute` is a real control and A's
        # fills spend it; D1 and D2 then meet `risk-blocked` on their way to the
        # validation rules they are aiming at, and prove nothing about them. The
        # alternative is to raise the desk's limit for the duration, which is the
        # one thing a harness must never do — a test that edits the control it is
        # about to rely on has tested its own edit.
        opened_by_a = (after or 0) - (before or 0)
        if opened_by_a > 0 and args.pace > 0:
            print(f"\npacing {args.pace}s: A opened {opened_by_a} order(s) and the "
                  f"desk's per-minute order limit is a control D must not meet "
                  f"first. Waiting rather than raising it.")
            time.sleep(args.pace)

        # ------------------------------------------------------------------ D
        # Each D names the exact control it is aiming at. An unrelated refusal is
        # reported as a blocker, never counted as a pass: a proposal turned away
        # on the way to a control proves nothing about that control.
        for label, over, expected in (
            ("D1 a take-profit on the wrong side is refused by the desk",
             dict(entryType="limit", entryPrice=lv["entry"], stopLoss=lv["stop"],
                  takeProfits=[lv["wrong_side_target"]]),
             "invalid-take-profit"),
            ("D2 a stop on the wrong side of the price the DESK resolved is refused",
             dict(entryType="market", entryPrice=None, stopLoss=99_000.0, takeProfits=[120_000.0]),
             "stop-on-wrong-side"),
        ):
            pid_d = f"verify-{run}-{expected}"
            snap_before = desk(args.base, cookie) or {}
            room = acc.will_take_an_entry(snap_before, now_ms=int(time.time() * 1000))
            if not room.ok:
                print(f"NOT RUN  {label}\n        {room.detail}")
                print("        `accountGate` reaches this limit before the rule "
                      "under test, so the desk answers risk-blocked and proves "
                      "nothing here. Clear the test desk's book, or wait out "
                      "the window, then re-run. The harness will do neither "
                      "for you.")
                failed.append(f"{label}: could not be run against a full book")
                blockers.append(f"{label}: {room.blocker}")
                continue
            held = acc.count_positions(snap_before)
            status, body = post(args.base, token, "/api/engine/proposal",
                                {"proposal": proposal(desk_id, pid_d, **over)})
            answer = acc.read_answer(status, body)
            snap_after = desk(args.base, cookie) or {}
            held_after = acc.count_positions(snap_after)
            verdict = acc.judge_desk_rejection(
                answer, proposal_id=pid_d, expected_reason=expected,
                positions_before=held if held is not None else -1,
                positions_after=held_after if held_after is not None else -2,
                snapshot=snap_after)
            say(label, verdict, status)
            if verdict.ok:
                say(f"   the desk's own record agrees: {expected}",
                    acc.judge_record(snap_after, proposal_id=pid_d, expected_kind="rejected",
                                     expected_reason=expected), status)

    # ----------------------------------------------------------------- D3
    # A genuine risk limit, not a validation rule. The precondition is read
    # rather than created: the harness never edits the desk's limits, because
    # a test that arranges its own result proves only that it can edit.
    snap_r3 = desk(args.base, cookie) or {}
    ready = acc.at_position_ceiling(snap_r3)
    if not ready.ok:
        print(f"NOT RUN  D3 the position ceiling refuses a further entry\n"
              f"        {ready.detail}")
        print("        The precondition is production's own sum: positions on "
              "the SELECTED account, Pending excluded, plus positionsPerSetup, "
              "against the effective maxOpenPositions after overrides.")
        print("        Set that ceiling on the test desk to the number of "
              "positions the selected account already holds, then re-run. The "
              "harness will not change it for you.")
        if args.only == "d3":
            # The operator asked for this phase specifically, so a ceiling
            # that will not bind is a failure of the preparation, not a
            # phase that was never meant to run here.
            failed.append("D3 could not be run: the ceiling would not bind")
            blockers.append(f"D3: {ready.blocker}")
        else:
            skipped.append("D3 the position ceiling refuses a further entry: "
                           "needs its own run against a tightened desk "
                           "(--only d3); this phase needs the room D3 forbids")
    else:
        pid_r3 = f"verify-{run}-ceiling"
        held = acc.count_positions(snap_r3)
        # Built once and kept. The desk fingerprints the whole proposal, not
        # its id, and `proposal()` stamps createdAt and expiresAt from the
        # clock -- so calling it again for the retry would send a DIFFERENT
        # proposal wearing the same name, and the ledger would rightly answer
        # idempotency-conflict instead of replaying the decision.
        ceiling_body = proposal(desk_id, pid_r3, entryType="limit",
                                entryPrice=lv["entry"], stopLoss=lv["stop"],
                                takeProfits=[lv["target"]])
        status, body = post(args.base, token, "/api/engine/proposal",
                            {"proposal": ceiling_body})
        first_r3 = acc.read_answer(status, body)
        snap_r3_after = desk(args.base, cookie) or {}
        d3 = acc.judge_risk_control_rejection(
            first_r3, snap_r3_after, proposal_id=pid_r3,
            expected_control="max-open-positions",
            positions_before=held if held is not None else -1,
            positions_after=acc.count_positions(snap_r3_after)
            if acc.count_positions(snap_r3_after) is not None else -2)
        say("D3 a genuine risk limit (max-open-positions) refuses the entry", d3, status)

        if d3.ok:
            # The journal is a separate store with a separate write, so it is
            # asserted separately. `engine.last` holds one decision and is
            # overwritten by the next proposal; it is not evidence that the
            # operator's own record of this refusal exists.
            say("D3a the refusal is in the operator's journal, named and once",
                acc.judge_journalled_rejection(
                    snap_r3_after, proposal_id=pid_r3,
                    expected_reason="risk-blocked",
                    expected_control="max-open-positions"),
                0)

            # The same request again -- not a new proposal with the same id.
            # The identity is asserted here rather than only in the unit
            # tests, because the defect this guards against is an edit that
            # rebuilds the payload, and that would otherwise surface as a
            # confusing failure two steps further on.
            retry_body = acc.replay_of(ceiling_body)
            say("D3b the retry resends the original payload, field for field",
                acc.judge_identical_payload(ceiling_body, retry_body), 0)
            status, body = post(args.base, token, "/api/engine/proposal",
                                {"proposal": retry_body})
            retry_r3 = acc.read_answer(status, body)
            snap_r3_retry = desk(args.base, cookie) or {}
            held_retry = acc.count_positions(snap_r3_retry)
            say("D3c the retry replays the refusal and opens nothing",
                acc.judge_rejection_retry(
                    first_r3, retry_r3, proposal_id=pid_r3,
                    positions_before=acc.count_positions(snap_r3_after)
                    if acc.count_positions(snap_r3_after) is not None else -1,
                    positions_after=held_retry if held_retry is not None else -2),
                status)
            say("D3d the retry wrote no second journal entry",
                acc.judge_journal_unchanged_by_retry(
                    snap_r3_after, snap_r3_retry, proposal_id=pid_r3),
                0)

    # ------------------------------------------------------------------ G
    if not args.g:
        print("\nSkipped (pass --g; it waits out the engine's absence window):")
        print("  G  an absent engine opens nothing, open positions keep being managed")
        return report()

    wait = args.g_wait
    print(f"\nG  stopping contact for {wait}s to cross the absence threshold "
          f"({acc.ENGINE_STALE_SECONDS * 2}s). Stop the Python agent NOW.")
    status, body = post(args.base, token, "/api/engine/poll",
                        {"agentVersion": "verify", "state": "idle", "startedAt": 0,
                         "deskId": desk_id})
    snap_live = desk(args.base, cookie) or {}
    say("G1 the bound desk sees a connected engine",
        acc.judge_connectivity(snap_live, now_ms=int(time.time() * 1000), expected="connected"),
        status)

    # Master 03.4. G3 needs a position that can actually reach a close while
    # the engine is away, and the book will not supply one: the entries the
    # main phase opens carry a take-profit 1.5% out, which gold does not
    # travel in four minutes. So one position is opened here on purpose with
    # its target a few tenths above the mark.
    #
    # Nothing about it is special pleading. It is an ordinary proposal through
    # the ordinary route, admitted by the ordinary gates; the only thing
    # chosen is where its take-profit sits, which is the proposing engine's to
    # choose. The desk closes it, or does not, entirely on its own.
    watch: list = []
    if args.g_tp > 0:
        ready = acc.will_take_an_entry(snap_live, now_ms=int(time.time() * 1000))
        mid_now = acc.live_mid(snap_live)
        # The desk opens a long at the ask, not the mid. Pricing from the mid
        # spent most of the offset on the half-spread and had the deployed
        # desk refuse the proposal as invalid-take-profit; see
        # ENTRY_DRIFT_MARGIN in acceptance.py.
        side_now = acc.entry_side(snap_live)
        if not ready.ok or side_now is None:
            why = (ready.detail if not ready.ok
                   else "the desk's feed is not quoting a tradeable ask")
            print(f"NOT RUN  G3a-G3d a position that closes during the outage\n"
                  f"         {why}")
            skipped.append("G3a-G3d: no position could be opened to close")
        else:
            pid_c = f"verify-{run}-outage-close"
            before_open = acc.open_tickets(snap_live)
            held_c = acc.count_positions(snap_live) or 0
            status, body = post(args.base, token, "/api/engine/proposal",
                                {"proposal": proposal(desk_id, pid_c,
                                                      entryType="market",
                                                      stopLoss=side_now * 0.99,
                                                      takeProfits=[
                                                          acc.take_profit_for(
                                                              side_now, args.g_tp)])})
            snap_live = desk(args.base, cookie) or snap_live
            held_c_after = acc.count_positions(snap_live)
            say("G0 a position is opened for the outage to close",
                acc.judge_acceptance(acc.read_answer(status, body), proposal_id=pid_c,
                                     positions_before=held_c,
                                     positions_after=held_c_after
                                     if held_c_after is not None else held_c),
                status)
            watch = sorted(acc.open_tickets(snap_live) - before_open, key=str)
            print(f"         target {acc.take_profit_for(side_now, args.g_tp):.2f}, "
                  f"ask {side_now:.2f}, mid {mid_now:.2f}; "
                  f"watching ticket(s) {', '.join(str(t) for t in watch) or 'none'}")

    held_before = acc.count_positions(snap_live) or 0
    # The journal as it stood when the episode began. Without it, "logged
    # once" is counted across the desk's whole history, and a test desk that
    # has been through earlier outages today reads as one that floods.
    journal_before = snap_live.get("journal")
    began_ms = int(time.time() * 1000)
    time.sleep(wait)

    snap_gone = desk(args.base, cookie) or {}
    now_ms = int(time.time() * 1000)
    say("G2 the engine is absent, nothing opened, the episode logged once",
        acc.judge_absence(snap_gone, now_ms=now_ms, positions_before=held_before,
                          journal_before=journal_before), 0)
    say("G3 the desk kept managing the book it already held",
        acc.judge_positions_managed(snap_live, snap_gone), 0)

    # Master 03.4: the half of G3 that Master 03.3.3 could not show. Holding a
    # book through an outage was proved then; closing one through it was not,
    # because nothing closed in the window.
    closed_through = acc.judge_closed_while_absent(
        snap_live, snap_gone, outage_began_ms=began_ms)
    say("G3a a held position reached its close with the engine absent",
        closed_through, 0)
    if closed_through.ok:
        shut = sorted(acc.open_tickets(snap_live) - acc.open_tickets(snap_gone), key=str)
        say("G3b the closed trade is in history under its own ticket",
            acc.judge_closure_history(snap_gone, shut), 0)
        say("G3c the journal records the closure once",
            acc.judge_closure_journalled(snap_gone, journal_before, shut), 0)
        say("G3d nothing was duplicated by the outage",
            acc.judge_no_duplicate_book(snap_live, snap_gone), 0)
    else:
        # Not a failure of the desk. The market did not travel far enough
        # inside the window, so the evidence simply is not there, and saying
        # so is the whole point of reporting a blocker rather than a pass.
        print("NOT RUN  G3b-G3d the closure could not be inspected\n"
              f"         {closed_through.detail}")
        skipped.append("G3b-G3d: nothing closed inside the outage window")

    # Master 03.3. Before it, this was an observation: the desk had no
    # connectivity gate on admission, so a proposal arriving during an outage
    # was judged on its merits. It is now a refusal with a reason of its own,
    # and this asserts it rather than watching it.
    pid_g = f"verify-{run}-absent"
    held_gone = acc.count_positions(snap_gone)
    status, body = post(args.base, token, "/api/engine/proposal",
                        {"proposal": proposal(desk_id, pid_g, entryType="limit",
                                              entryPrice=lv["entry"],
                                              stopLoss=lv["stop"],
                                              takeProfits=[lv["target"]])})
    snap_after = desk(args.base, cookie) or {}
    say("G4 a proposal from an absent engine is refused, opening nothing",
        acc.judge_connectivity_rejection(
            acc.read_answer(status, body), proposal_id=pid_g,
            positions_before=held_gone if held_gone is not None else -1,
            positions_after=acc.count_positions(snap_after)
            if acc.count_positions(snap_after) is not None else -2),
        status)
    say("G4a the connectivity refusal is in the operator's journal",
        acc.judge_journalled_rejection(
            snap_after, proposal_id=pid_g, expected_reason="engine-not-connected"),
        0)
    if acc.last_record(snap_after):
        say("   the desk's own record agrees: engine-not-connected",
            acc.judge_record(snap_after, proposal_id=pid_g, expected_kind="rejected",
                             expected_reason="engine-not-connected"), 0)

    # Recovery: contact resumes, and the desk takes proposals again.
    post(args.base, token, "/api/engine/poll",
         {"agentVersion": "verify", "state": "idle", "startedAt": 0, "deskId": desk_id})
    snap_back = desk(args.base, cookie) or {}
    say("G5 the engine reconnects and the desk sees it",
        acc.judge_recovery(snap_back, now_ms=int(time.time() * 1000)), 0)

    pid_r = f"verify-{run}-recovered"
    ready = acc.will_take_an_entry(snap_back, now_ms=int(time.time() * 1000))
    if not ready.ok:
        print(f"NOT RUN  G6 normal proposal processing has recovered\n"
              f"        {ready.detail}")
        print("        G6 asks whether proposals are ACCEPTED again after the "
              "outage, which needs a desk that would accept one. Clear the "
              "test desk's book, or wait out the window, then re-run.")
        failed.append("G6 could not be run: the desk would refuse any entry")
        blockers.append(f"G6: {ready.blocker}")
        return report()

    held = acc.count_positions(snap_back) or 0
    status, body = post(args.base, token, "/api/engine/proposal",
                        {"proposal": proposal(desk_id, pid_r, entryType="limit",
                                              entryPrice=lv["entry"],
                                              stopLoss=lv["stop"],
                                              takeProfits=[lv["target"]])})
    snap_final = desk(args.base, cookie) or {}
    say("G6 normal proposal processing has recovered",
        acc.judge_acceptance(acc.read_answer(status, body), proposal_id=pid_r,
                             positions_before=held,
                             positions_after=acc.count_positions(snap_final) or held),
        status)

    return report()


def g3_only(args, *, token: str, desk_id: str, run: str, cookie: str,
            send=None, read=None, nap=None) -> int:
    """
    Master 03.4.1. The outage sequence, run on its own.

    Why it exists. On a bound desk every other acceptance test submits a
    proposal, and an accepted one spends the account's risk budget. Master
    03.4's run opened positions through A, D1 and D2 before G3 began, and by
    the time G0 asked for the one position the outage was meant to close,
    the desk had spent its daily loss limit and refused everything. Running
    the whole suite to reach its last test is what made that last test
    unreachable.

    What it does differently, besides running less:

      * It checks the three day-stopping halts BEFORE sending anything.
        `will_take_an_entry` does not, and said yes to the desk that refused
        every proposal in Master 03.4. A blocker reported here costs nothing;
        the same blocker discovered by sending a proposal costs an entry.
      * It opens exactly one position, G0, and says so before it does.
      * It drops G6. G5 already establishes that the desk sees the engine
        again, by reading the desk, and opening another position to prove a
        thing already proved is budget spent for nothing.
      * It sends no heartbeat between the start of the outage and G5. The
        poll is the only thing that records contact, so one sent in between
        would end the outage it is measuring.

    `send`, `read` and `nap` are injected so the sequence can be driven by a
    test without a network or a four-minute wait.
    """
    send = send or (lambda path, payload: post(args.base, token, path, payload))
    read = read or (lambda: desk(args.base, cookie))
    nap = nap or time.sleep

    now = lambda: int(time.time() * 1000)

    # Checked here as well as in the argument contract: this is the function
    # that sends, and an offset inside the price's own noise buys a refusal
    # with the single proposal the mode is allowed.
    offset = acc.judge_entry_offset(args.g_tp)
    if not offset.ok:
        print(f"BLOCKED  the take-profit offset is not worth sending\n"
              f"         {offset.detail}")
        blockers.append(f"g3-only: {offset.blocker}")
        skipped.append("G1-G5: the run was refused before it read the desk")
        return report()

    snap = read()

    # Connectivity is deliberately NOT required here. The harness's own G1
    # poll is the only thing recording contact during this test, so a
    # preflight that demanded a connected engine before polling could never
    # be satisfied. It is established by G1 and asserted there, below, before
    # anything is proposed.
    pre = acc.judge_g3_preconditions(snap, now_ms=now(), require_connected=False)
    if not pre.ok:
        print(f"BLOCKED  g3-only preconditions are not met\n         {pre.detail}")
        if pre.blocker in ("daily-loss", "max-drawdown", "consecutive-losses"):
            print("         This is the desk's own risk control, working. The "
                  "harness will not raise a limit to get past it.")
        blockers.append(f"g3-only: {pre.blocker}")
        skipped.append("G1-G5: the desk could not start the outage sequence")
        return report()

    mid = acc.live_mid(snap)
    # The desk opens a long at the ASK, so that -- not the mid -- is what the
    # take-profit has to clear. See ENTRY_DRIFT_MARGIN in acceptance.py for
    # the run that established this the expensive way.
    side = acc.entry_side(snap)
    target = acc.take_profit_for(side, args.g_tp) if side is not None else None
    wait = args.g_wait
    print("plan   g3-only, in order:")
    print("         G1  confirm the desk sees a connected engine")
    print(f"         G0  submit ONE market proposal, take-profit "
          f"{target:.2f} against an ask of {side:.2f} (mid {mid:.2f})"
          if target is not None else
          "         G0  submit ONE market proposal (price read at send time)")
    print(f"         --  stop contact for {wait}s, crossing the "
          f"{acc.ENGINE_STALE_SECONDS * 2}s absence threshold")
    print("         G2  no new position opens while the engine is absent")
    print("         G3  the desk keeps managing the book it already holds")
    print("         G3a the held position reaches its close during the outage")
    print("         G3b/c/d history, journal and no duplication")
    print("         G4  a proposal from an absent engine is refused")
    print("         G5  the desk sees the engine again (read only; no G6 entry)")
    print(f"       {pre.detail}")
    print(f"\nG  stopping contact for {wait}s after G0. Stop the Python agent NOW.\n")

    status, _ = send("/api/engine/poll",
                     {"agentVersion": "verify", "state": "idle", "startedAt": 0,
                      "deskId": desk_id})
    snap = read() or snap
    contact = acc.judge_connectivity(snap, now_ms=now(), expected="connected")
    say("G1 the bound desk sees a connected engine", contact, status)
    if not contact.ok:
        # Without contact there is no outage to create: the engine is already
        # absent, and G2 would be measuring a state it did not cause.
        print("BLOCKED  the desk does not see the engine even after a poll, so "
              "there is\n         no contact for the outage to interrupt.")
        blockers.append(f"G1: {contact.blocker}")
        skipped.append("G0-G5: contact could not be established to interrupt")
        return report()

    # G0. The one deliberate entry. An ordinary proposal through the ordinary
    # route; the only thing chosen is where the take-profit sits, which is the
    # proposing engine's to choose. The desk admits it, or does not, on its own.
    pid_open = f"verify-{run}-g3-open"
    before_open = acc.open_tickets(snap)
    held_before = acc.count_positions(snap) or 0

    # Read the quote as late as possible. Everything between this read and
    # the desk resolving the entry is drift the target has to absorb, so the
    # gap is kept to one network round trip rather than the length of G1.
    snap = read() or snap
    side = acc.entry_side(snap)
    if side is None:
        print("BLOCKED  the feed stopped quoting a tradeable ask before G0; "
              "there is\n         no entry to price a take-profit against.")
        blockers.append("G0: no-tradeable-quote")
        skipped.append("G2-G5: no position was opened for the outage to close")
        return report()
    target = acc.take_profit_for(side, args.g_tp)
    print(f"         pricing off the ask {side:.2f}, target {target:.2f} "
          f"(+{args.g_tp})")
    status, body = send("/api/engine/proposal",
                        {"proposal": proposal(desk_id, pid_open, entryType="market",
                                              stopLoss=side * 0.99,
                                              takeProfits=[target])})
    snap_open = read() or snap
    held_after = acc.count_positions(snap_open)
    opened = acc.judge_acceptance(acc.read_answer(status, body), proposal_id=pid_open,
                                  positions_before=held_before,
                                  positions_after=held_after
                                  if held_after is not None else held_before)
    say("G0 one position is opened for the outage to close", opened, status)
    watch = sorted(acc.open_tickets(snap_open) - before_open, key=str)
    print(f"         watching ticket(s) {', '.join(str(t) for t in watch) or 'none'}")

    # A refused G0 ends the run. Trying again with different numbers would be
    # the harness negotiating with a risk control, which is the one thing it
    # must never do.
    if not opened.ok:
        origin = acc.refusal_origin(opened.blocker)
        if origin == "harness":
            print("BLOCKED  HARNESS DEFECT, not a desk finding. The desk refused "
                  f"{opened.blocker!r}\n         because this harness computed a "
                  "price it could not accept. Nothing is\n         proved about "
                  "the desk by this run; fix the pricing and run it again.")
        else:
            print("BLOCKED  the desk refused the one proposal g3-only is allowed "
                  "to send.\n         No alternative will be tried: a harness "
                  "that retries until something is accepted is not testing the "
                  "desk.")
        blockers.append(f"G0 [{origin}]: {opened.blocker}")
        skipped.append("G2-G5: no position was opened for the outage to close")
        return report()

    journal_before = snap_open.get("journal")
    began = datetime.now(timezone.utc)
    began_ms = int(began.timestamp() * 1000)
    print(f"         outage begins {began.strftime('%H:%M:%SZ')}; "
          f"no heartbeat will be sent until G5")
    nap(wait)

    snap_gone = read() or {}
    ended = datetime.now(timezone.utc)
    print(f"         outage window closed {ended.strftime('%H:%M:%SZ')}")
    say("G2 the engine is absent, nothing opened, the episode logged once",
        acc.judge_absence(snap_gone, now_ms=now(), positions_before=held_before + 1,
                          journal_before=journal_before), 0)
    say("G3 the desk kept managing the book it already held",
        acc.judge_positions_managed(snap_open, snap_gone), 0)

    # Strict since Master 03.4.4: the close must land after the desk would
    # have marked the engine absent, not merely inside the window.
    closed_through = acc.judge_closed_while_absent(
        snap_open, snap_gone, outage_began_ms=began_ms)
    say("G3a a held position reached its close with the engine absent",
        closed_through, 0)
    if closed_through.ok:
        shut = sorted(acc.open_tickets(snap_open) - acc.open_tickets(snap_gone), key=str)
        say("G3b the closed trade is in history under its own ticket",
            acc.judge_closure_history(snap_gone, shut), 0)
        say("G3c the journal records the closure once",
            acc.judge_closure_journalled(snap_gone, journal_before, shut), 0)
        say("G3d nothing was duplicated by the outage",
            acc.judge_no_duplicate_book(snap_open, snap_gone), 0)
    else:
        print("NOT RUN  G3b-G3d the closure could not be inspected\n"
              f"         {closed_through.detail}")
        skipped.append("G3b-G3d: nothing closed inside the outage window")

    # G4's probe is a proposal, and it is meant to be refused. It opens
    # nothing by design, and the judgement asserts that it opened nothing.
    lv = acc.price_levels(mid)
    pid_absent = f"verify-{run}-g3-absent"
    held_gone = acc.count_positions(snap_gone)
    status, body = send("/api/engine/proposal",
                        {"proposal": proposal(desk_id, pid_absent, entryType="limit",
                                              entryPrice=lv["entry"], stopLoss=lv["stop"],
                                              takeProfits=[lv["target"]])})
    snap_after = read() or {}
    say("G4 a proposal from an absent engine is refused, opening nothing",
        acc.judge_connectivity_rejection(
            acc.read_answer(status, body), proposal_id=pid_absent,
            positions_before=held_gone if held_gone is not None else -1,
            positions_after=acc.count_positions(snap_after)
            if acc.count_positions(snap_after) is not None else -2), status)
    say("G4a the connectivity refusal is in the operator's journal",
        acc.judge_journalled_rejection(
            snap_after, proposal_id=pid_absent,
            expected_reason="engine-not-connected"), 0)

    # G5 only. Reconnection is a property of the desk's view, which reading it
    # establishes; G6 would open another position to say the same thing.
    send("/api/engine/poll",
         {"agentVersion": "verify", "state": "idle", "startedAt": 0, "deskId": desk_id})
    snap_back = read() or {}
    say("G5 the engine reconnects and the desk sees it",
        acc.judge_recovery(snap_back, now_ms=now()), 0)
    print("         G6 is deliberately not run here: it opens a position to "
          "prove what G5 just read.")

    return report()


def report() -> int:
    print(f"\n{len(passed)} passed, {len(failed)} failed")
    for f in failed:
        print(f"  FAILED: {f}")
    for b in blockers:
        print(f"  BLOCKER: {b}")
    for k in skipped:
        print(f"  N/A: {k}")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
