# Master 04H: market data and realistic paper execution

**Status: complete, for review.** Paper trading only. Nothing was deployed and
no desk was started.

- **Paper results were too good.** The desk filled its own strategies at the mid
  price and stops exactly at their level, so it never paid the spread. It now
  buys at the ask, sells at the bid and adds 5 points of assumed slippage.
- **With costs charged, all three strategies lose in the historical replay.**
  This phase improves the measurement, not the strategies.
- **The 55-point limit is unchanged.** Whether gold gets under it depends on the
  month far more than the session: about half of minutes over the last 20
  weekdays of data, about 1 in 500 in 2025.
- **An outage could open a trade on an invented price.** An engine proposal
  received while OANDA was failing was priced from the desk's modelled prices.
  Fixed.

## Commits

| | |
|---|---|
| Branch | `feature/python-engine-foundation` |
| Starting commit | `64021d8b1000e566cbc2a17ddddfc3176205bd3e` |
| Code commit | `b12a5fbf5e6c8d05a80be91a522f0dabe09e7c3a` |
| Final commit | The one that adds this report, directly after the code commit |
| `main` | `9c10f729666a0f50688585b1b0dafae23582196d`, unchanged |

## Starting state

The tree was clean. The 04G, 04G.1/04G.2, 04G.3 and 04G.4 reports were read.
`approved-paper-1` is active, new profiles start with Tokyo, London and New York,
the limit is 55 points, and no news provider is connected. No prerequisite was
incomplete.

**News.** Nothing was added or changed. The operator's controls are:

- **Pause or Stop** on the desk ends new entries. Open positions are still
  managed. Close-all closes them.
- **News blackout**, per strategy profile or account assignment. While it is on
  and no calendar is connected, every automated entry is refused. New profiles
  start with it on. To trade while stopping by hand for news, the operator must
  turn it off, and then nothing automatic protects entries from news.

## What kind of evidence supports each claim

