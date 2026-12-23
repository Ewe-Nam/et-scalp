# Adaptive holding, exits and the six-position limit

23 December 2026. Research and audit only, on simulated paper trades. The app was not changed.

## Verdict: NO-GO

**Holding longer while the move looks valid did not improve results.** All 13 exits lost money after costs in 2023, 2024 and 2025, on both data sources.

- **The entry has no measurable edge.** Before any costs, the average trade made about zero: -0.001 R with the adaptive exit (95% range -0.022 to +0.021 R). An exit rule can only reshape a result like that. Costs then took about 0.16 R per trade.
- **Reading the market added nothing measurable.** Adaptive exits did no better than the same holding times dealt out at random to other trades.
- **The desk does not enforce six positions.** The limit is per account. Two accounts held 12 and three held 18.

These results cover one mechanical version of "pullback, then renewed movement". They do not show that every possible entry fails.

## 1. Method and data

The rules were committed before any trade was simulated (`d62a379`), in [PROTOCOL.md](../research/adaptive-exit/PROTOCOL.md). One amendment followed, also before any result: the stop is measured from the bid, not the fill.

| Set | Coverage | Status |
|---|---|---|
| Exness ticks | January 2023 to December 2025, 774 trading days | Used by earlier research. Spreads are indicative, not verified fills |
| OANDA practice | 153 sampled weekdays, 2023 to 2025, five-second bid and ask | Used in the previous report. Not Exness prices |
| Exness ticks, January to October 2022 | Not downloaded | Still untouched |
| 2026 | Not used | Seen by earlier work |

Reports 05 to 14 and the last feasibility report were checked for used dates. 2023 and 2024 are development data. **2025 is a repeat check, not a holdout.** The two sources were never combined.

**Costs:** the spread is recorded. Slippage is an assumed $0.05 on each market order, and none on targets. Fills come one second after each decision. Commission and overnight financing are not included.

## 2. The entry sample

Every exit used the same entries, fills and stops.

1. M5 direction comes from the desk's own trend rule: price above a rising 20-bar average, or the mirror.
2. M1 pulls back at least 0.5 ATR, then closes back in the M5 direction, beyond the previous bar.
3. Within 30 seconds, price trades beyond that bar.
4. The protective stop goes behind the pullback, at least 1 ATR from the price it is watched on. The distance from fill to stop is 1 R.

| | Exness | OANDA |
|---|---|---|
| Entries | 23,600 | 4,783 |
| By year | 8,153 / 7,740 / 7,707 | 1,599 / 1,664 / 1,520 |
| Buys | 53.2% | 53.7% |
| Typical 1 R, by year | $1.10 / $1.62 / $2.50 | $1.37 / $1.80 / $2.76 |
| Average spread, by year | $0.127 / $0.119 / $0.112 | $0.560 / $0.662 / $0.894 |
| Round-trip cost, by year | 0.23 / 0.15 / 0.10 R | 0.48 / 0.43 / 0.36 R |
| Spread within the desk's 55-point limit, by year | 100% each year | 55% / 2% / 0.4% |

At OANDA's recorded spreads, the desk would have refused nearly all of the 2024 and 2025 entries.

## 3. Exit definitions

All exits keep the protective stop. Decisions use only bars that had closed.

| Term | Rule, for a buy |
|---|---|
| Direction valid | The M5 rule still says up |
| Direction weak | M5 neutral, or M1 momentum lost. Never closes an adaptive trade on its own |
| Confirmed invalidation | M5 not up on two completed five-minute bars in a row |
| Confirmed reversal | M5 says down on a completed five-minute bar |
| Momentum lost | Two M1 bars in a row closed down, and the last close is below the close five bars earlier |
| Meaningful progress | Best gain is at least 0.25 R above its level five minutes ago |
| Trailing stop | Starts after a 1 R gain, sits 1 R behind the best price, only tightens |
| Maximum time | 30 minutes. 5, 15 and 60 were also tested |

**Adaptive** closes on invalidation, reversal, or lost momentum without progress. So one weak candle or a brief pullback does not close a trade.

## 4 and 5. Results after costs

### Exness, 23,600 trades per exit

