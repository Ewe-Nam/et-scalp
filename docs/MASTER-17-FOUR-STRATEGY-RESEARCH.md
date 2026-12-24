# MASTER 17: four independent strategy tests

**Paper-trading research on historical data. Every result is simulated. Nothing here approves a strategy or claims profitability.**

## Result

**All four strategies FAIL.** None made money after costs in any period, on either price source, with any version, at the 5-minute hold fixed in advance.

| Rank | Strategy | Trades, 2023-24 | Before costs | After costs, 2023-24 | 2025 | 2026, OANDA | Beats matched controls? | Outcome |
|---|---|---:|---:|---:|---:|---:|---|---|
| 1 | **A** Momentum acceleration | 2,543 | -0.017 R | **-0.132 R** | -0.044 R | -0.114 R | No | **FAIL** |
| 2 | **D** Pullback exhaustion | 643 | +0.000 R | **-0.173 R** | -0.136 R | -0.135 R | No | **FAIL** |
| 3 | **C** Failed auction | 559 | +0.020 R | **-0.157 R** | -0.101 R | -0.213 R | No | **FAIL** |
| 4 | **B** Volatility expansion | 1,016 | -0.006 R | **-0.241 R** | -0.168 R | -0.167 R | No, worse than both in 2023-24 | **FAIL** |

2023 to 2025 are Exness prices. R is the amount risked on a trade. The rank weighs evidence and average net result together. First place is the smallest loss, not a recommendation.

- **Direction is the problem, not only cost.** Before costs, all four averaged about zero in 2023 and 2024. None was reliably positive in any period.
- **The defining idea added nothing.** Acceleration did no better than speed. Quiet beforehand did no better than no quiet. Real edges did no better than false ones. Exhaustion did no better than an ordinary pullback, and did worse in 2025.
- **Flexible holding did not help.** No exit beat a fixed 5 minutes in both periods.
- **One lead, which is not an edge.** The plain pullback used to judge D was slightly positive before costs in all three periods. It earned about a third to two thirds of its costs and lost after them (section 7).

## 1. What earlier research already covered

I read Masters 05, 06, 08, 09, 10R, 11, 13, 14, 16 and the adaptive-exit study first.

| Strategy | Overlap | What was new |
|---|---|---|
| **A** | Breakouts (05), large bars (06), surges (08, 13), activity (10R), steady trend (16) | A measured change in speed over three 3-minute blocks, held for minutes |
| **B** | Quiet range then breakout (05), overnight compression (06) | Quiet judged against the same clock time on 20 earlier days. Size kept apart from direction |
| **C** | **The event has been tested eight times** (06 H1 and H2; 08 H1 and H3; 13 A5, D3, D4 and D5) | Only the reference level: the edge of where price spent its time, not a past high or low. Also the holding time of minutes |
| **D** | Slowing pullback in an M5 trend (16), retracements (13), activity without progress (10R) | A measured push, repeated failure to extend, and entry on the stall itself |

**C is not materially different as an event.** I tested it once, on the new kind of level, and required it to beat the same event at false levels. It did not.

## 2. Data and how fresh it is

| Set | Use | Already examined? |
|---|---|---|
| Exness ticks 2023 and 2024 | Development | Yes, many times |
| Exness ticks 2025 | Repeat check | Yes. **Not a holdout** |
| OANDA minutes 2023 to 2025 | Second source, kept separate | Yes |
| OANDA minutes, 1 January to 18 December 2026 | One run of the frozen rules, last | Partly, in Masters 04G, 04H, 05 and 16. **Not pristine**, but these entries had never been run on it |
| Exness ticks, January to October 2022 | Not used or downloaded | Never used. No strategy earned the request to open it |

**There was no untouched period in this study.** That matters less for a failure than it would for a pass.

- **Activity** counts quote changes. It is not traded volume and does not show who is buying or selling.
- **Exness's archive is indicative.** Its spread is almost fixed at $0.11 to $0.13. Neither source records real fills.
- **OANDA's spread** averaged about $0.61 in 2023 and 2024 and $0.93 since. In 2025 almost every signal was over ET Scalp's 55-point limit, so the desk would have refused it. The limit is unchanged. The replay ignores it.

