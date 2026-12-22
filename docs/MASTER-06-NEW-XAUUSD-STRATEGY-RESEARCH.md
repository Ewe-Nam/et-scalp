# Master 06: new XAUUSD strategy research

Historical research only. Nothing here is approved for trading, and nothing was
deployed or started.

## 1. Result

**No candidate is recommended. None of the seven ideas has a tradable edge.**

- Seven new market behaviours were tested as 24 fixed configurations on 2023 and
  2024. Only one configuration was above zero after costs, by 0.002 R a trade,
  and its two sister versions lost.
- No rule was profitable in both years. All failed the criteria set in advance.
- Aiming for larger moves solved the cost problem: costs fell from about 0.2 R a
  trade for the retired strategies to between 0.06 and 0.17 R. What is missing is
  a move to capture. Before costs the rules averaged about zero.
- **2025 was not tested and 2026 was not loaded**, because nothing qualified. Both
  stay available for a future idea.

The three retired strategies stay retired.

## 2. How it was done

- The hypotheses, exact rules and pass criteria were committed **before any rule
  was run** (section 9), so nothing was chosen for its past result.
- **Data:** OANDA practice XAUUSD, one-minute and 15-minute, bid and ask. Both
  files match their recorded checksums. Research copies were cut so that 2026
  could not be loaded.
- **Execution:** the Master 04H conventions. Buy at the ask, sell at the bid. Gaps
  fill at the gap, and the worst price of each minute comes first. The 5-point
  slippage is an **assumption**, not broker data.
- **R** is the result divided by the amount risked. Intervals are 95%, resampled
  by day. A pip is 0.10 USD an ounce.
- **Control:** the same side at the same time on 40 nearby days. It removes gold's
  own rise from the result.

## 3. What a trade must earn

| | 2023 | 2024 |
|---|---|---|
| Median daily range | 207 pips | 303 pips |

- A round trip cost **7 to 8 pips** on average, spread and slippage together. A
  rule must earn that to break even. The protocol asked for twice that, about 15
  pips, as a margin for error.
- The room exists. On average, price moved 53 to 109 pips in a trade's favour at
  some point.
- It moved 48 to 99 pips against it as well. A rule earns only the difference, and
  the best managed 6.5 pips before costs.

As a scale: a test rule entering at 03:00 each day and guessing the direction of
the day needs to be right somewhere between 55% and 60% of the time to break even.

## 4. Candidates compared

Exit A, 2023 and 2024, spread limit lifted in the replay only.

| Rule | Trades 2023 / 2024 | Net R [95%] | 2023 | 2024 | Before costs, R | Cost, R | Profit factor | Win % | Max drawdown, R | Better than control by, R [95%] |
|---|---|---|---|---|---|---|---|---|---|---|
| H1 Sweep and rejection | 199 / 188 | -0.173 [-0.347, 0.016] | -0.339 | +0.002 | -0.003 | 0.170 | 0.76 | 26 | 87.4 | -0.073 [-0.250, 0.116] |
| H2 Failed breakout | 59 / 63 | -0.179 [-0.367, 0.022] | -0.049 | -0.300 | -0.080 | 0.098 | 0.66 | 34 | 30.7 | -0.079 [-0.275, 0.128] |
| H3 Compression | 53 / 53 | -0.093 [-0.313, 0.148] | -0.247 | +0.061 | -0.012 | 0.081 | 0.82 | 42 | 21.8 | -0.065 [-0.283, 0.178] |
| H4 Session transition | 64 / 83 | -0.132 [-0.315, 0.054] | -0.098 | -0.159 | -0.042 | 0.090 | 0.75 | 42 | 33.4 | -0.062 [-0.244, 0.127] |
| H5 Long, Asian hours | 257 / 259 | -0.041 [-0.105, 0.021] | -0.079 | -0.003 | +0.037 | 0.078 | 0.87 | 47 | 30.4 | +0.027 [-0.039, 0.091] |
| H5 Short, London morning | 257 / 259 | -0.108 [-0.203, -0.018] | -0.099 | -0.118 | -0.025 | 0.083 | 0.77 | 40 | 70.4 | -0.009 [-0.102, 0.082] |
| H6 Daily trend, confirmed | 116 / 91 | -0.011 [-0.150, 0.138] | -0.086 | +0.086 | +0.046 | 0.057 | 0.98 | 43 | 18.3 | +0.004 [-0.142, 0.158] |
| H7 Shock follow-through | 123 / 84 | -0.037 [-0.190, 0.122] | +0.003 | -0.096 | +0.050 | 0.087 | 0.92 | 43 | 20.3 | +0.018 [-0.140, 0.175] |

No rule beats its control by more than chance would explain.

**Other exits, net R a trade**

