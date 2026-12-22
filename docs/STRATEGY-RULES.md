# Strategy rules and data requirements

What the built-in strategies do, what each configuration field means, and what
data they need. **Paper trading only.** Nothing here reaches a broker, and
nothing here is a claim that a rule is profitable. The thresholds were not
fitted to any data. What they did on historical gold prices is in the
[04G.1 report](MASTER-04G.1-PAPER-PARAMETERS-AND-HISTORICAL-VALIDATION-REPORT.md).

Code: `src/lib/strategy/` (`rules.ts`, `parameters.ts`, `sessions.ts`,
`market-data.ts`, `decision.ts`), called from `src/lib/sim/signals.ts`.

## Status of the thresholds

The operator approved the numbers below on 2026-12-22, **for paper-trading
evaluation only**, as `approved-paper-1`. `ACTIVE_PARAMETERS` in `parameters.ts`
points at them, and every decision and journal record carries that name. The
approval does not cover live trading.

A changed number is a new specification: it needs a new `version` and its own
approval. If `ACTIVE_PARAMETERS` were `null`, every built-in entry would be
refused with `parameters-not-approved`.

## The three rules

Written for a buy; a sell is the same rule on the mirrored prices. Only
completed bars are read. "ATR" is the simple average of the last 14 true
ranges. Where two values are given, the first applies at entry sensitivity 1
(selective) and the second at 10 (permissive), linear in between.

| Strategy | The desk's own words | Conditions, all required |
|---|---|---|
| Momentum pullback | "Enters with the prevailing move after a shallow retracement. Needs a clear trend leg, then a pullback that holds above the prior structure." | In the 20 bars before the signal bar: a leg from the lowest low to the highest high of at least **4 → 2 ATR**; since the high, a retracement of at least **20%** and at most **38.2% → 61.8%** of the leg; the pullback low stays above the start of the leg; the signal bar closes up and above the previous bar's high. |
| Mean reversion | "Fades stretched moves back toward a short-term average." | The close is at least **2.5 → 1.5** standard deviations below its **20**-bar average. |
| Breakout | "Takes range breaks and retests once volatility expands." | *Break:* the signal bar closes above the high of the **20** bars before it, with a true range of at least **2.0 → 1.2 ATR**. *Or retest:* such a break within the last **5** bars, no close back inside since, and the signal bar comes within **0.25 ATR** of the level and closes up. |

If the bars satisfy the buy and the sell at once, no entry is taken.

## Configuration fields

| Field | Effect |
|---|---|
| `kind` | Which rule above. |
| `symbols` | Examined in alphabetical order; at most one entry per account per step. The stored order has no effect, because the fingerprint treats symbols as a set. |
| `direction` | A setup on the other side is refused. |
| `timeframe` | Which candles are read: 1m, 5m or 15m. |
| `sessions` | At least one selected session must be open. See below. |
| `customWindow` | Applies in addition to the sessions. **UTC.** May cross midnight. Start included, end excluded. With no session selected, the window applies alone; with neither, there are no entries. |
| `trendFilter` | The higher timeframe (1m→5m, 5m→15m, 15m→1h, built from the same candles) must agree: its close on the setup's side of its 20-bar average, and that average moving the same way. |
| `volatilityFilter` | 14-bar ATR over 50-bar ATR must lie between **0.5** and **2.0**. |
| `spreadLimitPoints` | The tighter of this and the resolved risk rule. On a live feed a missing spread refuses. |
| `cooldownSeconds` | Time since this account's last entry, on any symbol, open or closed. Read from the stored book, so it survives a restart. |
| `newsBlackout` | While on, **no automated entry is taken**, because no news source exists. While off, **entries have no protection from news**; each one is recorded with `newsBlackout: false` and `newsProtection: none`. |
| `entrySensitivity` | Moves the graded thresholds above. Raising it can only loosen the strategy's own entry conditions. |

One entry per account, strategy and symbol for each completed bar.

Direction, sessions, custom window and news blackout also bind **engine
proposals** (`strategy-config-blocked`). The trend and volatility filters do
not: they qualify the built-in rules' own signals.

### Session hours

Not defined anywhere in the repository. The common FX convention is used, in
local time so daylight saving is handled by the time-zone database. Monday to
Friday, local date.

| Session | Hours | Zone |
|---|---|---|
| Sydney | 08:00–17:00 | Australia/Sydney |
| Tokyo | 09:00–18:00 | Asia/Tokyo |
| London | 08:00–17:00 | Europe/London |
| New York | 08:00–17:00 | America/New_York |

## Data requirements

| Data | Source | Refused when |
|---|---|---|
| Price | OANDA practice quotes | missing, over 20 s old, or marked not tradeable |
| Spread | The same quote | missing on a live feed |
| Candles | OANDA practice, mid prices, 400 bars | missing; malformed or out of order; fewer than the rule needs (up to 115); newest completed bar overdue by more than 60 s; the two newest bars not adjacent |
| News events | **None** | always, while blackout is on |

- The forming bar is never read.
- Older gaps are counted and recorded, not filled. OANDA omits bars with no
  ticks, so a gap is not proof of missing data.
- Candles are labelled `live` or `simulated`, and must match the feed pricing
  the desk. A desk on simulated prices has no candle history, so its built-in
  strategies take no entries.

A news source would have to supply each event's scheduled UTC time, the
currencies affected, an impact rating and the time the calendar was fetched,
plus an operator decision on how long to stay out before and after.

## Where decisions are recorded

- **Journal, `order.filled`** for an entry and **`signal.rejected`** for a
  refusal, with account, strategy, assignment, configuration fingerprint,
  parameter version, candle source and close time, each condition, and reason.
  A standing refusal is written once until it changes; a refused setup once per
  bar; never more than one row per symbol per bar interval. "No setup",
  cooldown, an already-used signal and an unpriced symbol are not journalled.
- **The account's loop state, `decisions`**: the latest answer per symbol,
  including the ones the journal leaves out.

An account using a strategy without its own assignment records null for the
assignment and fingerprint, because it has neither.