| Exit | Win rate | Net $ per oz | Net R | Total R | Average win | Average loss | Largest fall |
|---|---|---|---|---|---|---|---|
| Fixed 5 s | 12.5% | -0.24 | -0.168 | -3,962 | +0.09 R | -0.20 R | 3,962 R |
| Fixed 10 s | 16.6% | -0.24 | -0.169 | -3,992 | +0.12 R | -0.23 R | 3,992 R |
| Fixed 15 s | 19.1% | -0.24 | -0.171 | -4,024 | +0.14 R | -0.24 R | 4,024 R |
| Fixed 30 s | 24.2% | -0.24 | -0.172 | -4,068 | +0.19 R | -0.29 R | 4,069 R |
| Fixed 60 s | 30.3% | -0.23 | -0.166 | -3,920 | +0.26 R | -0.35 R | 3,924 R |
| Fixed 2 min | 35.1% | -0.23 | -0.165 | -3,890 | +0.37 R | -0.45 R | 3,898 R |
| Fixed 5 min | 38.6% | -0.23 | -0.163 | -3,848 | +0.60 R | -0.64 R | 3,858 R |
| Target 1 R | 43.1% | -0.22 | -0.162 | -3,815 | +0.94 R | -0.99 R | 3,820 R |
| Target 2 R | 33.7% | -0.21 | -0.165 | -3,891 | +1.43 R | -0.97 R | 3,906 R |
| M1 momentum lost | 28.4% | -0.23 | -0.170 | -4,016 | +1.06 R | -0.66 R | 4,030 R |
| M5 direction lost | 29.8% | -0.21 | -0.166 | -3,924 | +1.61 R | -0.92 R | 3,954 R |
| Adaptive | 30.1% | -0.21 | -0.161 | -3,799 | +1.22 R | -0.76 R | 3,821 R |
| Adaptive + trailing | 36.1% | -0.22 | -0.164 | -3,865 | +0.90 R | -0.76 R | 3,887 R |

One ounce is 0.01 lot. These totals take every signal; section 7 applies the six-position limit. Largest fall is measured on closed trades.

### OANDA, 4,783 trades per exit

| Exit | Win rate | Net $ per oz | Net R | Total R | Average win | Average loss | Largest fall |
|---|---|---|---|---|---|---|---|
| Fixed 5 s | 0.6% | -0.80 | -0.423 | -2,022 | +0.12 R | -0.43 R | 2,022 R |
| Fixed 10 s | 1.7% | -0.79 | -0.422 | -2,019 | +0.12 R | -0.43 R | 2,019 R |
| Fixed 15 s | 2.7% | -0.80 | -0.421 | -2,016 | +0.12 R | -0.44 R | 2,016 R |
| Fixed 30 s | 5.1% | -0.80 | -0.423 | -2,024 | +0.15 R | -0.46 R | 2,024 R |
| Fixed 60 s | 9.3% | -0.79 | -0.420 | -2,007 | +0.21 R | -0.48 R | 2,007 R |
| Fixed 2 min | 14.7% | -0.79 | -0.420 | -2,008 | +0.28 R | -0.54 R | 2,009 R |
| Fixed 5 min | 21.9% | -0.80 | -0.425 | -2,031 | +0.45 R | -0.67 R | 2,032 R |
| Target 1 R | 30.7% | -0.75 | -0.400 | -1,915 | +0.88 R | -0.97 R | 1,915 R |
| Target 2 R | 25.8% | -0.76 | -0.403 | -1,929 | +1.17 R | -0.95 R | 1,929 R |
| M1 momentum lost | 19.2% | -0.75 | -0.411 | -1,967 | +0.97 R | -0.74 R | 1,967 R |
| M5 direction lost | 23.8% | -0.73 | -0.395 | -1,887 | +1.31 R | -0.93 R | 1,887 R |
| Adaptive | 20.9% | -0.74 | -0.412 | -1,970 | +1.04 R | -0.79 R | 1,970 R |
| Adaptive + trailing | 23.8% | -0.75 | -0.410 | -1,960 | +0.86 R | -0.80 R | 1,960 R |

### Net R by year, Exness

