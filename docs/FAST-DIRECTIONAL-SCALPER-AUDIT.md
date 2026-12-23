# Fast Directional Scalper: data and execution audit

23 December 2026. Branch `feature/python-engine-foundation`, audited at `8c790a2`.
Audit only. No code, setting or interval was changed. Nothing was deployed, started or traded.

## Decision

| Question | Answer |
|---|---|
| Start offline strategy research? | **GO, limited.** Existing free data is good enough, and the first step is a cost test that can end the work early |
| Build or activate the strategy? | **NO-GO** |

Three findings drive this:

1. **Cost is the main obstacle.** On the desk's own prices a round trip costs about $0.51 an ounce today. In 2024, gold moved an average of $0.44 in a minute during active hours. At that size, even perfect one-minute calls would not have covered today's cost.
2. **The desk sees a price every few seconds, not every tick.** Holding for minutes is possible. Holding for a few seconds is not realistic.
3. **There is no live Exness feed.** The desk trades on OANDA practice prices. Exness ticks exist only as history files.

The system can run a strategy like this at a slower pace. That is not a reason to build it, and nothing here suggests it would make money.

## 1. Exness MT5 tick data

**There is no Exness MT5 integration.** The repository has a read-only Exness web client (`src/lib/exness/`) that is not configured and has no price-reading function. The Python engine contains no MT5 library and fetches no prices. "MT5" elsewhere is only an account label.

What exists is Exness's public tick archive, already downloaded to the git-ignored `data/` folder. I scanned all 37 files for this audit.

| Check | Result |
|---|---|
| Period on disk | 1 December 2022 to 31 December 2025, 37 months |
| Quotes | 144,329,551 |
| Bid, ask and timestamp on every tick | Yes. No volume, trade side or depth |
| Timestamps | UTC, to the millisecond, with every millisecond value in use |
| Out of order | 0 |
| Missing, crossed or zero prices | 0 |
| Exact duplicates | 92,988 (0.06%), easily removed |
| Different quotes in the same millisecond | 158,725 (0.11%). Their true order can only be taken from file order |
| Gaps over 5 minutes, outside daily and weekend breaks | 12, of which 5 are over 10 minutes |
| Time when the newest quote was over 5 seconds old | 0.1% to 4.0% by month, worst in 2023 |
| Time when it was over 20 seconds old | At most 0.3% in any month |
| Cost and access | Free, no account. The archive runs from August 2015 to this month, checked by file headers only |

**Limitations**

- **The spread is not a real trading spread.** One value, $0.125 and later $0.112, covers at least 93% of quotes in every month except July and August 2024, when the level changed. It will understate costs in fast markets.
- **Prices are described as indicative.** They are not a record of fills. I found no licence text.
- **The quote rate changed a lot.** The typical gap between quotes fell from about 1 second in late 2023 to about 0.03 seconds in late 2025. A rule that counts ticks would mean different things in different years. Rules should use seconds and price distance.
- **Not verified:** whether the archive matches what an Exness terminal shows live, and whether its timestamps are accurate to the millisecond rather than only written that way. Earlier work found no offset from OANDA at one-minute level.
- **MT5 on this computer:** Exness demo history is cached there, but the open terminal is logged in to a different broker, so I did not read through it.

**Enough for development and testing?** Yes in quantity, with one catch. Earlier research has already used 2023 and 2024 heavily, and Masters 10R and 11 also tested ideas on 2025, so 2025 is not fully unseen. The cleanest final test is 2026, which is free in the archive but not downloaded.

## 2. OANDA data

| Data | Available | Use |
|---|---|---|
| Live practice quotes, bid and ask | Yes. This is what the desk trades on | Paper fills |
| One-minute and longer candles, bid and ask | Yes. One-minute bars checked back to 2010 with one sample hour, daily from 2006 | Direction and pullback |
| Five-second candles, bid and ask | Yes, on the account feed too. Checked for one hour in 2023, one in 2024, and today | Closest free history to the desk's own prices |
| Historical ticks | Not offered in the endpoints this project uses | None |

**OANDA has two price series, and only one is the desk's.** This audit found that the account's own feed is OANDA's general feed plus a fixed 28 points of spread, on all 16 days compared. Research must use the account version, or costs will be understated.

Median spread, 07:00 to 20:00 UTC, in points. One point is $0.01. The desk limit is 55.

