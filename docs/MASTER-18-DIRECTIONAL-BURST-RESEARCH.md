# Master 18: short-term directional bursts in XAUUSD

24 December 2026. Branch `feature/python-engine-foundation`. Paper research only: every trade here is **simulated**.
Rules were committed in `98c5df8` before any outcome was calculated. No application code, setting or risk control was changed. Nothing was deployed, started, approved or traded.

## Decision: FAIL

**Bursts are common, but by the time one can be recognised, most of the move is over and what follows does not continue.**

| Question | Answer |
|---|---|
| 1. Do bursts exist? | **Yes, but only slightly more often than chance.** In 2023-24, 0.98 to 1.13 times as many as in randomised data. In 2025, 1.27 to 1.47 times |
| 2. Is direction predictable? | **No continuation.** On Exness, price went further in the burst's direction first 45% to 50% of the time. On OANDA it was 41% to 48%. A coin toss is 50% |
| 3. Can a realistic entry capture it? | **No.** Entering at the burst lost before costs in both periods. One entry, after a small dip, gained a little before costs on Exness |
| 4. Does it beat costs? | **No.** On Exness, all 20 burst and entry pairs lost after costs in both periods, even with the spread alone and no slippage. On OANDA, 39 of 40 results lost. The other is 11 trades |

No combination met the PASS or CONDITIONAL marks. INCONCLUSIVE does not apply: every main result had enough trades, and its range was wholly below zero.

There is no promising opportunity, so no entry and exit logic is proposed.

## Your eight questions

| Question | Answer |
|---|---|
| How often do bursts occur? | On Exness, about 85 to 99 five-second bursts a day, and 3 to 4 three-minute bursts |
| How quickly do they develop? | Most of a five-second burst takes about 3 seconds. Most of a one-minute burst takes about 45 |
| How long does continuation last? | Typically 10 seconds to the furthest point after a five-second burst, and 1.5 to 2 minutes after a three-minute one |
| How much remains after a realistic delay? | On average nothing. The average move after entry was slightly **against** the burst |
| How quickly does it reverse? | Half of a five-second burst's run is typically given back within about 30 seconds |
| Can a trade cover costs? | Not on average, with any entry or exit tested |
| Which holding period is best? | None is profitable. The best fixed time differed by burst and year |
| More common in some sessions? | Barely. Rates were similar in Tokyo, London and New York, as size is judged against recent movement |

## 1. Data

| Source | Coverage | Use |
|---|---|---|
| Exness tick archive | 2023 to 2025, 36 months, 774 days with a burst | Main study: 2023-24 development, 2025 validation |
| OANDA five-second bid and ask | 153 sampled weekdays, 2023 to 2025, about 07:00 to 20:00 UTC | Second source at the desk's own spread |

**Limitations**

- **No period is an untouched holdout.** 2023 and 2024 have been used many times here. 2025 has been used for other questions, so it is a repeat check only.
- **The Exness spread is indicative.** It averaged $0.11 to $0.16 and hardly moves. It is not a broker fill.
- **OANDA is coarser.** It has nothing finer than five seconds, so 1 and 3 second delays are not shown for it. Its five-second bursts are a single candle, and stops are seen only at candle closes.
- **The two sources were never mixed.**
- No 2026 tick or five-second data is on disk. January to October 2022 Exness ticks remain undownloaded and unused.

## 2. Burst definitions

The midpoint is read once a second. A burst is known only when its window ends, at **T**. No later price is used.

| Code | Window | Straightness: net move over distance travelled |
|---|---|---|
| S5 | 5 s | at least 0.7 |
| S15 | 15 s | at least 0.5 |
| S60 | 60 s | at least 0.6 |
| S180 | 180 s | at least 0.6 |

The move, **D**, must be at least $0.25 and at least 4 times the usual move for that window, measured over the 30 minutes **before** it began. After one burst, the same code waits three minutes.

**R** is the distance from the fill to the stop. The stop sits where the burst started, at least $0.50 and half of D away. Full rules: [PROTOCOL.md](../research/bursts/PROTOCOL.md).

## 3. How many bursts