## 3. How it was tested

The full rules were committed in `f38983e` before any price move after a signal was calculated. Only signal counts had been seen, and no threshold was changed because of them. They are in [PROTOCOL.md](../research/four-strategies/PROTOCOL.md).

- **U** is the average range of 60 one-minute bars, ending 10 minutes before the signal.
- **Hours:** 00:00 to 19:30 UTC.
- **Spacing:** signals are at least 6 minutes apart, so with the main exit each strategy holds one trade at a time. There is no averaging down, and no more than six could be open even with the longest hold.
- **Stop:** always present, between 2 U and 6 U from the price. A setup needing more is refused.
- **Main exit:** 5 minutes, chosen in advance. The limit for every exit is 30 minutes.
- **Same size, costs, periods and measures** for all four. They were never combined.

| Cost | Amount | Measured or assumed |
|---|---|---|
| Spread | As quoted at each moment | Taken from the recorded quotes |
| Slippage | $0.05 an ounce each on entry and exit | **Assumed** |
| Entry delay | 1 second | **Assumed** |
| Stop fills | Worse of the stop and the quote that triggered it, plus slippage | **Assumed** |
| Requotes and rejections | Stale and chased prices refused, nothing more | **Cannot be measured** here |

**Controls.** K1 is random minutes in the same month, hour, side and volatility band. K2 is the same minute and side on other days. Each strategy also has a deciding comparison that removes its central idea.

**Reading the tables.** Gross is midpoint to midpoint, so it has no costs. Ranges are 95% unless marked, resampling whole days. `*` marks fewer than 100 trades. On OANDA the wide spread is part of R, so its R figures are not the same size as Exness's. The largest fall adds up one trade after another at 1 R each.

## 4. Strategy A: momentum acceleration

**Hypothesis:** rising speed predicts continuation better than speed alone.

**Rules for a buy** (a sell is the mirror):
- **Setup:** three successive 3-minute blocks each rise more than the last. The last rises at least 1.5 U, and at least 1 U more than the first. The middle one is up.
- **Quality:** 6-minute movement is at least 60% efficient and improving. No single minute makes more than half of it. Activity is at least 1.25 times usual.
- **Not extended:** before the nine minutes, price was no more than one M5 ATR above its 12-bar M5 average.
- **Entry:** at the minute's close. **Stop:** the low of the last 6 minutes.

### Results, 5-minute hold

|  | Trades | Win rate | Gross R | Net R (98.75% range) | Profit factor | Largest fall, R |
|---|---|---|---|---|---|---|
| Exness 2023-24 | 2,543 | 37% | -0.017 (-0.036 to +0.002) | -0.132 (-0.156 to -0.109) | 0.50 | 336 |
| Exness 2025 | 1,667 | 45% | +0.005 (-0.017 to +0.028) | -0.044 (-0.073 to -0.015) | 0.80 | 75 |
| OANDA 2023-24 | 4,031 | 19% | -0.013 (-0.026 to +0.001) | -0.344 (-0.363 to -0.325) | 0.14 | 1388 |
| OANDA 2025 | 2,088 | 30% | +0.015 (-0.002 to +0.032) | -0.208 (-0.233 to -0.183) | 0.31 | 434 |
| OANDA 2026 | 1,712 | 37% | +0.007 (-0.014 to +0.029) | -0.114 (-0.141 to -0.083) | 0.54 | 199 |

### Against the controls

| Net R, strategy minus | Matched random (K1) | Same time and side (K2) | Deciding comparison (A2) |
|---|---|---|---|
| Exness 2023-24 | -0.026 (-0.046 to -0.006) | -0.017 (-0.038 to +0.004) | +0.003 (-0.010 to +0.016) |
| Exness 2025 | -0.003 (-0.028 to +0.023) | +0.012 (-0.015 to +0.039) | -0.002 (-0.016 to +0.011) |
| OANDA 2026 | -0.014 (-0.038 to +0.011) | +0.006 (-0.019 to +0.031) | +0.008 (-0.006 to +0.023) |

