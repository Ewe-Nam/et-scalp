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

Each judgement lives in `et_engine.acceptance`, which is pure and has its own
unit tests. The A2 assertion this script carried until Master 03.2.1 compared
a response with itself and could not fail; that is the reason for the split.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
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
    ap.add_argument("--g-wait", dest="g_wait", type=int, default=260,
                    help="Seconds of silence before G reads the desk. Default 260.")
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
    # These need an authorized desk but NOT a bound one: an unbound desk
    # refuses, and a refusal is a decision, so it lands in the ledger and the
    # idempotency cases work against it.
    pid = f"verify-{run}-idem"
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
    accept_body = proposal(desk_id, pid_a, entryType="limit", entryPrice=4000.0,
                           stopLoss=3995.5, takeProfits=[4009.0])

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
    status, body = post(args.base, token, "/api/engine/proposal", {"proposal": accept_body})
    retry = acc.read_answer(status, body)
    snap_r = desk(args.base, cookie) or {}
    after_retry = acc.count_positions(snap_r)
    say("A2 the identical retry replays the acceptance, opening nothing new",
        acc.judge_retry(first, retry, proposal_id=pid_a,
                        positions_before=before_retry if before_retry is not None else -1,
                        positions_after=after_retry if after_retry is not None else -2),
        status)

    # ------------------------------------------------------------------ D
    # Each D names the exact control it is aiming at. An unrelated refusal is
    # reported as a blocker, never counted as a pass: a proposal turned away
    # on the way to a control proves nothing about that control.
    for label, over, expected in (
        ("D1 a take-profit on the wrong side is refused by the desk",
         dict(entryType="limit", entryPrice=4000.0, stopLoss=3995.5, takeProfits=[3990.0]),
         "invalid-take-profit"),
        ("D2 a stop on the wrong side of the price the DESK resolved is refused",
         dict(entryType="market", entryPrice=None, stopLoss=99_000.0, takeProfits=[120_000.0]),
         "stop-on-wrong-side"),
    ):
        pid_d = f"verify-{run}-{expected}"
        snap_before = desk(args.base, cookie) or {}
        held = acc.count_positions(snap_before)
        status, body = post(args.base, token, "/api/engine/proposal",
                            {"proposal": proposal(desk_id, pid_d, **over)})
        answer = acc.read_answer(status, body)
        snap_after = desk(args.base, cookie) or {}
        held_after = acc.count_positions(snap_after)
        verdict = acc.judge_desk_rejection(
            answer, proposal_id=pid_d, expected_reason=expected,
            positions_before=held if held is not None else -1,
            positions_after=held_after if held_after is not None else -2)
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
        failed.append("D3 could not be run: the ceiling would not bind")
        blockers.append(f"D3: {ready.blocker}")
    else:
        pid_r3 = f"verify-{run}-ceiling"
        held = acc.count_positions(snap_r3)
        # Built once and kept. The desk fingerprints the whole proposal, not
        # its id, and `proposal()` stamps createdAt and expiresAt from the
        # clock -- so calling it again for the retry would send a DIFFERENT
        # proposal wearing the same name, and the ledger would rightly answer
        # idempotency-conflict instead of replaying the decision.
        ceiling_body = proposal(desk_id, pid_r3, entryType="limit",
                                entryPrice=4000.0, stopLoss=3995.5,
                                takeProfits=[4009.0])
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

    held_before = acc.count_positions(snap_live) or 0
    time.sleep(wait)

    snap_gone = desk(args.base, cookie) or {}
    now_ms = int(time.time() * 1000)
    say("G2 the engine is absent, nothing opened, the episode logged once",
        acc.judge_absence(snap_gone, now_ms=now_ms, positions_before=held_before), 0)
    say("G3 the desk kept managing the book it already held",
        acc.judge_positions_managed(snap_live, snap_gone), 0)

    # Master 03.3. Before it, this was an observation: the desk had no
    # connectivity gate on admission, so a proposal arriving during an outage
    # was judged on its merits. It is now a refusal with a reason of its own,
    # and this asserts it rather than watching it.
    pid_g = f"verify-{run}-absent"
    held_gone = acc.count_positions(snap_gone)
    status, body = post(args.base, token, "/api/engine/proposal",
                        {"proposal": proposal(desk_id, pid_g, entryType="limit",
                                              entryPrice=4000.0, stopLoss=3995.5,
                                              takeProfits=[4009.0])})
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
    held = acc.count_positions(snap_back) or 0
    status, body = post(args.base, token, "/api/engine/proposal",
                        {"proposal": proposal(desk_id, pid_r, entryType="limit",
                                              entryPrice=4000.0, stopLoss=3995.5,
                                              takeProfits=[4009.0])})
    snap_final = desk(args.base, cookie) or {}
    say("G6 normal proposal processing has recovered",
        acc.judge_acceptance(acc.read_answer(status, body), proposal_id=pid_r,
                             positions_before=held,
                             positions_after=acc.count_positions(snap_final) or held),
        status)

    return report()


def report() -> int:
    print(f"\n{len(passed)} passed, {len(failed)} failed")
    for f in failed:
        print(f"  FAILED: {f}")
    for b in blockers:
        print(f"  BLOCKER: {b}")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