| Rule | A: time exit | B: target at twice the stop | C: stop 1.5 times as wide |
|---|---|---|---|
| H1 | -0.173 | -0.154 | -0.197 |
| H2 | -0.179 | -0.105 | -0.141 |
| H3 | -0.093 | -0.119 | -0.048 |
| H4 | -0.132 | -0.148 | -0.046 |
| H5 long | -0.041 | -0.033 | -0.021 |
| H5 short | -0.108 | -0.123 | -0.060 |
| H6 | -0.011 | -0.027 | +0.002 |
| H7 | -0.037 | -0.057 | -0.062 |

**The opposite side of every rule also lost**, by 0.061 to 0.187 R. So these are
not good rules used backwards.

### Movement and frequency

Pips per trade, exit A.

| Rule | Trades a week | Best point | Worst point | Before costs | Cost | Net | Hours held | Stopped out |
|---|---|---|---|---|---|---|---|---|
| H1 | 3.7 | 68 | 48 | 2.4 | 7.6 | -5.2 | 4.4 | 70% |
| H2 | 1.2 | 71 | 64 | -8.0 | 7.3 | -15.3 | 5.9 | 45% |
| H3 | 1.0 | 100 | 79 | 6.5 | 7.6 | -1.0 | 8.6 | 50% |
| H4 | 1.4 | 80 | 74 | -0.7 | 8.1 | -8.9 | 4.9 | 51% |
| H5 long | 4.9 | 53 | 57 | 2.8 | 7.2 | -4.4 | 6.4 | 18% |
| H5 short | 4.9 | 76 | 75 | -3.2 | 7.6 | -10.9 | 6.0 | 40% |
| H6 | 2.0 | 109 | 99 | 5.1 | 7.4 | -2.3 | 11.4 | 35% |
| H7 | 2.0 | 80 | 69 | 3.4 | 7.2 | -3.8 | 4.7 | 42% |

Pips and R can differ in sign, as for H3, because pips count volatile days more.

### By session and market condition

Net R a trade (trades). `*` marks fewer than 100. Sessions are those open at entry
and overlap each other. These cuts are for diagnosis: with this many small groups
some are positive by luck, and **none is a finding**.

| Rule | Tokyo | London | New York | Overlap | Trending | Ranging | High volatility | Low volatility | Long | Short |
|---|---|---|---|---|---|---|---|---|---|---|
| H1 | -0.005 (133) | -0.213 (380) | -0.138 (153) | -0.138 (153) | -0.341 (205) | +0.015 (182) | -0.305 (168) | -0.073 (219) | -0.097 (194) | -0.250 (193) |
| H2 | -0.436 (23*) | -0.171 (107) | -0.129 (66*) | -0.097 (51*) | -0.289 (59*) | -0.075 (63*) | -0.208 (47*) | -0.160 (75*) | -0.286 (51*) | -0.102 (71*) |
| H3 | -0.123 (50*) | -0.093 (106) | +0.077 (21*) | +0.077 (21*) | -0.248 (47*) | +0.030 (59*) | -0.041 (49*) | -0.138 (57*) | +0.100 (57*) | -0.318 (49*) |
| H4 | none | -0.132 (147) | -0.132 (147) | -0.132 (147) | -0.125 (66*) | -0.139 (81*) | +0.028 (64*) | -0.256 (83*) | -0.258 (83*) | +0.030 (64*) |
| H5 long | -0.041 (516) | none | none | none | -0.106 (257) | +0.024 (259) | -0.057 (232) | -0.027 (284) | -0.041 (516) | none |
| H5 short | -0.108 (516) | -0.099 (482) | none | none | -0.151 (257) | -0.065 (259) | -0.086 (232) | -0.126 (284) | none | -0.108 (516) |
| H6 | -0.011 (207) | -0.040 (193) | none | none | +0.073 (124) | -0.135 (83*) | -0.078 (94*) | +0.046 (113) | +0.059 (145) | -0.173 (62*) |
| H7 | none | -0.037 (207) | -0.037 (207) | -0.037 (207) | -0.013 (108) | -0.062 (99*) | +0.027 (75*) | -0.073 (132) | +0.019 (90*) | -0.080 (117) |

Trending means net movement over the last 20 days was large against the total path,
split at the median. High volatility means D is above its 60-day average.

### Within the 55-point limit

| Rule | Trades 2023 | Trades 2024 | Net R [95%] |
|---|---|---|---|
| H1 | 114 | 4 | -0.412 [-0.660, -0.087] |
| H2 | 32 | 3 | +0.214 [-0.183, 0.710] |
| H3 | 28 | 1 | -0.370 [-0.724, 0.029] |
| H4 | 19 | 5 | +0.199 [-0.362, 0.844] |
| H5 long | 114 | 7 | -0.092 [-0.212, 0.026] |
| H5 short | 140 | 14 | -0.108 [-0.267, 0.068] |
| H6 | 67 | 6 | -0.233 [-0.432, -0.029] |
| H7 | 60 | 1 | +0.057 [-0.226, 0.343] |

