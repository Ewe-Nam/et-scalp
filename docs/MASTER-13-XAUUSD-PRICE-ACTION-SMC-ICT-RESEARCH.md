# MASTER 13: XAUUSD price action, SMC and ICT research

**Paper-trading research. Nothing here approves a strategy or claims profitability.**

## Result

**Nothing passed.** We tested 25 single concepts and the 7 combinations suggested in the brief, over 16,674 simulated trades in 2023 and 2024.

- **No concept predicted direction.** None clearly beat ordinary entries made at the same time of day, on the same side, with the same stop.
- **29 of 32 lost money after costs.** The three with a small profit cannot be told apart from luck.
- **Most levels and zones did no better than false ones** drawn a short distance away.
- **2025 was not opened,** because no test earned it. 2026 was not opened either.
- **No candidate is recommended** for implementation.

The closest was **X4: break of a level, retest, then a change of character**. It made +0.07 R per trade over 282 trades, and it failed four of its nine marks. In 96 made-up markets with no direction in them, the best of the 32 tests looked at least this good **91% of the time**.

## Answers to the brief's seven questions

| Question | Answer |
|---|---|
| 1. No measurable predictive advantage | All 32 |
| 2. Predictive, but fails after costs | None. Nothing got as far as being predictive |
| 3. Promising net performance | None. X4 was closest and failed |
| 4. Combinations that improve on their parts | None proven. X4 beat plain retests by 0.12 R, but the range just includes zero |
| 5. Survives forward validation | Not run. No test qualified, so 2025 stays closed |
| 6. Is the data sufficient? | Enough to rule out large edges in the common setups. Not enough for rare setups or very small edges |
| 7. Candidates for implementation | **None** |

## What was already tested, and what is new

| Earlier phase | Covered | Difference here |
|---|---|---|
| Master 05 | Three original strategies and 3,384 settings | No settings were searched here |
| Master 06 | Sweeps of the previous day's extremes, failed breakouts, compression, session change, daily trend | New: swing levels, retests, zones, structure |
| Master 07 | Multi-day trend and pullback | New: entries within the day |
| Master 08 | Sweeps of day and session extremes, and displacement entered at once | New: equal highs and lows, weekly sweeps, displacement entered on the retracement |
| Masters 09 to 11 | Volume, positioning and other markets | Not price action |

**D5, the Judas swing,** is the closest to earlier work. It differs by measuring the false move from the opening price instead of an old extreme.

The repository holds **no Master 12 report**, so there was nothing to audit for that phase.

## Main results, 2023 and 2024

Net R per trade after spread and slippage, on Exness prices. `*` marks fewer than 100 trades.