| Code | 2023-24: found / a day | Against randomised data | 2025: found / a day | Against randomised data |
|---|---|---|---|---|
| S5 | 43,753 / 85 | 1.13 times | 25,520 / 99 | 1.27 times |
| S15 | 17,445 / 34 | 1.02 | 10,320 / 40 | 1.28 |
| S60 | 4,659 / 9 | **0.98** | 2,829 / 11 | 1.27 |
| S180 | 1,704 / 3 | 1.13 | 1,102 / 4 | 1.47 |

The randomised data keeps the size of every one-second change and flips its direction at random. So most bursts are what a busy market produces by chance. S60 failed this test in 2023-24. One random version was drawn, so small differences mean little. On OANDA the ratios were 0.99 to 1.14, then 1.02 to 1.33.

The codes overlap: 60% of S15 and 88% of S180 bursts had an S5 burst inside them.

## 4. Size, speed and duration

Exness, 2023-24 / 2025. Medians unless stated.

| | S5 | S15 | S60 | S180 |
|---|---|---|---|---|
| Size at T | $0.51 / $0.97 | $0.83 / $1.60 | $1.73 / $3.36 | $3.40 / $5.79 |
| Largest tenth, from | $0.97 / $2.01 | $1.66 / $3.30 | $3.61 / $6.98 | $6.47 / $12.05 |
| Speed, $ a second | 0.10 / 0.19 | 0.06 / 0.11 | 0.03 / 0.06 | 0.02 / 0.03 |
| Seconds from 10% to 90% of the move | 3 / 3 | 10 / 10 | 45 / 45 | 135 / 135 |
| Share made in the second half | 63 / 63% | 65 / 66% | 67 / 68% | 68 / 68% |
| Counter-moves inside it | 1 / 1 | 3 / 3 | 2 / 2 | 2 / 2 |
| Deepest counter-move, share of D | 1 / 2% | 9 / 11% | 10 / 9% | 10 / 10% |
| **Extra distance after T, share of D** | 32 / 33% | 35 / 36% | 35 / 37% | 33 / 38% |
| Seconds from T to the furthest point | 11 / 10 | 21 / 22 | 42 / 51 | 85 / 110 |
| Seconds until half the whole run is given back | 32 / 30 | 60 / 59 | 141 / 154 | 331 / 364 |
| Bursts adding less than a tenth of D | 33 / 32% | 28 / 27% | 25 / 24% | 26 / 22% |

- **On average, about 70% of the full run was already gone at T.** This is seen afterwards. Nobody could know at the time where a run would end.
- **The extra distance is no sign of momentum.** Its average was similar in the randomised data. For S5 it was smaller: 0.87 D against 1.01 D in 2023-24.
- Bursts sped up rather than faded before T. The second half made about two thirds of the move.

### Ordinary movement, for scale

Absolute midpoint move in a typical month, median / top 10%, Exness.

| Window | 2023 | 2024 | 2025 |
|---|---|---|---|
| 1 s | 0.01 / 0.07 | 0.03 / 0.14 | 0.04 / 0.21 |
| 3 s | 0.03 / 0.14 | 0.07 / 0.24 | 0.10 / 0.35 |
| 5 s | 0.05 / 0.19 | 0.09 / 0.28 | 0.13 / 0.43 |
| 10 s | 0.08 / 0.27 | 0.12 / 0.38 | 0.19 / 0.60 |
| 15 s | 0.10 / 0.33 | 0.14 / 0.46 | 0.23 / 0.73 |
| 30 s | 0.14 / 0.47 | 0.20 / 0.63 | 0.32 / 1.02 |
| 1 min | 0.21 / 0.66 | 0.29 / 0.89 | 0.47 / 1.44 |
| 2 min | 0.29 / 0.93 | 0.41 / 1.25 | 0.67 / 2.03 |
| 3 min | 0.36 / 1.14 | 0.51 / 1.53 | 0.82 / 2.47 |
| 5 min | 0.47 / 1.47 | 0.66 / 1.95 | 1.06 / 3.17 |

### What price did after entry

Average midpoint move in the burst's direction, from a fill 1 second after T.

| Code | Period | 15 s | 60 s | 120 s | 300 s |
|---|---|---|---|---|---|
| S5 | 2023-24 | -$0.02 | -$0.02 | **-$0.03** | -$0.02 |
| | 2025 | -$0.02 | -$0.03 | **-$0.05** | -$0.05 |
| S15 | 2023-24 | -$0.03 | -$0.03 | **-$0.04** | -$0.04 |
| | 2025 | -$0.02 | -$0.04 | **-$0.07** | -$0.07 |
| S60 | 2023-24 | -$0.04 | -$0.09 | **-$0.12** | -$0.11 |
| | 2025 | -$0.03 | -$0.08 | -$0.08 | -$0.10 |
| S180 | 2023-24 | -$0.09 | -$0.20 | **-$0.26** | -$0.23 |
| | 2025 | -$0.12 | -$0.09 | -$0.07 | +$0.01 |