| Exit | 2023 | 2024 | 2025 | Before costs, all years |
|---|---|---|---|---|
| Fixed 5 s | -0.225 | -0.167 | -0.108 | -0.008 (-0.010 to -0.006) |
| Fixed 10 s | -0.226 | -0.168 | -0.110 | -0.009 (-0.011 to -0.006) |
| Fixed 15 s | -0.228 | -0.169 | -0.111 | -0.010 (-0.013 to -0.007) |
| Fixed 30 s | -0.231 | -0.170 | -0.112 | -0.012 (-0.016 to -0.008) |
| Fixed 60 s | -0.221 | -0.165 | -0.108 | -0.006 (-0.010 to -0.001) |
| Fixed 2 min | -0.221 | -0.164 | -0.106 | -0.004 (-0.011 to +0.002) |
| Fixed 5 min | -0.210 | -0.168 | -0.109 | -0.003 (-0.013 to +0.008) |
| Target 1 R | -0.221 | -0.153 | -0.108 | -0.015 (-0.030 to +0.000) |
| Target 2 R | -0.227 | -0.164 | -0.100 | -0.011 (-0.032 to +0.010) |
| M1 momentum lost | -0.222 | -0.167 | -0.118 | -0.010 (-0.027 to +0.008) |
| M5 direction lost | -0.223 | -0.171 | -0.101 | -0.006 (-0.032 to +0.020) |
| Adaptive | -0.220 | -0.164 | -0.095 | -0.001 (-0.022 to +0.021) |
| Adaptive + trailing | -0.212 | -0.168 | -0.108 | -0.003 (-0.020 to +0.014) |

### Net R by year, OANDA

| Exit | 2023 | 2024 | 2025 | Before costs, all years |
|---|---|---|---|---|
| Fixed 5 s | -0.477 | -0.427 | -0.362 | +0.002 (-0.000 to +0.005) |
| Fixed 10 s | -0.480 | -0.424 | -0.358 | +0.003 (-0.001 to +0.006) |
| Fixed 15 s | -0.479 | -0.424 | -0.358 | +0.004 (-0.000 to +0.008) |
| Fixed 30 s | -0.482 | -0.426 | -0.358 | +0.002 (-0.004 to +0.008) |
| Fixed 60 s | -0.471 | -0.429 | -0.355 | +0.006 (-0.002 to +0.014) |
| Fixed 2 min | -0.465 | -0.435 | -0.356 | +0.006 (-0.007 to +0.019) |
| Fixed 5 min | -0.464 | -0.447 | -0.359 | +0.001 (-0.017 to +0.020) |
| Target 1 R | -0.420 | -0.443 | -0.334 | +0.020 (-0.012 to +0.050) |
| Target 2 R | -0.412 | -0.456 | -0.336 | +0.021 (-0.017 to +0.060) |
| M1 momentum lost | -0.430 | -0.465 | -0.333 | +0.015 (-0.017 to +0.051) |
| M5 direction lost | -0.404 | -0.456 | -0.318 | +0.032 (-0.012 to +0.079) |
| Adaptive | -0.421 | -0.479 | -0.329 | +0.014 (-0.021 to +0.052) |
| Adaptive + trailing | -0.413 | -0.466 | -0.344 | +0.016 (-0.016 to +0.048) |

The last column gives the 95% range. On Exness, every net average is below zero in every year, with its whole 95% range below zero. The same holds on OANDA.

### Did the exit rule help?

Difference in net R on the same Exness trades, with 98.75% ranges to allow for four comparisons:

| Exit | Against fixed 5 min, 2023 to 2024 | Against fixed 5 min, 2025 | Against random timing, 2023 to 2024 | Against random timing, 2025 |
|---|---|---|---|---|
| M1 momentum lost | -0.006 (-0.025 to +0.013) | -0.009 (-0.035 to +0.020) | 0.000 (-0.015 to +0.014) | -0.006 (-0.027 to +0.018) |
| M5 direction lost | -0.009 (-0.042 to +0.024) | +0.008 (-0.040 to +0.055) | -0.002 (-0.013 to +0.009) | -0.001 (-0.018 to +0.016) |
| Adaptive | -0.004 (-0.026 to +0.018) | +0.014 (-0.025 to +0.053) | -0.001 (-0.014 to +0.015) | +0.014 (-0.010 to +0.038) |
| Adaptive + trailing | -0.002 (-0.018 to +0.014) | +0.002 (-0.021 to +0.026) | +0.002 against Adaptive (-0.014 to +0.017) | -0.012 against Adaptive (-0.038 to +0.012) |

