# XAUUSD short-term movement and execution cost: feasibility

23 December 2026. Branch `feature/python-engine-foundation`, at `378ac97`.
Research only. No code, setting, interval or risk control was changed. Nothing was deployed, started or traded.

## Decision

**NO-GO for directional-signal research on the Fast Directional Scalper, as designed for this desk.**

1. **Moves lasting up to a minute are too small for the desk's costs.** On OANDA prices, holding for 60 seconds covered costs 6% to 12% of the time from one side. Even choosing the better side afterwards, it was 12% to 24%.
2. **Five minutes is the first holding time with real room, and it still asks too much.** At each year's own cost, direction would have to be right about 79% to 94% of the time. With 2025-sized moves and this month's cheaper spread, it is about 65%. Earlier studies here found continuation close to a coin toss.
3. **The cheaper Exness figures do not rescue it.** Costs there look a third to a fifth of OANDA's, but the archive's spread is indicative, and the desk cannot trade on Exness prices.

Movement is not the same as predictability. Buying or selling at every moment loses the full cost on average, however far gold moves.

[Section 9](#9-go--no-go) says what would reopen the question.

## 1. Definitions

| Term | Meaning here |
|---|---|
| Hypothetical entry | One buy and one sell at every sampled second, with no signal and no selection |
| Absolute movement | Size of the midpoint change, ignoring direction. Not tradable |
| Directional displacement | The same change with its sign. Positive is up |
| Buy result | Bid at exit minus ask at entry |
| Sell result | Bid at entry minus ask at exit |
| MFE | Best executable result reached during the hold. A buy is valued at the bid |
| MAE | Worst executable result reached during the hold |
| Available after entry | MFE, or the result at the end, after both sides of the spread |
| Round-trip cost | Spread paid, plus slippage on entry and on a timed or stop exit |
| R | Result divided by the stop distance. Shown for a $1.00 stop as an example, and for the desk's configured $4.50 |

A result **covers costs** when it is above $0.10 after bid and ask pricing, because $0.10 is the assumed slippage. For MFE, the mark is $0.05, since the desk charges no slippage on a target exit.

**Measured:** bid, ask, spread and movement, from each source's own files.
**Assumed:** slippage of 5 points ($0.05) per market order. **Nothing in this project has measured slippage.** Commission and overnight charges are not included.

## 2. Movement by holding period

All figures cover 07:00 to 20:00 UTC. Prices are dollars per ounce.

### Exness archive

36 months, 2023 to 2025, 774 trading days, one entry each second. Absolute movement:

| Hold | 2023 median / top 10% | 2024 median / top 10% | 2025 median / top 10% | 2025 mean |
|---|---|---|---|---|
| 5 s | 0.05 / 0.21 | 0.09 / 0.31 | 0.14 / 0.52 | 0.23 |
| 10 s | 0.09 / 0.29 | 0.13 / 0.41 | 0.20 / 0.72 | 0.32 |
| 15 s | 0.10 / 0.36 | 0.15 / 0.50 | 0.25 / 0.88 | 0.39 |
| 30 s | 0.15 / 0.51 | 0.22 / 0.70 | 0.35 / 1.24 | 0.55 |
| 60 s | 0.22 / 0.72 | 0.31 / 0.98 | 0.50 / 1.75 | 0.77 |
| 2 min | 0.31 / 1.01 | 0.44 / 1.37 | 0.71 / 2.45 | 1.09 |
| 5 min | 0.50 / 1.60 | 0.70 / 2.15 | 1.13 / 3.86 | 1.72 |

### OANDA practice, the desk's own feed

153 sampled weekdays, one a week from 2023 to 2025, five-second bid and ask candles. Absolute movement:

| Hold | 2023 median / top 10% | 2024 median / top 10% | 2025 median / top 10% | 2025 mean |
|---|---|---|---|---|
| 5 s | 0.06 / 0.21 | 0.07 / 0.28 | 0.12 / 0.49 | 0.21 |
| 10 s | 0.09 / 0.30 | 0.11 / 0.39 | 0.18 / 0.70 | 0.31 |
| 15 s | 0.10 / 0.36 | 0.14 / 0.48 | 0.23 / 0.87 | 0.38 |
| 30 s | 0.15 / 0.52 | 0.20 / 0.68 | 0.34 / 1.24 | 0.54 |
| 60 s | 0.22 / 0.72 | 0.30 / 0.95 | 0.49 / 1.74 | 0.77 |
| 2 min | 0.32 / 1.03 | 0.43 / 1.34 | 0.70 / 2.44 | 1.09 |
| 5 min | 0.50 / 1.63 | 0.70 / 2.10 | 1.11 / 3.78 | 1.71 |

The two sources agree on how far gold moves. They differ greatly on what it costs to trade it.

### Direction

There was almost none to collect by default. Gold rose sharply in 2025, yet the average five-minute change was only +$0.02, against an average size of $1.71. Up and down moves were near evenly split: 51% to 49% over five minutes.

### Best and worst point during the hold

Buys in 2025, after both sides of the spread and before slippage. Sells were similar.

| Hold | Exness MFE, median / top 10% | Exness MAE, median | OANDA MFE, median / top 10% | OANDA MAE, median |
|---|---|---|---|---|
| 5 s | -0.01 / 0.36 | -0.21 | -0.76 / -0.45 | -1.00 |
| 10 s | 0.06 / 0.56 | -0.28 | -0.70 / -0.26 | -1.06 |
| 15 s | 0.11 / 0.72 | -0.33 | -0.66 / -0.11 | -1.10 |
| 30 s | 0.22 / 1.08 | -0.44 | -0.56 / 0.24 | -1.20 |
| 60 s | 0.38 / 1.59 | -0.59 | -0.40 / 0.74 | -1.35 |
| 2 min | 0.60 / 2.30 | -0.81 | -0.19 / 1.44 | -1.56 |
| 5 min | 1.04 / 3.70 | -1.24 | 0.24 / 2.80 | -1.98 |

A negative MFE means the trade was never in profit. On OANDA in 2025, a typical buy was never in profit within two minutes.

**In R:** with a $1.00 stop, these figures are already in R. With the $4.50 stop, divide by 4.5: the typical OANDA five-minute best point is 0.05 R, and the typical worst is -0.44 R. MFE is the best moment seen afterwards. It is not a result anyone could plan to get.

## 3. How often movement covers costs

**One side** means always buying or always selling, averaged. **Better side** picks the winner afterwards. It is the most any perfect forecast could reach, and is not evidence that direction can be forecast.

### Exness archive spread plus assumed slippage

| Hold | One side 2023 / 2024 / 2025 | Better side 2023 / 2024 / 2025 |
|---|---|---|
| 5 s | 4 / 9 / 17% | 8 / 19 / 36% |
| 10 s | 8 / 14 / 24% | 16 / 29 / 48% |
| 15 s | 11 / 18 / 27% | 22 / 36 / 55% |
| 30 s | 17 / 24 / 33% | 35 / 49 / 66% |
| 60 s | 24 / 31 / 38% | 49 / 62 / 76% |
| 2 min | 30 / 36 / 41% | 61 / 72 / 83% |
| 5 min | 37 / 41 / 44% | 74 / 82 / 89% |

### OANDA spread at the time plus assumed slippage

| Hold | One side 2023 / 2024 / 2025 | Better side 2023 / 2024 / 2025 |
|---|---|---|
| 5 s | 0.2 / 0.3 / 0.8% | 0.5 / 0.6 / 1.6% |
| 10 s | 0.7 / 0.9 / 2% | 1 / 2 / 4% |
| 15 s | 1 / 2 / 3% | 3 / 3 / 7% |
| 30 s | 3 / 4 / 7% | 6 / 7 / 14% |
| 60 s | 6 / 8 / 12% | 12 / 15 / 24% |
| 2 min | 11 / 14 / 19% | 22 / 28 / 37% |
| 5 min | 20 / 23 / 27% | 39 / 46 / 54% |

- **A target touched at any point** raises OANDA's 2025 one-side figure to 25% at 60 seconds and 56% at five minutes. That ignores every trade that hit its stop first.
- **Days vary.** The better-side figure at five minutes ran from 39% to 72% across the middle 80% of OANDA days in 2025.
- **The 55-point spread limit** would have allowed 55% of these moments in 2023, 1.4% in 2024 and 0.2% in 2025.
- **With no slippage at all,** the 2025 OANDA one-side figure at 60 seconds rises only from 12% to about 14%. The spread is the main cost, not the assumption.

### With this month's lower OANDA spread

A what-if, not a result: $0.51 set against past moves. It mixes one period's cost with another period's movement.

| Hold | Moves larger than $0.51, either way, 2023 / 2024 / 2025 |
|---|---|
| 5 s | 1 / 2 / 9% |
| 10 s | 3 / 5 / 17% |
| 15 s | 5 / 9 / 23% |
| 30 s | 10 / 17 / 36% |
| 60 s | 19 / 29 / 49% |
| 2 min | 32 / 44 / 61% |
| 5 min | 49 / 61 / 74% |

### How often direction would have to be right

A rough guide for fixed-time exits, assuming correct and wrong calls catch the same average move. Targets, stops and selective entries change the shape.

| Hold | OANDA, that year's cost, 2023 / 2024 / 2025 | OANDA 2025 moves at $0.51 | Exness 2023 / 2024 / 2025 |
|---|---|---|---|
| 30 s | Not possible | 97% | 99 / 86 / 70% |
| 60 s | Not possible | 83% | 85 / 75 / 64% |
| 2 min | Not possible / not possible / 96% | 73% | 75 / 68 / 60% |
| 5 min | 94 / 89 / 79% | 65% | 66 / 61 / 56% |

**Busy moments are easier, but not easy.** After the busiest tenth of five-minute periods, the five-minute figure on OANDA falls to 72%, 71% and 65% by year at that year's cost. It would be about 57% with 2025 moves at $0.51. That last figure is optimistic, because spreads widen when markets are busy.

For comparison, earlier studies found large half-hour moves continued 47% to 48% of the time (Master 11), and the next move matched the last 48% to 50% of the time (Master 10R). They used longer periods, so this is context, not a direct test of 5 seconds to 5 minutes.

## 4. Execution costs, kept separate

### OANDA practice

| Part | Value | Type |
|---|---|---|
| Spread, half paid at entry and half at exit | $0.41 | Measured |
| Slippage at entry | $0.05 | **Assumed** |
| Slippage on a timed or stop exit | $0.05 | **Assumed** |
| **Round trip** | **$0.51** | Mixed |
| Round trip with a target exit | $0.46 | Mixed |

**The $0.51 is right for now, but only since 7 December.** I rechecked it on 17 weekdays this month, reading spreads only:

| Period, 07:00 to 20:00 UTC | Typical daily median spread | Minutes over 55 points | Round trip |
|---|---|---|---|
| 1 to 4 December | 72 to 79 points | 96% to 99% | $0.82 to $0.89 |
| 7 to 23 December | 41 points every day | 0.1% to 8% by day | $0.51 |

The drop is sudden and I do not know the cause. Two and a half weeks do not show that it will last. Average round trips in the sampled years, using the same slippage assumption, were $0.66 in 2023, $0.76 in 2024 and $1.00 in 2025.

### Exness archive

| Part | 2023 | 2024 | 2025 | Type |
|---|---|---|---|---|
| Average archive spread | $0.128 | $0.119 | $0.113 | Recorded, but Exness calls it indicative |
| Slippage, two orders | $0.10 | $0.10 | $0.10 | **Assumed** |
| **Round trip** | **$0.23** | **$0.22** | **$0.21** | |

The archive spread is nearly constant, even in fast markets. Real cost on an Exness account is **unknown**. These figures must not be used as the desk's cost.

### Cost in R

| Stop | Exness, $0.21 | OANDA now, $0.51 | OANDA 2025 average, $1.00 |
|---|---|---|---|
| $1.00 | 0.21 R | 0.51 R | 1.00 R |
| $4.50 | 0.05 R | 0.11 R | 0.22 R |

A wide stop makes the cost look small in R, but a trade held for a minute rarely travels $4.50 either way.

## 5. Quote age

### Two kinds of old

- **Out of date:** newer prices exist and we do not have them. This is dangerous.
- **Quiet:** nothing has changed since. The old price is still the right one.

The desk measures age from when OANDA last changed the price, so it cannot tell these apart. It already stores when it last fetched prices, but does not use that for this check.

### Out-of-date quotes

How wrong the price is, from Exness ticks in active hours. OANDA's five-second data matched closely from 5 seconds up.

| Age | 2024 typical / worst 10% | 2025 typical / worst 10% | 2025 share wrong by more than $0.51 |
|---|---|---|---|
| 1 s | 0.03 / 0.15 | 0.05 / 0.25 | 2% |
| 2 s | 0.05 / 0.21 | 0.08 / 0.35 | 4% |
| 3 s | 0.07 / 0.25 | 0.11 / 0.41 | 6% |
| 5 s | 0.09 / 0.31 | 0.14 / 0.52 | 10% |
| 10 s | 0.13 / 0.41 | 0.20 / 0.72 | 18% |
| **20 s, today's limit** | **0.18 / 0.57** | **0.28 / 1.02** | **29%** |
| 30 s | 0.22 / 0.70 | 0.35 / 1.24 | 36% |
| 1 min | 0.31 / 0.98 | 0.50 / 1.75 | 49% |
| 3 min | 0.54 / 1.68 | 0.88 / 3.00 | 67% |
| 5 min | 0.70 / 2.15 | 1.14 / 3.86 | 74% |

- **Spread ages far better than price.** On OANDA in 2025, a 20-second-old spread was typically wrong by $0.04, against $0.28 for the price. A sensible-looking spread does not show that the price is current.
- **For movement,** a 20-second-old price is older than three of the seven holding periods tested.

### Quiet gaps

The share of active time when the newest Exness quote was older than each limit, which is what a tighter rule would refuse:

| Limit | 2023 | 2024 | 2025 |
|---|---|---|---|
| 2 s | 4.8% | 1.2% | 1.2% |
| 3 s | 1.9% | 0.3% | 0.4% |
| 5 s | 0.5% | 0.1% | 0.2% |
| 20 s | 0.04% | 0.02% | 0.05% |

After quiet gaps of 5 to 10 seconds, the next change was usually $0.03 or less. After 15 seconds or more, large jumps became much more common: one in ten exceeded $1.80 in 2025, from only 177 cases.

### Stops and exits

A stop $1.00 from entry, followed for up to five minutes. This is how far past the stop the price was when the desk first saw it, and how often a touch was never seen because price had come back.

| Checked every | 2024 average / worst 10% | 2025 average / worst 10% | Touches never seen, 2025 |
|---|---|---|---|
| 1 s | 0.10 / 0.21 | 0.15 / 0.35 | 2% |
| 3 s | 0.13 / 0.29 | 0.21 / 0.48 | 6% |
| 8 s | 0.19 / 0.41 | 0.30 / 0.70 | 11% |
| 20 s | 0.27 / 0.60 | 0.45 / 1.03 | 16% |

At the desk's estimated 3 to 8 seconds between fresh prices, a $1.00 stop in 2025 would have lost an extra 0.2 to 0.3 R on average. The 5-point slippage assumption is too small for a tight stop. This extra comes from checking late, and is simulated, not measured slippage.

### Recommended policy, not implemented

| Use | Recommended | Why |
|---|---|---|
| Historical research | For entries, the same limit as live. For measuring outcomes, up to 5 s. Never use a later quote | Otherwise research is better informed than the desk |
| Display and monitoring | Current to 5 s, delayed from 5 to 60 s, stale beyond. Always show the age | A delayed price is useful to look at. **It must not make a trade valid** |
| Opening a position | **3 s at most**, fetched for the decision, checked again just before the fill | At 3 s, the worst 10% are already wrong by $0.41 in 2025, close to a round trip. It would refuse 2% of active time or less |
| Managing or closing | Aim for a check every 3 s. Act normally to 5 s. From 5 to 20 s still act, but mark it as delayed and fetch again. Beyond 20 s, do not invent a fill: alert, block new entries and act on the first fresh price | Refusing to exit is usually worse than exiting on a slightly old price, but a price over 20 s old is too unreliable to record as a fill |

- **20 seconds is too long for opening a short-term trade.** It is usable as an outer limit for managing one.
- **Tightening the number alone would not work well.** The desk's stored price can already be 5 to 8 seconds old, so many entries would be refused unless a fresh price is fetched first.
- **Record both ages:** when the price last changed, and when the desk last confirmed it.
- 3 s suits holds of a minute or more. It cannot make a 5 to 15 second hold sensible.

The 20-second setting is unchanged.

## 6. One open XAUUSD position

### Four things that sound alike

| Term | In this desk |
|---|---|
| One signal | One decision to enter, called a setup |
| One order | One simulated ticket. A signal opens `positionsPerSetup` of them |
| One open position | Each ticket is its own position, with its own stop and targets |
| Several partial fills | Entries always fill whole. Partial fills happen only on exit, when targets close slices of **one** position |

### Findings

I ran the desk's real limit code with test data, outside the repository's code.

| Setup | Result |
|---|---|
| Default settings, no position | **Opens 2 positions from one signal** |
| Default settings, one gold position open | Allows 2 more |
| All three limits at 1, no position | Opens 1 |
| All three limits at 1, one position open | Refused |
| **All three limits at 1, set only for the XAUUSD symbol** | **Ignored. Opens 2, and allows more** |

1. **Yes, two orders per setup conflicts with the target.** The defaults are 2 per setup, 3 setups and 6 positions.
2. **A limit set only for XAUUSD does not work.** The position-count check never reads symbol-level settings (`src/lib/sim/admit.ts:301`), so the app can show 1 while the desk opens 2. Account, strategy and global levels all work.
3. **The limits are per account.** Two running accounts could each hold a gold position.
4. **A waiting order is not checked again when it fills.** In the test, one filled beside an open position. I found nothing in the app that creates waiting orders today, so this is a gap to remember, not an active fault.
5. **Partial exits count as separate trades.** One position that hit two targets counted as 2 trades. It is still one position, but it can use up hourly trade limits early and distort the losing-streak count.

### Smallest correction, not implemented

**Settings only:** at account or strategy level, not symbol level, set **positions per setup**, **maximum open setups** and **maximum open positions** to 1, and run one account.

If the rule must be guaranteed rather than configured, add one check beside the existing limits: refuse when gold already has an open position or waiting order, and repeat that check when a waiting order fills. Whether "one position" means per account or across the whole desk is your decision.

## 7. Which dates are still untouched

### Already used

| Period | Used by |
|---|---|
| 2006 to 2021 | Master 07, multi-day rules on 15-minute OANDA prices. Masters 10R and 11 used weekly and daily figures |
| March 2019 | Master 09 opened this Exness month |
| November and December 2022 | Warm-up data. November is on disk as 15-minute OANDA bars, December is used by Masters 05, 06, 08, 10R and 11 |
| 2023 and 2024 | Masters 05, 06, 08, 09, 10, 10R, 11, 13 and 14. Heavily used |
| 2025 | Masters 05, 10R and 11, and movement sizes in this report. **Not unseen** |
| 1 January to 18 December 2026 | Masters 04G, 04H and 05 ran the retired strategies through it and published the results |
| December 2026 | Also Master 09's feed comparison and the live paper desk |

**Correction to the previous audit.** It called 2026 "the cleanest final test". That was too generous. No candidate strategy was tested on 2026, but the retired strategies' 2026 results were seen, so it is not untouched.

### Reserved now

| Role | Period | Condition |
|---|---|---|
| Validation, used once | **January to October 2022**, Exness ticks | Free, about 214 MB. All 10 files exist. I read their sizes only |
| Final test, used once | **From 1 January 2027 onward** | The only data nobody can have seen. Needs months to build up |
| Spare, for development only | August 2015 to 2021, except March 2019 | Free. Those years were partly used by Master 07 |

- **January to October 2022 is the best history left, but not perfect.** No intraday test has used it. Master 07 downloaded these months but did not test them. Daily and weekly studies covered those months, and the broad path of gold is public.
- **One such period is thin.** Ten months can reject an idea. It cannot confirm one alone.
- OANDA five-second candles also exist for 2022, so the desk's own costs can be checked. I confirmed that only by counting candles in one hour on each of three days.
- **Downloading any of this needs your approval,** and only after rules are fixed in writing.

## 8. Limitations and assumptions

- **Slippage is assumed everywhere.** The desk is simulated, so it has nothing to measure it from.
- **Entries overlap heavily.** Millions of entries come from 774 Exness days and 153 OANDA days. The number of days is what limits certainty.
- **OANDA is a sample:** one weekday a week, active hours only. Three of 156 days were holidays or too thin and were dropped. Five-second candles hide the order of prices inside each candle.
- **Exness and OANDA were never combined.** On the same 153 days, Exness gave almost the same movement as its full record.
- **Entries in this study accepted quotes up to 20 seconds old,** matching the current desk. That affected at most 0.5% of active time beyond 5 seconds.
- **Quote-age error uses Exness prices,** because OANDA's free history has nothing finer than five seconds.
- **No 2026 movement was measured.** Only December 2026 spreads were read. My first OANDA request was mistakenly set to include 2026 days. I stopped it before anything was saved or viewed, and limited it to 2023 to 2025.
- **Checks:** I recalculated Exness figures from raw ticks for about 45,000 random entries in two separate months, and they agreed to within about 1 percentage point. The app's test suite was not rerun, because no code changed.
- Raw data and scripts stay in the git-ignored `data/research-15/` folder.

## 9. GO / NO-GO

| Holding time | On the desk's OANDA prices | Decision |
|---|---|---|
| 5 to 30 s | Costs exceed nearly all moves | **NO-GO** |
| 60 s | Average move is smaller than each year's own cost | **NO-GO** |
| 2 min | Needs about 73% accuracy even at this month's spread and 2025 movement | **NO-GO** |
| 5 min | Movement exists, but needs about 65%, or 79% to 94% at each year's own cost | **NO-GO for now** |

**Overall: NO-GO.** Do not start directional-signal research for this scalper.

**What would reopen it, all three together:**

1. OANDA's spread stays near 41 points for about three months, or a venue with proven lower costs becomes available. The current run began on 7 December, so that means early March 2027.
2. The idea is changed to holds of **five minutes or longer, in busy markets only**. That is closer to intraday trading than fast scalping.
3. The rules are written down first, then tested once on January to October 2022.

Meeting these would justify a small offline study, not a build. Given the earlier results, I would still expect it to be more likely to fail than pass.
