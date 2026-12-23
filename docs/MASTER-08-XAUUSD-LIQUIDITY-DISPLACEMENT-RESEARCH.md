# Master 08: XAUUSD liquidity sweep and displacement research

Historical research only. Nothing here is approved for trading, and nothing was
deployed or started.

## 1. Result

**No edge was found. Recommendation: reject all three hypotheses.**

- Every rule lost in both 2023 and 2024, in all three sessions, on longs and on shorts,
  and with all four exits.
- **Costs are not the only problem.** Before any spread or slippage, all three rules
  still averaged slightly below zero.
- **The level itself carries no information.** Sweeps of real highs and lows behaved
  much like sweeps of false levels placed where nothing should rest.
- New York had the smallest losses for H2 and H3, but no session made money.
- **2025 was not tested and 2026 was not loaded**, because nothing qualified.

The three retired strategies stay retired.

## 2. Data

OANDA practice XAUUSD, one-minute bid and ask, 1 December 2022 to 31 December 2024:
735,650 candles. December 2022 is warm-up.

| Check | Result |
|---|---|
| Duplicate, incomplete or out-of-order candles | None |
| Ask at or below bid, or impossible high and low | None |
| Trading days | 257 in 2023, 259 in 2024 |
| Missing weekdays | 6, all public holidays |
| Gaps over 5 minutes outside the daily and weekend break | None |

Median spread, and the share of minutes at or under 0.55 USD (55 points):

| | Tokyo | London | New York |
|---|---|---|---|
| 2023 | 0.56, 47% | 0.54, 56% | 0.54, 55% |
| 2024 | 0.66, 2% | 0.65, 2% | 0.66, 2% |

## 3. What happens after a sweep

There were 1,700 sweeps of real levels: 247 in Tokyo, 485 in London and 968 in New York.

| | Real levels | False levels |
|---|---|---|
| Back inside within 3 closes | 58% | 60% |
| Back inside after 15 minutes to 2 hours | 26% | 23% |
| Still beyond after 2 hours | 16% | 17% |
| Displacement outwards within 30 minutes | 53% | 53% |
| Displacement back inside within 30 minutes | 8% | 5% |

Average price move afterwards, in pips [95%], before costs. A round trip costs about 7.

| Once this is known | Direction measured | After 1 hour | After 4 hours |
|---|---|---|---|
| Quick reclaim (980) | Reversal | -2.0 [-5.6, 1.6] | -4.0 [-10.5, 2.3] |
| Slow reclaim (449) | Reversal | -1.9 [-6.9, 3.0] | +1.2 [-7.1, 9.7] |
| Still beyond after 1 hour (372) | Continuation | +2.0 [-3.0, 6.9] | -4.5 [-14.2, 5.1] |

- **Quick reclaims are common, which is why the pattern looks convincing on a chart.**
  But they are as common at false levels, and no reversal follows on average.
- Neither rejection nor acceptance predicts the next few hours.

## 4. Main results

Exit A, 2023 and 2024, with the spread limit lifted in the replay only. R is the result
divided by the amount risked.

| | H1 Rejection | H2 Displacement | H3 Failed sweep |
|---|---|---|---|
| Signals, all filled and completed (2023 / 2024) | 569 (283 / 286) | 632 (322 / 310) | 268 (132 / 136) |
| **Net R [95%]** | **-0.221** [-0.312, -0.126] | **-0.155** [-0.239, -0.068] | **-0.144** [-0.262, -0.022] |
| Before costs, R [95%] | -0.048 [-0.139, 0.046] | -0.028 [-0.111, 0.058] | -0.012 [-0.130, 0.109] |
| Cost, R | 0.173 | 0.127 | 0.131 |
| Profit factor, net / before costs | 0.65 / 0.91 | 0.72 / 0.94 | 0.72 / 0.97 |
| Win rate, with max drawdown | 33%, 136.9 R | 37%, 110.0 R | 38%, 46.0 R |
| Average time held | 1 h 51 min | 2 h 17 min | 2 h 48 min |
| Exits: stop / time / target | 60 / 27 / 14% | 51 / 36 / 13% | 46 / 45 / 10% |
| Stop distance, pips | 48 | 68 | 66 |
| Best / worst point, pips | 37 / 45 | 54 / 54 | 48 / 49 |
| Net / cost, pips | -9.7 / 7.4 | -6.9 / 7.2 | -4.3 / 7.1 |
| Months above zero | 6 of 24 | 6 of 24 | 7 of 24 |

Price moved as far against these trades as for them. That is what entering at random
looks like.

### Against the controls