Every range includes zero. OANDA shows the same: no exit beat the fixed hold or its random-timing control with a range above zero.

### Maximum holding time, Exness net R

| Exit | 5 min | 15 min | 30 min | 60 min |
|---|---|---|---|---|
| Target 1 R | -0.161 | -0.160 | -0.162 | -0.162 |
| Target 2 R | -0.161 | -0.162 | -0.165 | -0.168 |
| M1 momentum lost | -0.165 | -0.168 | -0.170 | -0.169 |
| M5 direction lost | -0.163 | -0.164 | -0.166 | -0.157 |
| Adaptive | -0.163 | -0.163 | -0.161 | -0.160 |
| Adaptive + trailing | -0.162 | -0.164 | -0.164 | -0.164 |

No maximum came close to break-even.

## 6. MAE, MFE and giveback

MAE is the worst open result and MFE the best. Giveback runs from the best open gain to the exit.

### Exness

| Exit | MAE | MFE | Giveback | Hold: average | Median | Longest | Closed too early | Reversed into loss | Cost share |
|---|---|---|---|---|---|---|---|---|---|
| Fixed 5 s | -0.20 R | 0.03 R | 0.16 R | 6 s | 6 s | 68 s | 17% | 1% | 252% |
| Fixed 10 s | -0.24 R | 0.04 R | 0.18 R | 10 s | 11 s | 68 s | 20% | 1% | 189% |
| Fixed 15 s | -0.26 R | 0.06 R | 0.19 R | 15 s | 16 s | 68 s | 23% | 3% | 162% |
| Fixed 30 s | -0.31 R | 0.10 R | 0.24 R | 30 s | 31 s | 68 s | 27% | 4% | 119% |
| Fixed 60 s | -0.39 R | 0.17 R | 0.30 R | 60 s | 61 s | 106 s | 31% | 7% | 82% |
| Fixed 2 min | -0.48 R | 0.28 R | 0.41 R | 116 s | 2.0 min | 2.6 min | 36% | 12% | 59% |
| Fixed 5 min | -0.61 R | 0.49 R | 0.62 R | 4.4 min | 5.0 min | 9.9 min | 43% | 21% | 38% |
| Target 1 R | -0.76 R | 0.59 R | 0.73 R | 10.4 min | 7.0 min | 30.1 min | 58% | 24% | 21% |
| Target 2 R | -0.82 R | 0.86 R | 1.00 R | 14.5 min | 11.5 min | 30.2 min | 56% | 41% | 19% |
| M1 momentum lost | -0.63 R | 0.83 R | 0.97 R | 8.3 min | 6.2 min | 30.0 min | 48% | 39% | 32% |
| M5 direction lost | -0.81 R | 1.11 R | 1.25 R | 16.6 min | 14.9 min | 30.3 min | 52% | 47% | 20% |
| Adaptive | -0.70 R | 0.96 R | 1.09 R | 10.9 min | 8.9 min | 30.0 min | 49% | 41% | 26% |
| Adaptive + trailing | -0.67 R | 0.83 R | 0.96 R | 8.9 min | 7.2 min | 30.0 min | 47% | 29% | 28% |

### OANDA

