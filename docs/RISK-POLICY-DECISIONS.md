# Risk policy decisions

Operator decisions on the risk-control questions Master 03.4 §8.3 raised and
deliberately did not answer, and since then on Master 27's and 28's. D1 and D2
were implemented in Master 27, D3 and D4 in Master 28; §"Implementation status" has the details.

Paper trading only. Nothing here authorises live execution.

---

## D1 — The daily loss limit resets at 00:00

**Decided 2026-12-15 by the account owner.** Supersedes Master 03.4 §8.3
recommendation 4, which proposed leaving the rolling window alone.

### What the build did before Master 27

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
| 1 | What `maxDrawdownPct` measures — lifetime or windowed | **part decided** — it now also covers open losses (D3). The closed-trade half is still lifetime, and whether it should be is open |
| 2 | An operator-visible drawdown reset, if lifetime | **open** |
| 3 | Approving the numbers themselves (250, 8%) | **open** — both are shipped defaults from `src/lib/mock/seed.ts`, not approved figures |
| 4 | The daily window | **decided** — calendar day, resetting at 00:00 UTC |
| 5 | Whether the consecutive-loss streak resets with it | **decided** — no. It keeps its own 24 hours (D4) |

---

## D2 — The risk setting covers the whole setup

**Decided 2026-12-27 by the account owner**, when Master 27 found the documents
disagreed. The setting is named "risk per trade", and the removed replay defined
a trade as the whole setup. But the desk gave every order the full setting, and
Master 05's baseline was measured that way (about 99 USD on 0.5% of 10,000).

- A setup's orders share the setting equally. 0.5% of 10,000 over two orders is
  25 USD each.
- Each order rounds down to 0.01 lots, so together they never exceed it. If a
  share cannot buy 0.01 lots, the setup is refused.
- A fixed lot names a size, not a risk, so it is not shared.
- The percentages themselves were not changed. Every desk with more than one
  order per setup now risks less than before.
- An operator's edit may not take one order past its current share. Smaller sizes
  and tighter stops are always accepted.

There is still no limit on total open risk across setups, accounts or the desk.
None is documented, and none was added. Master 28 measures it, and §"Open: a limit
on total open risk" below says what a limit would need.

---

## D3 — The drawdown limit also counts open losses

**Decided 2026-12-27 by the account owner**, in the Master 28 brief.

Equity is the balance plus everything open. The desk keeps its highest value for
each account, in the same stored state as the positions, so a restart keeps it.

| Figure | What it is | Blocks entries? |
|---|---|---|
| Closed-trade drawdown | Largest fall of closed equity from its peak, whole history | **Yes**, as before |
| Equity drawdown now | How far equity is below its peak at this moment | **Yes**, new, same limit |
| Worst equity drawdown | The furthest it has been since recording began | No, for information |

- The new check uses the fall **as it is now**, so an open loss that recovers does
  not block the account for good. Once a loss is closed, the closed-trade figure
  keeps it for good, as before.
- An open profit that is given back is a fall from the peak too.
- Money added or taken out by editing the balance moves the peak with it.
- The first reading starts from the highest closed equity. Open losses from before
  Master 28 were never stored and cannot be recovered.
- The percentage limit itself was not changed.

---

## D4 — The losing streak keeps its own 24 hours

**Confirmed 2026-12-27, Master 28.** The behaviour was already right and was not
changed. The threshold was not changed either.

- Completed positions are read in the order they closed.
- A winning position clears the streak. A result of exactly zero does not: it
  counts as a loss.
- Parts of one position are one result. A position still partly open is not one.
- A loss stops counting 24 hours after it closed. Midnight does not clear it.
- It is worked out from the stored closings each time, so a restart changes nothing.

---

## Open: a limit on total open risk

**Not decided. No limit exists and no value is suggested here.** The desk now shows
the figure: what every open position and waiting order would still lose at its stop.

If a limit is wanted, the recommendation is:

- One desk-wide setting, a percentage of the desk's combined equity, with no default.
  Until the owner enters a value it stays off, and says so.
- Measured from current prices to the stops, all accounts added together, waiting
  orders included, with the new setup's own risk on top.
- Checked in the same locked step as the six-position limit, so proposals arriving
  together cannot both use the same room.
- If any position's risk is unknown, or the accounts use different currencies,
  refuse new entries.

---

## Implementation status

**D1 and D2 implemented 2026-12-27, Master 27. D3 and D4, Master 28.** An open loss counts in full on
every day it is open, and a closed one on the day it closes. A halt already in
force stays until the operator presses Run, as before.

### Before that

D1 was settled on 2026-12-15 and deferred until the Master 03.4.2 deployed G3 acceptance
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
