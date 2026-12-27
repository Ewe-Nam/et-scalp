# Master 26: end-to-end system audit

27 December 2026. Branch `feature/python-engine-foundation`, audited at `cb8c050`.
Audit only. This report is the only repository change. Nothing was fixed, tuned, activated, deployed or traded. All results are **simulated**.

## 1. Executive verdict

# MIXED — SOME RESULTS TRUSTWORTHY, OTHERS REQUIRE REASSESSMENT

**The central question: could a shared defect be making different strategies look unprofitable? We found none, and we looked for one directly.**

| Part | Conclusion |
|---|---|
| **Historical research that we re-priced** (Masters 13, 14, 16, 17, 18, 22, 23, 25 on Exness) | **Trustworthy.** Separately written code re-priced 197,156 saved trades and controls from the raw quotes, counting overlapping versions of the same setups. The averages agree |
| **Paper desk money and R figures** for trades proposed by the Python engine | **Not trustworthy until fixed.** Position size ignores the proposal's own stop. In our test a trade meant to risk $100 risked $1,000 |
| **Earlier studies we only read or part-checked** (Masters 04 to 12, 20) | No defect seen, but not re-priced in this audit |

Why the losses are not produced by the simulator:

1. **Random entries break even before costs.** 24,000 random entries made +0.011 R (z 1.4). After costs they lost 0.091 R, close to the spread and slippage worked out by hand.
2. **The simulator can report a profit.** Entries that already knew the next hour's direction made +0.46 R after costs.
3. **Most strategies average about zero, or slightly below, before costs.** Cheaper trading alone would not rescue them.
4. **The simplifications we could measure mostly favour the strategies.** Real stop fills would have been slightly worse.

The desk defect did not touch any historical result: the research never used the desk's sizing. It also has not affected engine trades so far, because no strategy is approved and the desk refuses every proposal.

**One result depends on costs:** Master 23 had a small gain before costs (+$0.086) that is lower than the cost ($0.22). See section 7.

## 2. System architecture and data flow

There are two separate systems. A pass in one proves nothing about the other.

```mermaid
flowchart TB
  subgraph R["Research simulator (Python, offline)"]
    X["Exness ticks 2022-12 to 2025-12"] --> M["Minute builder<br/>master10r/exness.py"]
    O["OANDA practice minutes, bid and ask"] --> B
    M --> B["Bars, indicators, sessions"]
    B --> S["Setup and entry rule"]
    S --> F["Fill, stop, target, time exit<br/>separate code in most studies"]
    X --> F
    F --> T["R, ranges, controls, report"]
  end
  subgraph D["Paper desk (TypeScript, Cloudflare)"]
    E["Python engine<br/>polls; has no strategy"] -->|signed proposal| W["Worker: authenticate"]
    W --> G["Durable Object: claim id once"]
    Q["OANDA practice quotes, every 2.5 s"] --> G
    G --> V["Validate, risk gates, six-position cap"]
    V --> P["Simulated position"]
    P --> C["Stop, targets, trailing, time stop"]
    C --> J["Balance, equity, journal in D1"]
  end
```

| Component | State |
|---|---|
| Three built-in strategies | Retired. Blocked on the server |
| Approved strategies | **None.** `src/lib/strategy/approvals.ts:18` is an empty list |
| Python engine | Implemented as a messenger. It contains no strategy |
| Master 04 and 05 replay | Deleted in the cleanup (`f762dae`). Readable in Git history only |
| Live broker execution | **Does not exist** |

### What the experiments share