| Exit | MAE | MFE | Giveback | Hold: average | Median | Longest | Closed too early | Reversed into loss | Cost share |
|---|---|---|---|---|---|---|---|---|---|
| Fixed 5 s | -0.45 R | 0.00 R | 0.40 R | 5 s | 5 s | 50 s | 19% | 0% | 992% |
| Fixed 10 s | -0.47 R | 0.00 R | 0.40 R | 10 s | 10 s | 50 s | 24% | 0% | 689% |
| Fixed 15 s | -0.49 R | 0.01 R | 0.40 R | 15 s | 15 s | 50 s | 17% | 0% | 588% |
| Fixed 30 s | -0.53 R | 0.02 R | 0.41 R | 30 s | 30 s | 55 s | 21% | 3% | 429% |
| Fixed 60 s | -0.59 R | 0.04 R | 0.43 R | 59 s | 60 s | 85 s | 23% | 6% | 299% |
| Fixed 2 min | -0.66 R | 0.09 R | 0.48 R | 112 s | 2.0 min | 2.6 min | 32% | 12% | 215% |
| Fixed 5 min | -0.75 R | 0.22 R | 0.61 R | 4.2 min | 5.0 min | 5.4 min | 38% | 17% | 146% |
| Target 1 R | -0.87 R | 0.42 R | 0.80 R | 11.4 min | 7.7 min | 30.7 min | 52% | 23% | 82% |
| Target 2 R | -0.88 R | 0.57 R | 0.95 R | 14.1 min | 10.4 min | 30.7 min | 49% | 35% | 79% |
| M1 momentum lost | -0.76 R | 0.48 R | 0.87 R | 7.8 min | 5.9 min | 30.0 min | 45% | 35% | 113% |
| M5 direction lost | -0.88 R | 0.68 R | 1.04 R | 14.8 min | 10.6 min | 30.7 min | 46% | 39% | 78% |
| Adaptive | -0.80 R | 0.55 R | 0.94 R | 9.8 min | 7.7 min | 30.0 min | 44% | 36% | 100% |
| Adaptive + trailing | -0.80 R | 0.50 R | 0.89 R | 8.9 min | 6.9 min | 30.0 min | 43% | 27% | 103% |

- **Closed too early:** share of winners where price went at least 0.5 R further within 10 minutes, before returning to entry. This looks ahead for scoring only.
- **Reversed into loss:** of trades that were at least 0.5 R ahead, the share that lost. Very few trades get that far on the shortest holds.
- **Cost share:** all costs divided by the total midpoint gains of the trades that moved the right way. Above 100% means costs exceeded all of those gains.

Longer holds had bigger winners and a lower cost share. They also had bigger losers and more giveback, and these cancelled out. Trailing cut the reversals from 41% to 29%, but also cut the average winner from 1.22 to 0.90 R.

Some holds run past their maximum because no fresh quote was available at that moment.

## 7. Portfolio with at most six positions

Signals were taken in time order on Exness, with one position each. A trade was refused if six were open, or if a position in the same direction was losing (no averaging down). "Cap only" drops the second rule. Equity is marked every minute.

| Exit | Trades taken | Refused: full | Refused: averaging down | Most open | Time with six open | Net R | Largest fall | Net R, cap only | Refused: full, cap only |
|---|---|---|---|---|---|---|---|---|---|
| Fixed 5 s | 23,600 | 0 | 0 | 1 | 0.00% | -3,962 | 3,962 R | -3,962 | 0 |
| Fixed 10 s | 23,600 | 0 | 0 | 1 | 0.00% | -3,992 | 3,992 R | -3,992 | 0 |
| Fixed 15 s | 23,600 | 0 | 0 | 1 | 0.00% | -4,024 | 4,024 R | -4,024 | 0 |
| Fixed 30 s | 23,600 | 0 | 0 | 1 | 0.00% | -4,068 | 4,069 R | -4,068 | 0 |
| Fixed 60 s | 23,600 | 0 | 0 | 1 | 0.00% | -3,920 | 3,924 R | -3,920 | 0 |
| Fixed 2 min | 23,549 | 0 | 51 | 2 | 0.00% | -3,872 | 3,881 R | -3,890 | 0 |
| Fixed 5 min | 22,971 | 0 | 629 | 3 | 0.00% | -3,742 | 3,752 R | -3,848 | 0 |
| Target 1 R | 21,089 | 0 | 2,511 | 5 | 0.00% | -3,379 | 3,384 R | -3,815 | 0 |
| Target 2 R | 20,991 | 0 | 2,609 | 6 | 0.00% | -3,442 | 3,453 R | -3,895 | 2 |
| M1 momentum lost | 23,056 | 2 | 542 | 6 | 0.00% | -3,887 | 3,904 R | -4,016 | 2 |
| M5 direction lost | 21,043 | 2 | 2,555 | 6 | 0.01% | -3,516 | 3,546 R | -3,930 | 7 |
| Adaptive | 22,405 | 2 | 1,193 | 6 | 0.01% | -3,561 | 3,583 R | -3,799 | 3 |
| Adaptive + trailing | 22,413 | 0 | 1,187 | 6 | 0.00% | -3,619 | 3,639 R | -3,865 | 0 |