### By side, session and year

| Net R (trades) | Exness 2023-24 | Exness 2025 | OANDA 2026 |
|---|---|---|---|
| All | -0.132 (2543) | -0.044 (1667) | -0.114 (1712) |
| Buys | -0.122 (1206) | -0.048 (718) | -0.080 (824) |
| Sells | -0.141 (1337) | -0.041 (949) | -0.145 (888) |
| Asia | -0.153 (1177) | -0.053 (683) | -0.119 (674) |
| London | -0.118 (485) | -0.017 (372) | -0.117 (389) |
| Overlap | -0.119 (723) | -0.041 (455) | -0.081 (455) |
| New York pm | -0.076 (158) | -0.081 (157) | -0.166 (194) |

By year on Exness: 2023 -0.168 (1230), 2024 -0.098 (1313), 2025 -0.044 (1667).

### Versions

A1 no activity test. A2 speed without acceleration. A3 one more minute of confirmation.

| Version | Trades 2023-24 | Gross R 2023-24 | Net R 2023-24 | Gross R 2025 | Net R 2025 | Net R 2026, OANDA |
|---|---|---|---|---|---|---|
| A | 2,543 | -0.017 (-0.036 to +0.002) | -0.132 | +0.005 (-0.017 to +0.028) | -0.044 | -0.114 |
| A1 | 9,800 | -0.004 (-0.013 to +0.006) | -0.134 | +0.011 (-0.002 to +0.025) | -0.045 | -0.128 |
| A2 | 3,735 | -0.019 (-0.036 to -0.003) | -0.135 | +0.008 (-0.011 to +0.027) | -0.042 | -0.122 |
| A3 | 1,044 | -0.012 (-0.039 to +0.016) | -0.116 | +0.018 (-0.014 to +0.051) | -0.027 | -0.112 |

**What it shows**
- **Acceleration was not sustained.** Five minutes later price had gone the right way 47% of the time in 2023-24 and 49% in 2025.
- **Acceleration added nothing to speed.** The difference from A2 was +0.003 R, with a narrow range around zero.
- **Tick activity did not confirm it.** Dropping that test (A1) changed almost nothing.
- **Waiting a minute** (A3) lost slightly less, but still lost.

**Weakness:** the losses shrink over time mainly because gold's moves grew while Exness's spread stayed flat. **Outcome: FAIL.** The sample is large and rules out a useful edge in this form.

## 5. Strategy B: volatility expansion

**Hypothesis:** movement released from an unusually quiet half hour carries direction.

**Rules for a buy:**
- **Compression:** the range of the last six M5 bars is no more than 0.6 of the median for that clock time over the previous 20 days.
- **Expansion:** within 5 minutes, a one-minute bar closes above that range. Its true range is at least twice the average, and its body at least 60% of the bar.
- **Entry:** at the minute's close. **Stop:** the low of the expansion bar.

### Results, 5-minute hold

|  | Trades | Win rate | Gross R | Net R (98.75% range) | Profit factor | Largest fall, R |
|---|---|---|---|---|---|---|
| Exness 2023-24 | 1,016 | 34% | -0.006 (-0.050 to +0.036) | -0.241 (-0.298 to -0.186) | 0.44 | 244 |
| Exness 2025 | 508 | 39% | -0.068 (-0.128 to -0.008) | -0.168 (-0.247 to -0.090) | 0.57 | 86 |
| OANDA 2023-24 | 1,109 | 15% | -0.019 (-0.046 to +0.011) | -0.508 (-0.546 to -0.469) | 0.11 | 564 |
| OANDA 2025 | 512 | 22% | -0.047 (-0.095 to +0.003) | -0.405 (-0.468 to -0.337) | 0.19 | 208 |
| OANDA 2026 | 545 | 36% | +0.052 (-0.009 to +0.111) | -0.167 (-0.244 to -0.089) | 0.55 | 93 |

### Against the controls