| | Concept | Trades | Net R | 95% range | Minus ordinary entries (C1) | Minus false levels (C2) | Marks passed |
|---|---|---:|---:|---:|---:|---:|---:|
| **A1** | Swing support and resistance | 1363 | -0.116 | -0.18 to -0.06 | -0.06 (-0.12 to -0.00) | -0.07 (-0.14 to -0.00) | 1 of 8 |
| **A2** | Previous day high and low | 439 | -0.121 | -0.24 to -0.01 | -0.07 (-0.19 to +0.04) | -0.05 (-0.17 to +0.07) | 1 of 8 |
| **A3** | Previous week high and low | 86* | -0.219 | -0.47 to +0.05 | -0.17 (-0.42 to +0.10) | -0.03 (-0.31 to +0.25) | 0 of 8 |
| **A4** | Breakout and retest | 886 | -0.052 | -0.13 to +0.03 | -0.01 (-0.09 to +0.08) | +0.01 (-0.07 to +0.08) | 2 of 8 |
| **A5** | Rejection candle at a level | 387 | -0.133 | -0.25 to -0.02 | -0.08 (-0.20 to +0.03) | -0.13 (-0.26 to -0.00) | 1 of 8 |
| **A6** | Multiple-touch level | 373 | -0.099 | -0.22 to +0.03 | -0.05 (-0.17 to +0.08) | -0.09 (-0.22 to +0.05) | 2 of 8 |
| **B1** | Continuation base (RBR, DBD) | 143 | -0.067 | -0.26 to +0.13 | -0.02 (-0.20 to +0.17) | -0.05 (-0.26 to +0.16) | 3 of 8 |
| **B2** | Reversal base (DBR, RBD) | 158 | -0.044 | -0.22 to +0.13 | -0.01 (-0.19 to +0.17) | +0.15 (-0.06 to +0.35) | 2 of 8 |
| **B3** | Zone on its second visit | 335 | -0.064 | -0.19 to +0.06 | -0.03 (-0.16 to +0.10) | -0.00 (-0.14 to +0.14) | 2 of 8 |
| **C1** | Break of structure, H1 | 396 | -0.006 | -0.08 to +0.07 | +0.02 (-0.06 to +0.09) | -0.01 (-0.09 to +0.07) | 3 of 8 |
| **C2** | Change of character, H1 | 393 | +0.019 | -0.05 to +0.09 | +0.05 (-0.03 to +0.12) | +0.07 (-0.02 to +0.16) | 4 of 8 |
| **C3** | Internal BOS with the H1 trend | 848 | -0.016 | -0.08 to +0.05 | +0.02 (-0.05 to +0.08) | -0.02 (-0.10 to +0.06) | 3 of 8 |
| **C4** | Order block | 547 | -0.118 | -0.20 to -0.03 | -0.08 (-0.17 to +0.00) | -0.10 (-0.20 to -0.00) | 1 of 8 |
| **C5** | Breaker block | 166 | -0.104 | -0.26 to +0.07 | -0.04 (-0.20 to +0.14) | -0.03 (-0.22 to +0.17) | 1 of 8 |
| **C6** | Mitigation block | 178 | -0.002 | -0.18 to +0.17 | +0.06 (-0.13 to +0.23) | +0.00 (-0.20 to +0.20) | 2 of 8 |
| **C7** | Premium and discount | 584 | -0.009 | -0.09 to +0.08 | +0.05 (-0.04 to +0.13) | +0.02 (-0.07 to +0.12) | 2 of 8 |
| **C8** | H4 directional bias | 1541 | -0.018 | -0.06 to +0.03 | +0.03 (-0.01 to +0.08) | none exists | 2 of 7 |
| **D1** | Fair value gap | 2382 | -0.080 | -0.13 to -0.03 | -0.03 (-0.08 to +0.02) | -0.04 (-0.10 to +0.02) | 2 of 8 |
| **D2** | Inversion gap | 1822 | -0.050 | -0.10 to +0.00 | +0.01 (-0.04 to +0.07) | +0.01 (-0.05 to +0.08) | 2 of 8 |
| **D3** | Equal highs and lows swept | 285 | -0.030 | -0.17 to +0.12 | +0.03 (-0.11 to +0.17) | -0.01 (-0.16 to +0.15) | 3 of 8 |
| **D4** | Previous week sweep | 65* | -0.083 | -0.35 to +0.21 | +0.00 (-0.27 to +0.29) | -0.03 (-0.32 to +0.26) | 0 of 8 |
| **D5** | Judas swing | 210 | +0.028 | -0.10 to +0.16 | +0.06 (-0.07 to +0.19) | +0.03 (-0.15 to +0.20) | 3 of 8 |
| **D6** | Optimal trade entry | 603 | -0.067 | -0.15 to +0.02 | -0.04 (-0.12 to +0.05) | -0.01 (-0.09 to +0.07) | 1 of 8 |
| **D7** | Displacement and retracement | 1018 | -0.068 | -0.14 to +0.00 | -0.02 (-0.09 to +0.05) | +0.03 (-0.06 to +0.12) | 2 of 8 |
| **D8** | 10:00 New York gap setup | 248 | -0.061 | -0.21 to +0.09 | -0.02 (-0.16 to +0.13) | -0.01 (-0.17 to +0.16) | 2 of 8 |
| **X1** | Zone + CHOCH | 194 | -0.053 | -0.19 to +0.10 | -0.00 (-0.15 to +0.15) | -0.06 (-0.21 to +0.10) | 2 of 9 |
| **X2** | Zone + BOS | 65* | -0.030 | -0.20 to +0.15 | -0.02 (-0.19 to +0.16) | -0.01 (-0.21 to +0.20) | 0 of 9 |
| **X3** | Order block + gap | 333 | -0.068 | -0.18 to +0.05 | -0.04 (-0.15 to +0.08) | -0.02 (-0.15 to +0.11) | 1 of 9 |
| **X4** | Retest + confirmation | 282 | +0.070 | -0.06 to +0.20 | +0.11 (-0.03 to +0.24) | +0.12 (-0.01 to +0.25) | 5 of 9 |
| **X5** | Zone + sweep + displacement | 76* | -0.105 | -0.31 to +0.11 | -0.07 (-0.28 to +0.15) | +0.06 (-0.18 to +0.32) | 0 of 9 |
| **X6** | Premium/discount + structure | 189 | -0.074 | -0.21 to +0.06 | -0.02 (-0.17 to +0.12) | -0.02 (-0.17 to +0.13) | 2 of 9 |
| **X7** | Previous day level + session confirmation | 79* | -0.006 | -0.20 to +0.20 | +0.03 (-0.16 to +0.24) | +0.05 (-0.16 to +0.27) | 0 of 9 |

### How the closest test failed

X4 passed five marks: profit in both years, enough trades, profit in New York, profit with the other two exits, and positive before costs on OANDA. It failed these:

- **Ordinary entries:** +0.11 R better, but the range runs from -0.03 to +0.24.
- **False levels:** +0.12 R better, with a range of -0.01 to +0.25.
- **Its main component:** +0.12 R better than plain retests, with a range of -0.00 to +0.25.
- **Its best 10 trades:** without them the profit is gone (-0.001 R).

On OANDA prices it lost 0.06 R after costs. Confirming an edge of this size would take about 2,000 trades, or roughly 14 years at its current rate.

## Findings by group

### Group A: traditional levels

**The weakest group.** Fading support and resistance lost 0.12 R, and the loss is clear of zero. Previous day levels and rejection candles also lost clearly.

- **Real swing levels did worse than false ones.** Price went the right way first 48.3% of the time, against 51.4% at false levels.
- **Waiting for a rejection candle did not help.** It lost 0.13 R.
- **More touches did not make a level stronger.**

### Group B: supply and demand

Zones did not predict a stronger reaction than ordinary levels. First touches of zones went the right way 4.0 points more often than swing levels, with a range of -0.9 to +8.8.