At 120 seconds, bold means the 95% range excludes zero. On OANDA the 120-second moves were small and none was clearly different from zero.

**Trading against bursts is not the answer either.** Even the largest average reversal, $0.26, only equalled that code's round-trip cost. In 2025 it shrank to $0.07 against a cost of $0.21. This was read from the table afterwards, not tested.

## 5. Entry timing

Exness, exit after 120 seconds. Each cell is 2023-24 / 2025. **Late** is how much further price had moved past T at the fill, as a share of D.

| Entry | Bursts used | Late | Went further first | Covered costs before falling back | Gross R | Net R |
|---|---|---|---|---|---|---|
| **S5 at once** | 100 / 100% | -1 / -3% | 45 / 48% | 49 / 64% | -0.027 / -0.034 | -0.326 / -0.242 |
| S5 confirmed after 5 s | 33 / 37% | 27 / 26% | 48 / 49% | 53 / 67% | -0.009 / -0.034 | -0.273 / -0.198 |
| S5 small dip | 70 / 80% | -6 / -6% | 53 / 53% | 59 / 72% | **+0.032 / +0.023** | -0.260 / -0.187 |
| S5 pause, then new high or low | 21 / 24% | 38 / 37% | 48 / 48% | 53 / 66% | -0.006 / -0.037 | -0.260 / -0.193 |
| S5 further half of D | 32 / 37% | 63 / 61% | 46 / 47% | 51 / 65% | -0.024 / -0.048 | -0.252 / -0.179 |
| **S15 at once** | 100 / 100% | 0 / -1% | 46 / 48% | 60 / 75% | -0.037 / -0.032 | -0.276 / -0.168 |
| S15 confirmed | 36 / 39% | 20 / 18% | 48 / 47% | 62 / 75% | -0.022 / -0.032 | -0.226 / -0.142 |
| S15 small dip | 76 / 86% | -6 / -6% | 51 / 51% | 68 / 79% | +0.009 / +0.004 | -0.231 / -0.141 |
| S15 pause | 32 / 36% | 28 / 26% | 47 / 48% | 61 / 75% | -0.034 / -0.038 | -0.227 / -0.146 |
| S15 further | 27 / 30% | 61 / 59% | 46 / 46% | 61 / 74% | -0.054 / -0.043 | -0.213 / -0.126 |
| **S60 at once** | 100 / 100% | 0 / 0% | 46 / 48% | 73 / 84% | -0.045 / -0.024 | -0.179 / -0.091 |
| S60 confirmed | 41 / 43% | 14 / 13% | 46 / 48% | 73 / 84% | -0.044 / -0.027 | -0.161 / -0.085 |
| S60 small dip | 77 / 79% | -7 / -7% | 49 / 50% | 76 / 86% | -0.027 / -0.004 | -0.172 / -0.078 |
| S60 pause | 39 / 44% | 20 / 19% | 46 / 48% | 74 / 85% | -0.029 / -0.027 | -0.144 / -0.085 |
| S60 further | 18 / 19% | 59 / 56% | 42 / 45% | 68 / 83% | -0.055 / -0.039 | -0.139 / -0.082 |
| **S180 at once** | 100 / 100% | 0 / 0% | 45 / 50% | 80 / 90% | -0.052 / -0.006 | -0.127 / -0.045 |
| S180 confirmed | 42 / 44% | 10 / 9% | 46 / 51% | 78 / 91% | -0.034 / -0.015 | -0.103 / -0.051 |
| S180 small dip | 62 / 60% | -10 / -11% | 49 / 54% | 84 / 91% | -0.023 / +0.014 | -0.107 / -0.029 |
| S180 pause | 41 / 46% | 14 / 15% | 48 / 50% | 82 / 93% | -0.004 / -0.005 | -0.070 / -0.040 |
| S180 further | 10 / 11% | 59 / 56% | 41 / 50% | 79 / 89% | -0.047 / -0.034 | -0.098 / -0.059 |