| Shared item | Used by | If it were wrong |
|---|---|---|
| Exness tick-to-minute builder | Minute-based Exness studies from 10R on | Would affect all of them. **Rebuilt and identical** |
| `session-smc/lib.py` loader, clock and bars | 22 and 25 | Would affect both. Clock and minute data checked |
| Master 13 engine | 13 and 14 | Would affect both. **Re-priced** |
| `adaptive-exit/lib.py` exit code | Adaptive exits and 17 | Would affect both. **17 re-priced** |
| `master10/study.py` | 10R and 11 | Reviewed and unit tested, not re-priced |
| $0.05 slippage per market order | All intraday trade studies we read | An assumption, never measured |
| Stop counted first inside a minute | Minute-based studies | **Measured: no effect** |
| No commission | The intraday studies | Flatters results |
| The same market years, 2023 to 2025 | Nearly all | The rejections are not independent samples (section 5) |

Fill and exit code was mostly written separately for each study. One coding slip could therefore not explain every loss.

## 3. Audit coverage matrix

| Area | Read | Tested independently | Result |
|---|---|---|---|
| Exness raw ticks and minutes | Yes | All 144,329,551 quotes, 37 months | Sound |
| OANDA minutes | Yes | 2.79 million bars checked for form and timing | Sound. Indicative practice prices |
| Sessions and daylight saving | Yes | 157,488 half-hours in 3 time zones | No differences |
| Fills, stops, targets: 13, 14, 16, 17, 18, 22, 23, 25 | Yes | Re-priced from ticks | Sound |
| Signals: 22 and 25 | Yes | Existing second program rerun: every trade matched | Sound |
| Signals: 13, 14, 16, 17, 18, 23 | Yes | Look-ahead and mirror tests exist for 16, 17 and 18, past-only test for 23. None automated for 13 and 14 | No defect seen |
| Statistics | Yes | Recomputed from saved trades | Reconciled |
| Masters 05 to 08, 10R, 11, 20, adaptive exits | In part | Existing tests only, where they exist | Not re-priced |
| Desk fills, P&L, equity | Yes | 13 hand-worked tests | Correct |
| Desk sizing and reporting | Yes | 4 demonstrations | **Defects found** |
| Durable Object | Yes | Existing local suite | Passes locally. Not checked on Cloudflare |

## 4. Confirmed defects

None of these can make a **historical research** result look unprofitable.

### D1. Position size ignores the proposal's stop: HIGH

> **Fixed after this audit, 27 December 2026.** Proposals are now sized from their own stop. D2 to D5 were fixed in [Master 27](MASTER-27-PAPER-DESK-CORRECTIONS-REPORT.md). The text below describes the code as audited, at `cb8c050`.

| | |
|---|---|
| **Where** | `sizeFor`, `src/lib/sim/admit.ts:47-62` (line 49), called at line 483. Used by `admitOnRoute`, `src/lib/desk/engine.ts:502-630` (stop at 609, lots at 611) |
| **What is wrong** | Size comes from the configured `stopLossPips`. The position then opens with the proposal's own, different stop. Nothing compares the two |
| **Effect** | Money at risk is wrong in the percent-risk and fixed-cash modes. R per trade stays correct. Totals in money overweight trades with wide stops |
| **Makes strategies look unprofitable?** | It can distort desk money results in either direction. It does not affect research |
| **Results affected** | None so far. No proposal can open while nothing is approved. Built-in signals use the same configured stop, so they are consistent |
| **Correction** | Size from the distance between the resolved entry and the actual stop. Refuse stops outside a sensible range |

Reproduced on the real `decideProposal`, with a $10,000 account, 1% risk and a 50-pip setting:

| Proposal's stop | Size | Intended risk | Actual risk |
|---|---|---|---|
| $1 away | 0.20 lots | $100 | **$20** |
| $5 away | 0.20 lots | $100 | $100 |
| $50 away | 0.20 lots | $100 | **$1,000** |

### D2. R is wrong after a modelled position meets its first real price: MEDIUM

| | |
|---|---|
| **Where** | `applyQuoteSnapshot`, `src/lib/desk/reduce.ts:1323-1337`. R is computed in `closedTrade`, `src/lib/sim/engine.ts:142` |
| **What is wrong** | Entry, stop and targets move to the real price level. `initialStop` and `entryFill` do not |
| **Example** | A stopped trade that lost 1.01 R was shown as **0 R**. Its P&L was right (-$50.50) |
| **Looks unprofitable?** | No. It shrinks wins and losses towards zero |
| **Results affected** | Desk trades opened before a price feed was configured. No research |
| **Correction** | Move `initialStop` and the entry record by the same amount |