| Net R, strategy minus | Matched random (K1) | Same time and side (K2) | Deciding comparison (B1) |
|---|---|---|---|
| Exness 2023-24 | -0.054 (-0.105 to -0.006) | -0.066 (-0.116 to -0.017) | -0.008 (-0.055 to +0.039) |
| Exness 2025 | -0.064 (-0.135 to +0.008) | -0.094 (-0.160 to -0.023) | -0.056 (-0.124 to +0.015) |
| OANDA 2026 | -0.009 (-0.071 to +0.055) | +0.017 (-0.046 to +0.084) | -0.009 (-0.073 to +0.056) |

### By side, session and year

| Net R (trades) | Exness 2023-24 | Exness 2025 | OANDA 2026 |
|---|---|---|---|
| All | -0.241 (1016) | -0.168 (508) | -0.167 (545) |
| Buys | -0.201 (474) | -0.131 (244) | -0.158 (258) |
| Sells | -0.275 (542) | -0.203 (264) | -0.175 (287) |
| Asia | -0.248 (442) | -0.097 (211) | -0.104 (208) |
| London | -0.353 (232) | -0.201 (125) | -0.185 (121) |
| Overlap | -0.142 (216) | -0.267 (97*) | -0.137 (113) |
| New York pm | -0.175 (126) | -0.189 (75*) | -0.306 (103) |

By year on Exness: 2023 -0.279 (603), 2024 -0.184 (413), 2025 -0.168 (508).

### Versions

B1 not quiet beforehand. B2 pullback entry. B3 stricter quiet.

| Version | Trades 2023-24 | Gross R 2023-24 | Net R 2023-24 | Gross R 2025 | Net R 2025 | Net R 2026, OANDA |
|---|---|---|---|---|---|---|
| B | 1,016 | -0.006 (-0.050 to +0.036) | -0.241 | -0.068 (-0.128 to -0.008) | -0.168 | -0.167 |
| B1 | 5,859 | -0.046 (-0.065 to -0.026) | -0.232 | -0.034 (-0.065 to -0.003) | -0.112 | -0.157 |
| B2 | 657 | -0.030 (-0.076 to +0.019) | -0.251 | -0.004 (-0.079 to +0.074) | -0.104 | -0.198 |
| B3 | 269 | -0.054 (-0.138 to +0.034) | -0.312 | -0.066 (-0.181 to +0.052) | -0.171 | -0.173 |

**Size and direction are separate answers**

| Question | Answer |
|---|---|
| Does it predict **size**? | Partly. The next 15 minutes covered about 1.2 times as many U as K1. But U is small after a quiet spell. In dollars the range was slightly **smaller** than the control's ($2.35 against $2.53 in 2023-24) |
| Does it predict **direction**? | No. It went the right way 46% of the time in both Exness periods |
| Is a pullback entry better (B2)? | No. It lost 0.251 R in 2023-24 |

- **Quiet beforehand did not help.** Stricter quiet (B3) had the largest loss in 2023-24.
- **Breaks without quiet (B1) tended to reverse slightly** in 2023 to 2025. The reversal was far smaller than the cost and was gone in 2026.

**Weakness:** the tight stop makes costs heaviest here, at 0.24 R a trade. **Outcome: FAIL,** worse than random entries in 2023-24.

## 6. Strategy C: failed auction and rejection

**Hypothesis:** price refused beyond the area where it has been trading returns to it.

**Rules for a buy:**
- **Reference level:** the lower edge of the area holding the middle 70% of the last 240 one-minute closes, frozen when the attempt starts.
- **Attempted break:** after ten closes inside, price trades at least 1 U below the edge.
- **Acceptance:** five closes below within 11 minutes. No trade.
- **Failure and confirmation:** before that, a minute closes up and at least 0.25 U back inside.
- **Entry:** at that close. **Stop:** 0.25 U beyond the attempt's extreme.

### Results, 5-minute hold