- **"Went further first"** asks whether price gained half of D before losing half. A coin toss is 50%.
- **"Covered costs before falling back"** means it was briefly above spread and slippage before losing half of D. It is high because half of D is a wide allowance on the longer bursts. It is not a win rate.
- **The one positive entry is S5 after a small dip.** Before costs it made +0.032 R (+0.022 to +0.043), then +0.023 R (+0.008 to +0.037) in 2025, and beat matched random entries. But its average 120-second move was only +$0.02, then $0.00, against a cost of $0.22 and $0.21. On OANDA it was +0.023 R in 2023-24 and -0.032 R in 2025, neither clearly different from zero.
- **Waiting for proof means chasing.** Waiting for another half of D put the fill about 60% of a burst late and did not improve what came next.

### Delay

Gross / net R for entering at once, 120-second exit.

| Code | Period | 1 s | 3 s | 5 s |
|---|---|---|---|---|
| S5 | 2023-24 | -0.027 / -0.326 | 0.000 / -0.299 | +0.005 / -0.293 |
| | 2025 | -0.034 / -0.242 | -0.011 / -0.222 | -0.003 / -0.216 |
| S15 | 2023-24 | -0.037 / -0.276 | -0.021 / -0.263 | -0.015 / -0.258 |
| | 2025 | -0.032 / -0.168 | -0.022 / -0.162 | -0.018 / -0.159 |
| S60 | 2023-24 | -0.045 / -0.179 | -0.037 / -0.173 | -0.033 / -0.171 |
| | 2025 | -0.024 / -0.091 | -0.024 / -0.092 | -0.023 / -0.091 |
| S180 | 2023-24 | -0.052 / -0.127 | -0.046 / -0.121 | -0.043 / -0.118 |
| | 2025 | -0.006 / -0.045 | -0.007 / -0.047 | -0.007 / -0.046 |

Being slower did not hurt, because there was no continuation to miss. **A faster system would not fix this.**

## 6. Exits and holding time

Net R, same entries (at once). Gross results are in [TABLES.md](../research/bursts/TABLES.md).

| Exit | S5 | S15 | S60 | S180 |
|---|---|---|---|---|
| 15 s | -0.328 / -0.227 | -0.266 / -0.148 | -0.154 / -0.074 | -0.096 / -0.053 |
| 30 s | -0.329 / -0.230 | -0.267 / -0.151 | -0.162 / -0.081 | -0.105 / -0.048 |
| 1 min | -0.325 / -0.230 | -0.270 / -0.155 | -0.174 / -0.088 | -0.113 / -0.045 |
| **2 min, main** | -0.326 / -0.242 | -0.276 / -0.168 | -0.179 / -0.091 | -0.127 / -0.045 |
| 3 min | -0.328 / -0.244 | -0.280 / -0.176 | -0.185 / -0.100 | -0.120 / -0.060 |
| 5 min | -0.328 / -0.244 | -0.276 / -0.179 | -0.184 / -0.093 | -0.121 / -0.040 |
| Movement weakens | -0.335 / -0.236 | -0.276 / -0.158 | -0.169 / -0.089 | -0.110 / -0.053 |
| Move invalidated | -0.361 / -0.268 | -0.301 / -0.193 | -0.200 / -0.094 | -0.121 / -0.051 |
| Trailing stop | -0.317 / -0.221 | -0.261 / -0.153 | -0.173 / -0.087 | -0.108 / -0.043 |
| Flexible, up to 15 min | -0.334 / -0.243 | -0.283 / -0.179 | -0.190 / -0.093 | -0.116 / -0.063 |

- **On Exness, all 40 burst and exit pairs lost in both periods.** Before costs, all 40 were also negative in both periods.
- Where shorter holds or the trailing stop did better, they lost less. They did not make money.
- **The flexible hold did not help.** It held for about two minutes on average and was never the best exit.
- **Stop frequency** at 2 minutes: S5 33 / 42%, S15 24 / 25%, S60 8 / 6%, S180 3 / 1%. The trailing stop closed 82 / 95% of S5 trades.

## 7 to 9. Main results: enter at once, exit after 2 minutes

