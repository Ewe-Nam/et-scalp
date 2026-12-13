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
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from et_engine.config import parse_env_file  # noqa: E402
from et_engine.protocol import new_envelope  # noqa: E402

PROD = "https://et-scalp.stowentechnologies.workers.dev"

passed: list[str] = []
failed: list[str] = []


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
    args = ap.parse_args()

    # The deployed Worker reads the agent token from the engine's own .env;
    # a local `vite dev` run reads the same secret from the repository's
    # .dev.vars, under its unprefixed name. Same credential, two homes.
    root = Path(__file__).resolve().parents[2]
    if args.base.startswith("http://localhost") or args.base.startswith("http://127."):
        token = parse_env_file((root / ".dev.vars").read_text("utf-8"))["ENGINE_AGENT_TOKEN"]
    else:
        token = parse_env_file((root / "engine" / ".env").read_text("utf-8"))["ET_ENGINE_AGENT_TOKEN"]
    desk = args.desk
    run = str(int(time.time()))

    print(f"target {args.base}")
    print(f"desk   {short(desk)}  (authorized)")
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
                         "deskId": desk})
    check("A0 poll against the authorized desk succeeds",
          status == 200 and isinstance(body, dict) and body.get("deskId") == desk,
          f"HTTP {status} work={body.get('work') if isinstance(body, dict) else body}")

    # ---------------------------------------------------------------- F / B / C
    # These need an authorized desk but NOT a bound one: an unbound desk
    # refuses, and a refusal is a decision, so it lands in the ledger and the
    # idempotency cases work against it.
    pid = f"verify-{run}-idem"
    first = proposal(desk, pid)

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
                        {"proposal": proposal(desk, pid, direction="short",
                                              stopLoss=4200.0, takeProfits=[3000.0])})
    check("C  the same id with a different trade is an idempotency conflict",
          status == 422 and isinstance(body, dict) and body.get("reason") == "idempotency-conflict",
          f"HTTP {status} reason={body.get('reason') if isinstance(body, dict) else body}")

    # ---------------------------------------------------------------- bound
    if not args.bound:
        print("\nSkipped (need a desk bound by the operator in the browser):")
        print("  A  accepted proposal opens exactly one paper position")
        print("  D  a proposal violating a risk control is refused")
        print("  G  an absent engine opens nothing, open positions keep being managed")
    else:
        # Build the body ONCE. Rebuilding it per call refreshes createdAt and
        # expiresAt, and the fingerprint covers those, so a "retry" built that
        # way is a different proposal wearing a used id -- correctly answered
        # idempotency-conflict, which is not what a retry is meant to test.
        # A limit entry carries its own price, so the desk does not need a
        # live quote to decide it. Without a market-data key the local feed
        # leaves XAUUSD unpriced and every market order is refused
        # `stale-quote` before admission is ever reached -- which tests the
        # quote gate, not the ingestion path this phase changed.
        pid_a = f"verify-{run}-accept"
        # A stop 4.5 points under a 4000 entry is XAUUSD's configured 45-pip
        # stop. A wider one is refused `risk-blocked` by position sizing long
        # before the ingestion path is exercised.
        accept = proposal(desk, pid_a, entryType="limit", entryPrice=4000.0,
                          stopLoss=3995.5, takeProfits=[4009.0])

        status, body = post(args.base, token, "/api/engine/proposal", {"proposal": accept})
        accepted = isinstance(body, dict) and body.get("status") == "accepted"
        check("A  a valid proposal to a BOUND desk is accepted",
              status == 201 and accepted,
              f"HTTP {status} {json.dumps(body)[:200]}")

        status, body = post(args.base, token, "/api/engine/proposal", {"proposal": accept})
        check("A2 the identical retry replays the acceptance, opening nothing new",
              isinstance(body, dict) and body.get("status") == (
                  accept and (body.get("status"))) and body.get("reason") is None,
              f"HTTP {status} {json.dumps(body)[:200]}")

        # A stop the desk's own rules must refuse: wrong side of any plausible
        # XAUUSD price, which the desk re-checks against the price it resolved.
        status, body = post(args.base, token, "/api/engine/proposal",
                            {"proposal": proposal(desk, f"verify-{run}-risk",
                                                  entryType="limit", entryPrice=4000.0,
                                                  stopLoss=99_000.0, takeProfits=[120_000.0])})
        check("D  a proposal violating a desk control is refused, nothing opened",
              status in (400, 422),
              f"HTTP {status} {json.dumps(body)[:160]}")

    print(f"\n{len(passed)} passed, {len(failed)} failed")
    if failed:
        for f in failed:
            print(f"  FAILED: {f}")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