| | H1 | H2 | H3 |
|---|---|---|---|
| C1, same side and time on other days | -0.161 | -0.127 | -0.129 |
| Rule minus C1 [95%] | -0.060 [-0.152, 0.037] | -0.028 [-0.114, 0.062] | -0.015 [-0.136, 0.109] |
| C2, false levels | -0.127 | -0.054 | -0.133 |
| C3, displacement without a sweep | not used | -0.139 | not used |

Every rule did a little worse than C1 and C2. For H2, a surge after a sweep did no
better than a surge without one.

### By year, side and session

Net R (trades).

| | H1 | H2 | H3 |
|---|---|---|---|
| 2023 | -0.157 (283) | -0.182 (322) | -0.230 (132) |
| 2024 | -0.284 (286) | -0.127 (310) | -0.060 (136) |
| Long | -0.181 (279) | -0.098 (323) | -0.108 (128) |
| Short | -0.259 (290) | -0.215 (309) | -0.177 (140) |
| Tokyo | -0.261 (101) | -0.170 (123) | -0.155 (48) |
| London | -0.203 (152) | -0.298 (167) | -0.198 (87) |
| **New York** | **-0.217 (316)** | **-0.080 (342)** | **-0.105 (133)** |

**New York in detail**

| | H1 | H2 | H3 |
|---|---|---|---|
| Net R [95%] | -0.217 [-0.349, -0.085] | -0.080 [-0.199, 0.039] | -0.105 [-0.269, 0.063] |
| Before costs, R | -0.049 | +0.029 | +0.001 |
| Minus C1 [95%] | -0.064 [-0.196, 0.066] | +0.029 [-0.092, 0.151] | +0.002 [-0.168, 0.171] |
| Profit factor | 0.67 | 0.85 | 0.78 |

New York has more sweeps and larger moves, but those moves go both ways. H2 there is the
least bad result, and it still loses.

### Other exits

Net R, with the result before costs in brackets.

| Exit | H1 | H2 | H3 |
|---|---|---|---|
| A: target 2 R, 4 hours | -0.221 (-0.048) | -0.155 (-0.028) | -0.144 (-0.012) |
| B: no target, 4 hours | -0.268 (-0.095) | -0.162 (-0.035) | -0.159 (-0.026) |
| C: target 1 R, 4 hours | -0.196 (-0.025) | -0.161 (-0.034) | -0.110 (+0.020) |
| D: target 2 R, 2 hours | -0.238 (-0.066) | -0.140 (-0.013) | -0.097 (+0.034) |

No exit turns an entry without direction into a profit.

### Market conditions and higher-timeframe context

For diagnosis only. Net R (trades).

| | H1 | H2 | H3 |
|---|---|---|---|
| With the daily trend | -0.096 (251) | -0.212 (249) | -0.229 (100) |
| Against it | -0.309 (216) | -0.157 (268) | -0.190 (115) |
| No clear trend | -0.342 (102) | -0.027 (115) | +0.116 (53) |
| With minus against [95%] | **+0.214 [0.020, 0.419]** | -0.055 [-0.247, 0.129] | -0.039 [-0.314, 0.215] |
| High volatility | -0.147 (250) | -0.134 (308) | -0.130 (116) |
| Low volatility | -0.279 (319) | -0.176 (324) | -0.155 (152) |
| Trending market | -0.231 (283) | -0.156 (316) | -0.189 (133) |
| Ranging market | -0.211 (286) | -0.154 (316) | -0.100 (135) |

**Trend context helped H1 only, and not enough.** The difference meets the mark set in
advance, but only just, and it is one of three such tests. H1 with the trend still loses
0.096 R. The one positive cell, H3 with no trend, rests on 53 trades.

### Within the 55-point limit

| | H1 | H2 | H3 |
|---|---|---|---|
| Trades 2023 / 2024 | 154 / 8 | 161 / 7 | 71 / 7 |
| Net R [95%] | -0.127 [-0.305, 0.061] | -0.042 [-0.219, 0.141] | -0.132 [-0.335, 0.078] |

The limit is unchanged. All three lose within it too, and it leaves almost no trades in
2024.

## 5. Decision against the pass marks

| Mark | H1 | H2 | H3 |
|---|---|---|---|
| 1. Above zero each year, profit factor above 1 | No | No | No |
| 2. At least 100 trades a year | Yes | Yes | Yes |
| 3. Better than C1, beyond chance | No | No | No |
| 4. Better than false levels (H2: and C3) | No | No | No |
| 5. New York, another session, both sides above zero | No | No | No |
| 6. Without its best month and best 10 trades | No | No | No |
| 7. Other exits above zero | No | No | No |

