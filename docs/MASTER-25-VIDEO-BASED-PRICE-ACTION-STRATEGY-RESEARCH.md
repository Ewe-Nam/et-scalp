# Master 25: three price-action strategies from one video

27 December 2026. Branch `feature/python-engine-foundation`. Research only. Every trade here is **simulated** on historical prices.

## 1. Executive summary

**All three strategies fail. None deserves another research stage.**

| Exness 2023-2025, main exit | Trades | Win rate | Before costs, R | After costs, R | 95% range after costs | Verdict |
|---|---|---|---|---|---|---|
| **A** Double top, breakout, retest, engulfing | 535 | 30% | -0.055 | **-0.179** | -0.289 to -0.065 | **FAIL** |
| **B** Fibonacci 0.786 | 483 | 24% | -0.035 | **-0.140** | -0.282 to +0.011 | **FAIL** |
| **C** Key level reversal | 75 | 33% | -0.092 | **-0.194** | -0.480 to +0.102 | **FAIL**, on thin data |

R is the amount risked on a trade. The main exit was fixed in advance: 2R for A and C, the previous swing for B.

- **Cost is not the main problem.** With their main exits, all three were slightly negative on Exness even before costs.
- **No exit rescues them.** Each strategy lost after costs with all four exits, on all four data sets.
- **The video's special ingredients added nothing measurable.** The double top, the engulfing candle, the 0.786 level and the second rejection did no better than simpler entries.
- **These are not fast scalps.** Typical holds were 19 minutes for A, 46 for B and 48 for C.
- **C is the least certain.** Gold set new highs through 2024 and 2025, so it seldom returned to old levels. C traded only twice in 2025.

## 2. Lessons from the video