| Code | Period | Trades | Gross R | Net R (98.75% range) | Profit factor | Winners | Largest fall | Best point, R | Worst point, R |
|---|---|---|---|---|---|---|---|---|---|
| S5 | 2023-24 | 43,723 | -0.027 | -0.326 (-0.336 to -0.314) | 0.37 | 29% | 14,234 R | 0.44 | -0.72 |
| | 2025 | 25,517 | -0.034 | -0.242 (-0.263 to -0.221) | 0.56 | 34% | 6,178 R | 0.68 | -0.75 |
| S15 | 2023-24 | 17,427 | -0.037 | -0.276 (-0.291 to -0.260) | 0.38 | 31% | 4,814 R | 0.40 | -0.66 |
| | 2025 | 10,317 | -0.032 | -0.168 (-0.191 to -0.148) | 0.59 | 38% | 1,752 R | 0.54 | -0.63 |
| S60 | 2023-24 | 4,650 | -0.045 | -0.179 (-0.201 to -0.157) | 0.43 | 32% | 834 R | 0.31 | -0.50 |
| | 2025 | 2,829 | -0.024 | -0.091 (-0.120 to -0.063) | 0.65 | 39% | 270 R | 0.39 | -0.45 |
| S180 | 2023-24 | 1,703 | -0.052 | -0.127 (-0.151 to -0.104) | 0.44 | 33% | 218 R | 0.24 | -0.37 |
| | 2025 | 1,102 | -0.006 | -0.045 (-0.078 to -0.013) | 0.75 | 42% | 59 R | 0.29 | -0.32 |

- **Gross** is the midpoint result after the delay, before any cost. **Net** pays the archive's bid and ask plus $0.05 assumed slippage each side.
- **Best and worst points** are average MFE and MAE after spread and entry slippage. The gap between best point and net result is the missed profit: 0.77 R for S5 in 2023-24. No exit tested turned it into a gain.
- Falls are totals for one unit of risk on every trade. They are large because there are many losing trades.
- S180's loss in R looks smallest mainly because its risk per trade is widest: $3.50, then $5.89.

### OANDA, at the desk's own spread

| Code | Period | Trades | Average spread | Gross R | Net R (98.75% range) | Winners |
|---|---|---|---|---|---|---|
| S5 | 2023-24 | 2,513 | $0.64 | -0.005 | -0.576 (-0.611 to -0.541) | 15% |
| | 2025 | 1,710 | $0.92 | -0.021 | -0.593 (-0.635 to -0.543) | 18% |
| S15 | 2023-24 | 1,276 | $0.65 | -0.010 | -0.499 (-0.544 to -0.452) | 17% |
| | 2025 | 835 | $0.93 | -0.020 | -0.466 (-0.523 to -0.400) | 19% |
| S60 | 2023-24 | 388 | $0.66 | -0.025 | -0.325 (-0.397 to -0.256) | 22% |
| | 2025 | 279 | $0.97 | -0.052 | -0.317 (-0.402 to -0.229) | 20% |
| S180 | 2023-24 | 183 | $0.68 | -0.030 | -0.218 (-0.294 to -0.143) | 25% |
| | 2025 | 134 | $1.00 | -0.040 | -0.200 (-0.301 to -0.107) | 28% |

**One OANDA result was above zero:** S180 entered after a further half of D made +0.023 R in 2025 (-0.224 to +0.212). That is **11 trades**, and the same rule lost 0.167 R in 2023-24, so it is not evidence of anything. Every other OANDA entry and every exit lost.

These spreads are above the desk's 55-point limit on average, so it would have refused many of these entries.

## 10 and 14. Costs and break-even

**Recorded in the archives:** bid, ask and spread, not actual fills. **Assumed:** delay and all slippage. **Not measured anywhere in this project:** real slippage.

Net R, 2-minute exit, Exness, 2023-24 / 2025:

| Slippage each side | S5 | S15 | S60 | S180 |
|---|---|---|---|---|
| None, spread only | -0.207 / -0.152 | -0.181 / -0.108 | -0.125 / -0.061 | -0.098 / -0.027 |
| $0.05, main | -0.326 / -0.242 | -0.276 / -0.168 | -0.179 / -0.091 | -0.127 / -0.045 |
| $0.10 | -0.429 / -0.322 | -0.361 / -0.224 | -0.228 / -0.121 | -0.155 / -0.063 |
| $0.20 | -0.601 / -0.460 | -0.506 / -0.324 | -0.319 / -0.177 | -0.208 / -0.097 |
| $0.05, stop seen only every 3 s | -0.338 / -0.256 | -0.281 / -0.175 | -0.181 / -0.093 | -0.128 / -0.046 |

