# Master 24: broker-specific execution feasibility

27 December 2026. Branch `feature/python-engine-foundation`, starting from `ced3cc1`.
Audit only. No application code, engine code, setting, risk control or strategy was changed. Nothing was deployed, started or traded. Cost: nothing.

## 1. Executive conclusion

**Verdict: INSUFFICIENT ACCOUNT OR EXECUTION INFORMATION.**

Published costs look low enough for holds of a minute or more. We cannot say whether an actual account would deliver them, because the project has no record of a real fill, and no verified account type or legal entity for any of the three providers.

1. **Slippage decides the answer, and nobody has measured it.** On recorded 2025 Exness prices the round trip is $0.11 an ounce with no slippage, $0.21 with an assumed $0.05 an order, and $0.61 with an assumed $0.25. At 60 seconds in London, direction would have to be right 57%, 63% or 87% of the time.
2. **Holds of 5 to 30 seconds are not practical** at any of the three. Costs take most of the move, the desk sees a fresh price only every 3 to 8 seconds, and FundedNext penalises profit from trades closed within 30 seconds.
3. **The London-New York overlap is the least demanding session.** Its moves are the largest and its recorded spread is the same as elsewhere. That is about cost only. It is not evidence of an edge.
4. **The 55-point limit is not the obstacle on Exness, but it nearly bans trading on OANDA**, whose prices the desk uses. It allows over 99.9% of Exness session time, and 0.2% to 5% of OANDA session minutes in 2025 and 2026.
5. **Six positions do not raise the break-even move, but they multiply the money at risk.** Six positions at the default 0.5% risk each reach FundedNext's 3% funded-account risk limit exactly.
6. **XM should stay manual-only.** Its client agreement requires prior written consent for automated software.