The limit is unchanged. It leaves 1 to 14 trades per rule in 2024. **Any strategy,
however good, would barely have traded under it that year.** The three positive
figures rest on 24 to 61 trades and their intervals include zero.

## 5. Why each idea was rejected

Every rule failed criteria 1, 2, 5, 6 and 7. The specific reasons:

| Rule | What happened |
|---|---|
| H1 Sweep and rejection | The sweep happens often, but price does not reverse reliably. The tight stop makes costs heaviest here, and 70% are stopped out |
| H2 Failed breakout | Price tended to continue the break: 12 pips the wrong way by the close. The opposite side also lost after costs |
| H3 Compression | Compression added nothing. The same break **without** compression did better (+0.005 R), and that is the retired breakout idea on a larger scale |
| H4 Session transition | London's direction says nothing useful about New York's |
| H5 Time of day | Asian hours leaned upward by about 3 pips, under half the cost |
| H6 Daily trend | The least bad, but still a loss, and no better than entering on the same side on nearby days |
| H7 Shock follow-through | Positive before costs, too small after them, and it lost in 2024 |

**Not tested**

| Idea | Why |
|---|---|
| Volume, order book, news reaction | The data is not available. H7 is the nearest measurable substitute |
| Quiet range, then a 15-minute breakout | Already searched in Master 05 |
| Positions held for days | Overnight financing is not in the data or the cost model, so a result would be incomplete |

## 6. Recommendation

**Select no candidate, and implement nothing.** H6 came closest, but it
lost money and did no better than its control.

There are therefore no pre-paper-trading tests to list. If research continues, the
direction I would take is **trend positions held for several days**. Cost would be
a much smaller share of the move. That is an argument, not evidence: nothing here
shows it would work. It needs three things first:

1. **Overnight financing rates**, so that costs are complete.
2. **A longer history**, including years when gold fell or went sideways. Gold rose in
   2023, 2024 and 2025, which flatters long rules.
3. **Your decision** on whether this product should hold positions overnight. It is
   no longer scalping, and the desk's holding limit would need review.

It would also need the same discipline: rules fixed first, 2025 used once, 2026
last.

The alternative is to stop looking for a gold scalping edge in price data alone.
After Masters 05 and 06, ten ideas have failed on it.

## 7. Checks on this research

| Check | Result |
|---|---|
| Second implementation of all rules, fills and exits, in another language, from the protocol text | All 6,624 trades identical: time, side, exit and R |
| Look-ahead: every signal recomputed with later bars removed | 2,587 signals, none changed |
| Can the bench see an edge? A test rule told the right direction 50%, 60%, 65% and 100% of the time | -0.060, +0.117, +0.220 and +0.780 R. It can |

No tracked code was changed, so the application test suites were not re-run. The
type check passes.

## 8. Limits

- **Small edges could be missed.** Two years can reliably show an edge of about
  0.09 to 0.13 R for the H5 rules, and 0.20 to 0.32 R for the others. This shows no
  usable edge was found, not that none exists.
- **One version of each idea was tested.** Others might differ. Trying many would
  find a good-looking one by luck, as Master 05 showed.
- **Two years, both rising.** Behaviour in a falling market is unknown.
- **Costs are incomplete.** Commission, latency, rejections and partial fills are
  not modelled. Practice spreads may differ from a live broker's.
- **Clock changes.** Rules use New York time. For a few weeks a year London opens
  at 04:00 New York time instead of 03:00, and that was not adjusted.
- **The control uses days after the trade as well as before.** It measures results
  and never feeds a decision.
- The author knew gold's general path in these years.

**Reproducing it.** The scripts are in `data/research-06/` on the research machine.
That folder is not in Git, like the price data. The rules in section 9 were enough
to rebuild every trade independently.

## 9. Protocol, fixed before any test

Written and committed before any rule below was run on any data.

### Data

XAUUSD one-minute and 15-minute bid and ask, OANDA practice.

| Period | Use |
|---|---|
| 2023 and 2024 | Exploration and selection |
| 2025 | One look, only at rules that passed 2023 and 2024 unchanged |
| 2026 | Not loaded. The research files are cut at 1 January 2026 |

Known beforehand: gold rose strongly in all three years, and the retired
strategies were already measured on 2025. A rule that is mostly long would look
good for that reason alone, so every rule is compared with a control.

### What every rule shares

- Decisions use completed 15-minute mid bars. Times are New York time. A day runs
  from 17:00 to 17:00.
