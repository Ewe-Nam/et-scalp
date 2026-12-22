# Strategy rules and data requirements

What the built-in strategies do, what each configuration field means, and what
data they need. **Paper trading only.** Nothing here reaches a broker, and
nothing here is a claim that a rule is profitable. The thresholds were not
fitted to any data. What they did on historical gold prices is in the
[04G.1 and 04G.2 report](MASTER-04G.1-04G.2-COMBINED-REPORT.md).

Code: `src/lib/strategy/` (`rules.ts`, `parameters.ts`, `sessions.ts`,
`market-data.ts`, `decision.ts`, `defaults.ts`), called from
`src/lib/sim/signals.ts`. The economic calendar is in `src/lib/news/`.

> **Retired (Master 05.1).** Momentum pullback, mean reversion and breakout may
> not open positions on the desk. The rules below are kept for research and the
> replay. Approval lives only in `src/lib/strategy/approvals.ts`, which approves
> nothing. See the
> [05.1 report](MASTER-05.1-STRATEGY-RETIREMENT-ENFORCEMENT-REPORT.md).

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
| `newsBlackout` | While on, an entry needs a current economic calendar and no relevant event inside its window. **Without a calendar, no automated entry is taken.** While off, **entries have no protection from news**; each one is recorded with `newsBlackout: false` and `newsProtection: none`. See below. |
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

A new strategy profile starts with **Tokyo, London and New York**. An entry may
be considered while any selected session is open, so by default that is 00:00 to
22:00 UTC in winter and 00:00 to 21:00 in summer, Monday to Friday. Each session
can be added or removed on its own. The default applies when a profile is
created; stored profiles and assignments keep the sessions they have.

Sessions control new entries only. A position already open is managed, and
closed, at any hour.

### Scheduled news

The desk reads the calendar itself, before it decides, and asks the same
question for built-in entries and engine proposals. Open positions are not
affected by the answer.

| Reason | Meaning |
|---|---|
| `news-event-blackout` | A relevant event is inside its window. |
| `news-feed-unavailable` | No calendar: no credentials, refused, limited, timed out or unreachable. |
| `news-feed-stale` | The last good calendar is more than 20 minutes old. |
| `news-data-invalid` | The provider's answer, or the saved policy, is not usable. |
| `news-coverage-incomplete` | The calendar does not reach across the window around now, or a weekday in it has no events at all. |

Which events matter is one policy for the whole desk, on the strategy page. The
starting policy, `proposed-news-1`, is **approved for paper evaluation only and
has not been validated** against past events:

| Setting | Value |
|---|---|
| Impact | High. An event with no rating counts as well. |
| Window | From 30 minutes before to 30 minutes after. Start included, end excluded. |
| Gold | USD, JPY and CNY. An event that names no currency counts. |
| Any other symbol | Every currency |
| No confirmed time | The event's whole UTC day, plus the window on each side |

The provider is Financial Modeling Prep's Economic Data Releases Calendar, read
only by the server. **No key is set, so blackout currently refuses every
entry.** What access and licence it needs is in the
[04G.4 report](MASTER-04G.4-FMP-ECONOMIC-CALENDAR-INTEGRATION-REPORT.md). To
connect it, add `FMP_API_KEY` to `secrets.required` in `cloudflare.config.ts`,
and set it in `.dev.vars` locally and as a Worker secret when deployed.

FMP sends no identifier, cancellation, "time not confirmed" mark or update
time. So a moved or withdrawn event is noticed only at the next refresh, at
most five minutes later, and an impact other than Low, Medium or High counts as
unrated.

## Data requirements

| Data | Source | Refused when |
|---|---|---|
| Price | OANDA practice quotes, top of book | missing; no bid or no ask; crossed, zero or undated; finer than the instrument's stated precision; over 20 s old; marked not tradeable; or the feed is failing |
| Spread | The same quote, ask minus bid, to 0.1 point | missing on a live feed, or above the limit. 55.1 is above 55 |
| Candles | OANDA practice, mid prices, 400 bars | missing; malformed or out of order; fewer than the rule needs (up to 115); newest completed bar overdue by more than 60 s; the two newest bars not adjacent |
| News events | FMP calendar, not connected | blackout is on and the calendar is missing, stale, invalid or incomplete |

- The forming bar is never read.
- Older gaps are counted and recorded, not filled. OANDA omits bars with no
  ticks, so a gap is not proof of missing data.
- Candles are labelled `live` or `simulated`, and must match the feed pricing
  the desk. A desk on simulated prices has no candle history, so its built-in
  strategies take no entries.

A gold point is 0.01, so 55 points is $0.55. OANDA's own "pip" for gold is also
0.01; the desk's is 0.10.

## How paper orders are filled

`src/lib/sim/execution.ts` prices every simulated order, for the desk and for
the historical replay. The model is `paper-exec-1`.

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

In a replay the order of prices inside a one-minute bar is unknown. The bar is
read as open, then the worse extreme for that position, then the better, then
close. A stop crossed inside a bar fills at its level plus slippage; one crossed
between bars fills at the next open.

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
