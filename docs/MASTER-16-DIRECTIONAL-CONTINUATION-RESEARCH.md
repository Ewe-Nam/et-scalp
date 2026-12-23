# Master 16: M5/M1 directional continuation

23 December 2026. Research only, on historical prices and simulated paper entries. The app, the six-position cap and the risk controls were not changed.

## Verdict: NO-GO

**The setup does not predict which way gold moves next.** Five minutes after entry it was right 46% to 49% of the time in every period and on both data sources.

- **It fails before costs.** The average move in the signal's direction was slightly negative in all five samples.
- **It adds nothing to simpler entries.** It never clearly beat random, M5-only or M1-only entries. At longer holds it was often worse than random.
- **Costs then make every group a loser:** buys, sells, each session and each volatility level, in every sample.
- **Sample size is not the excuse.** On Exness in 2023 and 2024, the most favourable end of the 95% range is a gain of $0.01 an ounce before costs. Costs were $0.22.

This covers one precise version of the idea and five declared variations. It does not show that every continuation entry fails.

## 1. What was fixed in advance

The rules, variations, baselines and pass marks were committed (`9869b37`) before any signal was counted: [PROTOCOL.md](../research/continuation/PROTOCOL.md). Nothing in it was changed afterwards.

## 2. Exact entry rules

Written for a buy; sells are the exact mirror. Bars are midpoints. T is the close of a one-minute bar, and only bars complete by T are used. ATR is the 14-bar average true range on M1.

| Step | Rule |
|---|---|
| M5 bias | Last completed M5 close is above its 20-bar average, the average is rising, and efficiency is at least 0.30 upward. Efficiency is the net change over 12 M5 bars divided by the sum of the individual changes |
| M1 pullback | 2 to 8 bars after the highest high of the previous 15 bars. Depth 0.5 to 3.0 ATR |
| Pullback completed | The last pullback bar fell no more than half as far as the largest one-minute fall in the pullback |
| Renewed momentum | The next bar closes up, above the previous bar's high, with a body of at least 0.25 ATR |
| Tick confirmation | Within 30 seconds, the midpoint trades above that bar's high |
| Entry | The quote in force 1 second later: buy at the ask, plus slippage |

**No trade when:** M5 has no bias or points the other way; there is no confirmation; the quote is over 3 seconds old; price has already run more than 1 ATR past the trigger; minutes are missing; the time is outside 07:00 to 19:30 UTC; or that pullback has already given a signal.

**OANDA has no ticks on disk,** so its version skips the confirmation and enters at the first quote of the next minute.

## 3. Data, and what had been examined before

| Set | Dates | Role | Seen before? |
|---|---|---|---|
| Exness ticks | 2023 and 2024 | Development | Yes, heavily |
| Exness ticks | 2025 | Repeat check | Yes: Masters 10R and 11, movement sizes, adaptive exits |
| OANDA practice minutes | 2023 to 2025 | Second source | Yes: Masters 04G to 14 |
| OANDA practice minutes | 1 January to 18 December 2026 | One run of the frozen rules | **Partly.** Masters 04G, 04H and 05 published retired strategies' results on it, including an M5 "momentum pullback". This entry had never been run on it |
| Exness ticks | January to October 2022 | Final test | **Untouched, and still closed.** Not downloaded |

- **No fully untouched period was used.** 2026 was new for this entry, but not for the project. The rule for opening 2022 was not met, so that period is preserved.
- Exness and OANDA were never combined.
- A close relative of this entry also averaged about zero before costs in the [adaptive-exit study](ADAPTIVE-HOLDING-AND-EXIT-RESEARCH.md).

## 4. Signals and rejections

| | Exness 2023 to 2025 | OANDA 2023 to 2025 | OANDA 2026 |
|---|---|---|---|
| M1 pullbacks meeting every M1 bar rule | 91,376 | 90,125 | 30,235 |
| Outside trading hours | 39,966 | 38,935 | 13,529 |
| No M5 bias | 31,645 | 31,803 | 10,485 |
| M5 bias the other way | 5,800 | 5,609 | 1,887 |
| Same pullback, repeated signal | 3,596 | 3,571 | 1,060 |
| **Qualifying signals** | **10,369** | **10,207** | **3,274** |
| Not confirmed in 30 seconds | 3,862 (37%) | not tested | not tested |
| Price already too far | 15 | not tested | not tested |
| No quote at the next minute | not applicable | 0 | 1 |
| **Entries** | **6,492** | **10,207** | **3,273** |