| Evidence | What it covers |
|---|---|
| Actual provider testing | OANDA's practice API, read-only: instruments, prices and candles through the desk's own code, run from Node |
| Historical data | One-minute gold bid and ask from OANDA practice, 2023-01 to 2026-12-18 |
| Unit-tested | Fill prices, costs, desk behaviour in an outage, spread statistics. Invented prices |
| Mocked integration | The quote loader against a stubbed OANDA: errors, bad prices, timeout |
| Not verified | See [Not verified](#not-verified) |

## Market-data audit

| Question | Finding |
|---|---|
| Source | OANDA v20 **practice** account, `XAU_USD` |
| Live or delayed | Updating in real time: 26 different ticks in 26 reads over 45 seconds. It is a practice feed. Whether a funded account sees the same prices was not checked |
| Candles | Mid prices, UTC epoch milliseconds, 400 bars, 1m, 5m and 15m. Actual reads: 399 usable, 1 forming, none malformed |
| Forming bar | Marked by OANDA, and never used for a decision |
| Gaps | Counted, never filled. The 600 missing 5m intervals in one read are consistent with a weekend and daily closes; a gap is not proof of lost data |
| Precision | Gold 3 decimals. The desk's point is 0.01, so 55 points is $0.55 |
| Age | Quotes cached 5 s, refused after 20 s. Candles cached 30, 90 or 240 s by timeframe |
| Clock | OANDA's timestamps ran about 2 to 3 s ahead of this laptop |
| Rate limits | A 429 is recognised and reported. There is no extra back-off beyond the normal refresh |
| Bitcoin | Not offered on this account, so `BTCUSD` stays unsupported |

### Defects found and fixed

| Before | Now |
|---|---|
| In an outage, engine proposals were priced from modelled prices | Refused, `market-data-unavailable` |
| Built-in entries filled at the mid | Ask for a long, bid for a short |
| Stops filled at their level even if the market was beyond it | Filled at the market |
| An engine limit or stop filled at the price it named, wherever the market was | Refused with `price-not-reached` unless the market is there |
| A missing bid or ask was replaced by OANDA's closeout price. For gold that spread was 475 points against 41 | Refused, `quote-side-missing` |
| Spread rounded to a whole point, so 55.4 passed a limit of 55 | Compared to 0.1 point |
| Malformed candles were dropped silently | The series is refused, `candles-malformed` |
| Price requests had no timeout | 5 seconds |
| A bad timestamp far in the future counted as fresh | Refused |
| Positions at real prices could be closed at modelled ones | Held, `quote-source-mismatch` |

## Gold spread by session

One-minute opening bid and ask, in points. "All" is 2023-01 to 2026-12-18; the last
20 and 5 weekdays end on 2026-12-18. The "Overlap" is London and New York. Percentiles are nearest-rank. The
overlap minutes are also counted in London and in New York. Hours follow each
city's local time.

| Period | Session | Samples | Median | Mean | p75 | p90 | p95 | Min | Max | Above 55 |
|---|---|---|---|---|---|---|---|---|---|---|
| All | Tokyo | 552857 | 71 | 78.6 | 92 | 111 | 124 | 39 | 1028 | 86.1% |
| All | London | 552898 | 69 | 75.9 | 88 | 104 | 115 | 41 | 859 | 84.1% |
| All | New York | 546995 | 70 | 77.0 | 89 | 107 | 120 | 36 | 1028 | 84.5% |
| All | Overlap | 250186 | 70 | 76.7 | 89 | 106 | 118 | 41 | 750 | 84.2% |
| 2023 | Tokyo | 138729 | 55.6 | 56.7 | 59 | 63 | 65 | 46.1 | 259 | 51.8% |
| 2023 | London | 138780 | 54.2 | 56.0 | 59 | 61 | 63 | 46.1 | 405.2 | 44.2% |
| 2023 | New York | 137082 | 54.2 | 56.3 | 59 | 62 | 64 | 46.1 | 528 | 45.2% |
| 2023 | Overlap | 62580 | 54 | 56.2 | 59 | 62 | 63 | 46.1 | 405.2 | 43.9% |
| 2024 | Tokyo | 139849 | 66 | 66.5 | 70 | 73 | 78 | 46 | 528 | 97.9% |
| 2024 | London | 139860 | 66 | 65.9 | 69 | 73 | 76 | 46 | 528 | 97.9% |
| 2024 | New York | 138387 | 66 | 66.7 | 70 | 74 | 77 | 46 | 528 | 98.1% |
| 2024 | Overlap | 63300 | 66 | 66.2 | 69 | 73 | 76 | 46 | 528 | 98.0% |
| 2025 | Tokyo | 139279 | 92 | 95.6 | 105 | 118 | 127 | 46 | 528 | 99.8% |
| 2025 | London | 139272 | 88 | 91.6 | 99 | 111 | 121 | 46 | 528 | 99.8% |
| 2025 | New York | 137912 | 89 | 92.4 | 101 | 114 | 124 | 46 | 528 | 99.7% |
| 2025 | Overlap | 63120 | 89 | 91.9 | 100 | 112 | 123 | 46 | 528 | 99.7% |
| 2026 | Tokyo | 135000 | 91 | 96.2 | 110 | 131 | 147 | 39 | 1028 | 95.1% |
| 2026 | London | 134986 | 87 | 90.7 | 102 | 121 | 135 | 41 | 859 | 94.6% |
| 2026 | New York | 133614 | 89 | 93.1 | 106 | 126 | 139 | 36 | 1028 | 95.0% |
| 2026 | Overlap | 61186 | 89 | 92.8 | 104 | 124 | 139 | 41 | 750 | 95.0% |
| 2026 Q4 | Tokyo | 30780 | 74 | 71.5 | 83 | 91 | 96 | 39 | 154 | 81.5% |
| 2026 Q4 | London | 30780 | 71 | 68.2 | 79 | 86 | 90 | 41 | 418 | 79.4% |
| 2026 Q4 | New York | 30494 | 71 | 69.0 | 79 | 87 | 91 | 36 | 418 | 80.3% |
| 2026 Q4 | Overlap | 13980 | 72 | 69.7 | 80 | 88 | 92 | 41 | 418 | 80.7% |
| Last 20 weekdays | Tokyo | 10800 | 60 | 63.3 | 81 | 91 | 97 | 39 | 154 | 54.2% |
| Last 20 weekdays | London | 10800 | 54 | 59.7 | 77 | 86 | 91 | 41 | 273 | 49.6% |
| Last 20 weekdays | New York | 10515 | 55 | 60.0 | 76 | 87 | 93 | 36 | 382 | 49.8% |
| Last 20 weekdays | Overlap | 4800 | 57 | 60.8 | 77 | 88 | 94 | 41 | 273 | 50.5% |
| Last 5 weekdays | Tokyo | 2700 | 41 | 45.4 | 48 | 55 | 61 | 41 | 80 | 10.0% |
| Last 5 weekdays | London | 2700 | 41 | 42.3 | 42 | 46 | 49 | 41 | 118 | 1.0% |
| Last 5 weekdays | New York | 2700 | 41 | 42.6 | 42 | 46 | 50 | 41 | 208 | 1.5% |
| Last 5 weekdays | Overlap | 1200 | 41 | 42.5 | 42 | 46 | 49 | 41 | 118 | 1.1% |

A sample taken today through the desk's own quote code, every 5 seconds:

2026-12-22, 06:10 to 06:25 UTC, Tokyo session: 168 reads, no failures, 168 different
ticks. Median 41, mean 42.2, p75 42, p90 46, p95 47, minimum 41, maximum 51, none above 55.
Fifteen quiet minutes, so it shows the feed works rather than what spreads usually
are. London and New York were not sampled live.

### Is 55 points practical?

The answer is nearly the same in every session:

- **2023:** borderline. 44% to 52% of minutes were above it.
- **2024 and 2025:** no. 98% to almost 100% were above it.
- **2026 to 18 December:** mostly no, about 95% above. It eased late in the year:
  about 80% above in the fourth quarter, and 50% to 54% in the last 20 weekdays.
- **14 to 18 December:** yes. 10% above in Tokyo, and 1% to 2% elsewhere.

Tokyo is a little wider than the others in most periods. So the limit works in calm,
narrow conditions like the last week measured and refuses most entries
otherwise. One week does not show that this will last.

## How fills are priced

`src/lib/sim/execution.ts` prices orders for both the desk and the replay.

| Order | Long | Short | Slippage |
|---|---|---|---|
| Entry | Ask | Bid | 5 points worse |
| Stop, time limit, manual close | Bid | Ask | 5 points worse |
| Target | Its level, once the bid reaches it | Its level, once the ask reaches it | None |

- **Spread is charged once**, by using both sides. Nothing subtracts it again.
- **Slippage of 5 points is an assumption.** Nothing here has measured it.
- **No latency is added.** Each fill records the age of the quote it used, at most
  20 seconds.
- **Every fill is traceable.** The journal keeps the bid, ask, time, side, level,
  slippage and model name, and the exit adds the spread and slippage cost.
- **No usable quote, no fill**, including a manual close. The position stays open
  and the journal says why.

**In the replay**, the order of prices inside a one-minute bar is unknown. Each bar
is read as open, worst extreme for the position, best extreme, close. If both
the stop and a target could have been hit, the stop is taken. These are not
precise intrabar fills.

## Desk and replay compared

| | Shared code | Difference |
|---|---|---|
| Entry and exit side, spread, slippage | Yes | None with the desk's settings |
| Stops and targets | Yes | The desk sees a price every few seconds; the replay sees four per minute |
| Completed candles, sessions, strategy settings, risk checks | Yes | None |
| News blackout | Yes | Off in the replay: there is no historical calendar |
| Account balance | | Fixed at 10,000 in these runs, so a losing run does not stop early |

## Backtest: before and after

Gold, 5m signals on one-minute bid and ask, 2023-01 to 2026-12-18, sensitivity
5, Tokyo, London and New York together. **Simulated. R is the amount risked per
trade.** "Before 04H" is the old pricing with the new, unrounded spread check.

| Strategy | Desk pricing | Trades | Win rate | Profit factor | Net USD | Average R [95%] | Max drawdown |
|---|---|---|---|---|---|---|---|
| Momentum pullback | Before 04H | 2,671 | 54.2% | 0.94 | -3,549 | -0.013 [-0.033, 0.006] | 5,745 |
| | Bid/ask only | 2,669 | 41.9% | 0.54 | -34,406 | -0.130 [-0.151, -0.110] | 34,558 |
| | **Now** | 2,668 | 40.4% | 0.49 | **-39,874** | -0.151 [-0.171, -0.130] | 39,874 |
| Mean reversion | Before 04H | 808 | 56.3% | 0.86 | -2,617 | -0.033 [-0.071, 0.005] | 3,123 |
| | Bid/ask only | 809 | 42.0% | 0.48 | -12,871 | -0.161 [-0.202, -0.119] | 13,109 |
| | **Now** | 809 | 39.9% | 0.44 | **-14,469** | -0.181 [-0.223, -0.139] | 14,689 |
| Breakout | Before 04H | 1,798 | 59.3% | 1.05 | 2,082 | 0.012 [-0.015, 0.038] | 2,285 |
| | Bid/ask only | 1,802 | 48.7% | 0.65 | -18,179 | -0.102 [-0.129, -0.074] | 19,574 |
| | **Now** | 1,802 | 46.7% | 0.58 | **-23,343** | -0.131 [-0.158, -0.103] | 24,463 |

- **No improvement is claimed.** The same signals look far worse once they pay
  for their trades.
- **The spread is most of the cost**: 32,772 of it for momentum pullback, against
  5,567 of assumed slippage. The result does not hang on the slippage figure.
- **The limit does not rescue them.** These trades all met it. With it lifted in a
  separate run, all three also lose, at -0.178 to -0.201 R per trade.
- **Most trades are from 2023 and 2024**, when more minutes were under the limit.
  2025 supplied 77 of the 5,279.

**Earlier reports stand.** The 04G.1 and 04G.2 replays already used bid and ask,
so only the live paper desk was flattered. Re-running 99 of those
runs on the new code gave the same trades, within 2 cents each, except where the old
rounding let in spreads of 55.1 to 55.5. Lifting the limit gave identical trades.

## When data fails

| Situation | New entries | Open positions |
|---|---|---|
| Feed failing | Refused, `market-data-unavailable`, with the provider's error kind | Held at the last price |
| One symbol without a price | Refused by name: `quote-missing`, `quote-side-missing`, `quote-invalid`, `quote-precision`, `quote-stale`, `quote-untradeable` | That symbol held, the rest managed |
| Bad or short candles | Refused: `candles-malformed`, `candles-stale`, `candle-gap` and others | Managed normally |
| Spread above the limit | Refused, `spread-too-wide` | Managed normally |

Refusals are journalled against the account. A held position is reported once
after 60 seconds and once when it recovers. While it is held, **its stop is not
being checked**; when prices return, a crossed stop fills at the first real
price. The Durable Object still makes every decision, and there is no second
loop.

## Tests

| Check | Result |
|---|---|
| Vitest | 1,473 passed, 0 failed (1,414 before) |
| Engine pytest | 528 passed (527 before) |
| TypeScript | 0 errors |
| Production build | Complete |
| Deliberate breakages | 18 of 18 caught, such as swapping sides or charging the spread twice |

The existing A2, A3, A4 and 04G suites are part of these runs.

**Existing tests changed**, each because this brief changes the behaviour:

| Test | Change |
|---|---|
| Two stop tests in `sim/engine.test.ts` | A gapped stop now fills at the market. The rest of the file runs with no spread or slippage, so its levels stand |
| Two entry tests in `sim/signals.test.ts` | Entry at the ask plus slippage, marked at the bid |
| Two market-entry tests in `desk/engine.test.ts` | 5 points of slippage |
| Limit proposal in `desk/engine.test.ts` | It asserted a fill away from the market. Now asserts the refusal |
| Stale feed in `desk/reduce.test.ts` | Entries are now refused aloud, not silently |
| Manual close in `desk/reduce.test.ts` | Needs a quote, and fills at the bid |
| Desk and replay comparison in `backtest.test.ts` | Uses the desk's new pricing |

The deployed-desk check, `verify_deployed.py`, now sends market orders in tests A,
D1 and G6, because its old limits relied on the fill that was removed. It was
**not run**: it needs a deployment.

## Not verified

- The new code inside a real Durable Object. Desk tests run its logic directly.
- The changed Trades page wording and two new CSV columns, in a browser.
- OANDA's behaviour under a real outage or rate limit. Those were stubbed.
- Real slippage, or whether practice prices match a funded account.
- Commission, swaps, partial fills and broker rejections. None are modelled.

**Existing positions.** On a desk with open paper positions, the first tick after
an upgrade marks them at the closing side, so their open result drops by about
half a spread. Trades closed earlier keep their old, flattering results, so
history from before and after should not be compared.

## Not changed

Strategy thresholds, sensitivity, the 55-point limit, risk limits, provider
eligibility, account permissions and the news blackout. No calendar, MT5 or
Exness work, no broker orders, no new dependency.

## Reproduce

`npx tsx scripts/backtest.ts spreads`, `run <strategy> <variant>` and `compare`.
`npx tsx scripts/check-feed.ts 15` samples the practice feed, read-only. The
OANDA data itself is not in the repository.

- One-minute data SHA-256: `4ba67613b66fca3fb9fed1e4507b4d01ff50eca651164d0adfb1f238dbcf9d99`
- Comparison result hash: `b820511cb5a20cf44066ffeb47b5a25bfcb8ee614ff31caef77fd2886384a4c9`