Average favourable move needed to break even:

| Slippage each side | Exness 2023-24 | Exness 2025 | OANDA 2023-24 | OANDA 2025 |
|---|---|---|---|---|
| None, spread only | $0.12 to $0.16 | $0.11 | $0.64 to $0.68 | $0.92 to $1.00 |
| $0.05 | $0.22 to $0.26 | $0.21 | $0.74 to $0.78 | $1.02 to $1.10 |
| $0.10 | $0.32 to $0.36 | $0.31 | $0.84 to $0.88 | $1.12 to $1.20 |
| $0.20 | $0.52 to $0.56 | $0.51 | $1.04 to $1.08 | $1.32 to $1.40 |
| **Average move when entering at once** | **-$0.03 to -$0.26** | **-$0.05 to -$0.08** | **-$0.05 to +$0.03** | **-$0.07 to -$0.33** |

If an Exness entry's quote was over 3 seconds old, it was refused: 27 of 107,303 burst entries. Another 8 lacked 15 minutes of later prices.

## 11. Against controls

Net R, entering at a burst minus the control. Exness, 95% ranges.

| Code | Period | Random time and side | Random time, same side | Ordinary momentum | Same burst, 60 s later |
|---|---|---|---|---|---|
| S5 | 2023-24 | -0.037 (-0.046 to -0.028) | -0.044 (-0.052 to -0.034) | -0.019 (-0.029 to -0.010) | -0.045 (-0.054 to -0.036) |
| | 2025 | -0.052 (-0.067 to -0.036) | -0.050 (-0.065 to -0.035) | -0.028 (-0.043 to -0.013) | -0.023 (-0.038 to -0.008) |
| S15 | 2023-24 | -0.054 (-0.066 to -0.042) | -0.060 (-0.072 to -0.047) | -0.045 (-0.057 to -0.033) | -0.033 (-0.045 to -0.022) |
| | 2025 | -0.042 (-0.060 to -0.024) | -0.042 (-0.059 to -0.025) | -0.040 (-0.058 to -0.021) | 0.000 (-0.017 to +0.017) |
| S60 | 2023-24 | -0.059 (-0.077 to -0.041) | -0.057 (-0.075 to -0.039) | -0.054 (-0.072 to -0.036) | -0.018 (-0.034 to -0.002) |
| | 2025 | -0.035 (-0.058 to -0.011) | -0.033 (-0.056 to -0.010) | -0.018 (-0.042 to +0.005) | +0.006 (-0.014 to +0.026) |
| S180 | 2023-24 | -0.059 (-0.079 to -0.038) | -0.069 (-0.089 to -0.050) | -0.060 (-0.081 to -0.040) | -0.038 (-0.058 to -0.019) |
| | 2025 | -0.011 (-0.038 to +0.016) | -0.016 (-0.043 to +0.011) | -0.002 (-0.029 to +0.025) | +0.015 (-0.010 to +0.039) |

**Buying or selling at a burst was usually worse than entering at a random moment.** It was never clearly better than any control. Controls were matched on month, UTC hour and volatility.

## 12. By year, session, direction, volatility and weekday

Net R on Exness. The first four rows cover their own years. Other rows are 2023-24 / 2025.