| Day | General feed | Desk's account feed | Minutes over the limit |
|---|---|---|---|
| 18 January 2023 | 25 | 53 | 2% |
| 17 July 2024 | 39 | 67 | 100% |
| 14 January 2026 | 93 | 121 | 100% |
| 15 July 2026 | 61 | 89 | 100% |
| 18 November 2026 | 45 | 73 | 98% |
| 9 December 2026 | 13 | 41 | 5% |
| 22 December 2026 | 13 | 41 | 0% |

The spread is currently inside the limit, but it was not on the 2026 days I sampled through November. If it widens again, the desk will correctly refuse almost every entry. These are single sample days, not a full study.

**Can OANDA candles supplement Exness ticks?** Yes, for three jobs: confirming direction on a second source, supplying a realistic spread for stress tests, and filling history gaps for context. They must stay labelled as OANDA. They are not Exness prices, and a candle does not show the order of prices inside it.

## 3. Current execution path

```
OANDA practice REST quote
  -> Durable Object tick: read quotes, then candles
  -> manage open positions (stop, targets, break-even/trailing, time limit)
  -> entries: built-in rule (none exist), or an engine proposal
  -> gates: eligibility, halts, strategy approval, limits, quote, spread, exposure
  -> simulated fill -> save desk -> write journal -> next alarm 2.5 s later
```

### Configured intervals

| Item | Setting | Where |
|---|---|---|
| Trading loop | 2.5 s **after** the previous tick finishes | `src/lib/desk/bot.ts:55`, `:501` |
| Quote cache | 5 s | `src/lib/quotes/server.ts:14` |
| Quote and candle timeout | 5 s each, one after the other | `quotes/server.ts:21`, `quotes/candles.ts:115` |
| One-minute candle reuse | Up to 30 s, or 2 s after the next bar closes if sooner | `quotes/candles.ts:28` |
| Five-minute candle reuse | Up to 90 s, same rule | `quotes/candles.ts:28` |
| Retry after a failed candle read | 15 s | `quotes/candles.ts:116` |
| Oldest quote accepted for a trade | 20 s | `quotes/types.ts:73` |
| Python engine poll | 30 s | `src/app/api/engine/poll/route.ts:43` |
| Engine counted as disconnected | 120 s | `src/lib/engine/types.ts:344` |
| Longest proposal life | 600 s | `src/lib/engine/types.ts:347` |
| Browser refresh | 2.5 s | `src/lib/store/useDeskSync.ts:19` |

### An engine proposal, step by step

1. **Python** fetches no market data and generates no signals. It can send a proposal at any time, so the 30-second poll does not delay one, but it must have checked in within 120 seconds.
2. **The Worker** checks the signature, clock and one-time code in the database, validates the proposal, then checks the engine's permission for that desk.
3. **The Durable Object** claims the proposal id and decides, in one uninterrupted step.
4. **The price used is the last one the desk stored.** No fresh quote is requested. It must be under 20 seconds old.
5. **The fill** is simulated at ask or bid plus 5 points. The position and its stop are saved together.
6. **The journal** is written before the engine gets its answer.

### Controls

- **Spread:** 55 points for gold, checked on every entry. A strategy can set a tighter limit, not a looser one.
- **Slippage:** a fixed assumption of 5 points on market entries, stops and time exits. Nothing in the project has measured it. The "maximum slippage" setting is stored and displayed but does not block an entry.
- **Exits:** checked only when the desk ticks. A price that touches a target and reverses between ticks is missed. A stop found crossed fills at the worse of its level and the current price.
- **Python cannot manage or close positions.**

## 4. Latency: measured, configured and unknown

### Measured today

From this laptop, about 14:48 to 15:00 UTC, a normal market.

| Measurement | Median | 95% within | Samples |
|---|---|---|---|
| OANDA quote request, first run | 0.28 s | 0.59 s | 35, plus 1 failure |
| OANDA quote request, second run | 0.51 s | 0.76 s | 90 |
| OANDA one-minute candle request | 0.55 s | 0.62 s | 9 |
| Age of the quote on arrival, second run | 0.57 s | 1.5 s | 90 |
| Time between new OANDA quotes seen, second run | 0.64 s | 1.6 s | 73 |
| Desk calculation, 1 open position | 0.00003 s | below 0.0001 s | 4,500 |
| Desk calculation, 20 open positions | 0.0005 s | below 0.001 s | 4,500 |
| Laptop to deployed Worker, new connection, public login page | about 0.8 s | 3.1 s worst | 10 |

Quote ages are corrected for this laptop's clock, which is 5.1 seconds behind OANDA's, and are accurate to about a quarter of a second. The failed read stalled that run because my test had no timeout. The desk has one.