"3 Best NAKED PRICE ACTION Trading Strategies (That Actually Work)", by Smart Risk ([video](https://www.youtube.com/watch?v=I5wKnlz1jJY)). I read the full automatic transcript and selected chart frames.

| Topic | What it teaches |
|---|---|
| Method | Mark weekly and daily levels, refine on H4 and H1, then trade lower timeframes. Treat levels as zones |
| A | A double top in an uptrend is resistance. Once broken, it may become support. Buy the retest after an engulfing candle |
| B | Put a limit order at 0.786 of the latest impulse, stop beyond the protected low, target the previous high. It recommends this for gold |
| C | At a level that rejected price several times and acted as support **and** resistance, enter at the second rejection |

- **It offers no test results.** It shows chosen examples, and the "win rate" claim for trend setups has no figures behind it. The video also carries a paid promotion for a funding firm.
- **Its words and drawing disagree for A.** It says to draw the retest line at the close of the breakout's highest candle, but draws it at the double top. I used your brief's wording as the main version and tested the drawing separately.

## 3. Overlap with earlier research

No earlier Master tested a double top, an engulfing candle or a Fibonacci level.

| Video element | Closest earlier work | Earlier result | New here |
|---|---|---|---|
| Breakout and retest (A) | Master 13 A4, X4; Master 14 | -0.052 R; X4 not proven | Double top, strongest-candle level, engulfing |
| Confirmation candle (A, C) | Master 13 A5; Master 14 | No improvement proven | Engulfing after a retest |
| Trend pullback (B) | Masters 13, 16, 17 D | Failed | A fixed depth, limit entry, target at the swing |
| Key levels (C) | Master 13 A1 to A3, A6; Master 14 | No better than false levels | Two-role daily and weekly zones refined on H4 and H1 |
| Second rejection (C) | Masters 13, 22 (sweeps) | Failed | Double top inside the zone |
| Momentum breakouts | Masters 17, 18 | Failed | Used only as a step inside A |
| None. A price gap between two dealers | Master 23 | Rejected: real but smaller than its cost | No overlap |
| Costs and brokers | Master 24 | Real slippage is unmeasured | Same cost assumptions reused |

## 4. Exact rules

Locked in commit `911fdbd` **before any result was calculated**. The full version is in [PROTOCOL.md](../research/video-price-action/PROTOCOL.md). Rules are for a buy; sells are the mirror.

**Shared.** A swing is a candle beyond the two on either side, known two candles later. ATR is the 14-candle average true range. A double top is two swings 5 to 60 candles apart, within 0.5 ATR, with at least 1 ATR of movement between them.

| Step | A (M5, trend on M15) | B (M15) | C (M5, levels from weekly to H1) |
|---|---|---|---|
| **Context** | Last two M15 swing highs and lows rising | Impulse makes a higher high from a higher low | Zone with at least two daily swings, both support and resistance, latest within 60 days |
| **Setup** | Double top, then an M5 close above it within 36 candles, with two up candles and one body of at least 1 ATR | Impulse of at least 3 ATR in at most 30 candles, at least half as direct as a straight line | Price arrives after two hours away. Double bottom within 4 hours |
| **Level** | Close of the largest strong breakout candle, chosen after the move ends | 0.786 retracement | Zone centre refined on H4, half-width up to one H1 ATR |
| **Trigger** | Within 36 candles, an engulfing candle within 0.25 ATR of the level | Price touches the level within 24 candles, before a new high | An up close above the second low's candle |
| **Entry** | Next minute's open | At the level | Next minute's open |
| **Stop** | 0.1 ATR below the engulfing wick, at least 1 ATR away | 0.1 ATR below the impulse's start | 0.1 ATR below the double bottom, at least 1 ATR away |
| **Cancelled** | Close more than 1 ATR back below the tops | New high first, or 15:45 New York | Close beyond the zone |

A setup needing a stop wider than 5 ATR (8 for C) is skipped. If a stop and a target fall in the same minute, the stop counts. Every trade is closed by 16:45 New York. There is no other time limit.

**One threshold changed after counting setups, before any result:** C's level needed three swings at first, then two, because it gave only 65 trades. C's stop limit also rose from 5 to 8 ATR.

## 5. Data and limitations

| Data | Role | Seen before? |
|---|---|---|
| Exness minutes 2023-2024 | Development | Heavily |
| Exness minutes 2025 | Validation | Yes, for other rules |
| OANDA minutes 2018-2021 | Separate check | Twice, for other rules |
| OANDA minutes 2023-2025 | Second price source, same dates, not independent | Yes |
| OANDA minutes, 1 January to 18 December 2026 | Separate check | Yes, for other rules |

- **There is no untouched holdout.** That would matter more for a pass than for a failure.
- Development data was used to count setups. **No threshold was tuned to a result.**
- Nothing was downloaded. There are no local minutes for January to November 2022 and no Exness data for 2026.
- C needs 60 days of history first, so it starts later in each source.
- Exness and OANDA are never combined.

## 6. Results by session

After costs, R, with trades in brackets. London and New York both include the overlap.

| Exness 2023-2025 | Tokyo | London | New York | Overlap |
|---|---|---|---|---|
| **A** | -0.076 (260) | -0.267 (242) | -0.189 (185) | -0.116 (107) |
| **B** | -0.122 (230) | -0.160 (271) | -0.155 (156) | -0.167 (121) |
| **C** | -0.583 (19) | +0.102 (46) | -0.136 (44) | +0.038 (32) |

Before costs, R, on OANDA's separate years:

| | Tokyo | London | New York | Overlap |
|---|---|---|---|---|
| **A** 2018-2021 / 2026 | -0.095 / +0.084 | +0.024 / +0.106 | -0.037 / +0.174 | -0.052 / +0.236 |
| **B** 2018-2021 / 2026 | +0.005 / -0.128 | -0.030 / +0.153 | -0.094 / +0.172 | -0.121 / +0.193 |
| **C** 2018-2021 / 2026 | -0.052 / +0.313 | -0.155 / -0.231 | -0.125 / -0.153 | -0.106 / -0.193 |

**C in London is the only tempting Exness cell, and it does not repeat.** It has 46 trades, a range of -0.283 to +0.491, and it was negative before costs in both separate checks.

Win rate, profit factor, largest fall, best and worst points and range for every session are in [TABLES.md](../research/video-price-action/TABLES.md).

## 7. Results by year

Before / after costs, R, with trades in brackets.

| | A | B | C |
|---|---|---|---|
| Exness 2023 | -0.170 / **-0.356** (171) | +0.041 / **-0.115** (182) | +0.069 / **-0.050** (51) |
| Exness 2024 | +0.095 / **-0.025** (190) | -0.035 / **-0.139** (150) | -0.387 / **-0.452** (22) |
| Exness 2025 | -0.107 / **-0.173** (174) | -0.126 / **-0.171** (151) | -0.963 / **-1.033** (2) |
| OANDA 2018 | +0.024 / -0.580 (121) | +0.018 / -0.624 (129) | -0.224 / -0.656 (29) |
| OANDA 2019 | -0.157 / -0.788 (117) | -0.116 / -0.825 (176) | -0.175 / -0.680 (31) |
| OANDA 2020 | +0.014 / -0.439 (159) | -0.174 / -0.656 (141) | +0.115 / -0.136 (21) |
| OANDA 2021 | -0.014 / -0.411 (127) | +0.200 / -0.276 (134) | -0.113 / -0.397 (127) |
| OANDA 2023 | -0.046 / -0.487 (152) | -0.040 / -0.506 (173) | +0.205 / -0.111 (48) |
| OANDA 2024 | +0.220 / -0.140 (188) | -0.075 / -0.446 (141) | -0.392 / -0.593 (22) |
| OANDA 2025 | -0.047 / -0.324 (177) | -0.110 / -0.343 (151) | -0.775 / -1.026 (2) |
| OANDA 2026 | +0.074 / -0.069 (182) | +0.067 / -0.057 (155) | -0.034 / -0.120 (54) |

**No strategy made money after costs in any year, on either source.** Before costs the sign changes from year to year, which is what no edge looks like.

### Other measures, Exness, main exit

| | Qualifying setups | Trades | Profit factor | Largest fall | Average best point | Average worst point | Cost a trade |
|---|---|---|---|---|---|---|---|
| **A** | 638 | 535 | 0.76 | 98 R | 0.97 R | -0.83 R | 0.124 R |
| **B** | 1,899 impulses, 504 filled | 483 | 0.82 | 89 R | 1.37 R | -0.87 R | 0.105 R |
| **C** | 85 | 75 | 0.72 | 24 R | 0.82 R | -0.81 R | 0.102 R |

Years by session, with London, New York and Tokyo shown separately, are in the tables file.

**Missing measures:** qualifying setups were counted for each data set, not for each session or year, because a setup belongs to a session only once it becomes an entry. Results without the ten best or worst trades are not given where there are ten trades or fewer.

Setups were dropped when they fell outside the sessions or the study dates, in the closed hours, or needed too wide a stop.

## 8. Entries and exits

### Exits, same entries, Exness after costs

| | 1.5R | 2R | Previous swing or opposing level | Trailing |
|---|---|---|---|---|
| **A** | -0.187 | **-0.179** | -0.132 | -0.216 |
| **B** | -0.056 | -0.080 | **-0.140** | -0.092 |
| **C** | -0.282 | **-0.194** | -0.277 | -0.320 |

Bold marks the main exit. The other exits are exploratory. B was slightly positive **before** costs with 1.5R, 2R and trailing exits (+0.045, +0.022 and +0.017 R), and lost after costs with each.

### Other timeframes and entry rules

The simpler and altered versions used as comparisons are in section 9. All 18 are in the tables file.

| Version | Exness trades | Exness after costs, R | OANDA 2018-21 before costs | OANDA 2026 before costs |
|---|---|---|---|---|
| A, line where the video draws it | 277 | -0.037 (-0.208 to +0.130) | -0.076 | -0.021 |
| A on M15 | 171 | -0.052 (-0.242 to +0.146) | -0.014 | -0.100 |
| B on M5 | 1,552 | -0.087 (-0.177 to +0.005) | +0.138 | +0.035 |
| C, waiting for the neckline break | 41 | -0.100 (-0.422 to +0.242) | -0.215 | +0.034 |
| C on M15 | 24 | +0.269 (-0.147 to +0.703) | -0.321 | -0.213 |

- **C on M15 is the only positive average, from 24 trades.** It was negative on the 69 trades of 2018-2021 and the 22 of 2026.
- **The video's drawn line did better than the brief's wording in 2023-2025,** but was negative before costs in both separate checks.
- **B on M5 was positive before costs everywhere,** by 0.035 to 0.138 R. Costs were larger every time: 0.164 R on Exness, and more on OANDA. With a stop this tight, a wide spread also distorts the before-cost figure.

## 9. Against controls

Strategy minus control, Exness, after costs, with 95% ranges. A useful ingredient would be clearly above zero.

| Control | A | B | C |
|---|---|---|---|
| Ordinary entry, same time and side | -0.052 (-0.165 to +0.063) | -0.067 (-0.213 to +0.087) | -0.107 (-0.387 to +0.191) |
| Random entry, same month, session and side | -0.077 (-0.189 to +0.039) | -0.057 (-0.204 to +0.096) | -0.171 (-0.459 to +0.138) |
| Simpler version of the same idea | -0.049 (-0.166 to +0.067) | -0.095 (-0.225 to +0.036) | -0.047 (-0.353 to +0.271) |

The simpler versions are an ordinary breakout retest, an ordinary pullback, and entering as soon as price reaches the level.

**Does each ingredient help?**

| Ingredient | Compared with | Exness difference | Answer |
|---|---|---|---|
| Engulfing candle | Entering at the retest | +0.039 (-0.082 to +0.164) | Not shown |
| Double top before the breakout | A single top | -0.026 (-0.116 to +0.067) | Not shown |
| 0.786 depth | 0.500 | -0.031 (-0.171 to +0.106) | Not shown |
| 0.786 depth | 0.700 | -0.031 (-0.121 to +0.057) | Not shown |
| 0.786 depth | 0.870 | +0.034 (-0.088 to +0.163) | Not shown |
| Second rejection | The first rejection | -0.065 (-0.408 to +0.289) | Not shown |
| Real key levels | Levels moved elsewhere at random | -0.184 (-0.498 to +0.145) | Not shown |

**0.786 is not a special level in this data.** A better reward-to-risk ratio came with a lower win rate, and the two cancelled out. In 2018-2021 it did beat 0.700 slightly and lost to 0.870, before costs. No depth was picked as a winner, and all four lost after costs on Exness.

The matching tables for OANDA show the same picture: no control was beaten reliably.

## 10. Costs and slippage

| After costs, Exness | No slippage | $0.05 an order (main) | $0.25 an order (severe) | Average risk |
|---|---|---|---|---|
| **A** | -0.128 | -0.179 | -0.383 | $2.63 |
| **B** | -0.097 | -0.140 | -0.314 | $3.47 |
| **C** | -0.152 | -0.194 | -0.363 | $3.28 |

| Item | Basis |
|---|---|
| Spread | **Measured** from recorded bid and ask. Buys enter at the ask and leave at the bid; sells the reverse |
| Slippage | **Assumed.** Never measured in this project. Charged on entries and on every exit except a target |
| Commission | None, which fits the archived Exness price series. Other account types charge it |
| Fibonacci limit order | Charged slippage like a market order, because the desk cannot leave an order resting at a broker |

- **All three lose on average even with no slippage at all.**
- **Brokers differ.** Exness's archive is indicative, with a nearly fixed spread, $0.11 to $0.13 on most entries here. There is no price history here for XM or FundedNext, so **these results cannot be transferred to either.** [Master 24](MASTER-24-BROKER-EXECUTION-FEASIBILITY.md) covers what is unknown.
- **The 55-point limit** allowed every Exness entry. On OANDA it allowed 11% to 45% of A and B entries in 2018-2021, about half in 2023, at most 1% in 2024 and 2025, and 4% to 5% in 2026. The limit was not changed.
- **OANDA after costs is far worse,** because its spread of $0.60 to $0.98 is large against these stops.

## 11. Holding time

Minutes, Exness, main exit.

| | Median | 75% | 90% | Longest | Under 1 | Under 2 | Under 5 | Under 15 | Under 30 | What it is |
|---|---|---|---|---|---|---|---|---|---|---|
| **A** | 19 | 42 | 91 | 616 | 1% | 2% | 12% | 43% | 63% | Slow scalp to intraday |
| **B** | 46 | 130 | 255 | 712 | 3% | 7% | 12% | 25% | 41% | Intraday |
| **C** | 48 | 129 | 335 | 561 | 0% | 3% | 7% | 15% | 31% | Intraday |

**None suits a style of seconds to a few minutes.** Quick exits were nearly all losses: of trades closed within five minutes, 6% of A's made money, and none of B's or C's.

## 12. Statistical uncertainty

- Ranges resample whole New York trading days 10,000 times, because trades on one day are related.
- The three main tests share one 5% error rate. With those wider ranges: A -0.317 to -0.039, B -0.316 to +0.046, C -0.542 to +0.166.
- **A reliably loses on Exness. B is most likely a loser, and an average gain above about 0.01 R is unlikely.**
- **C's range is wide.** It rules out a large edge, not a small one. It failed the pre-set rule because its average was negative on Exness and also in 2018-2021, where it had 208 trades.
- The 18 versions, 4 exits and 5 session views make many comparisons. A few good-looking cells are expected by luck.

## 13. Do a few trades drive the result?

Average R after costs, Exness.

| | All trades | Without the best 10 | Without the worst 10 |
|---|---|---|---|
| **A** | -0.179 | -0.220 | -0.160 |
| **B** | -0.140 | -0.214 | -0.118 |
| **C** | -0.194 | -0.529 | -0.053 |

No. All three still lose after removing their ten worst trades, so a few bad trades do not explain the failures. C moves a lot because ten trades are 13% of its sample.

## 14. Validation results

| Test | A | B | C |
|---|---|---|---|
| Development, Exness 2023-2024, after costs | -0.182 | -0.126 | -0.171 |
| Validation, Exness 2025, after costs | -0.173 | -0.171 | -1.033 (2 trades) |
| OANDA 2018-2021, before costs | -0.029 | -0.027 | -0.115 |
| OANDA 2026, before costs | +0.074 | +0.067 | -0.034 |

### The five marks needed to pass

| Mark | A | B | C |
|---|---|---|---|
| 1. Reliably above zero after costs | No | No | No |
| 2. Positive in development and in 2025 | No | No | No |
| 3. At least 100 trades and 20 a year | Yes | Yes | No |
| 4. Reliably better than controls | No | No | No |
| 5. Positive before costs in both separate checks | No | No | No |

## 15. Limitations and open questions

1. **These are one set of precise definitions.** A trader judging charts by eye may choose differently, and that cannot be tested here.
2. **C is under-sampled in 2025.** A long sideways period would test it better. The data on disk does not contain enough of one.
3. The video also advises checking for room before the next higher-timeframe level. I did not add that filter to A, because the brief's rules did not include it.
4. The 2018-2021 and 2026 checks use OANDA's wide practice spread, which triggers stops sooner than a tighter account would.
5. One-minute prices cannot show the order of events inside a minute. If a stop and a target were both touched, the stop counted.
6. Swap was not needed, as no trade is held past 16:45 New York.

## 16. Verdicts and recommendation

| Strategy | Verdict | Why |
|---|---|---|
| **A** Double top, breakout, retest, engulfing | **FAIL — NO RELIABLE EDGE** | Reliably negative after costs, no better than simpler or random entries |
| **B** Fibonacci 0.786 | **FAIL — NO RELIABLE EDGE** | Negative with every exit, and 0.786 did no better than other depths |
| **C** Key level reversal | **FAIL — NO RELIABLE EDGE** | Negative on every data set with every exit, no better than false levels. Less certain, because the sample is small |

**None of the three models deserves another research stage,** and none should be implemented or activated. Trying new thresholds on the same data would only raise the odds of a lucky result.

## 17. Checks and files

| Check | Result |
|---|---|
| Rule tests: mirror image, no use of later data, fills worked by hand, a Fibonacci order worked by hand, no result in direction-free prices | 5 of 5 passed |
| Second program, written from the rules and sharing only the file loader | All 3,850 trades of A, B and C match across the three sources, with no differences in stops, sessions or results |
| Application test suite | Not run, because no application code changed |

**Not recounted by the second program:** the "opposing level" exit for A and C, the controls and the alternative versions. Those come from the main program only.

**Two faults were found in my own test tools and fixed:** hand-made price paths that were too short or had tied peaks, and a comparison that read the wrong column. No strategy rule or result changed.

**Files added:** this report, and `research/video-price-action/` with the protocol, tables and six small scripts (`video`, `count`, `run`, `report`, `check`, `test_video`). Raw data and trade lists stay in the git-ignored `data/` folder.

**Nothing else changed:** no application or engine code, risk control, spread limit, six-position cap, retirement guard, strategy activation, deployment or trading activity. No data was downloaded, no broker was contacted and nothing was spent. All work is on `feature/python-engine-foundation`; `main` is untouched.