## 5. Entry quality, five minutes after entry

No stop, target or other exit was used. Ranges are 95%, resampling whole days. Dollars are per ounce, which is 0.01 lot.

| Sample | Entries | Direction right | Needed to break even | Average move before costs | After costs |
|---|---|---|---|---|---|
| Exness 2023 and 2024 | 4,325 | 48.4% | 61.4% | -$0.04 (-0.08 to +0.01) | **-$0.26** (-0.31 to -0.21) |
| Exness 2025 | 2,167 | 46.3% | 53.4% | -$0.07 (-0.20 to +0.06) | **-$0.28** (-0.41 to -0.15) |
| OANDA 2023 and 2024 | 6,744 | 49.3% | 85.7% | -$0.00 (-0.04 to +0.03) | **-$0.71** (-0.75 to -0.68) |
| OANDA 2025 | 3,463 | 47.6% | 73.9% | -$0.01 (-0.11 to +0.09) | **-$1.03** (-1.13 to -0.92) |
| OANDA 2026 | 3,273 | 46.0% | 62.6% | -$0.17 (-0.37 to +0.04) | **-$1.19** (-1.40 to -0.98) |

"Needed to break even" uses each sample's own move sizes and costs.

**Favourable and adverse movement were about equal,** so there was no hidden advantage for a stop or target to collect.

| Sample | Best / worst within 5 min | Best / worst within 30 min |
|---|---|---|
| Exness 2023 and 2024 | +$0.98 / -$0.98 | +$2.43 / -$2.39 |
| Exness 2025 | +$1.97 / -$1.97 | +$4.66 / -$4.80 |
| OANDA 2023 and 2024 | +$0.98 / -$0.93 | +$2.40 / -$2.35 |
| OANDA 2025 | +$1.97 / -$1.90 | +$4.69 / -$4.68 |
| OANDA 2026 | +$3.64 / -$3.55 | +$8.83 / -$8.51 |

### Other holding times

Average move in ATR before costs, then average dollars after costs.

| Minutes | Exness 2023-24 | Exness 2025 | OANDA 2023-24 | OANDA 2025 | OANDA 2026 |
|---|---|---|---|---|---|
| 1 | -0.020 / -0.25 | -0.028 / -0.27 | +0.003 / -0.71 | +0.001 / -1.03 | -0.011 / -1.04 |
| 2 | -0.025 / -0.25 | -0.045 / -0.27 | -0.002 / -0.72 | -0.004 / -1.02 | -0.035 / -1.10 |
| 5 | -0.035 / -0.26 | -0.044 / -0.28 | -0.007 / -0.71 | -0.003 / -1.03 | -0.077 / -1.19 |
| 10 | -0.060 / -0.28 | -0.077 / -0.33 | -0.060 / -0.76 | -0.043 / -1.12 | -0.130 / -1.32 |
| 15 | -0.089 / -0.30 | -0.109 / -0.43 | -0.098 / -0.77 | -0.065 / -1.15 | -0.120 / -1.29 |
| 30 | -0.042 / -0.27 | -0.244 / -0.60 | -0.062 / -0.75 | -0.124 / -1.22 | -0.113 / -1.42 |

**Trading it backwards does not rescue it.** The largest five-minute move the wrong way was $0.17, on OANDA in 2026, where the round trip cost $1.02.

## 6. Does the full setup beat simpler entries?

Five-minute move of the full setup minus each baseline, in ATR, before costs. Above zero would mean the setup adds value.