**Reject H1, H2 and H3.** No further validation is recommended.

- **H1** confirms Master 06 on a finer timeframe and in all sessions. Rejections happen,
  but the reversal does not follow.
- **H2** was an outward surge in 96% of cases, so in practice it means buying strength
  beyond a level. That is close in spirit to the retired breakout idea and fails the same
  way.
- **H3** is Master 06's failed breakout again, and loses again.

**What this adds up to.** Masters 05 to 08 have now tested intraday patterns, structure,
time of day, trend, shocks, multi-day trends and liquidity sweeps on gold prices. None has
survived. I would not commission another candle-pattern search on this data. More
variations raise the chance of finding a lucky one, not a real one. A different result
would need different information, such as order flow or traded volume, which this project
does not have.

## 6. Limits

- **Small edges could be missed.** The sample would reliably show an edge of about 0.13 R
  (H1), 0.12 R (H2) or 0.17 R (H3). For H1 and H2 the whole interval is below zero, so a
  useful edge in these versions is unlikely.
- **2023 and 2024 were already used** by Master 06 for related ideas.
- **One version of each idea was tested**, as the brief asked.
- **Gold rose in both years.** Falling markets are untested.
- Real stop orders are not visible in candles. A sweep here is a price event, not proof
  that orders were filled there.
- False levels lie further out, so they are reached on bigger days. They are a fair
  comparison, not a perfect one.
- The 5-point slippage is an assumption. Commission, delay and rejected orders are not
  modelled. OANDA practice spreads may differ from Exness's.
- H1 and H2 entered the same way within 30 minutes in 17 cases, and H1 and H3 in 8. These
  came from different sweeps and are too few to matter.

## 7. Checks

| Check | Result |
|---|---|
| Rules and marks fixed before testing | Commit `a134722`, pushed before any result |
| Second implementation in another language, using the project's own 04H fill code | All 5,876 trades identical in time, side, exit, cost and R |
| Look-ahead: data cut off at the moment of decision | 240 signals, none changed |
| Random prices without costs, about 19,800 trades | H1 +0.027, H2 +0.000, H3 +0.017 R, each within two standard errors of zero |
| Can the bench see an edge? A push planted after each signal | +0.59 to +0.99 R. It can |
| Type check | Passes |
| Application test suites | Not run. No application code changed |

**One correction.** A first version of the table in section 3 showed +14 pips of
continuation after a sweep held for an hour. It counted only sweeps that went on to hold
for two hours, which cannot be known at the time. Measured properly it is +2.0 pips. No
rule used that figure.

## 8. Reproducing it

The scripts are on the research machine in `data/research-08/`, which Git ignores together
with OANDA's prices. The price files are the Master 06 cuts, `data/research-06/dev-1m.csv`.
The rules in the protocol were enough to rebuild every trade independently.

| Step | Command, from the project folder |
|---|---|
| Data quality | `python data/research-08/quality.py` |
| Self-checks | `python data/research-08/self08.py cut 0` (0 to 5), and `rnd 0` (0 to 5) |
| Test, one run each | `python data/research-08/dev08.py A` (then `B`, `C`, `D`, `p15`, `p30`, `c3`, `ev`) |
| Tables | in that folder: `python rep08.py`, then `python acc.py` |
| Second implementation | `node node_modules/tsx/dist/cli.mjs data/research-08/check08.ts` |

| | Commit |
|---|---|
| Start | `9aa4c93765c8c99beeed6eac06c43bfa401d755e` |
| Protocol, before any test | `a134722` |
| Final | the commit that adds these results |

---

The section below is the protocol exactly as committed before testing.

## Protocol

Written and committed before any trade result or price move after a signal was
calculated. Only data quality and the **number** of signals had been looked at. Two
definitions were changed on counts alone: an excursion cap on H3 was dropped, and an
outward surge no longer blocks the later failure of the same sweep.

### Known beforehand

- **2023 and 2024 are not fresh.** Master 06 tested a 15-minute sweep-and-rejection
  rule (-0.173 R) and a failed-breakout rule (-0.179 R) on them. H1 and H3 here are
  relatives of those. What is new: 5-minute structure, all three sessions, session
  highs and lows, displacement, acceptance, and a test of whether the level matters.
- So a pass on these years is weak evidence, and 2025 matters more than usual.

### Data

OANDA practice XAUUSD, one-minute bid and ask. Signals use completed 5-minute mid bars
built from them.