- **Fresh zones were not better.** Results were similar on the first, second and third visit.
- **A stronger departure did not help.** Those zones did slightly worse.
- **The one hint:** second visits went the right way 54.6% of the time, against 49.2% at false zones. That range only just clears zero (0.1 to 10.6 points). It is one of 31 such comparisons, and it did not produce a profit.

### Group C: market structure and SMC

**The least bad group.** Trading with a break of structure or a change of character came out close to zero after costs.

- **Change of character** made +0.02 R, with a range of -0.05 to +0.09. It lost slightly in 2024.
- **Order blocks lost 0.12 R** and did worse than false blocks.
- **Higher-timeframe direction** added nothing over 1,541 trades.

### Group D: ICT

- **Fair value gaps lost 0.08 R** over 2,382 trades. This is the best-measured result in the study, and the loss is clear of zero.
- **Inversion gaps** came out at zero before costs.
- **Optimal trade entry did worse than other retracement depths.** Price went the right way first only 44.1% of the time.
- **Judas swing** made +0.03 R, with a range of -0.10 to +0.16. It lost slightly in 2024.
- **Sweeps** of equal highs and lows and of weekly levels showed nothing, which agrees with Master 08.

### Combinations

| | Combination | Net R | Main component | Difference | 95% range |
|---|---|---:|---:|---:|---:|
| **X1** | Zone + CHOCH | -0.053 | -0.065 | +0.012 | -0.13 to +0.16 |
| **X2*** | Zone + BOS | -0.030 | -0.065 | +0.035 | -0.17 to +0.24 |
| **X3** | Order block + gap | -0.068 | -0.118 | +0.050 | -0.03 to +0.13 |
| **X4** | Retest + confirmation | +0.070 | -0.052 | +0.122 | -0.00 to +0.25 |
| **X5*** | Zone + sweep + displacement | -0.105 | -0.065 | -0.040 | -0.24 to +0.18 |
| **X6** | Premium/discount + structure | -0.074 | -0.062 | -0.012 | -0.14 to +0.12 |
| **X7*** | Previous day level + session confirmation | -0.006 | -0.121 | +0.115 | -0.09 to +0.33 |

Five of the seven did a little better than their main component, but every range includes zero. Confirmation also made setups much rarer: X2, X5 and X7 had too few trades to judge.

## Location, prediction and profit

The brief asks to keep these apart.

1. **Interesting location:** only B3, second visits to zones, met this test, and by a hair. With this many comparisons, about one is expected by chance.
2. **Predicts movement:** none. No test clearly beat ordinary entries over 4 hours, even before allowing for 32 tests.
3. **Profitable after costs:** none.

**Right way first** means price moved 0.15 of the daily range in favour before the same distance against. D is the average daily range.

| | Went the right way first | At false levels | 4-hour move beyond ordinary entries, % of D | 95% range | Range allowing for 32 tests |
|---|---:|---:|---:|---:|---:|
| **A1** | 48.3% | 51.4% | -0.9 | -2.9 to +1.1 | -4.1 to +2.1 |
| **A2** | 47.6% | 51.3% | -0.8 | -3.8 to +2.1 | -5.7 to +4.1 |
| **A3** | 42.4% | 44.5% | -3.9 | -11.2 to +3.5 | -14.6 to +7.4 |
| **A4** | 47.6% | 49.9% | -0.2 | -2.8 to +2.4 | -4.6 to +3.6 |
| **A5** | 46.1% | 50.5% | -1.5 | -4.7 to +1.7 | -6.5 to +3.6 |
| **A6** | 47.6% | 51.8% | +0.4 | -3.1 to +4.0 | -5.0 to +6.2 |
| **B1** | 52.8% | 53.2% | -3.2 | -9.7 to +2.6 | -13.4 to +5.4 |
| **B2** | 54.0% | 46.0% | -1.4 | -6.5 to +3.8 | -9.3 to +6.9 |
| **B3** | 54.6% | 49.2% | -2.0 | -6.0 to +1.9 | -8.1 to +4.1 |
| **C1** | 50.9% | 50.4% | +1.0 | -2.6 to +4.4 | -5.3 to +5.9 |
| **C2** | 51.5% | 49.0% | +1.6 | -1.6 to +4.6 | -3.4 to +7.4 |
| **C3** | 52.2% | 49.6% | +1.6 | -0.4 to +3.7 | -1.6 to +4.9 |
| **C4** | 47.9% | 51.1% | -1.7 | -4.9 to +1.5 | -6.6 to +3.1 |
| **C5** | 55.0% | 49.7% | -0.5 | -4.8 to +3.9 | -7.6 to +6.3 |
| **C6** | 50.8% | 51.8% | +3.3 | -1.8 to +8.3 | -4.9 to +12.1 |
| **C7** | 52.3% | 50.6% | +0.2 | -2.0 to +2.4 | -3.1 to +3.7 |
| **C8** | 49.8% | none | +1.2 | -0.5 to +2.9 | -1.5 to +3.5 |
| **D1** | 49.8% | 50.4% | -0.3 | -1.4 to +0.7 | -2.2 to +1.3 |
| **D2** | 49.9% | 50.2% | -0.2 | -1.2 to +0.8 | -1.9 to +1.4 |
| **D3** | 51.4% | 51.5% | +0.9 | -3.4 to +5.5 | -6.0 to +7.9 |
| **D4** | 42.3% | 51.7% | -2.9 | -10.2 to +4.4 | -14.7 to +8.1 |
| **D5** | 46.5% | 51.2% | +1.2 | -3.8 to +6.3 | -7.7 to +9.4 |
| **D6** | 44.1% | 49.8% | -2.1 | -5.4 to +1.0 | -7.1 to +2.8 |
| **D7** | 50.7% | 47.4% | -0.2 | -2.1 to +1.6 | -3.2 to +2.7 |
| **D8** | 49.0% | 49.9% | +0.4 | -3.2 to +3.8 | -5.4 to +5.8 |
| **X1** | 47.2% | 49.1% | -1.5 | -5.7 to +2.8 | -8.1 to +5.6 |
| **X2** | 56.9% | 54.2% | -2.6 | -10.1 to +4.1 | -13.7 to +8.3 |
| **X3** | 49.9% | 49.3% | -1.9 | -5.8 to +2.1 | -8.5 to +4.0 |
| **X4** | 51.0% | 49.9% | +2.7 | -1.1 to +6.6 | -3.4 to +9.0 |
| **X5** | 41.0% | 43.7% | -0.8 | -6.9 to +5.6 | -10.4 to +9.4 |
| **X6** | 51.9% | 50.8% | -2.1 | -6.3 to +1.8 | -8.5 to +4.0 |
| **X7** | 47.5% | 43.6% | -0.1 | -7.6 to +7.5 | -11.6 to +11.7 |