[Section 11](#11-what-should-happen-next) lists the few facts that would change this verdict.

## 2. Evidence reviewed

Masters 01 to 23 and the related cost studies were searched for cost and broker evidence. The reports with the relevant findings were then read.

### How each figure is labelled

| Label | Meaning |
|---|---|
| **Measured** | Calculated here, or in an earlier report, from recorded bid and ask prices |
| **Published** | Stated on an official page that was read directly |
| **Published, by search** | Official wording returned by a search limited to the provider's own domain. The page itself refused automated reading, so its context and date were not checked |
| **Assumed** | Chosen for this audit. Not evidence |
| **Estimated** | Calculated from a mix of the above |
| **UNKNOWN** | UNKNOWN: VERIFICATION REQUIRED |

### What earlier conclusions rest on

| Earlier conclusion | Source | Basis |
|---|---|---|
| Exness archive spread is nearly fixed at $0.11 to $0.13 | Masters 09, 10R, 11, 13, 17, 22, 23 | Measured, from an archive Exness calls indicative |
| Archive spread by account type, October 2024: Raw $0.037, `XAUUSD` $0.112, Standard $0.160, Zero $0.000 | Masters 09, 10R | Measured, one month only |
| OANDA practice spread rose from about $0.55 to $0.91 between 2023 and 2025 | Masters 05, 10R, cost feasibility | Measured |
| The desk can see a fresh price every 3 to 8 seconds | Fast directional scalper audit | Estimated from code and timing checks |
| Slippage of $0.05 an order | Every study | **Assumed.** Never measured |
| Commission left out of Exness results | Every Exness study | Correct only for account types that charge none |
| XM needs written consent for automation | Master 04A | Published agreement |
| FundedNext EA rules contradict one another | Master 04A | Third-party pages then. **Now checked on FundedNext's own pages** |

Every past Exness "after costs" result therefore depends on an indicative spread and an assumed slippage.

## 3. Conditions at each provider

**For every row: the actual account type, legal entity and live contract specification are UNKNOWN: VERIFICATION REQUIRED.** A website figure is not a verified condition of our account.

### Exness MT5

Exness's site refused automated reading, so nothing here was read on the page itself.

| Item | Finding | Label |
|---|---|---|
| Account types | Standard, Pro, Raw Spread, Zero | Published, by search [E1] |
| Contract size | 100 ounces | Published, by search [E2] |
| Smallest order | 0.01 lot | Published, by search [E2] |
| Price increment | Archive quotes have 3 decimals ($0.001). Exness calls $0.01 a pip | Measured; Published, by search [E2] |
| Tick value | $1 per $0.01 per lot, or $0.10 per $0.001 | Estimated from contract size |
| Spread | "From" 0.2 pips Standard, 0.1 Pro, 0.0 Raw and Zero, across all instruments. **No gold average found** | Published, by search [E1] |
| Commission on XAUUSD | Raw $3.50 and Zero $5.50 per lot per side: $7 and $11 a round trip. None on Standard and Pro | Published, by search [E2, E3] |
| Execution | Zero is market execution. Pro and Standard not confirmed | Published, by search [E4] |
| Slippage | XAUUSD has a "slippage-free range" of 0 to 3 times spread. Which orders and accounts qualify was not checked | Published, by search [E5] |
| Stop level | May apply to some high-frequency or Expert Advisor traders. No gold figure found | Published, by search [E6] |
| Swap | Swap-free is an account status, not a gold rule. Ours UNKNOWN | Published, by search [E7] |
| Hours | Daily break about 21:59 to 23:01 GMT in winter. The archive agrees: no quotes from about 16:58 to 18:01 New York time | Published, by search [E8]; Measured |
| Expert Advisors | Not banned in the agreement text found, for Exness (SC) Ltd. Exness can disable an advisor that sends many unreasonable orders | Published, by search [E9] |
| Scalping, minimum hold | No rule found either way | UNKNOWN |
| Latency or arbitrage | A restriction was found in the social-trading part of the agreement. Wider reach not established | Published, by search [E9] |

### XM MT5

XM's site also refused automated reading.

| Item | Finding | Label |
|---|---|---|
| Account types | Micro, Standard and Ultra Low appear in documents. **Zero is described as closed to new clients.** Which entity this covers was not established | Published, by search [X1] |
| Contract size | 100 ounces a standard lot | Published, by search [X2] |
| Smallest order | 0.01 lot | Published, by search [X3] |
| Tick value | $1 per $0.01 per lot | Estimated from a worked example in an old XM document |
| Spread | Variable. The homepage advertises gold at 1.8 pips on Ultra Low. **XM's pip for gold is not established.** An old document illustrates a quote $0.40 wide | Published, by search [X4, X5] |
| Commission | None on Standard, Micro or Ultra Low | Published, by search [X1] |
| Stop and pending distance | Between 1 and 5 times the spread. General rule, not a gold figure | Published, by search [X3] |
| Execution, swap, gold hours, daily break | Not found | UNKNOWN |
| Expert Advisors | Automated software other than XM's own needs **prior written consent** (XMGlobal agreement) | Published, by search [X6]; also Master 04A |
| Scalping | Trades exploiting price latency may be refused or reversed. Ordinary scalping not settled for a normal account. Old bonus terms ban it on bonus accounts | Published, by search [X6] |

### FundedNext MT5, trading conditions

FundedNext's pages were read directly. FundedNext says it is not a broker, and that its accounts are simulated [F1]. A fill there is not a market fill.

| Item | Finding | Label |
|---|---|---|
| Account models | Stellar 1-Step, 2-Step, Lite and Instant | Published [F2] |
| Contract size | 100 | Published [F3] |
| Pip value | $10 a pip per lot in an example, so a pip is $0.10 | Published, by search [F4] |
| Smallest order, stop level, swap rates, gold hours | Not stated on the pages read | UNKNOWN |
| Spread | "Raw spreads starting from 0.0 pips." **No gold figure.** An old blog example shows $0.20 | Published [F2]; by search [F5] |
| Commission | 0.0016% of trade value on metals. Lite 0.0018% on one page | Published [F2, F6] |
| Charged once or twice | **Pages disagree.** One says "per side". The Instant page says only at opening. The main commission page is silent about closing | Published [F2, F6, F7] |
| Commission in dollars | At $3,658 gold: $5.85 a lot once, $11.71 twice. Lite: $6.58 or $13.17 | Estimated |
| Commodity leverage | Funded: 1-Step 1:10, 2-Step and Lite 1:15. Instant 1:7.5. Challenge: 1:15, and 1:25 for 2-Step and Lite | Published [F2] |
| Triple swap | Wednesday for commodities. A swap-free option costs 10% more | Published [F8, F9] |

$3,658 is the last price in the local OANDA history, on 18 December 2026. Commission here rises with the gold price.

FundedNext's trading rules are in [section 9](#9-fundednext-compatibility).

## 4. Exness spread by year and session

All figures are **measured** from existing local tick files, January 2023 to December 2025. **There is no local Exness data for 2026.**

Sessions use each city's own clock, so daylight saving is handled automatically. London and New York both include the overlap. Each observation is one second, using the newest quote no more than 20 seconds old. Dollars an ounce.

| Year | Session | Seconds | Median | 75% | 90% | 95% | Maximum | Within $0.55 |
|---|---|---|---|---|---|---|---|---|
| 2023 | Tokyo | 8,322,494 | 0.125 | 0.125 | 0.125 | 0.125 | 0.694 | 99.995% |
| 2023 | London | 8,323,153 | 0.125 | 0.125 | 0.125 | 0.125 | 1.150 | 99.967% |
| 2023 | New York | 8,196,433 | 0.125 | 0.125 | 0.125 | 0.125 | 1.150 | 99.966% |
| 2023 | Overlap | 3,751,883 | 0.125 | 0.125 | 0.125 | 0.125 | 1.150 | 99.929% |
| 2024 | Tokyo | 8,381,497 | 0.125 | 0.125 | 0.125 | 0.125 | 1.030 | over 99.999% |
| 2024 | London | 8,390,932 | 0.125 | 0.125 | 0.125 | 0.125 | 1.658 | 99.999% |
| 2024 | New York | 8,227,816 | 0.125 | 0.125 | 0.125 | 0.125 | 1.658 | over 99.999% |
| 2024 | Overlap | 3,797,781 | 0.125 | 0.125 | 0.125 | 0.125 | 1.658 | 99.999% |
| 2025 | Tokyo | 8,356,093 | 0.112 | 0.112 | 0.112 | 0.112 | 2.800 | 99.995% |
| 2025 | London | 8,350,485 | 0.112 | 0.112 | 0.112 | 0.112 | 2.800 | 99.992% |
| 2025 | New York | 8,232,697 | 0.112 | 0.112 | 0.112 | 0.112 | 0.589 | 99.957% |
| 2025 | Overlap | 3,785,318 | 0.112 | 0.112 | 0.112 | 0.112 | 0.392 | 100% |

- **The widest single quote** was $5.642, at 12:30:02 UTC on 5 July 2024. It lasted less than a full second, so the table above misses it. The count of every quote is in [TABLES.md](../research/broker-costs/TABLES.md).
- **The $2.80 readings** are from 28 November 2025. Most of 2025's New York readings over the limit are from the afternoon of 31 December 2025.

### Session changes and the daily break

| Moment | Finding |
|---|---|
| 15 minutes before Tokyo opens | Widest session change: 95% point $0.375, and 0.39% of seconds over $0.55 |
| Just after London and New York open | 95% point unchanged at $0.125 |
| Last minutes before the daily break | No widening. Quotes stop at about 16:58 New York time |
| First 5 minutes after the break | Over $0.55 for 1.8% of seconds in 2023, 11.5% in 2024, 0.3% in 2025. Maximum $1.19 |
| Rest of the first hour | Still raised in 2023 and 2024. Normal by 19:00 New York time |

The hour after the break falls outside all three sessions.

### Limits of this archive

- **It is indicative and nearly constant.** The 95% point equals the median in every session and year. It looks like a price with a fixed markup, so it probably understates real widening, especially at news.
- **It is not proof of today's spread.** It ends in December 2025.
- **It holds no orders or fills,** so slippage, rejections and requotes cannot be measured.
- It covers one account label, `XAUUSD`. Which of our accounts that matches, if any, is UNKNOWN.

## 5. Movement needed to break even

### The rule

Break-even move = half the entry spread + half the exit spread + both orders' slippage + commission per ounce.

**The holding time barely changes the cost.** What changes is how far gold moves in that time. With 100 ounces a lot, $0.10 an ounce is **$10 a lot**, or $0.10 on 0.01 lot.

### Slippage scenarios, all assumed

| Scenario | Each order | Round trip | Why this size |
|---|---|---|---|
| Zero | $0.00 | $0.00 | Best case |
| Conservative | $0.05 | $0.10 | The project's existing assumption |
| Severe | $0.25 | $0.50 | In 2025, one price in ten moved this far within one second in active hours (measured earlier). It assumes the move is always against us |

### Break-even move by provider

Dollars an ounce. Multiply by 100 for dollars a lot.

| Provider and account | Spread | Commission | Zero slippage | Conservative | Severe | Basis |
|---|---|---|---|---|---|---|
| Exness, archive `XAUUSD`, 2025 | 0.112 | 0 | **0.112** | **0.212** | **0.612** | Spread measured |
| Same, at the 99.9% point | 0.224 | 0 | 0.224 | 0.324 | 0.724 | Spread measured |
| Exness Raw | 0.037 | 0.070 | 0.107 | 0.207 | 0.607 | Estimate: October 2024 spread, current commission |
| Exness Zero | 0.000 | 0.110 | 0.110 | 0.210 | 0.610 | Estimate, same mix |
| Exness Standard | 0.160 | 0 | 0.160 | 0.260 | 0.660 | Estimate: October 2024 spread |
| XM Ultra Low, if a pip is $0.10 | 0.18 | 0 | 0.18 | 0.28 | 0.68 | Estimate. **Pip size assumed** |
| XM, at the old $0.40 example | 0.40 | 0 | 0.40 | 0.50 | 0.90 | Illustration only |
| FundedNext, commission alone, charged once | unknown, set to 0 | 0.059 | 0.059 | 0.159 | 0.559 | **Lowest possible, not a forecast** |
| FundedNext, commission alone, charged twice | unknown, set to 0 | 0.117 | 0.117 | 0.217 | 0.617 | Lowest possible |
| FundedNext, with a $0.20 spread, charged twice | 0.20 | 0.117 | 0.317 | 0.417 | 0.817 | Illustration. **Spread not verified** |

**Three of Exness's account types cost about the same, near $0.11,** once commission is included. The advertised "0.0 pip" spread is not a cheaper trade.

The tables file shows higher Raw ($0.182) and Zero ($0.222) figures at zero slippage. Those add each commission to the `XAUUSD` archive spread of $0.112, so they are a cautious upper case. The rows above use each account's own October 2024 spread.

### Supported holding times

| Hold | Exness ticks | XM and FundedNext | Can the desk act on it? |
|---|---|---|---|
| 5 s | Supported | **No price data** | No. Fresh prices arrive every 3 to 8 s |
| 15 s | Supported | No price data | Barely |
| 30 s | Supported | No price data | Poorly |
| 1, 2 and 5 min | Supported | No price data | Yes |

For XM and FundedNext the costs above apply at any hold, but movement on their feeds cannot be measured. One-minute candles were not used for any hold.

At every hold, the Exness 2025 spread cost was $0.112 at the median and the 95% point, and $0.224 at the 99.9% point.

### How often direction would have to be right

**Estimated** from measured 2025 Exness moves, for a fixed-time exit. It assumes right and wrong calls catch the same average move. "Never" means the average move is smaller than the cost.

| Session | Hold | Average move | Zero slippage | Conservative | Severe |
|---|---|---|---|---|---|
| Tokyo | 5 s | 0.20 | 78% | Never | Never |
| | 15 s | 0.34 | 66% | 81% | Never |
| | 30 s | 0.49 | 61% | 72% | Never |
| | 1 min | 0.69 | 58% | 65% | 94% |
| | 2 min | 0.97 | 56% | 61% | 81% |
| | 5 min | 1.54 | 54% | 57% | 70% |
| London | 5 s | 0.24 | 73% | 94% | Never |
| | 15 s | 0.42 | 63% | 75% | Never |
| | 30 s | 0.59 | 59% | 68% | Never |
| | 1 min | 0.84 | 57% | 63% | 87% |
| | 2 min | 1.18 | 55% | 59% | 76% |
| | 5 min | 1.86 | 53% | 56% | 66% |
| New York | 5 s | 0.23 | 74% | 96% | Never |
| | 15 s | 0.40 | 64% | 77% | Never |
| | 30 s | 0.56 | 60% | 69% | Never |
| | 1 min | 0.79 | 57% | 63% | 89% |
| | 2 min | 1.12 | 55% | 59% | 77% |
| | 5 min | 1.77 | 53% | 56% | 67% |
| Overlap | 5 s | 0.30 | 69% | 85% | Never |
| | 15 s | 0.52 | 61% | 71% | Never |
| | 30 s | 0.73 | 58% | 65% | 92% |
| | 1 min | 1.03 | 55% | 60% | 80% |
| | 2 min | 1.46 | 54% | 57% | 71% |
| | 5 min | 2.31 | 52% | 55% | 63% |

Earlier studies here found direction close to a coin toss. Smaller moves in 2023 and 2024 made the test harder. Those years are in the tables file.

### Movement needed for a net 0.5R and 1R

1R is the stop distance times the position size. **Stop distances are assumed**, except $4.50, which is the desk's default gold stop. Conservative slippage, dollars an ounce, with dollars a lot in brackets.

| Provider | Net result | $1.00 stop | $2.50 stop | $4.50 stop |
|---|---|---|---|---|
| Exness archive, cost 0.212 | 0.5R | 0.71 ($71) | 1.46 ($146) | 2.46 ($246) |
| | 1R | 1.21 ($121) | 2.71 ($271) | 4.71 ($471) |
| XM estimate, cost 0.28 | 0.5R | 0.78 ($78) | 1.53 ($153) | 2.53 ($253) |
| | 1R | 1.28 ($128) | 2.78 ($278) | 4.78 ($478) |
| FundedNext illustration, cost 0.417 | 0.5R | 0.92 ($92) | 1.67 ($167) | 2.67 ($267) |
| | 1R | 1.42 ($142) | 2.92 ($292) | 4.92 ($492) |

For severe slippage add $0.40 ($40 a lot) to each figure. For zero slippage subtract $0.10 ($10).

A stopped trade loses 1R plus the cost. On Exness with a $1.00 stop, that is 1.21R.

## 6. How much slippage matters

Win rate needed to break even when target and stop are the same distance from entry, using Exness's measured spread:

| Stop and target | Zero | Conservative | Severe |
|---|---|---|---|
| $1.00 | 56% | 61% | 81% |
| $2.50 | 52% | 54% | 62% |
| $4.50 | 51% | 52% | 57% |

- **Slippage is the largest unknown.** Going from conservative to severe adds $0.40, more than three times the recorded spread.
- **Tight stops suffer most.** An earlier simulation found that checking a $1.00 stop every 3 to 8 seconds in 2025 lost an extra $0.21 to $0.30 on average. That is a checking delay, not measured slippage, but it is close to the severe case. A stop held by the broker may behave differently.
- Wider stops soften the cost but need moves that take longer than a minute or two.

## 7. The 55-point spread limit

55 points is $0.55 in this desk. The limit was not changed.

| Question | Exness archive | OANDA practice, the desk's own feed |
|---|---|---|
| How often does it allow entries? | Over 99.9% of session time, every year | 49% to 55% in 2023, 1.2% to 1.6% in 2024, 0.2% to 0.3% in 2025, 4.6% to 5.1% in 2026 to 18 December |
| Which session suffers most? | None meaningfully. Lowest is the 2023 overlap, 99.93% | Little difference. Tokyo was slightly worst in 2023 and from 7 December 2026 |
| Does it remove most opportunities? | No | **Yes, from 2024 until early December 2026** |
| Would relaxing it hurt? | It would add only the most expensive moments | **Yes.** Typical spreads were $0.66 in 2024 and about $0.90 in 2025 |

- **OANDA has been cheaper recently.** From 7 to 18 December 2026 its median was $0.41, and the limit allowed 88% of Tokyo, 98% of London and 96% of New York minutes. Two weeks do not show it will last. OANDA figures are measured at each minute's end.
- **At OANDA's 2025 cost of about $1.00** a round trip, the average move covers it only from about two minutes in London and New York, and five in Tokyo. Relaxing the limit would admit losing conditions rather than find opportunities.
- **On Exness the limit is too loose to be a useful filter.** It is nearly five times the normal spread, so it only catches extremes.
- **A units trap for later:** the archive quotes Exness gold to $0.001. If a future MT5 connection read "55 points" in the broker's own points, it could mean $0.055 and block every trade. Any future limit should be stored in dollars.

## 8. One to six positions

**Estimated**, for 0.10 lot (10 ounces) each, on the archive spread of $0.112 with no commission.

| | 1 position | 2 | 3 | 6 |
|---|---|---|---|---|
| Spread | $1.12 | $2.24 | $3.36 | $6.72 |
| Total, zero slippage | $1.12 | $2.24 | $3.36 | $6.72 |
| Total, conservative | $2.12 | $4.24 | $6.36 | $12.72 |
| Total, severe | $6.12 | $12.24 | $18.36 | $36.72 |
| Spread at the $0.55 limit, severe slippage | $10.50 | $21.00 | $31.50 | $63.00 |
| Worst 2025 session spread, $2.80, severe | $33.00 | $66.00 | $99.00 | $198.00 |
| Loss if every $4.50 stop is hit, before costs | $45 | $90 | $135 | $270 |

Commission, where charged, scales the same way for 0.10 lot each:

| Account | 1 | 2 | 3 | 6 |
|---|---|---|---|---|
| Exness Raw | $0.70 | $1.40 | $2.10 | $4.20 |
| Exness Zero | $1.10 | $2.20 | $3.30 | $6.60 |
| FundedNext, if charged twice | $1.17 | $2.34 | $3.51 | $7.02 |

- **Break-even per ounce does not change** with the number of positions, provided each is filled equally well. More positions multiply cost and result together.
- **It worsens if later orders fill worse.** For example, if each further order slipped another $0.02 on both entry and exit (assumed), six positions would average $0.10 more per round trip, raising $0.21 to $0.31.
- **Opening together during widening is the main danger.** All six pay the wide spread at once, and stops can trigger from the spread alone.
- **Six gold positions in the same direction are one large trade, not six independent ones.** They would usually win or lose together.
- **The desk sizes every ticket separately.** At the default 0.5% each, six open positions risk 3.0% of equity before costs.

## 9. FundedNext compatibility

These are the firm's own rules, separate from execution conditions. **This is a reading of public pages, not a compliance opinion.** The applicable agreement was not available: its terms page returned "not found".

| Topic | What the pages say | Effect on this project |
|---|---|---|
| Expert Advisors | Allowed on MT4 and MT5 below $50,000, with a paid, non-refundable add-on. $50,000 and above must be fully manual [F10]. **Another page says $5,000 to $25,000** [F11] | Size limit unresolved. No add-on may be bought under current constraints |
| Very short holds | "Quick Strike" is a trade closed within 30 seconds. At 30% or more of profit it is a violation: challenge progress is put on hold, while funded accounts lose that profit and can be closed [F12] | Rules out relying on 5, 15 or 30 second holds |
| Scalping | Allowed when trades last minutes. Automated tick-level scalping is banned [F13]. Another page bans trades "held for only a few seconds" [F14] | One minute or more is not banned on these pages. Not confirmed for our approach |
| High-frequency trading | Banned, with no stated threshold [F15]. 200 trades or 2,000 server messages a day counts as hyperactive [F16] | Frequent stop changes count as messages |
| Latency and arbitrage | Banned [F14, F16] | Rules out Master 23's idea |
| External price feeds | Trading on external or delayed feeds is banned [F14, F16] | **Unresolved and important.** The desk decides using OANDA prices |
| Copy trading | Pages disagree on which of your own accounts may copy. Copying with other people is banned [F11, F17] | The project already forbids it |
| Several accounts | Hedging across accounts is banned. $300,000 cap across funded accounts, and per EA strategy [F10, F11, F18] | One account at a time is the safe reading |
| Risk at one time | Funded accounts: 3% across all open trades [F19] | **Six positions at 0.5% each reach the limit exactly**, leaving no room |
| Daily loss | 1-Step 3%, Lite 4%, 2-Step 5%. Includes open losses, swap and commission [F20] | Six full stops plus costs would breach 1-Step |

**Leverage also limits size.** At $3,658 gold, with a $4.50 stop and 0.5% risk each, six positions control about 24 times the account's equity. The funded maximum is 10 to 15 times. With a $1.00 stop, one position alone needs about 18 times. These are estimates.

### Questions to put to FundedNext in writing

1. Does deciding trades from OANDA prices while trading your MT5 account count as an external price feed?
2. Is the Expert Advisor size limit below $50,000, or $25,000?
3. Is gold commission charged once or on both sides?
4. Is an automated strategy holding one to five minutes allowed, and what counts as high-frequency?
5. Does the 3% risk limit apply during the challenge too?

## 10. Comparison and missing information

| | Exness | XM | FundedNext |
|---|---|---|---|
| Verified conditions of our account | None | None | None |
| Round trip, conservative slippage | $0.21 to $0.26 | About $0.28, if the pip assumption is right | At least $0.16 to $0.22. $0.42 with a $0.20 spread |
| Price data held | 36 months of ticks, indicative | None | None |
| Fill evidence | None | None | None. Accounts are simulated |
| Scalping | No rule found | Not settled. Latency trades can be reversed | Minutes allowed. Under 30 seconds penalised |
| Automation | Not banned in the text found | **Written consent needed** | Size cap and paid add-on |
| Main gaps | Account type, entity, live spread, slippage | Almost everything, including spread and pip size | Gold spread, commission basis, external-feed rule |
| Confidence in cost | Moderate for the archive, low for a live account | Low | Low |
| Confidence in rules | Low to moderate | Moderate that consent is needed | Moderate. Read directly, but pages conflict |

**No provider is ranked best.** Exness has the most evidence, which is not the same as the best execution.

### What prevents a firm conclusion

1. **No measured slippage or fill times** at any provider.
2. **No verified account type, entity or contract specification.**
3. **No gold spread history for XM or FundedNext,** and no Exness data for 2026.
4. **No evidence of how spreads behave at news** on a real account, because the archive barely moves.
5. **Unsettled permission** at XM and FundedNext.

## 11. What should happen next

None of these is approved or started.

1. **You read one screen per account.** In MT5, right-click XAUUSD in Market Watch and choose Specification. Note the digits, contract size, smallest volume, stop level, swap, sessions and account type. Take commission from the account's own terms. Do not share passwords or account numbers.
2. **Ask FundedNext the five questions above, and ask XM for written consent,** before any work aimed at either. Until then, XM stays manual-only.
3. **If you approve it later, measure rather than assume.** A read-only log of live spreads for several weeks would settle spreads. Slippage needs real order records, and demo or simulated fills may not match a live account. Both need a separate decision.
4. **Do not start another entry-signal study yet.** The unknown slippage is larger than any effect found so far.

**What would justify the next research stage:** a verified Exness account with a measured total round trip of about $0.21 or less. It should then be limited to holds of one to five minutes, starting with the London-New York overlap. That is the cheapest place to look, not a prediction of success. Holds under 30 seconds should stay closed.

## 12. Checks performed

| Check | Result |
|---|---|
| Exness spread and movement, 36 months of raw ticks, 2023 to 2025 | Completed |
| Second program using a different method, on March 2023, September 2023, November 2024 and December 2025 | All 16 session-months match on quote counts, spread totals, maximums, limit breaches and one-minute movement |
| OANDA spread by session, existing one-minute history to 18 December 2026 | Completed. Not separately recounted |
| Application test suite | Not run, because no application code changed |

**The first comparison found two small faults, both corrected before this report.** The main program dropped the last second of each month, and the checking program rounded moves of exactly $0.21 differently. No reported conclusion changed. The other 32 months, the other holding times and the break tables come from the main program only.

All of these periods were examined in earlier studies, so none is a fresh test. No signal or strategy was tested here.

## Sources

Read or searched on 27 December 2026.

**Exness, by search only:** [E1](https://get.exness.help/hc/en-us/articles/360013782240-Trading-account-types), [E2](https://get.exness.help/hc/en-us/articles/17854173039388-Commodities), [E3](https://get.exness.help/hc/en-us/articles/360012007919-Are-trading-accounts-charged-a-commission-fee), [E4](https://get.exness.help/hc/en-us/articles/17537782878236-Zero-account), [E5](https://get.exness.help/hc/en-us/articles/18054855363484-Slippage-rule), [E6](https://get.exness.help/hc/en-us/articles/360011676519-About-stop-levels), [E7](https://get.exness.help/hc/en-us/articles/360014709151-About-swap), [E8](https://get.exness.help/hc/en-us/articles/360013051339-Winter-trading-hours), [E9](https://my.exness.com/cdn/media/nymstarLimited/nymstar_limited_client_agreement.pdf)

**XM, by search only:** [X1](https://www.xm.com/assets/pdf/new/docs/XM-costs-and-charges.pdf), [X2](https://www.xm.com/blog/precious-metals/gold-trading-xauusd-for-beginners), [X3](https://www.xm.com/assets/pdf/docs/XM_Order-Execution-Policy.pdf), [X4](https://www.xm.com/), [X5](https://www.xm.com/assets/pdf/new/docs/XMUK-Risk-Disclosures-for-Financial-Instruments.pdf), [X6](https://www.xm.com/assets/pdf/new/terms/XMGlobal-Client-Agreement-Terms-and-Conditions-of-Business.pdf)

**FundedNext, read directly except F4 and F5:** [F1](https://help.fundednext.com/en/articles/8224149-which-broker-does-fundednext-use), [F2](https://fundednext.com/general-rules/cfds/symbols-and-conditions), [F3](https://help.fundednext.com/en/articles/8020350-what-is-the-contract-size-of-the-instruments), [F4](https://help.fundednext.com/en/articles/9790403-what-is-floating-pnl-loss-in-trading-and-how-does-it-impact-your-trading), [F5](https://fundednext.com/blog/bid-ask-and-everything-in-between), [F6](https://help.fundednext.com/en/articles/10701368-what-are-the-commission-charges-for-stellar-challenges-and-fundednext-accounts), [F7](https://help.fundednext.com/en/articles/11641300-what-are-the-commission-charges-for-the-stellar-instant-account), [F8](https://help.fundednext.com/en/articles/11982358-does-fundednext-allow-holding-trades-over-the-night-weekend), [F9](https://help.fundednext.com/en/articles/8019806-does-fundednext-offer-swap-free-accounts), [F10](https://help.fundednext.com/en/articles/8020763-is-ea-allowed-in-fundednext), [F11](https://fundednext.com/general-rules/cfds/what-is-allowed), [F12](https://help.fundednext.com/en/articles/14702484-understanding-the-quick-strike-parameter-on-fundednext), [F13](https://help.fundednext.com/en/articles/11982310-is-scalping-allowed-in-fundednext), [F14](https://fundednext.com/general-rules/cfds/what-is-forbidden), [F15](https://help.fundednext.com/en/articles/11982271-does-fundednext-allow-hft-high-frequency-trading), [F16](https://help.fundednext.com/en/articles/8020351-what-are-the-restricted-prohibited-trading-strategies), [F17](https://help.fundednext.com/en/articles/8019805-what-is-the-copy-trading-rule-at-fundednext), [F18](https://help.fundednext.com/en/articles/8027523-how-many-accounts-can-i-have-with-fundednext), [F19](https://help.fundednext.com/en/articles/14702245-what-are-the-risk-limits-on-a-fundednext-account), [F20](https://fundednext.com/general-rules/cfds/trading-objectives)

**Local:** measured tables in [TABLES.md](../research/broker-costs/TABLES.md), made by `run.py` and `report.py`, checked by `check.py`. Raw data stays in the git-ignored `data/` folder.