| Period | Use |
|---|---|
| December 2022 | Warm-up only |
| 2023 and 2024 | Development |
| 2025 | One look, only for a rule that passes development unchanged |
| 2026 | Not loaded. The research files are cut before it |

### Definitions

- **Day:** 17:00 to 17:00 New York. **D:** average range of the last 14 completed days.
- **ATR:** average high-low range of the 36 five-minute bars before the sweep bar.
- **Session of a bar:** New York (08:00 to 17:00 local) if open, else London (08:00 to
  17:00 local), else Tokyo (09:00 to 18:00 JST). So overlaps count once, for the
  session that opened last.
- **Levels at a session's open:** the previous day's high and low; plus the previous
  New York session's for Tokyo; today's Tokyo range so far for London; today's Tokyo
  and London ranges so far for New York. A level counts only if price has not traded
  beyond it since it formed.
- **Sweep:** the first 5-minute bar in the session to trade at least 0.02 D beyond a
  level. If one bar sweeps several, the farthest is used. Each level is swept once.
- **Closes beyond (n):** consecutive closes beyond the level from the sweep bar until the
  first close back on the inside. **Quick reclaim** is n of 0 to 2. **Attempted
  acceptance** is n of 3 or more.
- **Displacement:** over three bars, price moves at least 2.5 ATR from first open to last
  close, and that close is in the outer quarter of the three-bar range.

### Rules

Each sweep is followed for 30 bars.

| | H1 Sweep and rejection | H2 Sweep and displacement | H3 Failed sweep |
|---|---|---|---|
| Condition | Quick reclaim | A displacement ends within 6 bars of the sweep, counting the sweep bar | n of 3 to 24, so 15 minutes to 2 hours beyond, then a reclaim |
| Confirmation | A close at least 0.5 ATR inside, on the reclaim bar or the next two, with no new extreme | Its close is at least 0.5 ATR past the level, on the side it is moving to | As H1 |
| Direction | Against the sweep | With the displacement, whichever way it goes | Against the sweep |
| Stop | 0.5 ATR beyond the sweep's extreme | 0.5 ATR beyond the far end of the three bars | As H1 |

- Every stop is held between 0.15 D and 0.5 D.
- **No double counting.** H1 and H3 cannot come from the same sweep. A displacement back
  inside belongs to H2 or to H1/H3, whichever came first. An outward H2 and a later
  H1 or H3 are opposite trades, so both count.
- Last decision in New York is 14:45. One trade per rule per session, the first.

### Execution

Master 04H conventions, on one-minute bid and ask: entry at the first open after the
decision (at most 2 minutes later); buy at the ask, sell at the bid; 5 points of assumed
slippage on entries, stops and time exits; a gap fills at the gap; when a minute touches
both stop and target, the stop counts. A target fills at its price, never better.
Everything closes by 16:45 New York.

| Exit | Target | Longest hold |
|---|---|---|
| **A, judged** | 2 R | 4 hours |
| B | None | 4 hours |
| C | 1 R | 4 hours |
| D | 2 R | 2 hours |

That is 12 configurations and no others. The 55-point limit does not change. It would
leave almost no trades in 2024, so the main result lifts it in the replay only, and the
result within it is shown separately.

### Controls

- **C1, ordinary direction:** same side, clock time, stop in D and exit, on 40 other
  days within 60 days.
- **C2, does the level matter:** the same rules on false levels, moved 0.15 D and 0.30 D
  further out, where nothing in particular should rest.
- **C3, for H2, does the sweep matter:** the first displacement in each session that has no
  sweep in the 6 bars up to it.

### Pass marks for 2023 and 2024 (exit A)

1. Net expectancy above zero in each year, and profit factor above 1.
2. At least 100 trades in each year.
3. Better than C1, with the 95% interval of the difference above zero.
4. Better than C2, and for H2 better than C3.
5. Above zero in New York, in at least one other session, and for both longs and shorts.
6. Still above zero without its best month, and without its best 10 trades.
7. Exits B, C and D also above zero.

**2025:** the same marks for that year alone, with mark 3 as better than C1. The three
years together must also have a 98.3% interval above zero (95% shared over three rules).

At most one candidate. If none passes development, 2025 stays closed and rejection is
recommended.

### Diagnosis only, cannot pass or rescue a rule

What price does after sweeps by type; results by session, side, year, volatility, trending
or ranging market; and **higher-timeframe context**: with or against the daily trend (the
previous close above a rising 20-day average, or the mirror). Context counts as a material
improvement only if the 95% interval of with-trend minus against-trend is above zero, and
would then need new data.

Intervals resample whole days 10,000 times.