## Fresh and tested zones, patterns, strength and age

Description only. These could not pass or rescue a test.

| Zones and levels | Trades | Right way first | Net R | 95% range |
|---|---:|---:|---:|---:|
| Swing levels, visit 1 | 1363 | 48.3% | -0.116 | -0.18 to -0.06 |
| Swing levels, visit 2 | 828 | 49.3% | -0.009 | -0.09 to +0.08 |
| Swing levels, visit 3 | 550 | 47.1% | -0.064 | -0.18 to +0.04 |
| Base zones, visit 1 | 449 | 52.2% | -0.065 | -0.17 to +0.04 |
| Base zones, visit 2 | 335 | 54.6% | -0.064 | -0.19 to +0.06 |
| Base zones, visit 3 | 252 | 55.1% | -0.043 | -0.19 to +0.11 |
| Pattern RBR | 73* | 57.5% | +0.088 | -0.17 to +0.36 |
| Pattern DBD | 71* | 47.9% | -0.239 | -0.50 to +0.04 |
| Pattern DBR | 75* | 60.7% | +0.037 | -0.23 to +0.33 |
| Pattern RBD | 85* | 48.3% | -0.103 | -0.32 to +0.11 |
| Weaker departure (under 1.4 bars) | 232 | 51.5% | +0.004 | -0.14 to +0.16 |
| Stronger departure | 232 | 53.2% | -0.144 | -0.28 to +0.00 |
| Touched within a day | 304 | 50.6% | -0.096 | -0.22 to +0.04 |
| Touched after a day | 147 | 55.9% | +0.008 | -0.17 to +0.20 |
| Order blocks, visit 1 | 547 | 47.9% | -0.118 | -0.20 to -0.03 |
| Order blocks, visit 2 | 401 | 52.5% | -0.060 | -0.15 to +0.04 |
| Order blocks, visit 3 | 313 | 50.8% | -0.091 | -0.20 to +0.02 |
| Base zones on H4 | 141 | 51.4% | -0.017 | -0.19 to +0.17 |
| Base zones on M15 | 1280 | 49.6% | -0.057 | -0.12 to +0.01 |

"Base zones" includes bases with no clear move before them, which B1 and B2 leave out.

## Trade detail

All in R except where shown. MFE and MAE are the best and worst points reached during a trade. Spread and slippage are the cost per trade. A win rate means nothing without the average loss and drawdown beside it.