### D3. One position closed in parts counts as several trades: MEDIUM

| | |
|---|---|
| **Where** | `computeMetrics`, `src/lib/metrics.ts:67-105`. Each part is a separate entry from `runEngine`, `src/lib/sim/engine.ts` |
| **Example** | One position with two targets hit and the rest stopped shows as 3 trades and a 66.7% win rate |
| **Looks unprofitable?** | No. It usually flatters the win rate. It can also distort losing streaks and trades per hour |
| **Results affected** | Desk statistics only |
| **Correction** | Group parts by ticket for counts, win rate and streaks |

### D4. Daily loss uses a rolling 24 hours: LOW, already known

`src/lib/metrics.ts:56,67`. A reset at 00:00 UTC was decided on 15 December 2026 (`docs/RISK-POLICY-DECISIONS.md:40`) but not built. No effect on research.

### D5. Percentage drawdown uses the wrong base: LOW

`src/lib/metrics.ts:81-86,110`. The largest fall in closed profit is divided by **today's** equity, not equity at the peak, and open losses are left out. After losses it reads too high, so a limit could trigger early. The dollar figure is correct for closed trades. No effect on research.

### D6. Stops are assumed to fill at their exact price: LOW, favours strategies

| | |
|---|---|
| **Where** | `trade` in `research/session-smc/lib.py:148-172` and `research/video-price-action/video.py:188-209`; `walk` in `data/research-13/lib.py:299-328` (local file) |
| **What is wrong** | Minute data cannot show the quote that crossed the stop. It was $0.033 worse on average (median $0.018) |
| **Effect** | Reported results are **too good** by 0.002 to 0.011 R a trade |
| **Correction** | Use the crossing quote where ticks exist, or add a small allowance |

## 5. Suspected defects, uncertainties and design limits

**Uncertain, and could matter**

| Item | Why it matters | Direction |
|---|---|---|
| **Slippage of $0.05 has never been measured** | Decides Master 23. The other strategies we re-priced have no clear gain before costs | Unknown |
| **Exness archive spreads are indicative** | At minute opens both the median and the 95th percentile are $0.125. That is unusually steady | Probably favours strategies |
| **OANDA is a practice feed** | Its spread is over 55 points at 84% of minute opens in the 2022-26 file and 69% in 2018-21. Few setups pass the limit | Costs look high |
| **A journal line can be lost** if D1 fails after state is saved (`src/lib/desk/bot.ts:696-699`) | The position is right, its record may be missing. The code states this trade-off. We did not force the failure | Record keeping |

**Design limits, not bugs**

- **The same years were used again and again.** Almost every intraday study uses 2023 to 2025. Many rejections on one stretch of market are weaker evidence than the same number on new data.
- **Small edges cannot be excluded.** Master 22's 95% range runs from -0.19 to +0.03 R. Master 25's strategy C has only 75 trades.
- **Many ideas were tried.** That raises the chance of a false *winner*, not of a false loser.
- **R is defined slightly differently between studies.** Some include entry slippage in the risk, some do not. Compare R across Masters with care.
- **Two orders per setup each take the full risk.** `buildPositions`, `src/lib/sim/admit.ts:535-578`, with `positionsPerSetup: 2` in `src/lib/mock/seed.ts:69`. A 1% setting risked $200 in our test, not $100. We found nothing saying whether this is intended.
- **Size is rounded to the nearest 0.01 lot with a 0.01 minimum**, so small accounts can exceed their risk setting. Currency conversion is missing for symbols not quoted in dollars. Gold is unaffected.
- **The desk sees one quote every 2.5 seconds or so.** It can miss a brief touch of a stop or target that tick research would see.
- **No commission or overnight financing** in the intraday research or on the desk. Both omissions flatter results.
- **Master 13 and 14 code and data sit in the ignored `data/` folder.** They cannot be reproduced from the repository alone.

