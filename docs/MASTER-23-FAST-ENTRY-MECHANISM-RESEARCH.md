# Master 23: fast entry mechanism discovery and feasibility

27 December 2026. Branch `feature/python-engine-foundation`. Research only. Every trade here is **simulated** on historical prices.

## Verdict: REJECTED

**One new mechanism qualified for a test and failed on cost.** When Exness and OANDA briefly quote different gold prices, Exness tends to move toward OANDA. The effect is small: **$0.09 an ounce over the next minute, against about $0.22 to trade it.**

| Exness, held 60 seconds, 2023-2025 | Events | Right way | Before costs | After costs | Range after costs |
|---|---|---|---|---|---|
| Tokyo | 1,122 | 56% | +$0.153 | **-$0.060** | -0.154 to +0.032 |
| London | 686 | 50% | +$0.013 | **-$0.201** | -0.301 to -0.103 |
| London-New York overlap | 934 | 49% | +$0.027 | **-$0.201** | -0.354 to -0.037 |
| New York | 638 | 53% | +$0.137 | **-$0.084** | -0.249 to +0.091 |
| **All** | **3,380** | **53%** | **+$0.086** | **-$0.133** | **-0.189 to -0.080** |

- **The signal looks real but too small.** Before costs it beat both sets of matched ordinary entries. That makes it unusual among the ideas tested here, but not tradeable.
- **Speed would not rescue it.** Most of the correction happens within 3 seconds, about the desk's best reaction time. Even an instant entry only broke even: +$0.004.
- **There is a rules barrier too.** [FundedNext's published rules](https://fundednext.com/general-rules/cfds/what-is-forbidden) forbid trading on external price feeds, arbitrage on price differences between platforms, and trades held for only a few seconds.

## 1. What earlier Masters covered

| Area | Masters | Used here? |
|---|---|---|
| Momentum, continuation, acceleration, bursts | 05, 13, 16, 17, 18 | Excluded |
| Pullbacks, mean reversion, breakouts, failed breakouts and auctions | 05, 06, 08, 13, 17 | Excluded |
| Sweeps, displacement, order blocks, gaps, SMC and ICT, zones | 06, 08, 13, 14, 22 | Excluded |
| Stop-order clusters, client positions | 19, 19.1, 20, 21 | Excluded |
| Dollar and yields | 11 | Excluded |
| Tick counts and imbalance, spread **size** | 09, 10R, 19 | Excluded |
| Sessions alone, exits and holding time | 06, 10R, 11, adaptive-exit study | Excluded |
| Perpetual order flow, auctions, options, news, margin, fund flows | 19, 21 | Already rejected or deferred |

Masters 01 to 04 and 15 covered the application, not trading ideas. The repository has no Master 12 report. Master 10R compared the two dealers' one-minute changes and found no time offset. No Master had tested **what happens after they disagree**.

## 2. Candidates

| Question | 1. Gap between two dealers | 2. One-sided quote changes | 3. Order slicing at clock marks |
|---|---|---|---|
| Mechanism | Two dealers quote the same metal. When they briefly disagree, one or both must correct | A dealer moves only its bid or only its ask, perhaps to manage risk, then restores it | Large orders cut into pieces and sent at round minutes |
| Why XAUUSD | Both quote it all day | OANDA's gold spread changes often | **Assumed**, not observed here |
| New? | **Yes.** Uses a second price for the same asset, not a price pattern | **Yes.** Earlier work used spread size, not which side moved | Partly. Close to a session or clock filter |
| Data needed | Bid and ask from both | OANDA bid and ask every few seconds | Trades or order flow |
| On disk, $0 | **Yes** | **Yes**, 153 sampled days | **No** |
| No look-ahead | Yes | Yes | Not measurable |
| Seconds to minutes | Yes | Yes | Yes |
| Could it beat costs? | **On Exness, possibly.** Some gaps exceed its $0.22 round trip. **On OANDA, no** | **No** | Unknown |
| **Decision** | **Selected** | **Rejected** | **Rejected** |

**Why candidate 2 failed before testing.** If a quote change fully reversed, the midpoint would move by half the change in spread. That exceeded OANDA's own spread in 3 of 1.34 million five-second readings. Exness cannot be used, because its archived spread barely changes.

**Why candidate 3 failed.** Our data shows no order, size or direction. Only price at a set time would be left, which is an old idea under a new name.

Candidate 1 met all seven selection conditions. Its possible size was judged from gap sizes alone, before any later price was calculated.

## 3. The locked definition

Committed in [`6128124`](../research/dealer-gap/PROTOCOL.md) before any result. One definition was tested, and nothing was changed afterwards.

| Item | Rule |
|---|---|
| **Gap** | Exness midpoint minus OANDA midpoint at the end of each minute |
| **Normal gap** | Median of the previous 30 minutes. Excess is the gap minus normal |
| **Event** | Excess of at least $0.22 **and** at least 4 times its usual size in those 30 minutes |
| **Freshness** | Exness quoted within 5 seconds. OANDA updated at least 30 times that minute |
| **Direction** | Exness toward OANDA: sell if Exness is high, buy if it is low |
| **Spacing** | No second event for 5 minutes |
| **Entry** | 3 seconds later, buying at the ask or selling at the bid |
| **Exit** | 5, 15, 30, 60, 120 and 300 seconds after entry. **60 was the main one** |
| **Costs** | Recorded spread, averaging $0.12, plus **assumed** slippage of $0.05 on each order |

Holding for a fixed time has no protective stop. This measured a signal, not a complete strategy.

**Sessions** use local clocks with daylight saving: Tokyo 09:00-18:00, London 08:00-17:00, New York 08:00-17:00. London and New York together form the overlap. London counts first when Tokyo is also open. Each event is counted once.

## 4. Data and its limits

| Data | Used for | Already examined? |
|---|---|---|
| Exness ticks, 2023-2024 | Main | **Heavily**, in Masters 05 to 22 |
| Exness ticks, 2025 | Main | **Yes**, in Masters 05, 10R, 11, 16, 17, 18 and 22 |
| OANDA one-minute bid and ask, 2023-2025 | The other half of the gap | **Yes**, same periods |
| Five-second quotes from both, 153 sampled days | Second check | **Yes**, in the cost study, exits study and Master 18 |

- **No untouched validation period exists.** This result is exploratory and cannot establish out-of-sample robustness.
- **Second-level results come only from Exness ticks.** OANDA is seen once a minute in the main test. Its finest view is five seconds.
- **89% of events are in 2025,** when gold's price and movement were much larger. 2023-2024 supplied only 372.
- **Tokyo barely appears in the five-second data:** 13 events.
- **Exness's archived quotes are indicative,** not executable fills.

## 5. Results by session

US dollars an ounce, entry after 3 seconds. Ranges are 98.75% for a session, so that four sessions share one 5% error rate, and 95% for all. "Best" and "worst" are the average furthest moves for and against, before costs. All 3,380 events are at least 5 minutes apart. They fall on 475 trading days, and days are the unit used for uncertainty.

### Tokyo: 1,122 events on 265 days

| Seconds | Usable | Right way | Before costs | After costs | Best / worst |
|---|---|---|---|---|---|
| 5 | 1,122 | 53% | +0.027 | -0.186 (-0.222 to -0.149) | +0.23 / -0.20 |
| 15 | 1,121 | 53% | +0.045 | -0.169 (-0.224 to -0.113) | +0.43 / -0.39 |
| 30 | 1,121 | 58% | +0.074 | -0.139 (-0.209 to -0.068) | +0.63 / -0.55 |
| **60** | 1,121 | 56% | **+0.153** | **-0.060 (-0.154 to +0.032)** | +0.94 / -0.76 |
| 120 | 1,122 | 55% | +0.119 | -0.095 (-0.252 to +0.061) | +1.33 / -1.11 |
| 300 | 1,122 | 54% | +0.191 | -0.022 (-0.292 to +0.250) | +2.08 / -1.78 |

### London: 686 events on 230 days

| Seconds | Usable | Right way | Before costs | After costs | Best / worst |
|---|---|---|---|---|---|
| 5 | 686 | 54% | +0.036 | -0.179 (-0.216 to -0.139) | +0.22 / -0.17 |
| 15 | 686 | 53% | +0.047 | -0.168 (-0.230 to -0.101) | +0.41 / -0.35 |
| 30 | 686 | 52% | +0.001 | -0.213 (-0.299 to -0.121) | +0.57 / -0.54 |
| **60** | 685 | 50% | **+0.013** | **-0.201 (-0.301 to -0.103)** | +0.80 / -0.77 |
| 120 | 686 | 53% | -0.026 | -0.241 (-0.408 to -0.083) | +1.11 / -1.15 |
| 300 | 685 | 53% | +0.123 | -0.091 (-0.314 to +0.125) | +1.81 / -1.73 |

### London-New York overlap: 934 events on 354 days

| Seconds | Usable | Right way | Before costs | After costs | Best / worst |
|---|---|---|---|---|---|
| 5 | 934 | 49% | -0.031 | -0.261 (-0.342 to -0.186) | +0.35 / -0.40 |
| 15 | 933 | 50% | -0.002 | -0.231 (-0.331 to -0.136) | +0.64 / -0.71 |
| 30 | 934 | 51% | +0.031 | -0.198 (-0.315 to -0.084) | +0.94 / -0.96 |
| **60** | 934 | 49% | **+0.027** | **-0.201 (-0.354 to -0.037)** | +1.34 / -1.32 |
| 120 | 933 | 50% | +0.010 | -0.216 (-0.461 to +0.044) | +1.87 / -1.85 |
| 300 | 932 | 49% | +0.033 | -0.191 (-0.547 to +0.170) | +2.96 / -2.84 |

### New York: 638 events on 256 days

| Seconds | Usable | Right way | Before costs | After costs | Best / worst |
|---|---|---|---|---|---|
| 5 | 638 | 53% | -0.000 | -0.221 (-0.285 to -0.157) | +0.23 / -0.24 |
| 15 | 634 | 51% | +0.012 | -0.209 (-0.313 to -0.110) | +0.46 / -0.45 |
| 30 | 622 | 51% | +0.088 | -0.133 (-0.273 to +0.011) | +0.72 / -0.65 |
| **60** | 620 | 53% | **+0.137** | **-0.084 (-0.249 to +0.091)** | +1.04 / -0.87 |
| 120 | 615 | 50% | +0.113 | -0.107 (-0.347 to +0.121) | +1.49 / -1.26 |
| 300 | 588 | 54% | +0.298 | +0.078 (-0.249 to +0.414) | +2.34 / -1.97 |

New York at 300 seconds is the only positive figure after costs among 24. Its range includes zero, and it was not the main horizon.

## 6. Against matched ordinary entries

Difference before costs at 60 seconds, with 95% ranges.

| Session | K1: same time of day and volatility | K2: also the same last-minute move on Exness |
|---|---|---|
| Tokyo | **+0.164 (+0.085 to +0.240)** | **+0.177 (+0.094 to +0.254)** |
| London | +0.016 (-0.068 to +0.098) | +0.037 (-0.051 to +0.125) |
| Overlap | +0.027 (-0.109 to +0.163) | +0.032 (-0.102 to +0.166) |
| New York | +0.165 (+0.027 to +0.304) | +0.099 (-0.022 to +0.221) |
| **All** | **+0.095 (+0.037 to +0.153)** | **+0.094 (+0.038 to +0.148)** |

- **K2 is the important one.** It shows that OANDA's price added information beyond Exness's own recent move. This is not a relabelled reversal.
- Both baselines averaged about zero before costs, as they should. At least 92% of events in every session had matches.
- **Tokyo carries most of the effect.** London and the overlap show none.

## 7. Cost, delay and period

**Entry delay,** all sessions, 60 seconds:

| Delay | Before costs | After costs |
|---|---|---|
| Instant | +0.222 | +0.004 |
| 3 seconds | +0.086 | -0.133 |
| 5 seconds | +0.090 | -0.129 |
| 10 seconds | +0.085 | -0.133 |

The average excess gap was $0.34. About $0.14 of correction came in the first 3 seconds.

**Slippage on each order,** after costs at 60 seconds:

| Session | $0 | $0.05 | $0.10 | $0.20 |
|---|---|---|---|---|
| Tokyo | +0.040 | -0.060 | -0.160 | -0.360 |
| London | -0.101 | -0.201 | -0.301 | -0.501 |
| Overlap | -0.101 | -0.201 | -0.301 | -0.501 |
| New York | +0.016 | -0.084 | -0.184 | -0.384 |
| All | -0.033 | -0.133 | -0.233 | -0.433 |

**Period,** before / after costs at 60 seconds:

| Session | 2023-2024 | 2025 |
|---|---|---|
| Tokyo | +0.200 / -0.034 (68 events) | +0.150 / -0.062 (1,054) |
| London | +0.083 / -0.153 (40) | +0.008 / -0.204 (646) |
| Overlap | +0.217 / -0.074 (175) | -0.017 / -0.231 (759) |
| New York | -0.062 / -0.301 (89) | +0.167 / -0.051 (549) |
| **All** | **+0.136 / -0.127 (372)** | **+0.080 / -0.133 (3,008)** |

- **Every session loses after costs in both periods.**
- **Waiting for bigger gaps did not help.** At $0.30 or more, 1,483 events averaged +$0.114 before costs and -$0.106 after.
- **The gain is uneven.** Without its best 10 of 475 days, it falls from +$0.086 to +$0.038 before costs. Removing the 10 worst as well leaves +$0.084.

### Second check: five-second data, 153 days

| 60 seconds, all sessions, 1,682 events | Before costs | After costs |
|---|---|---|
| Trade Exness toward OANDA | +0.094 (-0.007 to +0.194) | -0.124 (-0.226 to -0.025) |
| Trade OANDA toward Exness | -0.035 (-0.132 to +0.068) | **-1.033** (-1.141 to -0.923) |

It found almost the same size of effect on Exness, but these days overlap the main data, so this is not independent evidence. After a 5-second delay OANDA showed only a brief correction of about $0.03. **On the desk's own feed the idea is hopeless:** the spread is about $0.89.

## 8. Decision marks

Fixed in advance, for 60 seconds on Exness.

| Session | Net above zero, whole range | Net positive in both periods | 100 events | Beats K1 and K2 | Survives 5 s delay and $0.10 slippage | Five-second data profitable |
|---|---|---|---|---|---|---|
| Tokyo | No | No | Yes | **Yes** | No | No |
| London | No | No | Yes | No | No | No |
| Overlap | No | No | Yes | No | No | No |
| New York | No | No | Yes | No | No | No |
| All | No | No | Yes | **Yes** | No | No |

**Why not "promising"?** That verdict required a profit after costs in both periods as well as beating the baselines. The combined result lost in both, so more data of the same kind would not change the answer.

| Supported | Exploratory |
|---|---|
| Exness moved toward OANDA after unusual gaps, by more than matched entries did | The effect being strongest in Tokyo |
| The move is smaller than the cost of trading it | The New York figure at 300 seconds |
| Most of the correction is over within about 3 seconds | Anything based only on 2023-2024's 372 events |

## 9. Could the desk execute it?

**No,** even if it were profitable.

| Constraint | Effect |
|---|---|
| Desk loop of 2.5 seconds after each pass | A real cycle is about 3 to 3.5 seconds. The early correction is gone |
| Five-second quote cache | When active, fresh prices come every 5 to 8 seconds |
| Quotes accepted up to 20 seconds old | A gap could simply be a stale price. That is safe for ordinary paper fills, but useless for this |
| One price feed | The desk reads OANDA only. This needs two live, synchronised feeds |
| 55-point limit | OANDA's spread was above $0.55 at 98% of events, so the desk would refuse nearly all |
| Slippage | **Assumed.** Fills during a price disagreement would probably be worse |
| Broker rules | FundedNext forbids it, as above. I did not check Exness's terms |

The six-position cap, protective stops and the ban on averaging were not tested, because no strategy was built.

**One point goes beyond this idea.** FundedNext also lists "trades held for only a few seconds" as prohibited, "especially when patterns resemble system-abuse strategies". If you plan to use an account there, that affects the seconds end of any seconds-to-minutes strategy. The page gives no exact limit, so ask FundedNext directly. This is my reading of a public page, not compliance advice.

## 10. Limitations

- **Two dealers only.** Neither is "the true price", and this shows nothing about the wider market's order flow.
- **Clock differences.** A small timing error between the two sources could create some gaps. The five-second check and freshness rules reduce this but cannot remove it.
- **OANDA's minute-end price may be slightly old.** Its exact quote time is not recorded.
- **One definition tested.** Other thresholds might look better, but choosing them now would be fitting to known data.
- **Costs differ by account.** A cheaper account might narrow the gap, but it normally adds commission, and the rules barrier would remain.

## 11. Checks

| Check | Result |
|---|---|
| Second program, from raw ticks, sharing no code | All 3,380 events and all 48 price columns match exactly |
| Unit tests: past data only, spacing, prices paid, stale quotes, daylight saving | 4 of 4 pass |
| Rules committed before results | `6128124` |

The baselines, ranges and five-second check come from the main program only.

```
python -m pytest research/dealer-gap -q
python research/dealer-gap/run.py count     # counts only
python research/dealer-gap/run.py
python research/dealer-gap/check.py
python research/dealer-gap/report.py > research/dealer-gap/TABLES.md
```

All tables: [TABLES.md](../research/dealer-gap/TABLES.md). Raw prices stay in the ignored `data/` folder.

## 12. Recommended next step

**Close this mechanism.** Do not tune the threshold or keep only Tokyo.

The wider lesson is about cost, not signals. This is about as direct a short-term price signal as the free data can offer. It earned $0.09 where trading cost $0.22, or roughly $1 on the desk's own feed. A seconds-to-minutes strategy needs an effect at least 2.5 times larger than this one, and 23 studies have not found it. **I recommend stopping the search for a fast entry on these feeds** unless real, measured costs turn out much lower.

## Sources

| Source | Use |
|---|---|
| [FundedNext CFD rules](https://fundednext.com/general-rules/cfds/what-is-forbidden) | Read directly, 27 December 2026 |
| [Foreign exchange microstructure paper, FMG discussion paper 320](https://www.fmg.ac.uk/sites/default/files/2021-01/dp320.pdf) | Search summary only. It notes that indicative dealer quotes are not binding offers |

I found no study measuring this effect between retail gold dealers.

## Confirmations

No historical data was downloaded and no paid service was used. No application or engine code, execution timing, quote handling, risk control, retirement guard or six-position cap was changed. No strategy was implemented or activated. Nothing was deployed or traded, and no broker connection was made.