| | Win rate | Avg win | Avg loss | Profit factor | Max drawdown | Held, min | MFE | MAE | Before costs | Spread | Slippage |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **A1** | 36% | +1.37 | -0.94 | 0.81 | 165 R | 106 | 0.93 | 0.89 | -0.055 | 0.043 | 0.023 |
| **A2** | 38% | +1.24 | -0.97 | 0.80 | 71 R | 108 | 0.90 | 0.89 | -0.055 | 0.048 | 0.024 |
| **A3*** | 31% | +1.46 | -0.99 | 0.68 | 20 R | 89 | 0.82 | 0.98 | -0.150 | 0.052 | 0.024 |
| **A4** | 37% | +1.47 | -0.94 | 0.91 | 70 R | 105 | 0.95 | 0.86 | +0.005 | 0.036 | 0.023 |
| **A5** | 38% | +1.15 | -0.91 | 0.77 | 54 R | 133 | 0.86 | 0.82 | -0.081 | 0.030 | 0.022 |
| **A6** | 35% | +1.49 | -0.94 | 0.84 | 41 R | 100 | 0.96 | 0.91 | -0.035 | 0.045 | 0.023 |
| **B1** | 41% | +1.21 | -0.94 | 0.88 | 20 R | 117 | 1.00 | 0.82 | -0.012 | 0.036 | 0.021 |
| **B2** | 42% | +1.19 | -0.93 | 0.92 | 14 R | 117 | 0.98 | 0.84 | +0.010 | 0.034 | 0.021 |
| **B3** | 38% | +1.32 | -0.92 | 0.89 | 29 R | 112 | 0.97 | 0.83 | -0.011 | 0.033 | 0.021 |
| **C1** | 46% | +0.64 | -0.56 | 0.98 | 14 R | 210 | 0.57 | 0.53 | +0.018 | 0.013 | 0.010 |
| **C2** | 46% | +0.63 | -0.50 | 1.07 | 10 R | 216 | 0.56 | 0.48 | +0.043 | 0.013 | 0.010 |
| **C3** | 45% | +0.90 | -0.76 | 0.96 | 44 R | 176 | 0.82 | 0.68 | +0.026 | 0.024 | 0.018 |
| **C4** | 38% | +1.03 | -0.83 | 0.77 | 68 R | 138 | 0.78 | 0.78 | -0.074 | 0.029 | 0.017 |
| **C5** | 41% | +1.02 | -0.88 | 0.80 | 27 R | 137 | 0.92 | 0.79 | -0.058 | 0.028 | 0.019 |
| **C6** | 41% | +1.21 | -0.85 | 1.00 | 19 R | 142 | 0.94 | 0.75 | +0.047 | 0.030 | 0.019 |
| **C7** | 42% | +1.08 | -0.81 | 0.98 | 31 R | 157 | 0.87 | 0.75 | +0.043 | 0.029 | 0.022 |
| **C8** | 46% | +0.78 | -0.69 | 0.95 | 54 R | 188 | 0.70 | 0.63 | +0.015 | 0.019 | 0.014 |
| **D1** | 39% | +1.22 | -0.90 | 0.85 | 216 R | 130 | 0.91 | 0.81 | -0.024 | 0.034 | 0.023 |
| **D2** | 39% | +1.26 | -0.90 | 0.91 | 127 R | 127 | 0.94 | 0.81 | +0.006 | 0.034 | 0.023 |
| **D3** | 40% | +1.31 | -0.94 | 0.95 | 23 R | 127 | 0.94 | 0.83 | +0.021 | 0.030 | 0.021 |
| **D4*** | 38% | +1.24 | -0.91 | 0.85 | 9 R | 127 | 0.81 | 0.91 | -0.030 | 0.033 | 0.022 |
| **D5** | 48% | +0.91 | -0.77 | 1.07 | 10 R | 175 | 0.79 | 0.69 | +0.059 | 0.018 | 0.013 |
| **D6** | 41% | +1.01 | -0.82 | 0.86 | 57 R | 153 | 0.77 | 0.75 | -0.026 | 0.026 | 0.016 |
| **D7** | 40% | +1.19 | -0.89 | 0.87 | 89 R | 133 | 0.91 | 0.80 | -0.014 | 0.033 | 0.022 |
| **D8** | 38% | +1.35 | -0.93 | 0.89 | 25 R | 116 | 0.95 | 0.82 | -0.008 | 0.030 | 0.022 |
| **X1** | 43% | +0.91 | -0.79 | 0.88 | 19 R | 165 | 0.80 | 0.74 | -0.012 | 0.023 | 0.017 |
| **X2*** | 43% | +0.61 | -0.52 | 0.90 | 7 R | 206 | 0.61 | 0.50 | -0.005 | 0.014 | 0.011 |
| **X3** | 40% | +1.06 | -0.82 | 0.86 | 30 R | 140 | 0.81 | 0.76 | -0.026 | 0.028 | 0.016 |
| **X4** | 45% | +1.15 | -0.80 | 1.16 | 14 R | 160 | 0.88 | 0.71 | +0.113 | 0.025 | 0.018 |
| **X5*** | 37% | +0.96 | -0.73 | 0.77 | 14 R | 172 | 0.76 | 0.76 | -0.068 | 0.022 | 0.016 |
| **X6** | 40% | +0.99 | -0.79 | 0.84 | 24 R | 170 | 0.81 | 0.73 | -0.024 | 0.028 | 0.021 |
| **X7*** | 51% | +0.73 | -0.76 | 0.98 | 8 R | 186 | 0.75 | 0.70 | +0.027 | 0.020 | 0.014 |

### By year, session, side and price source

OANDA columns lift the spread limit, except the last one. `*` marks fewer than 100 trades.

