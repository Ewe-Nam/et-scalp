# Strategy rules and data requirements

What each configuration field means and what data an entry needs. **Paper
trading only.** Nothing here reaches a broker, and nothing here is a claim of
profit.

Code: `src/lib/strategy/` (`entry-rules.ts`, `rules.ts`, `parameters.ts`, `sessions.ts`,
`market-data.ts`, `decision.ts`, `defaults.ts`), called from
`src/lib/sim/signals.ts`.

> **There are no built-in strategies.** Momentum pullback, mean reversion and
> breakout were retired in Master 05 and their code has been removed. Their exact
> rules are in this file at commit `6d3a5d2`, and their results in the
> [Master 05 report](MASTER-05-STRATEGY-PERFORMANCE-AND-EDGE-REPORT.md).
> Approval lives only in `src/lib/strategy/approvals.ts`, which approves nothing.

## Status of the thresholds

The operator approved the filter values below on 2026-12-22, **for paper-trading
evaluation only**, as `approved-paper-1`. Every decision and journal record
carries that name. A changed number is a new specification: it needs a new
`version` and its own approval. If `ACTIVE_PARAMETERS` were `null`, every
built-in entry would be refused with `parameters-not-approved`.

A rule is written for a buy; a sell is the same rule on the mirrored prices. Only
completed bars are read. If the bars satisfy both at once, no entry is taken.

## Configuration fields

| Field | Effect |
|---|---|
| `kind` | Which rule in `entry-rules.ts`. |
| `symbols` | Examined in alphabetical order; at most one entry per account per step. The stored order has no effect, because the fingerprint treats symbols as a set. |
| `direction` | A setup on the other side is refused. |
| `timeframe` | Which candles are read: 1m, 5m or 15m. |
| `sessions` | At least one selected session must be open. See below. |
| `customWindow` | Applies in addition to the sessions. **UTC.** May cross midnight. Start included, end excluded. With no session selected, the window applies alone; with neither, there are no entries. |
| `trendFilter` | The higher timeframe (1m→5m, 5m→15m, 15m→1h, built from the same candles) must agree: its close on the setup's side of its 20-bar average, and that average moving the same way. |
| `volatilityFilter` | 14-bar ATR over 50-bar ATR must lie between **0.5** and **2.0**. |
| `spreadLimitPoints` | The tighter of this and the resolved risk rule. On a live feed a missing spread refuses. |
| `cooldownSeconds` | Time since this account's last entry, on any symbol, open or closed. Read from the stored book, so it survives a restart. |
| `entrySensitivity` | 1 (selective) to 10 (permissive). Passed to the rule. |

One entry per account, strategy and symbol for each completed bar.

Direction, sessions and custom window also bind **engine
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

A new strategy profile starts with **Tokyo, London and New York**. An entry may
be considered while any selected session is open, so by default that is 00:00 to
22:00 UTC in winter and 00:00 to 21:00 in summer, Monday to Friday. Each session
can be added or removed on its own. The default applies when a profile is
created; stored profiles and assignments keep the sessions they have.

Sessions control new entries only. A position already open is managed, and
closed, at any hour.

### Economic news

The desk reads no news and has no calendar. **Nothing stops an entry around a
scheduled event.** Pause the bot by hand beforehand: Pause stops every new entry,
from the desk's own rules and from the engine, and open positions keep their
stops and targets.

## Data requirements

| Data | Source | Refused when |
|---|---|---|
| Price | OANDA practice quotes, top of book | missing; no bid or no ask; crossed, zero or undated; finer than the instrument's stated precision; over 20 s old; marked not tradeable; or the feed is failing |
| Spread | The same quote, ask minus bid, to 0.1 point | missing on a live feed, or above the limit. 55.1 is above 55 |
| Candles | OANDA practice, mid prices, 400 bars | missing; malformed or out of order; fewer than the rule and filters need; newest completed bar overdue by more than 60 s; the two newest bars not adjacent |

- The forming bar is never read.
- Older gaps are counted and recorded, not filled. OANDA omits bars with no
  ticks, so a gap is not proof of missing data.
- Candles are labelled `live` or `simulated`, and must match the feed pricing
  the desk. A desk on simulated prices has no candle history, so its built-in
  strategies take no entries.

A gold point is 0.01, so 55 points is $0.55. OANDA's own "pip" for gold is also
0.01; the desk's is 0.10.

## How paper orders are filled

`src/lib/sim/execution.ts` prices every simulated order. The model is `paper-exec-1`.

| Order | Long | Short | Slippage |
|---|---|---|---|
| Entry | Ask | Bid | 5 points worse |
| Stop, time limit, manual close | Bid | Ask | 5 points worse |
| Target | Its level, once the bid reaches it | Its level, once the ask reaches it | None |

- **The spread is in the prices.** Nothing subtracts it again. The journal and
  the CSV export state it, and the slippage, as amounts already inside the result.
- **Slippage is an assumption**, not a measurement: a fixed 5 points per market
  order.
- **A stop found crossed** fills at the market, not at its level.
- **If a stop and a target are both reachable, the stop is taken.**
- **No latency is added.** The age of the quote used is recorded on each fill.
- **Without a usable quote nothing fills or is revalued**, by hand or
  automatically. The position stays open at its last valid price and is tagged
  Held; equity that counts it is tagged Last known.
  Until it has a price again, that account opens nothing new. Other accounts
  carry on. After 60 seconds the journal says once that its stop and
  targets are not being checked, and once more when they are again.
- A position priced by the market is never filled on the desk's modelled prices.
- Commission, swaps, partial fills and rejected orders are not modelled.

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