| Sample | Minus random | Minus M5 direction only | Minus M1 without M5 agreement |
|---|---|---|---|
| Exness 2023 and 2024 | -0.065 (-0.120 to -0.008) | -0.032 (-0.078 to +0.015) | -0.041 (-0.103 to +0.019) |
| Exness 2025 | -0.064 (-0.144 to +0.014) | -0.035 (-0.101 to +0.032) | -0.035 (-0.118 to +0.052) |
| OANDA 2023 and 2024 | -0.015 (-0.060 to +0.029) | +0.001 (-0.038 to +0.038) | +0.001 (-0.049 to +0.050) |
| OANDA 2025 | -0.045 (-0.108 to +0.017) | +0.014 (-0.036 to +0.066) | -0.038 (-0.108 to +0.033) |
| OANDA 2026 | -0.091 (-0.160 to -0.022) | -0.042 (-0.095 to +0.013) | -0.070 (-0.138 to -0.003) |

**No range sits above zero.** The baselines made no money either:

| After costs, 5 min | Full setup | Random | M5 only | M1 only |
|---|---|---|---|---|
| Exness 2023 and 2024 | -$0.26 | -$0.21 | -$0.22 | -$0.22 |
| Exness 2025 | -$0.28 | -$0.17 | -$0.23 | -$0.23 |
| OANDA 2023 and 2024 | -$0.71 | -$0.71 | -$0.71 | -$0.71 |
| OANDA 2025 | -$1.03 | -$0.96 | -$1.04 | -$0.96 |
| OANDA 2026 | -$1.19 | -$0.95 | -$1.10 | -$1.05 |

The random baseline has a slight unfair advantage. It copies the setup's directions within the same month, so it can benefit from that month's trend. The setup also failed against zero and against the other two baselines, which do not have this advantage.

### Confirmation and delay, Exness

| Five-minute move, ATR | 2023 and 2024 | 2025 |
|---|---|---|
| Confirmed, filled after 1 second | -0.035 | -0.044 |
| Filled after 3 seconds | -0.027 | -0.022 |
| Filled after 5 seconds | -0.025 | -0.015 |
| No confirmation required | +0.010 | +0.002 |
| Signals that were never confirmed | +0.044 | +0.043 |

**Tick confirmation did not help.** The signals it rejected did slightly better than those it accepted, though their ranges include zero.

## 7. Breakdowns, five minutes

Direction right, then average dollars after costs.

| Group | Exness 2023-24 | Exness 2025 | OANDA 2023-24 | OANDA 2025 | OANDA 2026 |
|---|---|---|---|---|---|
| Buys | 48.4% / -0.23 | 47.1% / -0.22 | 49.3% / -0.70 | 48.6% / -0.98 | 45.6% / -1.34 |
| Sells | 48.4% / -0.29 | 45.3% / -0.37 | 49.3% / -0.73 | 46.3% / -1.09 | 46.3% / -1.05 |
| London 07:00 to 12:00 | 48.9% / -0.23 | 44.6% / -0.32 | 50.2% / -0.68 | 47.1% / -1.06 | 44.9% / -1.28 |
| Overlap 12:00 to 16:00 | 47.8% / -0.33 | 47.4% / -0.34 | 48.8% / -0.75 | 49.1% / -1.02 | 46.5% / -1.13 |
| New York 16:00 to 19:30 | 48.3% / -0.22 | 47.5% / -0.16 | 48.6% / -0.73 | 46.5% / -0.98 | 47.0% / -1.12 |
| Low volatility | 47.5% / -0.24 | 46.6% / -0.33 | 50.6% / -0.70 | 48.4% / -1.05 | 44.8% / -1.21 |
| Normal volatility | 48.5% / -0.23 | 45.1% / -0.20 | 48.6% / -0.72 | 47.3% / -0.93 | 46.5% / -1.19 |
| High volatility | 48.5% / -0.29 | 47.1% / -0.34 | 49.5% / -0.71 | 47.5% / -1.09 | 46.2% / -1.17 |

Times are UTC. Volatility compares ATR with its own median over the previous 28,000 minutes.

## 8. The five variations

Five-minute move in ATR, before costs, and how often the direction was right.

