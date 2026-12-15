# Risk policy decisions

Operator decisions on the risk-control questions Master 03.4 §8.3 raised and
deliberately did not answer. The code has **not** been changed to match this
file yet; §"Implementation status" below says why, and what must happen first.

Paper trading only. Nothing here authorises live execution.

---

## D1 — The daily loss limit resets at 00:00

**Decided 2026-12-15 by the account owner.** Supersedes Master 03.4 §8.3
recommendation 4, which proposed leaving the rolling window alone.

### What the build does today

`computeMetrics` (src/lib/metrics.ts:67) selects the trades the daily loss is
summed over with a **trailing 24-hour window**:

```ts
const today = closed.filter((t) => now - new Date(t.closedAt).getTime() <= DAY_MS);
```

A trade stops counting exactly 24 hours after it closed, individually. There
is no midnight boundary, no session boundary and no calendar-date check. The
variable is named `today`, which reads like a calendar day and is not one —
that naming is most of why the behaviour looks like a defect when a limit
appears not to clear overnight.

### What was decided

The daily loss limit is a **calendar-day control**. Realised loss accumulates
from 00:00 and the used figure returns to zero at 00:00, regardless of when
the losing trades closed. This matches how prop firms, FundedNext included,
state a daily loss rule, and it gives a blown day a defined end.

### Which 00:00 — UTC

**Decided 2026-12-15 by the account owner: 00:00 UTC.**

| Option | Consequence | |
|---|---|---|
| **UTC** | Deterministic; same boundary for every operator and for the Durable Object, which already works in epoch milliseconds. | **chosen** |
| Broker server time | Matches the firm's own statement of the rule; needs a per-account offset the desk does not store today. | not chosen |
| Operator local time | Most intuitive to read; makes the boundary depend on the browser, so the Worker and the UI can disagree. | not chosen |

What this commits the implementation to:

- The boundary is computed from epoch milliseconds with no timezone
  conversion and no `Date` locale methods, server and client alike, so the
  Worker and the UI cannot disagree about which day a trade fell in.
- The UI must **label** the boundary as UTC wherever it shows the daily
  figure. An operator in a different timezone will otherwise see the limit
  clear at an hour that looks arbitrary, which is the same confusion the
  `today` naming caused.
- If a prop firm later states its daily reset in its own server time, this
  will not match it. That is a known and accepted divergence, not a defect
  to be quietly patched; revisit it as a new decision.

### Consequences to carry into the implementation

- `maxConsecutiveLosses` uses the same `today` set. Whether the streak also
  resets at 00:00, or stays rolling, is a **second decision** — this one does
  not answer it, and silently changing both would be exactly the kind of
  undocumented risk change §8.3 warned about.
- `maxDrawdownPct` is unaffected: it is computed over the entire closed-trade
  history and never decays. It remains the only control that can halt an
  account permanently, and recommendations 1–2 of §8.3 are still open.
- A calendar reset is **looser** than the trailing window near the boundary:
  losses at 23:50 constrain the account for ten minutes rather than a day.
  That is the intended effect of the decision, not an oversight.

### Still open from §8.3

| # | Question | Status |
|---|---|---|
| 1 | What `maxDrawdownPct` measures — lifetime or windowed | **open** |
| 2 | An operator-visible drawdown reset, if lifetime | **open** |
| 3 | Approving the numbers themselves (250, 8%) | **open** — both are shipped defaults from `src/lib/mock/seed.ts`, not approved figures |
| 4 | The daily window | **decided** — calendar day, resetting at 00:00 UTC |
| 5 | Whether the consecutive-loss streak resets with it | **open** — it reads the same `today` set |

---

## Implementation status

**Not implemented.** Both the decision and its timezone are settled, and
the change is still deferred until the Master 03.4.2 deployed G3 acceptance
run has finished.

The reason is not caution about the edit. It is that the test desk is halted
right now on `daily-loss`, and a 00:00 reset would clear that halt
immediately — the losses being counted closed at 13:01–15:00Z yesterday, all
of them before midnight. Making this change now would unblock the acceptance
run by altering the control the run exists to test. Master 03.4.2 §6 forbids
changing risk controls during the run, and §10 forbids modifying desk limits
to force a test to pass; doing it here would also make any subsequent pass
worthless as evidence, because the desk that accepted the proposal would not
be the desk that was assessed.

The run is waiting for the window to clear on its own at 2026-12-15T15:00:09Z.