| | 2023 | 2024 | Tokyo | London | New York | Long | Short | OANDA net | OANDA before costs | OANDA within 55 points |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **A1** | -0.08 | -0.15 | -0.15 | -0.09 | -0.11 | -0.08 | -0.15 | -0.22 | -0.04 | -0.17 |
| **A2** | -0.10 | -0.14 | -0.12 | +0.04* | -0.21 | -0.08 | -0.15 | -0.20 | -0.02 | -0.12 |
| **A3** | -0.20* | -0.24* | -0.46* | +0.18* | -0.15* | -0.04* | -0.38* | -0.29 | -0.11 | -0.20* |
| **A4** | -0.06 | -0.05 | -0.15 | +0.02 | -0.04 | -0.03 | -0.07 | -0.13 | +0.05 | -0.10 |
| **A5** | -0.05 | -0.20 | -0.26 | +0.09* | -0.15 | -0.17 | -0.08 | -0.22 | -0.05 | -0.18* |
| **A6** | -0.13 | -0.07 | -0.22 | -0.06* | -0.04 | -0.06 | -0.14 | -0.18 | +0.01 | -0.23 |
| **B1** | -0.23* | +0.11* | +0.12* | -0.52* | +0.04* | +0.09* | -0.23* | -0.03 | +0.14 | -0.33* |
| **B2** | -0.15* | +0.04* | -0.14* | +0.06* | -0.05* | +0.03* | -0.10* | -0.13 | +0.03 | -0.19* |
| **B3** | -0.01 | -0.11 | -0.05* | -0.15* | -0.04 | -0.01 | -0.12 | -0.15 | +0.01 | -0.20* |
| **C1** | +0.00 | -0.01 | -0.14 | +0.05 | +0.07 | +0.04 | -0.07 | -0.06 | +0.01 | -0.07 |
| **C2** | +0.05 | -0.01 | -0.03 | -0.10* | +0.12 | +0.04 | -0.01 | -0.02 | +0.05 | -0.08 |
| **C3** | +0.03 | -0.06 | -0.03 | -0.04 | +0.01 | +0.01 | -0.06 | -0.11 | +0.02 | -0.03 |
| **C4** | -0.14 | -0.10 | -0.18 | -0.20 | -0.06 | -0.09 | -0.14 | -0.16 | -0.03 | -0.23 |
| **C5** | -0.09* | -0.12* | -0.02* | -0.31* | -0.06 | -0.19* | -0.01* | -0.20 | -0.05 | -0.08* |
| **C6** | +0.17* | -0.16* | -0.12* | +0.11* | +0.01* | +0.08* | -0.08* | -0.18 | -0.02 | -0.05* |
| **C7** | +0.05 | -0.07 | -0.10 | +0.26 | -0.04 | -0.04 | +0.02 | -0.11 | +0.06 | -0.12 |
| **C8** | -0.03 | -0.00 | +0.05 | -0.07 | -0.03 | +0.00 | -0.04 | -0.10 | +0.01 | -0.15 |
| **D1** | -0.09 | -0.07 | -0.11 | -0.05 | -0.07 | -0.04 | -0.12 | -0.18 | +0.00 | -0.16 |
| **D2** | -0.07 | -0.02 | -0.05 | -0.10 | -0.03 | -0.02 | -0.08 | -0.15 | +0.03 | -0.20 |
| **D3** | -0.14 | +0.09 | -0.21* | +0.10* | +0.01 | -0.04 | -0.03 | -0.10 | +0.07 | -0.18* |
| **D4** | -0.15* | -0.01* | -0.23* | +0.26* | -0.15* | +0.04* | -0.21* | -0.19 | -0.02 | -0.02* |
| **D5** | +0.07 | -0.01 | none | -0.12* | +0.10 | -0.03 | +0.10* | -0.05 | +0.04 | +0.17* |
| **D6** | -0.14 | +0.00 | -0.10 | +0.02 | -0.09 | -0.04 | -0.10 | -0.15 | -0.02 | -0.18 |
| **D7** | -0.12 | -0.02 | -0.17 | -0.13 | +0.04 | -0.03 | -0.11 | -0.19 | -0.02 | -0.26 |
| **D8** | -0.01 | -0.12 | none | none | -0.06 | -0.10 | -0.02 | -0.12 | +0.05 | -0.03* |
| **X1** | -0.05* | -0.06 | -0.09* | -0.04* | -0.05 | -0.07 | -0.03* | -0.10 | +0.03 | -0.26* |
| **X2** | -0.01* | -0.05* | +0.16* | +0.24* | -0.21* | -0.14* | +0.08* | -0.11 | -0.03 | -0.06* |
| **X3** | -0.11 | -0.03 | -0.14* | -0.04* | -0.05 | -0.03 | -0.11 | -0.14 | -0.01 | -0.28 |
| **X4** | +0.05 | +0.09 | +0.00* | +0.08* | +0.10 | +0.11 | +0.02 | -0.05 | +0.08 | -0.10* |
| **X5** | -0.20* | +0.00* | -0.20* | -0.20* | -0.06* | -0.25* | +0.04* | -0.19 | -0.08 | -0.22* |
| **X6** | -0.14* | -0.02 | -0.04 | -0.10* | -0.13* | +0.05* | -0.20* | -0.15 | +0.00 | -0.17* |
| **X7** | -0.06* | +0.06* | none | +0.17* | -0.08* | +0.00* | -0.02* | -0.17 | -0.05 | -0.07* |

**Costs decide little here.** The average cost was 0.05 R on Exness and 0.15 R on OANDA. Even before costs, only 13 of the 32 made money, against 17 expected from chance alone. No test made money after costs on OANDA.

## Checks

| Check | Result |
|---|---|
| Rules unchanged since commit `6bc609a` | Yes. The three rule scripts are byte-identical, and the rules section below is unchanged |
| Look-ahead | Data cut at 24 random moments. About 31,000 events rebuilt, all identical |
| Direction-free markets | 96 runs of all 32 tests. All average close to zero |
| Can it see an effect? | Planted effects found in 20 of 21 cases |
| Second implementation, sharing no code | 9 tests rebuilt from the rules. 8 match trade for trade with identical results. D1 matches on 2,379 of 2,382 trades (-0.081 against -0.080 R) |
| Earlier research tests | 41 passed |

**Why D1 differs:** during a quote gap, the first version counts the last known price as having left the zone, and the second waits for a real quote. The original rule was kept.

The application and engine test suites were not run, because no application or engine file changed.

## Limits