|  | Trades | Win rate | Gross R | Net R (98.75% range) | Profit factor | Largest fall, R |
|---|---|---|---|---|---|---|
| Exness 2023-24 | 559 | 38% | +0.020 (-0.044 to +0.086) | -0.157 (-0.234 to -0.074) | 0.58 | 88 |
| Exness 2025 | 252 | 45% | -0.025 (-0.102 to +0.046) | -0.101 (-0.195 to -0.012) | 0.68 | 28 |
| OANDA 2023-24 | 569 | 24% | +0.036 (-0.008 to +0.081) | -0.377 (-0.436 to -0.320) | 0.20 | 214 |
| OANDA 2025 | 266 | 32% | +0.019 (-0.045 to +0.085) | -0.278 (-0.362 to -0.193) | 0.31 | 75 |
| OANDA 2026 | 273 | 35% | -0.036 (-0.108 to +0.037) | -0.213 (-0.304 to -0.117) | 0.42 | 62 |

### Against the controls

| Net R, strategy minus | Matched random (K1) | Same time and side (K2) | Deciding comparison (C1) |
|---|---|---|---|
| Exness 2023-24 | +0.033 (-0.042 to +0.111) | +0.009 (-0.062 to +0.084) | +0.016 (-0.055 to +0.084) |
| Exness 2025 | -0.046 (-0.129 to +0.041) | -0.048 (-0.141 to +0.040) | -0.060 (-0.152 to +0.033) |
| OANDA 2026 | -0.076 (-0.158 to +0.009) | -0.039 (-0.125 to +0.044) | -0.065 (-0.160 to +0.029) |

### By side, session and year

| Net R (trades) | Exness 2023-24 | Exness 2025 | OANDA 2026 |
|---|---|---|---|
| All | -0.157 (559) | -0.101 (252) | -0.213 (273) |
| Buys | -0.181 (294) | -0.106 (169) | -0.224 (149) |
| Sells | -0.131 (265) | -0.092 (83*) | -0.199 (124) |
| Asia | -0.166 (170) | -0.073 (66*) | -0.211 (61*) |
| London | -0.182 (155) | -0.112 (74*) | -0.221 (79*) |
| Overlap | -0.092 (187) | -0.180 (70*) | -0.202 (96*) |
| New York pm | -0.299 (47*) | +0.005 (42*) | -0.223 (37*) |

By year on Exness: 2023 -0.154 (321), 2024 -0.161 (238), 2025 -0.101 (252).

### Versions

C1 false edges. C2 accepted first, then failed. C3 one more minute of confirmation.

| Version | Trades 2023-24 | Gross R 2023-24 | Net R 2023-24 | Gross R 2025 | Net R 2025 | Net R 2026, OANDA |
|---|---|---|---|---|---|---|
| C | 559 | +0.020 (-0.044 to +0.086) | -0.157 | -0.025 (-0.102 to +0.046) | -0.101 | -0.213 |
| C1 | 1,101 | -0.004 (-0.047 to +0.042) | -0.173 | +0.033 (-0.025 to +0.093) | -0.041 | -0.148 |
| C2 | 372 | -0.034 (-0.083 to +0.014) | -0.160 | +0.022 (-0.044 to +0.086) | -0.033 | -0.146 |
| C3 | 267 | -0.015 (-0.085 to +0.056) | -0.167 | -0.048 (-0.134 to +0.038) | -0.113 | -0.200 |

**What it shows**
- **2023-24 gave a small hint,** with price moving 0.2 U the right way after 5 minutes. The range included zero on Exness. It turned negative in 2025 and again in 2026.
- **The level did not matter.** Edges moved to arbitrary places did as well or better in 2025 and 2026. Master 08 found the same for past highs and lows.
- **Failing after acceptance** (C2) lost too.

**Weakness:** it has the smallest sample, about 280 trades a year. Over all 811 Exness trades the result before costs was +0.006 R (-0.046 to +0.056), so an edge big enough to cover costs of 0.08 to 0.18 R is unlikely, but a smaller one could be missed. The four-hour window also leaves out the first hours of the trading day. **Outcome: FAIL.**

## 7. Strategy D: pullback exhaustion

**Hypothesis:** a counter-move that keeps trying and stops getting anywhere hands back to the original push.