**Checked and cleared:** stop-before-target. The minute studies count a stop first when both prices are touched in one minute. That looked like a possible hidden penalty. Ticks showed it was wrong in **4 of 16,285** trades.

## 6. Independent test results

### The 15 required cases

Expected values were worked out by hand. The desk column ran the real TypeScript. The research column ran Master 22's `trade` function.

| # | Case | Desk | Research |
|---|---|---|---|
| 1 | Long buys at ask, sells at bid | Pass | Pass |
| 2 | Short sells at bid, buys at ask | Pass | Pass |
| 3 | Profit after spread and slippage | Pass (+$98.50) | Pass (+0.609 R) |
| 4 | Loss after spread and slippage | Pass (-$3.00) | Pass (-0.261 R) |
| 5 | Stop hit | Pass (-$50.50) | Pass, both sides |
| 6 | Target hit, and not hit early on the wrong side | Pass | Pass |
| 7 | Stop and target together | Pass: stop wins | Pass: stop wins |
| 8 | Gap through the stop | Pass (-2.04 R) | Pass, both sides |
| 9 | Spread changes during the trade | Pass | Pass |
| 10 | Stale, missing, crossed or untradeable quote | Pass: nothing trades | Not applicable to minute data |
| 11 | Initial risk and R | Pass, except D2 | Pass |
| 12 | Size and money P&L | Pass for the configured stop. **D1 for proposals** | R only |
| 13 | Equity and drawdown | Pass (balance $9,899, drawdown $152.50) | Recomputed, section 7 |
| 14 | Time zones and sessions | Pass across clock changes | Pass, no differences |
| 15 | Six positions, seventh refused | Pass | Not applicable |

The spread is charged once, through the prices. Slippage always goes against the trade.

### Is the simulator biased?

| Test on real Exness prices | Before costs | After costs |
|---|---|---|
| 24,000 random entries, Master 22 engine | +0.011 R (z 1.4) | -0.091 R |
| 60,000 random entries, Master 13 engine | -0.005 R (z -0.9) | -0.118 R |
| 29,557 random entries, our own tick engine | -0.008 R (z -1.1) | -0.103 R |
| Entry that knows the next hour (Master 22) | - | **+0.463 R** |
| Entry that knows the next hour (Master 13) | - | **+0.448 R** |
| Right 60% of the time | +0.114 R | +0.012 R |

- **Small stops:** no hidden penalty before costs (+0.010 R at $1, +0.010 R at $5).
- **Sessions:** London, the overlap and New York are within noise. The Asian evening was slightly positive (+0.034 R).
- **Direction:** buys did slightly better than sells (+0.031 against -0.010 R), as expected while gold was rising.
- **Fast trades:** random trades that ended within two minutes averaged -0.41 R. That is not a bias. Stops are nearer than targets, so quick endings are mostly stops, and longer trades make up the difference.

The last row is useful for planning. Being right 60% of the time about the next hour only just covered costs.

### Existing tests

| Command | Result |
|---|---|
| `npx vitest run` | 1,541 passed |
| `npx tsc --noEmit` | No errors |
| `python -m pytest -q -p no:cacheprovider` in `engine` | 159 passed |
| `npx vitest run --config integration/six-positions/vitest.config.ts` | 27 passed, on a local Durable Object |
| `python -m pytest -q -p no:cacheprovider research/<study>/<test file>`, 11 files | 82 passed |
| `python check.py` in `research/session-smc` | 1,682 trades, no differences |
| `python check.py` in `research/video-price-action` | 3,850 trades, no differences |

`data/research-13/tests.py` holds strategy definitions, not automated tests, so Masters 13 and 14 have none.

Our temporary scripts were kept outside the repository and not committed. The desk script had 17 checks, 13 of them hand-worked. All ran as expected.