| Group | S5 | S15 | S60 | S180 |
|---|---|---|---|---|
| 2023 | -0.331 | -0.309 | -0.210 | -0.136 |
| 2024 | -0.322 | -0.248 | -0.149 | -0.119 |
| 2025 | -0.242 | -0.168 | -0.091 | -0.045 |
| Buys | -0.321 / -0.221 | -0.278 / -0.144 | -0.179 / -0.080 | -0.120 / -0.042 |
| Sells | -0.330 / -0.260 | -0.274 / -0.188 | -0.179 / -0.100 | -0.133 / -0.047 |
| **Tokyo, 09:00 to 18:00 JST** | -0.341 / -0.250 | -0.302 / -0.167 | -0.201 / -0.089 | -0.107 / -0.053 |
| London | -0.312 / -0.223 | -0.261 / -0.157 | -0.176 / -0.097 | -0.141 / -0.044 |
| New York | -0.295 / -0.226 | -0.232 / -0.162 | -0.141 / -0.078 | -0.128 / -0.030 |
| Low volatility | -0.351 / -0.283 | -0.316 / -0.190 | -0.208 / -0.089 | -0.116 / -0.057 |
| Medium | -0.349 / -0.250 | -0.309 / -0.169 | -0.210 / -0.107 | -0.146 / -0.042 |
| High | -0.272 / -0.188 | -0.207 / -0.146 | -0.135 / -0.076 | -0.118 / -0.040 |
| Monday | -0.307 / -0.245 | -0.254 / -0.176 | -0.140 / -0.088 | -0.121 / -0.016 |
| Tuesday | -0.326 / -0.259 | -0.290 / -0.185 | -0.212 / -0.087 | -0.147 / -0.019 |
| Wednesday | -0.336 / -0.210 | -0.279 / -0.156 | -0.188 / -0.093 | -0.136 / -0.055 |
| Thursday | -0.331 / -0.233 | -0.281 / -0.159 | -0.197 / -0.079 | -0.134 / -0.022 |
| Friday | -0.328 / -0.263 | -0.276 / -0.167 | -0.154 / -0.110 | -0.094 / -0.110 |

Every group lost. London here is 08:00 to 17:00 and New York 08:00 to 17:00, local time, so they overlap.

Bursts per active hour, 2023-24 / 2025:

| | S5 | S15 | S60 | S180 |
|---|---|---|---|---|
| Tokyo | 4.3 / 5.1 | 1.7 / 2.1 | 0.44 / 0.56 | 0.14 / 0.22 |
| London | 4.4 / 4.8 | 1.8 / 2.0 | 0.53 / 0.54 | 0.21 / 0.21 |
| New York | 3.9 / 4.4 | 1.6 / 1.8 | 0.48 / 0.52 | 0.21 / 0.21 |

### Do a few large moves carry the result?

- **There is no profit to concentrate.** The best tenth of winners made about a third of all gains, and total results were still heavily negative.
- Only 1% to 3% of days were positive for S5, and 27% to 41% for S180.
- **The largest tenth of bursts did not rescue it.** Their net results were -0.193 / -0.127 R for S5, -0.140 / -0.060 for S15, -0.076 / -0.033 for S60 and -0.092 / +0.007 for S180. That last figure is the only one above zero. It covers about 110 trades, its gross range runs from -0.069 to +0.114 R, and it was -0.092 R in 2023-24.

## 13. Uncertainty

- Ranges come from resampling whole days 4,000 times. The four main results share a 5% error allowance, and so do the 20 burst and entry pairs.
- About 40 burst and exit pairs, the groups and the size tenths are descriptive and carry no such correction. Some would look good or bad by chance.
- Bursts of different codes overlap, so the four results are not independent.
- OANDA ranges are wide because it has only 102 and 51 days. It shows clear losses after costs. It cannot confirm the small reversal seen on Exness.
- That reversal of a few cents may partly be a feature of the Exness price feed.
- The speed, counter-move and frequency tables were added after the main results, because the brief asks for them. No decision uses them.

## 15. Reproduce it

Needs Python with pandas, numpy and pytest, and the git-ignored `data/` files listed in section 1.

```
python -m pytest research/bursts          7 tests
python research/bursts/run.py exness      about 8 minutes, 8 processes
python research/bursts/run.py oanda       about 4 minutes
python research/bursts/report.py exness
python research/bursts/describe.py
python research/bursts/check.py 2025_04 7 4
```

**Checks run**

- **7 research tests passed.** They cover use of past prices only, entry rules, fills, stops and exits, buy and sell symmetry, finding a planted edge and not inventing one, randomised data, and control matching.
- **Independent recheck:** a second program with plain loops, reading the raw files, reproduced all 2,041 trades in 15 days across four months. Bursts, fills and six of the ten exits matched. The trailing and flexible exits, controls and later entry types were covered by tests only.
- **The application and engine tests were not run**, as no application code changed.

## Recommendation

1. **Close short-term burst following on XAUUSD.** The problem is lack of continuation, so more speed, tighter spreads or different exits would not solve it.
2. **Do not tune these rules further on 2023 to 2025.** A better-looking version would most likely be chance.
3. **Do not spend the untouched 2022 ticks on this idea.** Keep them for something that first shows a clear edge before costs.
4. **Keep the retirement guard and six-position cap as they are.** No strategy is approved.