- **D** is the average range of the last 14 completed days. Distances scale to it.
- Entry is the first one-minute open after the decision: ask for a long, bid for a
  short. Exits use the other side. Spread is paid as recorded, plus the assumed
  5 points of slippage on entries, stops and time exits. A gap through a stop
  fills at the gap. The adverse extreme of a minute comes first.
- One position at a time, at most one trade a day, nothing held past 16:45, so no
  overnight financing arises.
- Rules are written for a long. A short is the mirror image.

### Hypotheses

| | Behaviour | Why it might exist | Rule for a long | Stop | Time exit |
|---|---|---|---|---|---|
| H1 | Liquidity sweep and rejection | Stops rest beyond obvious extremes. Once they are filled, the pressure is gone | 03:00 to 12:00. A bar trades at least 0.02 D below the previous day's low or the overnight (18:00 to 03:00) low, on its first or second bar beyond it, and closes back above | 0.05 D beyond the sweep's extreme, at least 0.15 D | 16:45 |
| H2 | Failed breakout and reclaim | Traders who sold an accepted break are trapped and must buy back | 03:00 to 13:00. At least 4 closes in a row below the previous day's low, then a close back above it within 24 bars of the first | 0.05 D beyond the extreme, from 0.15 D to 0.5 D | 16:45 |
| H3 | Compression, then expansion | A quiet market holds back orders that arrive together | The previous day's range is the smallest of 7, or the overnight range is under 0.25 D. First close above the overnight high, 03:00 to 12:00 | 0.35 D | 16:45 |
| H4 | Session transition | Information traded in London is not fully priced when New York opens | At 08:30, the price is at least 0.25 D above the 03:00 price | 0.35 D | 16:45 |
| H5 | Regional flow by time of day | Physical buying in Asian hours, producer and fixing-related selling in London hours. Reported in published studies of gold (from general knowledge; no source was checked) | Long at 20:00 until 03:00. Short at 03:00 until 10:00. No price condition | 0.35 D | 03:00 or 10:00 |
| H6 | Higher-timeframe position, lower-timeframe confirmation | Slow investors adjust over weeks | Daily close above its 20-day average and that average is rising. At 03:00 the price is above the day's open | 0.5 D | 16:45 |
| H7 | Follow-through after a shock | A large surprise is absorbed over hours, not minutes | 08:30 to 11:00. A 15-minute bar with a range of at least 0.3 D closes in its top quarter | 0.35 D | 16:45 |

H5 counts as two rules, one for each side, and each may trade daily.

**How they differ from the retired strategies.** Those acted on 5-minute patterns,
with a 45-pip stop and a 45-minute limit. These act on daily structure or time of
day and aim for a share of the day's range. H1 and H2 trade against a break, which
no retired rule does. H4 to H6 use no short-term pattern. **H3 is the closest to a
retired strategy**: it counts as new only if compression itself adds something, so
it is also run on days without compression.

### What is run

For each rule, three exits: **A** the stop and the time exit only, **B** the same
with a target of twice the stop, **C** the stop 1.5 times as wide. That is 24
configurations and no others. A is the main one.

The opposite side of each rule is measured as a diagnosis. If it wins, that is a
question for new data, not a candidate.

**Control.** Each trade is compared with the same side, clock time, stop in D and
exit on 40 other days within 60 days of it. The difference is what the rule
itself adds, apart from gold's trend and the time of day.

H5 has no condition except the time, so that control would compare it with itself.
Its control is the same side for the same length of time, starting at a random
time of day. (Corrected before any test was run.)

Days with fewer than 60 of the usual 92 bars, such as holidays, are not used to
measure D, averages or the previous day.

### Passing 2023 and 2024

All of these, for exit A:

1. Net expectancy above zero in 2023 and in 2024.
2. Profit factor above 1.
3. At least 40 trades in each year.
4. Better than its control.
5. Average result before costs at least twice the cost.
6. Still above zero without its best month.
7. Exits B and C also above zero overall.

### Passing 2025

The same seven, on 2025 alone. A rule is **credible** only if the 95% interval of
its net result over all three years, resampled by day, is also above zero. At most
one is recommended. If none passes, none is.

With 24 configurations, about one in twenty would pass a 95% test by luck alone,
and that is stated beside any result.

### The 55-point limit

It is not changed. It would leave almost no trades after 2023, so results are
shown with it lifted in the replay, and separately within it.

## 10. Commits

| | Commit |
|---|---|
| Start | `3ff97fae827435ff2ff51e362b5a4b5cda1c3408` |
| Protocol, before any test | `5d8021a24938baa651985f0ab6776b65f0085f7f` |
| Correction to the H5 control, before any test | `e4a1e61a21b421af5749c8fe5fdd3382ef91d66d` |
| Final | the commit that adds these results |

`main` is unchanged at `9c10f729666a0f50688585b1b0dafae23582196d`.