| Version | Exness 2023-24 | Exness 2025 | OANDA 2023-24 | OANDA 2025 | OANDA 2026 |
|---|---|---|---|---|---|
| Primary | -0.035 / 48.4% | -0.044 / 46.3% | -0.007 / 49.3% | -0.003 / 47.6% | -0.077 / 46.0% |
| V1 no efficiency test | -0.024 / 48.2% | -0.020 / 47.4% | -0.008 / 48.7% | +0.021 / 48.5% | -0.029 / 47.0% |
| V2 stricter M5 bias | -0.035 / 48.6% | -0.087 / 47.0% | +0.031 / 50.0% | -0.015 / 47.6% | +0.000 / 48.5% |
| V3 deeper pullback | -0.027 / 48.5% | -0.040 / 46.3% | -0.002 / 49.5% | -0.003 / 47.6% | -0.072 / 46.0% |
| V4 no loss-of-momentum test | -0.028 / 48.0% | -0.054 / 46.1% | -0.003 / 49.0% | -0.012 / 47.4% | -0.083 / 45.6% |
| V5 no tick confirmation | +0.010 / 49.9% | +0.002 / 47.7% | same as primary | same as primary | same as primary |

After allowing for six versions (99.2% ranges), **no version at any of the six holding times was reliably above zero in any sample.** All lost money after costs at five minutes.

## 9. Costs

| | Average spread | Spread above the desk's $0.55 limit |
|---|---|---|
| Exness 2023 and 2024 | $0.12 | 0% |
| Exness 2025 | $0.11 | 0% |
| OANDA 2023 and 2024 | $0.61 | 71% |
| OANDA 2025 | $0.91 | 99.7% |
| OANDA 2026 | $0.92 | 94% |

- **Spread is recorded, not modelled.** Exness's is indicative; OANDA's is from a practice feed.
- **Slippage is assumed** at $0.05 each way. Nothing in this project has measured a real broker fill.
- **With no slippage at all, every sample still lost:** -$0.16 and -$0.18 on Exness, and -$0.61, -$0.93 and -$1.09 on OANDA.
- At OANDA's recorded spreads, the desk would have refused most of these entries.

## 10. Six-position simulation, secondary

One ounce per signal, at most six open.

| Sample | Held 5 min: total | Held 30 min: total | Most open at once |
|---|---|---|---|
| Exness 2023 and 2024 | -$1,127 | -$1,143 | 5 |
| Exness 2025 | -$614 | -$1,293 | 5 |
| OANDA 2023 and 2024 | -$4,812 | -$5,083 | 6 |
| OANDA 2025 | -$3,553 | -$4,227 | 6 |
| OANDA 2026 | -$3,881 | -$4,630 | 6 |

The cap never refused a signal, so capacity is not what limits this idea.

## 11. Against the pass marks

| Requirement | Result |
|---|---|
| Beats all three baselines in development and 2025 | Failed |
| Above zero after costs on Exness in both periods | Failed |
| Above zero after costs on OANDA, 2023 to 2025 and 2026 | Failed |
| Above zero on untouched 2022 | Not opened |

CONDITIONAL needed the baseline test and a positive result after costs on Exness. Both failed, so the verdict is **NO-GO**. There is nothing here worth spending the untouched 2022 period on.

## 12. Limitations

- No fully untouched period was used (section 3). That matters less for a rejection, since repeated looks usually flatter a rule.
- The 2026 test is OANDA only, without tick confirmation.
- Exness and OANDA quotes are not verified fills. Commission and overnight costs are left out, and would make results worse.
- OANDA entries use the first quote of the minute, which is slightly faster than a real desk.
- Entries whose exit fell in a gap were dropped: 1 on Exness, 1 on OANDA to 2025 and 3 in 2026.
- One mechanical definition was tested. A discretionary trader may see pullbacks differently, but that could not be tested reproducibly.

## 13. Reproducing it

| Step | Command |
|---|---|
| Tests (6 passed) | `python -m pytest research/continuation` |
| Signals and scores | `python research/continuation/run.py exness`, then `oanda`, then `oanda2026` |
| Tables | `python research/continuation/report.py` with the same names |
| Independent check | `python research/continuation/check.py` |

- The tests cover look-ahead, buy and sell symmetry, a plain-loop rebuild of the pullback rules, fills, and whether a planted edge is found.
- The independent check rebuilt 240 random trades from raw files with separate code: 120 on Exness and 120 on OANDA. **All 240 matched.**
- One test expectation was wrong and was corrected before any result was viewed. The signal code did not change.
- Raw data and outputs stay in the git-ignored `data/` folder. Random seeds are fixed.
- App tests were not rerun, because no app code changed.