**Rules for a buy:**
- **Push:** three M5 bars gain at least 2.5 M5 ATR and at least 70% of their own range.
- **Counter-move:** 6 to 20 minutes from the push's high, giving back 25% to 62%.
- **Exhaustion:** it was still falling at least 0.5 U, then the last three minutes extended it by no more than 0.25 U while quotes stayed as busy.
- **Pressure returning:** the last close is in the upper half of those three minutes.
- **Entry:** at that close. **Stop:** 0.25 U below the counter-move's low.

### Results, 5-minute hold

|  | Trades | Win rate | Gross R | Net R (98.75% range) | Profit factor | Largest fall, R |
|---|---|---|---|---|---|---|
| Exness 2023-24 | 643 | 36% | +0.000 (-0.059 to +0.059) | -0.173 (-0.252 to -0.098) | 0.55 | 122 |
| Exness 2025 | 291 | 38% | -0.058 (-0.145 to +0.027) | -0.136 (-0.247 to -0.029) | 0.62 | 50 |
| OANDA 2023-24 | 767 | 22% | +0.007 (-0.033 to +0.048) | -0.393 (-0.447 to -0.335) | 0.19 | 302 |
| OANDA 2025 | 362 | 25% | -0.056 (-0.111 to +0.000) | -0.349 (-0.418 to -0.277) | 0.22 | 126 |
| OANDA 2026 | 347 | 35% | +0.036 (-0.039 to +0.110) | -0.135 (-0.230 to -0.043) | 0.61 | 47 |

### Against the controls

| Net R, strategy minus | Matched random (K1) | Same time and side (K2) | Deciding comparison (D2) |
|---|---|---|---|
| Exness 2023-24 | -0.005 (-0.067 to +0.063) | -0.010 (-0.073 to +0.057) | -0.028 (-0.087 to +0.032) |
| Exness 2025 | -0.055 (-0.149 to +0.039) | -0.056 (-0.152 to +0.041) | -0.103 (-0.191 to -0.013) |
| OANDA 2026 | +0.022 (-0.064 to +0.110) | +0.039 (-0.048 to +0.126) | +0.012 (-0.060 to +0.087) |

### By side, session and year

| Net R (trades) | Exness 2023-24 | Exness 2025 | OANDA 2026 |
|---|---|---|---|
| All | -0.173 (643) | -0.136 (291) | -0.135 (347) |
| Buys | -0.214 (347) | -0.140 (147) | -0.133 (182) |
| Sells | -0.126 (296) | -0.132 (144) | -0.138 (165) |
| Asia | -0.169 (299) | -0.111 (121) | -0.107 (171) |
| London | -0.196 (147) | -0.251 (73*) | -0.127 (69*) |
| Overlap | -0.190 (143) | -0.018 (68*) | -0.112 (66*) |
| New York pm | -0.094 (54*) | -0.225 (29*) | -0.305 (41*) |

By year on Exness: 2023 -0.217 (341), 2024 -0.124 (302), 2025 -0.136 (291).

### Versions

D1 tick confirmation. D2 no exhaustion test. D3 no activity test.

| Version | Trades 2023-24 | Gross R 2023-24 | Net R 2023-24 | Gross R 2025 | Net R 2025 | Net R 2026, OANDA |
|---|---|---|---|---|---|---|
| D | 643 | +0.000 (-0.059 to +0.059) | -0.173 | -0.058 (-0.145 to +0.027) | -0.136 | -0.135 |
| D1 | 363 | +0.023 (-0.051 to +0.100) | -0.133 | -0.090 (-0.202 to +0.030) | -0.154 | needs ticks |
| D2 | 2,721 | +0.044 (+0.015 to +0.074) | -0.145 | +0.050 (+0.008 to +0.093) | -0.033 | -0.147 |
| D3 | 1,860 | +0.015 (-0.018 to +0.047) | -0.156 | +0.022 (-0.024 to +0.067) | -0.055 | -0.177 |