- **The cap rarely mattered.** Six slots were full for 0.03% of trading hours at most, and no more than 7 of 23,600 signals were refused for it.
- **The desk's default opens two positions per signal,** so three signals fill it. That would refuse up to 741 signals (M5 direction lost), 383 with Adaptive.
- **Signals cluster.** 15% came within five minutes of the previous one, and 99% of those were in the same direction.
- **Overlapping trades are one bet.** When positions overlapped, they were nearly always all on the same side. Neighbouring same-direction trades had results correlated at 0.77. Six open positions would be close to six times the risk on one move.
- **Adaptive exits hold slots longer** than a five-minute hold: 10.9 minutes on average against 4.4. Trailing frees them sooner, at 8.9 minutes.
- **On OANDA** the limit was also never exceeded, and every exit lost: -1,548 to -2,024 R.

## 8. Six-position audit

> **Later fix, 23 December 2026.** This section describes the code at `de03966`. The next commit fixed the desk-wide limit (defects 1 and 2), waiting orders passing six in gold (part of 4) and clashing position IDs (6). The limit is now six XAUUSD positions across all accounts, counting waiting orders, and no setting can raise it. When only some places are left, accounts fill in the desk's stored order.
>
> Defect 6 was also worse than described: the built-in strategies gave the same ID to positions on different accounts whenever they entered on the same tick.
>
> Still open: account limits set for one symbol are ignored (3), waiting orders do not recheck the account's own limit (rest of 4), and setups are counted by timestamp (5). None can take gold past six.
>
> The audit tests moved to `src/lib/desk/six-positions.test.ts` and now check the corrected behaviour. To see the defects, run the original at `de03966`.

21 tests ran the desk's real code with stand-in storage and a stand-in lock. They did not run on a real Cloudflare Durable Object. The strategy guard was replaced with a test version, because no strategy is approved and every entry would otherwise be refused.

| Check | Result |
|---|---|
| Six can be open at once | Yes, on one account |
| A seventh is always rejected | **No.** Only within one account |
| Accounts are counted together | **No.** Two accounts held 12, three held 18 |
| Simultaneous signals cannot bypass it | Held on one account: 40 at once gave six. With the lock removed, the same test exceeded six, so it can detect a race |
| Waiting orders are counted | **Partly.** They use a setup slot, not a position slot |
| Duplicate proposals open nothing extra | Held: 20 copies at once gave one position. The same trade under a new ID counts as new |
| Closing updates capacity | Held: one close frees one slot. A partly closed position keeps its slot |
| Positions are managed at the limit | Held: stops closed all six |

There is no "accepted but unfilled" state: an accepted proposal opens in the same locked step.

### Defects

1. **The limit is per account.** `src/lib/sim/admit.ts:297` keeps only one account's positions, and `:377` counts those. One proposal opens on every eligible account, so a desk holding six went to eight. The built-in strategy path does the same.
2. **Nothing fixes the limit at six.** It is an editable setting. Set to 10, it allowed 10.
3. **A limit set for XAUUSD alone is ignored.** `admit.ts:301` looks up the limits without the symbol. The count also includes every symbol, so three EURUSD positions left room for only three in gold.
4. **Waiting orders can fill past the limit.** `src/lib/sim/engine.ts:308` does not recheck it: six open plus two waiting became eight. Nothing in the app creates waiting orders today.
5. **Setups are counted by timestamp.** Signals in the same millisecond count as one setup, so a limit of two setups let six through. The position limit still held.
6. **Position IDs can clash.** `src/lib/desk/engine.ts:621` uses only the first eight characters of the proposal ID. Six proposals starting `scalper-`, in the same millisecond, shared one ID. Closing one removed all six but recorded one result (`src/lib/desk/reduce.ts:920`). This affects record accuracy as well as the limit.