### Derived, not measured

| Delay | Estimate | Reason |
|---|---|---|
| Time between desk ticks | About 3 to 3.5 s | 2.5 s plus fetching and saving |
| Time between fresh prices, cache not working | About 3 to 3.5 s | One read per tick |
| Time between fresh prices, cache working | About 5 to 8 s | Some ticks reuse the old quote |
| Worst normal price age when a stop is checked | About 6 s | Cached quote plus its age on arrival |

**The quote cache may do nothing in production.** Cloudflare's documentation says this cache has no effect on `workers.dev` addresses, and the app is served from one. If so, the live desk is faster than the code suggests, but makes a request on every tick. I could not confirm this without running the bot.

### Not measured

Tick duration, database time and proposal time on the deployed Worker. The production journal holds 17 old simulated fills, but none recorded a quote age.

### Where the delay comes from

| Delay | Type |
|---|---|
| Network trip to OANDA, 0.3 to 0.6 s | Inherent |
| OANDA's own quote rate | Inherent |
| 2.5 s loop, 5 s cache, 30 s engine poll | Configurable |
| Stops checked only on ticks | Needs a streaming feed |
| Proposals priced from the stored quote | Needs a code change |
| Python deciding from outside the desk | Architectural, and unnecessary for this strategy |

## 5. Can it hold for seconds to minutes?

| Holding time | Supported? |
|---|---|
| Under 15 seconds | **No.** Only a few price checks would happen, and costs exceed the usual move |
| 15 to 60 seconds | **Marginal.** Entry and exit are each uncertain by several seconds |
| 1 to 10 minutes | **Yes, mechanically** |

### Movement compared with cost

Exness midpoints in 2023 and 2024, 07:00 to 20:00 UTC. This measures the size of moves in either direction. No strategy was tested.

| Horizon | Average move 2023 | Average move 2024 | 2024 moves larger than $0.21 | Larger than $0.51 |
|---|---|---|---|---|
| 5 s | $0.08 | $0.13 | 20% | 3% |
| 10 s | $0.12 | $0.18 | 31% | 6% |
| 30 s | $0.22 | $0.31 | 51% | 18% |
| 1 min | $0.32 | $0.44 | 63% | 30% |
| 2 min | $0.46 | $0.62 | 73% | 44% |
| 5 min | $0.72 | $0.99 | 83% | 61% |

$0.21 is the archive's Exness spread plus slippage both ways. $0.51 is the desk's current OANDA spread plus the same slippage.

As a rough guide, for trades held a fixed time where wins and losses are the same size, this is how often the direction must be right just to break even at 2024 movement:

| Horizon | At $0.21 | At $0.51 |
|---|---|---|
| 1 min | 74% | Not possible |
| 2 min | 67% | 91% |
| 5 min | 61% | 76% |

Stops and targets change this shape but do not remove the cost. Gold may move more now than in 2024, which would help. I did not measure price movement in 2025 or 2026, to keep them as unseen as possible.

A price delay also matters. In 2.5 seconds, gold in 2024 moved $0.06 or more about half the time, so entries taken after movement resumes will usually be later and worse than they look on a chart.

## 6. Reusable parts

| Need | Existing part |
|---|---|
| M5 direction: bullish, bearish or neutral | `trendOf` in `src/lib/strategy/rules.ts` already builds five-minute bars from one-minute bars and returns up, down or none |
| M1 bars, completed only, with gap and staleness checks | `src/lib/strategy/market-data.ts` |
| A place for one M1 rule, buys and sells mirrored | `src/lib/strategy/entry-rules.ts`, currently empty |
| Refusal when unclear | "No setup" and "ambiguous setup" already refuse |
| Entry gates and strategy approval | `src/lib/sim/admit.ts`, `strategy/approvals.ts` |
| One position at a time | Existing limits, all set to 1. The default opens **2** orders per setup, so this must be set |
| Immediate stop, targets, trailing | `src/lib/sim/engine.ts` |
| Time exit | Exists, set in minutes and checked on ticks |
| Costs and fill records | `src/lib/sim/execution.ts` |
| Tick file reader | `research/master10r/exness.py` |

**Would complicate this strategy, so leave out:** Python in the live path, partial-profit ladders, several orders per setup, several symbols, extra indicators, a second trading loop, and anything from the retired strategies.

## 7. Missing parts and blockers

### Missing