- **2023 and 2024 were not fresh.** Earlier phases used them. Reuse can flatter results, and these still failed.
- **Gold rose through the period.** The C1 comparison removes that effect.
- **Exness spreads may be too low.** The archive shows 0.11 to 0.13 USD, almost constant. Real fills could cost more.
- **OANDA rarely met the 55-point limit in 2024,** so its results within the limit rest on few trades.
- **Slippage of 5 points is an assumption,** not a measurement.
- **One definition per concept.** Traders draw these in many ways. A different definition might behave differently, but trying many until one worked is what the brief rules out.
- **Weekly and daily bars supplied levels only.** H1 and H4 gave structure, M15 gave gaps and setups, M5 and M1 gave confirmation and entry.
- **News was not filtered.**
- **Reproducing this needs local files.** The brief keeps the scripts and data in `data/research-13/`, which Git ignores. A clone of the repository will not contain them. Only their fingerprints are recorded here.

## Recommendation

**Do not build any of these.** Do not reopen X4 by adjusting it on the same two years. If it is ever revisited, the honest route is to leave its rules exactly as they are and collect new trades, knowing that a clear answer would take years.

After Masters 05 to 11 and this one, price patterns on gold have been tested widely with no usable edge found.

## Boundaries kept

Research only. No application, Worker, Durable Object or engine file changed. All three retired strategies stay retired, and none is approved. The risk controls and the 55-point limit are unchanged. There was no deployment, bot start, broker activity, purchase, new account or new data source.

## Rules, fixed before any real result was seen

Written after counting events and testing the bench on made-up markets, and before any price move or trade result on real data was calculated. Two definitions were loosened on **counts alone**: base zones, and the waiting time in X2 and X7. X6 was redefined for the same reason.

### Data and periods

- **Development:** 2023 and 2024. These years were already used in Masters 05, 06, 08, 10R and 11, so they are **not untouched evidence**.
- **Validation:** 2025, opened only for tests that pass development. Masters 10R and 11 used 2025 for other questions.
- **2026:** not opened.
- **Prices:** Exness bid and ask are the main source, because its spread is inside the 55-point limit. OANDA repeats every test, with and without the limit.

### Shared definitions

- **Trading day:** 17:00 to 17:00 New York. **D:** average range of the last 14 completed days.
- **Average bar:** mean range of the last 20 bars of that timeframe.
- **Swing:** a bar higher (or lower) than the 3 bars either side on H1, or 2 on H4, M15 and M5. It is **known only when the last of those bars closes**.
- **Trend:** the direction of the last close beyond a confirmed swing.
- **Touch:** price first leaves a level or zone by half an average bar, then comes back to its near edge. H1 zones last 14 days, M15 zones one day.
- **Every event is stamped with the minute at which it could first be known.** Entry is the open of that minute.

### Single concepts

Longs are described. Shorts mirror them.

| | Concept | Entry | Stop beyond |
|---|---|---|---|
| **A1** | Swing support and resistance | First touch of an H1 swing low | Quarter of an average bar past the level |
| **A2** | Previous day high and low | First touch in the day, faded | Same |
| **A3** | Previous week high and low | First touch in the week, faded | Same |
| **A4** | Breakout and retest | H1 close 0.1 bar beyond a swing, then a touch from the other side within a day | Same |
| **A5** | Rejection | After an A1 touch, one of the next two M15 bars pierces the level, closes back above it, and has a wick of at least half its range | The wick |
| **A6** | Multiple-touch level | Touch of a level with two or more H1 swings within 0.05 D over 10 days | As A1 |
| **B1** | Continuation base | First touch of a rally-base-rally zone (short: drop-base-drop) | Far edge |
| **B2** | Reversal base | First touch of a drop-base-rally zone (short: rally-base-drop) | Far edge |
| **B3** | Tested zone | Second visit to any base zone | Far edge |
| **C1** | Break of structure, external | H1 close beyond the last swing high in an uptrend | Start of the leg |
| **C2** | Change of character | H1 close beyond the last swing high in a downtrend | Start of the leg |
| **C3** | Internal structure | M15 break of structure in the H1 trend's direction | Start of the leg |
| **C4** | Order block | First touch of the last down candle before an H1 break whose leg is at least 1.5 bars | Far edge |
| **C5** | Breaker block | At a change of character after price had taken out the earlier swing: retest of the last opposite candle at the broken swing | Far edge |
| **C6** | Mitigation block | The same, where the earlier swing had **not** been taken out | Far edge |
| **C7** | Premium and discount | First H1 close in the bottom quarter of the last swing range, at least 0.5 D wide | Range end |
| **C8** | Higher-timeframe bias | H4 trend at 09:00 Tokyo, 08:00 London and 08:30 New York | 0.25 D |
| **D1** | Fair value gap | First touch of an M15 three-candle gap of at least a quarter bar | Far edge |
| **D2** | Inversion gap | First retest, from the other side, of a gap that a candle closed through | Far edge |
| **D3** | Equal highs and lows | Price trades 0.02 D past an A6 level, then an M5 close back inside within 2 hours | The extreme |
| **D4** | Previous week liquidity | The same at the previous week's high or low | The extreme |
| **D5** | Judas swing | Within 90 minutes of 08:00 London or 08:30 New York, price moves 0.15 D one way, then an M5 close crosses back over the opening price within 3 hours | The extreme |
| **D6** | Optimal trade entry | After an H1 break, a 70.5% retracement of the leg | Start of the leg |
| **D7** | Displacement and retracement | Three M15 bars move at least 2.5 bars and close near their extreme, then price retraces half within 8 hours | Start of the move |
| **D8** | 10:00 New York setup | First M5 gap formed from 10:00 to 11:00, touched by 12:00 | Far edge |