### Recommended correction (not made)

- Add one desk-wide XAUUSD check inside the existing lock: open plus waiting plus new must not exceed six, whatever the account or settings.
- Run it for each account a proposal opens on, on the built-in path, and again when a waiting order fills.
- Decide what happens when a proposal fits only some accounts: refuse it all, or fill in a fixed order.
- Build position IDs from the full proposal ID, and give each setup its own ID.

## 9. Can the desk act on these exits?

| Item | Now | Source |
|---|---|---|
| Trading loop | Next run set 2.5 s after the last finishes, so about 3 to 3.5 s | `src/lib/desk/bot.ts:55` |
| Quote cache | 5 s requested | `src/lib/quotes/server.ts:14` |
| Quote freshness limit | 20 s, for entries and exits | `src/lib/quotes/types.ts:73` |
| Position management | Once per loop, on the latest price only | `src/lib/sim/engine.ts` |
| Entry price | The desk's last stored quote: ask for buys, bid for sells | `src/lib/sim/execution.ts` |
| Exit price | The opposite side. A stop fills at the worse of its level and the price seen | `src/lib/sim/execution.ts` |
| Slippage and delay | 5 points assumed. No delay modelled | `src/lib/sim/execution.ts` |
| Maximum hold | 45 minutes by default, in whole minutes | `src/lib/mock/seed.ts:83` |

**Not as built.**

- **Fixed holds of 5 to 15 seconds are not realistic.** A new price arrives only every 3 to 8 seconds.
- **Exits based on M1 or M5 bars could be timed well enough,** since bars close once a minute. But position management does not read bars, so those exits do not exist today.
- **Stops and targets suffer most.** Moves between looks are missed.

| Exness net R | Every tick | Every 3 s | Every 8 s |
|---|---|---|---|
| Fixed 5 min | -0.163 | -0.169 | -0.171 |
| Target 1 R | -0.162 | -0.194 | -0.207 |
| M5 direction lost | -0.166 | -0.183 | -0.184 |
| Adaptive | -0.161 | -0.171 | -0.172 |
| Adaptive + trailing | -0.164 | -0.179 | -0.178 |

A quote that passes the 20-second limit can still be too old for a scalping exit. A delayed quote is not an executable price.

## 10. Untouched validation

**Not run, so no validation success is claimed.** The rules allowed 2022 to be opened only if an exit was profitable after costs in 2023, 2024 and 2025, beat the five-minute hold, and beat its random-timing control. None met any of the four conditions.

January to October 2022 therefore remains available for a future idea. It is free from Exness, but would still be indicative pricing.

## 11. Recommendation

**NO-GO. Do not build these exits.** The entry has to show a directional edge before costs first. Without one, changing the exit only moves losses between many small ones and fewer large ones.

Fix the desk-wide limit and the position-ID clash before any strategy is approved. Both matter whatever strategy comes next.

## Checks and limitations

- **Independent replay:** 1,080 Exness and 540 OANDA results were recomputed with separate code. None differed.
- **Look-ahead:** cutting off the future left every earlier signal unchanged. The trend rule matched a separate calculation.
- **Errors found and fixed:** the first OANDA run had a sign error and contained only buys. The first portfolio run added equity twice when measuring its fall. Both were corrected and rerun. The Exness trade results were not affected.
- **Bars hide the order of moves.** Within five seconds, OANDA results assume the bad extreme came first.
- **The entry is one fixed set of numbers.** It was not tuned, and other versions were not tried.

### Reproduce

```
python research/adaptive-exit/run.py exness
python research/adaptive-exit/run.py oanda
python research/adaptive-exit/report.py
python research/adaptive-exit/check.py 2023_09
python research/adaptive-exit/check_oanda.py
python -m pytest research/adaptive-exit -q
npx vitest run src/lib/desk/six-positions.test.ts
```

The checks used months 2023_09, 2024_04 and 2025_08. Raw data and outputs stay in the ignored `data/` folder. Exness files come from `https://ticks.ex2archive.com/ticks/XAUUSD/YYYY/MM/`.