| Gap | Size |
|---|---|
| The pullback and resume rule itself | Small, but only after research |
| Tick-level confirmation. The desk keeps only the latest quote, with no short history | Medium |
| Momentum-failure and reversal exits. Position management sees only the current price, not candles or recent quotes | Medium |
| Streaming prices | Medium |
| Candle loading when the desk is bound to the Python engine. It is switched off in that mode | Avoided by not using Python live |
| Recorded timing for each tick and fill | Small |

### Genuine blockers

1. **No evidence of an edge.** Masters 05 to 14 found no rule that held up after costs, including short-horizon direction tests.
2. **Cost against movement,** as shown above.
3. **No live Exness prices.** A result on Exness history does not carry over to a desk trading on OANDA at more than three times the archive's spread.
4. **No trustworthy historical Exness spread,** so real cost there is unknown.
5. **No strategy is approved.** The retirement guard correctly refuses all entries.

### To check, not a technical blocker

The app flags trades closed within 15 seconds of entry as tick-scalping, and its default minimum hold is 90 seconds. Both are warnings only. Some providers restrict very short trades, so the account's own terms need reading before any use beyond this paper desk.

## 8. Smallest suitable architecture

Only if research passes, and only with separate approval:

1. **Keep the Durable Object as the only loop.** It decides entries and exits. Python is used offline for research only.
2. **One rule in `entry-rules.ts`,** on one-minute bars, with direction from the existing five-minute trend function.
3. **A short in-memory list of recent quotes** to confirm that movement has resumed. Losing it on a restart must mean no entry.
4. **Two extra exit reasons** in the existing position step: momentum failure and reversal. The protective stop stays first.
5. **Fresh prices.** First test the simple loop as it is. Add OANDA's streaming prices only if research shows seconds matter. It uses the existing provider and account, but a stream must reconnect safely and will keep the Durable Object active, which counts toward Cloudflare usage.
6. **Every existing guard stays,** including the 55-point limit, 20-second quote rule, loss limits and approval list.

## 9. Free research and validation plan

Each step must pass before the next begins.

| Step | Work | Stop if |
|---|---|---|
| 1. Fix the rules | Write one definition of direction, pullback, resumption and each exit, with at most a few settings, before viewing results | The rule needs many settings |
| 2. Cost test, 2023 | Measure the average move after the entry signal, before costs | It is below $0.21 at every holding time up to 10 minutes |
| 3. Realistic replay, 2023 | Replay ticks as the desk would see them: a price every 3 s and again every 8 s, and exits only on those checks | Results depend on perfect timing |
| 4. Cost stress | Charge the archive spread, then the desk's OANDA spread for the same minute, with 5 and 10 points of slippage. Apply the 55-point limit | It fails at the OANDA cost, or the limit removes nearly all trades |
| 5. Confirm, 2024 | Run once with nothing changed | It does not repeat |
| 6. Second source | Repeat on OANDA five-second account candles, labelled as OANDA | The two disagree |
| 7. Final test | Run once on 2025, then once on 2026 | Either fails |

- **Comparisons:** random entries with the same timing and exits, and the reverse of each signal.
- **Report together:** average result per trade with its uncertainty, drawdown, number of trades, results by month and session, and worst losing run. No win rate on its own.
- **No synthetic ticks** as evidence.
- **2026 data** is about 75 to 125 MB a month and free. Downloading it needs your approval at step 7. A few December 2026 prices were opened in Master 09, and this audit read some 2026 spreads.

Passing all seven steps would justify a proposal for a paper build, not live trading.

## 10. GO / NO-GO

**GO for steps 1 and 2 only.** The tick data is clean, large and free, and step 2 is a cheap way to find out whether the idea can survive its costs. I would expect it to fail more often than not, given the earlier studies and the cost figures.

**NO-GO for implementation, activation or any change to intervals.** The architecture could support a version that holds for minutes, but that is not evidence that it should be built.

## Limits of this audit

- Live timings cover a few minutes of one afternoon from one laptop, not the deployed Worker or a busy news period.
- OANDA spreads use sample days, and exclude evenings and overnight hours.
- Movement figures use midpoints from 2023 and 2024 only.
- The application test suite was not rerun, because no code changed.

## Sources

- [Cloudflare: Cache API has no effect on `workers.dev`](https://developers.cloudflare.com/r2/examples/cache-api/)
- [Cloudflare: Durable Object lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)
- [OANDA: pricing endpoints, including the stream](https://developer.oanda.com/rest-live-v20/pricing-ep)
- [Exness: tick history](https://www.exness.com/tick-history/)
- Earlier project reports: Masters 09, 10R, 11, 13 and 14 in this folder