**What it shows**
- **Exhaustion did not improve the pullback.** In 2025 it was reliably worse than the same pullback without the test, by 0.103 R.
- **Activity without progress** did not help. Removing that test (D3) did better in 2023-24 and in 2025.
- **Tick confirmation** (D1) lost in both periods.

**Weakness:** a modest sample, about 320 trades a year on Exness. **Outcome: FAIL.**

### The one lead: D2, the plain pullback

D2 enters the first time a strong push has given back a quarter to 62%, with no other condition. It was only a comparison, so I gave it its own controls **after seeing the results**. Treat this as a question, not a finding. It is one of 16 versions, and one could look this good by chance.

| D2, 5-minute hold | Exness 2023-24 | Exness 2025 | OANDA 2026 |
|---|---:|---:|---:|
| Trades | 2,721 | 1,339 | 1,285 |
| Before costs | +0.044 R (+0.015 to +0.074) | +0.050 R (+0.008 to +0.093) | +0.038 R (-0.004 to +0.078) |
| Minus K1, before costs | +0.026 R (-0.007 to +0.059) | +0.047 R (-0.002 to +0.097) | +0.045 R (+0.000 to +0.094) |
| Minus K2, before costs | +0.037 R (+0.003 to +0.071) | +0.058 R (+0.009 to +0.105) | +0.044 R (-0.002 to +0.092) |
| Average move in favour, an ounce | $0.08 | $0.13 | $0.38 |
| Average cost, an ounce | $0.22 | $0.21 | $1.07 |
| **After costs** | **-0.145 R** | **-0.033 R** (-0.075 to +0.010) | **-0.147 R** |

It is small and consistent, and **still loses**. In 2023-24 the whole round trip would have needed to cost under about $0.08 an ounce, less than Exness's archived spread alone.

## 8. Holding time and exits

Net R on Exness, 2023-24 / 2025. Every exit keeps the protective stop.

| Exit | A | B | C | D |
|---|---:|---:|---:|---:|
| 30 seconds | -0.116 / -0.056 | -0.246 / -0.106 | -0.149 / -0.082 | -0.170 / -0.097 |
| 1 minute | -0.122 / -0.055 | -0.240 / -0.097 | -0.163 / -0.083 | -0.165 / -0.118 |
| 2 minutes | -0.127 / -0.070 | -0.246 / -0.115 | -0.164 / -0.082 | -0.153 / -0.138 |
| **5 minutes, main** | -0.132 / -0.044 | -0.241 / -0.168 | -0.157 / -0.101 | -0.173 / -0.136 |
| 10 minutes | -0.124 / -0.027 | -0.251 / -0.136 | -0.149 / -0.147 | -0.158 / -0.139 |
| 15 minutes | -0.102 / -0.023 | -0.252 / -0.160 | -0.147 / -0.125 | -0.177 / -0.165 |
| 30 minutes | -0.092 / -0.020 | -0.260 / -0.155 | -0.137 / -0.054 | -0.176 / -0.158 |
| Directional invalidation | -0.098 / -0.046 | -0.240 / -0.192 | -0.125 / +0.004 | -0.171 / -0.128 |
| Momentum deterioration | -0.124 / -0.040 | -0.268 / -0.132 | -0.157 / -0.130 | -0.175 / -0.150 |
| Trailing stop | -0.107 / -0.017 | -0.228 / -0.135 | -0.145 / -0.116 | -0.170 / -0.134 |

- **No exit beat 5 minutes in both periods** for any strategy.
- **A looked better held longer in 2023-24:** 15 minutes, 30 minutes and invalidation each gained 0.03 to 0.04 R. The gain was not reliable in 2025. Random entries gained too, by 0.01 to 0.03 R.
- **B looked better held for 2 minutes or less in 2025,** but not in 2023-24.
- **One cell is positive:** C with invalidation in 2025, at +0.004 R over 252 trades. The same exit lost 0.125 R in 2023-24. That is what luck looks like in a table this size.

**Flexible holding did not improve net results.** An exit cannot add direction that the entry lacks. The adaptive-exit study found the same.

## 9. Sensitivity to costs

Net R at 5 minutes, Exness, 2023-24 / 2025.