## 7. Historical research impact assessment

### Market data

| Check | Result |
|---|---|
| Quotes out of order, crossed or blank | 0 of 144,329,551 |
| Minute bars rebuilt from ticks | **Identical in all 37 months** |
| Duplicate or badly formed bars, both sources | 0 |
| Exness against OANDA, minute by minute | Correlation 0.989 in winter, 0.994 in summer, and about zero at any time shift |
| Median price difference between them | $0.002 or less |
| Daily break | Mostly 16:57 to 18:01 New York, as expected |

The time-shift result matters. An error in time zones or clock changes would have moved the peak.

### Trades priced again from raw quotes

R results use a 2R target unless stated. "Real stops" fills each stop at the quote that crossed it.

| Study | Trades | Saved | Ours | Real stops | Before costs |
|---|---|---|---|---|---|
| 13 and 14: A4 | 1,207 | -0.073 R | -0.073 R | -0.078 R | -0.019 R |
| 13 and 14: X4 | 282 | +0.070 R | +0.070 R | +0.066 R | +0.110 R |
| 22: full setups | 438 | -0.077 R | -0.077 R | -0.082 R | -0.028 R |
| 25: A | 535 | -0.179 R | -0.179 R | -0.188 R | -0.064 R |
| 25: B, main exit | 483 | -0.140 R | -0.139 R | - | -0.035 R, as reported |
| 25: C | 75 | -0.194 R | -0.194 R | -0.202 R | -0.100 R |
| 17: A, five-minute exit | 4,210 | -0.097 R | -0.097 R | Included | -0.008 R |
| 17: B | 1,524 | -0.217 R | -0.216 R | Included | -0.029 R |
| 17: C | 811 | -0.140 R | -0.140 R | Included | +0.006 R |
| 17: D | 934 | -0.162 R | -0.162 R | Included | -0.018 R |
| 16: main rule, five minutes, spread only | 6,491 | -$0.168 | -$0.168 | No stop | -$0.048 |
| 23: 60 seconds, spread only | 3,358 | -$0.033 | -$0.033 | No stop | **+$0.086** |

- For 13, 14, 22 and 25, **99.5%** of the trades agreed to a millionth of an R. For 17 it was over 99% and for 18 over 99.3%. For 16 and 23 it was all of them.
- "Before costs" is measured from midpoint to midpoint, so it can differ slightly from the figure in each report.
- Master 18's 107,268 saved rows also agreed. All four burst lengths lost before and after costs.

### Reports reconciled with saved trades

| Report | Reported | Recomputed |
|---|---|---|
| 13, A4 | 886 trades, -0.052 net, +0.005 before costs | Same. 1,207 signals, 886 after removing overlaps |
| 13, X4 | 282 trades, +0.07 | +0.070. Without its ten best trades: -0.001 |
| 17, A to D, 2023-24 | -0.132, -0.241, -0.157, -0.173 | Same |
| 22 | 438 trades, -0.077, range -0.184 to +0.032 | Same, range -0.186 to +0.031, profit factor 0.86 |
| 23 | +$0.086 before, -$0.133 after, range -0.189 to -0.080 | Same, range -0.187 to -0.079. 3,360 of 3,380 events had usable prices |
| 25, A | 535 trades, -0.179, 98.33% range -0.317 to -0.039 | Same, range -0.319 to -0.039 |

Range differences come from random resampling.

### Do the negatives share a cause?

They share assumptions, listed in section 2, but not a defect. Could cheaper trading change any conclusion?

| Study | If trading cost nothing at all |
|---|---|
| 14 (A4), 16, 17 (B and D), 18, 22, 25 | Still at or below zero with their main exits. 25 B was slightly positive with other exits (+0.02 to +0.05 R), too small to separate from luck |
| 17 A and C, 13 A4 as first reported | About zero. Ranges include zero |
| 13 X4 | Already positive after costs. Rejected because it could be luck, not because of costs |
| **23** | **Would be positive.** It would need a full round trip below about $0.09. The spread alone cost about $0.12 |