A base is 1 to 3 H1 bars with bodies no more than half their range and a total height up to 1.5 bars, followed within 3 bars by a close at least one bar away. "Rally" or "drop" before it means a move of at least half a bar over 3 bars.

### Combinations

The seven suggested in the brief, and no others.

| | Combination | Rule | Main component |
|---|---|---|---|
| **X1** | Zone + change of character | H1 base zone touched, then an M5 change of character within 2 hours | Base zones |
| **X2** | Zone + break of structure | The same with an M15 break of structure within 8 hours | Base zones |
| **X3** | Order block + gap | C4 where an unfilled M15 gap overlaps the block | C4 |
| **X4** | Break, retest, confirmation | A4, then an M5 change of character within 2 hours | A4 |
| **X5** | Zone + sweep + displacement | Base zone touched, the last M15 swing taken out, then an M5 surge away, all within 2 hours | Base zones |
| **X6** | Discount + structure | M15 break in the H1 trend's direction, in the favourable half of the H1 range | M15 breaks with the trend |
| **X7** | Previous day level + confirmation | A2 in London or New York, then an M5 change of character within 4 hours | A2 |

A close beyond the zone's far edge before confirmation cancels the setup.

### Execution

Master 04H conventions: buy at the ask and sell at the bid; 5 points of slippage on entries, stops and time exits, which is an **assumption, not a measurement**; if one minute touches both stop and target, the stop counts; a gap fills at the gap. The **55-point limit is unchanged**. Every stop is held between 0.15 D and 0.5 D.

- **Exit A, judged:** target 2 R, longest hold 4 hours, flat by 16:45 New York. B is a 1 R target. C has no target.
- Entries only in the Tokyo, London and New York sessions, none after 14:45 New York. One position at a time per test.

### Controls

- **C1, ordinary entries:** same side, clock time, stop and exit on up to 40 other days within 60 days.
- **C2, false levels:** the same rule with every level moved by 0.2 or 0.35 D either way. Where moving a level makes no sense: D5 and D8 use other start times, D6 uses other retracement depths, X6 uses the wrong half of the range, and C8 has none.
- **Direction-free markets:** real minutes with each move randomly mirrored, which keeps volatility and removes direction.

### What counts as what

1. **Interesting location:** price reaches 0.15 D in the expected direction before 0.15 D against, more often than at false levels.
2. **Predictive:** the average move over 4 hours beats ordinary entries, with an interval that allows for 32 tests (99.8%). A plain 95% result is reported as a hint only.
3. **Tradable:** passes every mark below.

### Pass marks, 2023 and 2024

1. Profit after costs in each year, and profit factor above 1.
2. At least 100 trades. Fewer means "not enough evidence".
3. Better than ordinary entries (C1), 95% interval.
4. Better than false levels (C2), 95% interval, where they exist.
5. Profit in New York.
6. Still profitable without its best month, and without its best 10 trades.
7. Exits B and C also profitable.
8. Positive before costs on OANDA prices.
9. Combinations: better than the main component, 95% interval.

**2025** opens once, only for tests that pass all of these. There: profit after costs, better than C1, and an interval above zero, shared across the tests opened. At most two candidates are recommended. If none passes, 2025 stays closed.

**For description only, and unable to pass or rescue anything:** first, second and third visits; the four base patterns; zone strength and age; the same zones on H4 and M15; results by session, year, side and H4 trend.

### Checks already done on the bench

| Check | Result |
|---|---|
| Look-ahead: data cut at 24 random moments | About 31,000 events rebuilt, all identical |
| 96 direction-free markets, no costs | All 32 tests average between -0.006 and +0.019 R, each within about two standard errors of zero |
| Can it see an effect? A drift of 0.05, 0.1 and 0.2 D planted after events, 7 tests | Found in 20 of 21 cases. B1 missed the smallest |

### Script fingerprints

The brief keeps the scripts in `data/research-13/`, which Git ignores. SHA-256 at the time of this commit:

| Script | SHA-256 |
|---|---|
| `lib.py` | `0d5d8fb371598c1f7f0e0c843c67d0d788ed628d800773bb8b41d2ce76932b9a` |
| `tests.py` | `0b23b9140f91a390243cb7205a4047e34dd68eaca823f323b49153b668cd5e94` |
| `study.py` | `5543b89d22a46f012eee57d4113555b9e260a204271e0ce7f495768d6adb65bb` |

## Appendix: scripts added after the rules were fixed

They read saved results, repeat them or describe them. None changes a rule.

| Script | SHA-256 |
|---|---|
| `describe.py` | `76cfd99661d2a902632ac3a978de7d9a423b7c113009d0b3bc80a914e2d02b8b` |
| `check.py` | `c6942ef5533fd0fb7109f5c1136438eadf3f2411a5dea9b54889d7303cbc3869` |
| `extra.py` | `39466cbb00ea8aff00bfcb8c3c5ee6d484fb5861e55aa113e722133392994215` |
| `tables.py` | `5b0b9ae1a993eb9de9937801591eea847f3c310b9a19813d4a6dbce331074880` |
| `report.py` | `e93f48a1b4491cdb858d222a99779ee41105b18783f80a571cb10d7072522513` |