| Change | A | B | C | D |
|---|---:|---:|---:|---:|
| As tested | -0.132 / -0.044 | -0.241 / -0.168 | -0.157 / -0.101 | -0.173 / -0.136 |
| No slippage, spread only | -0.084 / -0.021 | -0.146 / -0.124 | -0.083 / -0.067 | -0.102 / -0.101 |
| Slippage $0.10 a side | -0.177 / -0.066 | -0.324 / -0.210 | -0.225 / -0.134 | -0.239 / -0.169 |
| Slippage $0.20 a side | -0.259 / -0.109 | -0.466 / -0.287 | -0.344 / -0.197 | -0.353 / -0.231 |
| Filled after 3 seconds | -0.133 / -0.040 | -0.249 / -0.170 | -0.167 / -0.103 | -0.175 / -0.145 |
| Filled after 5 seconds | -0.138 / -0.041 | -0.246 / -0.166 | -0.178 / -0.106 | -0.178 / -0.146 |
| Stop seen only every 3 seconds | -0.135 / -0.044 | -0.250 / -0.175 | -0.155 / -0.099 | -0.175 / -0.145 |

All four lose with no slippage at all, paying only the smallest spread in the data. Delay hardly matters, because there was no direction to miss.

## 10. Statistical care

- **Many comparisons:** four strategies, 16 versions and 10 exits. The four main results share one 5% error rate (98.75% ranges). Everything else is description, and a few cells will look good by luck.
- **Sample size is sufficient.** The top of every main net range is below zero, on both sources and in every period. None is INCONCLUSIVE under the rule fixed in advance.
- **A failure here is narrow.** It covers these definitions. Changing thresholds until one works would not be evidence.

## 11. Checks run

| Check | Result |
|---|---|
| Research tests: look-ahead, buy and sell mirror, fills, stops, exits, controls, planted edge | 7 passed. One expected value in a test was wrong on the first run. I corrected the test, not the code |
| Second implementation from raw Exness ticks, sharing no code with the study: signals, stops and results, August 2023, March 2024 and June 2025 | All 626 trades identical |
| Plain replay of every OANDA 2026 trade's fill, stop and exit | All 2,877 identical |
| Rules unchanged since `f38983e` | Yes |
| App and engine tests | **Not run.** No app or engine file changed |

## 12. Limits

- No untouched period was used, and every price series has been studied before.
- Costs rest on indicative quotes and assumed slippage. Real fills could be worse, especially around news, which was not filtered.
- Quotes carry no traded volume, so buying and selling pressure could only be inferred from price.
- Minute bars do not show the order of prices within a minute. OANDA results assume the worst price came first.
- The controls draw from the whole month, including later days. They only measure results.
- 19:30 to 24:00 UTC was not tested. Gold rose strongly in 2023 to 2025.

## 13. Recommendation

**Build none of these, and do not tune them.** Nothing here meets the condition for opening the untouched 2022 data, so I am not asking for it.

**Only D2 deserves any further thought, and the next step is about cost, not signals.** Its small tendency matters only if a real round trip costs less than about $0.08 an ounce at 2023-24 price levels. Nothing in this project has measured that. Real demo or broker fill records would settle it. If costs cannot get that low, the lead is closed.

If they can, freeze D2 exactly as written and run it once on data it has never seen: 2022, which needs your approval to download, or 2027 onwards.

More rules built from the same price data are unlikely to help. Masters 05 to 17 have now tried that thoroughly.

## 14. Boundaries kept

Research only, at no cost. No app, Worker, Durable Object or engine file changed. The retirement guard, the 55-point limit and the six-position limit are untouched. No strategy was enabled, and nothing was deployed or connected to a broker.

## 15. Reproducing it

The price files stay in the ignored `data/` folder. From the project root:

```
python -m pytest research/four-strategies -q
python research/four-strategies/run.py exness        (then oanda, oanda2026)
python research/four-strategies/report.py exness     (every table)
python research/four-strategies/check.py 2024_03     (independent recheck)
python research/four-strategies/followup.py exness   (D2, decided after the results)
```