**Measured size of the known research defects:** D6 makes published results slightly too good. Stop-first ordering changed no strategy's average by more than 0.004 R. Neither changes a verdict.

## 8. Components verified as correct

- Exness quotes, their conversion to minutes, and the timing of both sources.
- Session labels, including daylight saving.
- Bid and ask sides, spread charged once, slippage direction, stops, gaps, targets and time exits.
- Entry timing: re-pricing at the first quote on or after each saved entry time gave the same fills.
- Signals in Masters 22 and 25, against a second program.
- Reported averages, trade counts and ranges in section 7.
- Desk fills, P&L, balance, equity, drawdown in dollars, stale-quote refusal, and the six-position cap.
- The server-side block on retired and unapproved strategies.

## 9. Components not adequately verified

| Component | Status |
|---|---|
| Durable Object on real Cloudflare | Only tested locally. Recovery after eviction, alarms over long periods and D1 failure are unproven there |
| Python engine to desk, in production | Not exercised in this audit. Authentication and replay protection were read and covered by existing tests only |
| Actual slippage, delay and rejected orders | **Never measured.** No broker execution exists |
| OANDA fills inside a minute | No OANDA ticks here, so those results could not be re-priced |
| Masters 04 and 05 | Replay code deleted. Read from Git history, not run |
| Masters 06, 07, 08 | Reports read. Master 06 has a second program, which we did not rerun |
| Masters 10R, 11, 20 and adaptive exits | Existing tests pass. Trades not re-priced |
| Signal rules in Masters 13 and 14 | Prices verified. No second program re-derived the signals here |
| January to October 2022 Exness data | Still untouched, as required |

## 10. Prioritised correction plan

Nothing below has been done. Each needs approval.

| Order | Action | Fixes |
|---|---|---|
| 1 | Size engine proposals from their real stop, with minimum and maximum distances. **Required before any strategy is approved** | D1 |
| 2 | Decide whether the risk setting is per setup or per order, then enforce it | Two-order question |
| 3 | Move `initialStop` and the entry record when re-anchoring | D2 |
| 4 | Count partial closes as one trade | D3 |
| 5 | Build the agreed 00:00 UTC reset. Measure drawdown from peak equity | D4, D5 |
| 6 | Use one shared, tested fill function in future research, with one definition of R and real stop quotes | D6 |
| 7 | Measure real spread and slippage before relying on any result that is close to break-even | Cost uncertainty |
| 8 | Test the Durable Object in an isolated Cloudflare environment | Section 9 |

## 11. Are previous strategy conclusions trustworthy?

| Conclusions | Answer |
|---|---|
| Masters 13, 14, 16, 17, 18, 22 and 25: rejected | **Yes.** The simulator priced them correctly |
| Master 23: rejected | **Yes, at the recorded spread.** It is the only one that cheaper execution could change |
| Masters 05 to 08, 10R, 11, 20, adaptive exits | **No reason found to doubt them.** Less strongly verified |
| OANDA results | Calculations look right. The spreads describe a practice feed, not an Exness account |
| Desk money totals for engine proposals | **No**, until D1 is fixed |
| Desk R for trades opened on modelled prices, and desk win rates with partial closes | **No**, until D2 and D3 are fixed |

"Trustworthy" means that these exact rules showed no reliable profit on this data at these costs. It does not mean that no strategy can work.

## 12. Is the system ready for further strategy research?

**The research side: yes, with conditions.** The data and pricing are sound. The limiting factor is the ideas and the reused data, not the simulator.

- Use genuinely new data for confirmation. 2023 to 2025 has been examined too often.
- Require a gain before costs first. Most ideas failed there.
- Use one shared fill function and one definition of R.

**The paper desk: not yet.** Fix D1 before approving any strategy, and D2 and D3 before relying on desk statistics.

**Live trading: no.** No live execution capability exists, and nothing here supports adding one.
