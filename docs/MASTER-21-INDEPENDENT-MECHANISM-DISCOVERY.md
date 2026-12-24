# Master 21: independent trading mechanism discovery

24 December 2026. Discovery and feasibility only. No strategy was tested, built or activated.

## Final decision: NO VIABLE ZERO-COST CANDIDATE

I considered twelve mechanisms. None meets all six selection conditions, so there is no preferred candidate and no experiment is proposed.

| Rank | Closest candidate | Outcome | What stops it |
|---|---|---|---|
| 1 | Real buying and selling on Binance's gold perpetual | **Deferred** | New and free, but the published evidence found points against it |
| 2 | Hedging before the gold futures settlement | **Rejected** | A real published effect, worth less than the cost of trading it |
| 3 | Crowded client positions | **Deferred** | Slow, hard to separate from trend, and close to work already done |

**One useful discovery:** Binance now publishes free gold trades that show which side started each one. Earlier reports said real buyer and seller data was only available by paying. That is no longer fully true, although this is one crypto venue and not COMEX.

How to read the claims below:

- **Fact:** measured here, or read in the named source.
- **Hypothesis:** a possible explanation that has not been tested.
- **Assumption:** general knowledge or a judgement, not checked.

## 1. What earlier research already covered

| Area in the brief | Covered in | Finding |
|---|---|---|
| Momentum, acceleration, continuation | 05, 13, 16, 17, 18 | No reliable direction. M5/M1 continuation was right 46% to 49% of the time |
| Pullbacks, exhaustion, volatility expansion | 05, 07, 17 | All failed. The plain pullback in Master 17 earned less than its costs |
| Mean reversion, failed breakouts, failed auctions | 05, 06, 08, 13, 17 | All failed after costs |
| Liquidity sweeps, displacement | 06, 08, 13 | Real levels behaved much like false ones |
| Stop-order concentrations | 19, 20, 19.1 | FAIL. +0.60 bp before costs, -4.79 bp after |
| Support, resistance, supply, demand, SMC, ICT | 13, 14 | 25 concepts and 7 combinations. None passed |
| Breakouts, retests, rejection, price levels | 05, 06, 13, 14 | None passed |
| Session filters | 06, 10R, 11, 13 | Activity differs by session. Direction does not |
| Cross-market filters | 11 | The dollar and yields move in the same minute as gold. No lead |
| Tick imbalance, tick volume | 09, 10R, 17, 18 | Mostly repeats price |
| OANDA order and position books | 09, 19, 20, 19.1 | Stop orders tested and failed. Position crowding was only a reserve idea |
| Spread behaviour and cost | Feasibility study, 10R, 19 | Moves of up to a minute rarely cover OANDA costs |
| Multi-day trend | 07 | Two rules passed development, then failed on later years |
| Holding periods and exits | Adaptive-exit study, 17 | No exit rescued an entry without direction |
| Weekly positioning and open interest | 10R | 0 of 6 tests passed |
| COMEX buyer and seller flow | 10 | Never tested. It needs paid data |

There is no Master 12 report in the repository.

## 2. The size of the problem

These use OANDA one-minute quotes already on disk. They measure only cost and how far gold moves, not direction. 1 bp is 0.01% of price. Cost is the quoted spread plus an **assumed** $0.05 slippage a side.

| 07:00 to 20:00 UTC | 2023 | 2024 | 2025 | 2026 |
|---|---:|---:|---:|---:|
| Round-trip cost, bp | 3.4 | 3.2 | 2.9 | 2.2 |
| Typical 1-minute move, bp | 2.5 | 2.8 | 3.3 | 5.1 |
| Typical 5-minute move, bp | 5.6 | 6.1 | 7.3 | 11.4 |
| Typical 60-minute move, bp | 19.6 | 21.0 | 24.8 | 37.9 |

"Typical" means one standard deviation. To break even while trading only its strongest 20% of forecasts, a signal needs about this correlation with the next move:

| Holding time | 2023 | 2024 | 2025 | 2026 |
|---|---:|---:|---:|---:|
| 1 minute | 0.97 | 0.82 | 0.63 | 0.31 |
| 5 minutes | 0.43 | 0.38 | 0.28 | 0.14 |
| 15 minutes | 0.25 | 0.22 | 0.17 | 0.08 |
| 60 minutes | 0.12 | 0.11 | 0.08 | 0.04 |

This assumes a simple bell-shaped signal. **Holding for a minute or less is close to impossible at these costs.** 2026 is the easiest year only because gold has been unusually volatile.

## 3. The three closest candidates

### 1. Real buying and selling on Binance's gold perpetual: deferred

A perpetual is a gold-linked contract with no expiry date.

| Question | Answer |
|---|---|
| Mechanism | **Hypothesis:** urgent or forced trades on this venue push its price, and arbitrage carries part of that into XAUUSD |
| Why XAUUSD | Both follow the same gold price, so traders link them |
| Why different | Uses actual trades with size and side. Earlier tests only had quotes |
| Observable data | Every trade, open interest, order-book summaries and funding |
| Free | **Yes.** Public files, no account. Terms need care (section 5) |
| Look-ahead safe | Yes. Trades are timestamped, and entry can wait |
| Seconds to minutes | The flow is. Whether XAUUSD follows is unknown |
| Beats costs | **No credible evidence.** It needs a correlation of about 0.14 at five minutes in 2026 |

Why it does not qualify:

- **The one direct study found is negative.** Its abstract, seen only as a search extract, says trade imbalance on this contract had no unconditional forecasting power and did worse than a simple baseline on unseen data. It suggests a link that depends on funding rates. I could not open the paper, so its horizon, size and costs are unknown.
- **The perpetual seems to follow, not lead.** One small independent project found that it lagged COMEX slightly on weekdays, using 14 days of five-minute data.
- **Only about one year exists,** starting 11 December 2025. Nothing could be confirmed on a different kind of year, and XAUUSD prices for that year have already been studied here.
- **Forced liquidations are not labelled** in the published folders. They could only be guessed from falling open interest.

Choosing this now would mean hoping that XAUUSD responds to flow that apparently does not forecast even its own contract.

### 2. Hedging before the gold futures settlement: rejected

| Question | Answer |
|---|---|
| Mechanism | Option sellers and leveraged funds must trade in the direction of the day's move, often near the close |
| Why XAUUSD | COMEX gold settles at 13:30 New York time, and XAUUSD moves with it |
| Why different | The trigger is forced hedging at a set time, not a price pattern. The rule itself still uses only price |
| Observable data | The day's move so far. The hedging itself is not visible for free |
| Free | Yes, already on disk |
| Look-ahead safe | Yes |
| Seconds to minutes | 30 minutes, 13:00 to 13:30 New York |
| Beats costs | **No** |

**This is the best-documented idea found.** Baltussen and others (2021) studied over 60 futures markets. For COMEX gold from 1984 to 2020, the last half hour followed the rest of the day, with a slope of 0.0109 and a t-statistic of 2.95. Their trading results exclude costs. The direct hedging tests used S&P 500 options and leveraged funds, not gold.

I multiplied that published slope by the actual size of gold's daily moves. This is arithmetic, not a test of whether the effect still exists:

| | 2023 | 2024 | 2025 | 2026 |
|---|---:|---:|---:|---:|
| Average move before 13:00, bp | 58 | 69 | 90 | 134 |
| **Implied gain before costs, bp** | **0.6** | **0.8** | **1.0** | **1.5** |
| Cost at 13:00, bp | 3.4 | 3.2 | 2.9 | 2.2 |
| Days when the implied gain exceeds cost | 0 | 2 | 12 | 55 |

**Trading only the biggest days does not rescue it.** On those 55 days in 2026 the implied gain is about 1.1 bp after costs, while the half hour typically moves 37 bp either way. Showing a gain that small would need roughly 10,000 such trades, or well over 100 years at that rate. It could not be tested honestly.

### 3. Crowded client positions: deferred

| Question | Answer |
|---|---|
| Mechanism | **Hypothesis:** when most OANDA clients hold losing positions on one side, their forced exits extend the move |
| Why XAUUSD | The book covers gold directly |
| Why different | Uses positions already held, not pending stop orders. Still close to Master 20 |
| Observable data | OANDA position book, every 20 minutes |
| Free | Yes, but most history is not on disk and would need approval to download |
| Look-ahead safe | Yes, using each snapshot's publication time |
| Seconds to minutes | **Doubtful.** Master 09 saw net positions change by only 0.04 percentage points in 20 minutes |
| Beats costs | Unknown. Its closest relative earned 0.60 bp before costs |

Losing positions build up because price has already moved, so this risks being the failed trend and continuation ideas again. Master 20 tested the more direct version, exact stop levels, and it failed.

## 4. The other nine

Each answer follows the brief's eight questions, shortened where an early answer settles it.

| Mechanism | Why it might work, and how it differs | Data and cost | Timing and size | Decision |
|---|---|---|---|---|
| **Option expiry and dealer hedging** | Dealers rebalance near large strikes. Not a price pattern | No free history of open interest by strike was found. Without it, "large strikes" become round numbers | Major monthly expiries come about 12 times a year (assumption). Only seller commentary found for gold | **Reject** |
| **Volatility risk transfer** | Option prices show demand for protection | Free gold volatility figures are daily and give size, not direction (assumption) | Too slow. Master 10R found that price already forecasts movement size | **Reject** |
| **Futures roll and contract expiry** | Holders must move contracts on known dates | Dates are free. Traded volume by contract is not | Mainly changes the gap between contracts, not the gold price (assumption). Few events | **Reject** |
| **Margin increases and forced selling** | Higher deposits force some holders out | CME notices are public, but no clean free history with exact times was found | Rare, and they follow big moves, so cause and effect are mixed. Evidence found was news coverage | **Reject** |
| **London gold auction imbalance** | Actual orders set the price in 30-second rounds | Round volumes are published. Free history, its depth and live access were not confirmed | About 500 auctions a year. Following or fading the first move repeats failed work | **Reject for now** |
| **Shanghai market premium** | Local demand could spill into London | Prices partly free, with licensing unclear | Published studies found that Shanghai mostly follows. A test of its premium was disappointing | **Reject** |
| **Weekend perpetual price, then the reopening** | Trading continued while gold was shut | Free, but gold weekend trading on Binance reportedly ended in September 2026 | It forecasts the opening gap, which cannot be traded because XAUUSD is closed. Nothing found on moves after opening | **Reject** |
| **News against expectations** | New information needs time to be absorbed | No free record of forecasts as they stood before release | Studies found the response swift. Same conclusion as Master 19 | **Reject** |
| **Gold fund flows** | Funds buy or sell metal as money moves | Holdings are published after the day ends (assumption) | Daily at best, and overlaps with trend | **Reject** |

On the weekend idea, about 40 weekends and a typical first-hour move of 40 bp could only reveal an effect of roughly 18 bp or more. The sample is far too small.

## 5. Data and cost

| Source | Status | Extra cost | Limits |
|---|---|---|---|
| OANDA and Exness prices | On disk | None | Already studied heavily |
| OANDA position book | Eight sampled weeks on disk | None | More history needs approval. Must not be published |
| **Binance gold perpetual** | Not downloaded | None | See below |
| COMEX trades and order flow | Unavailable | **Paid** | Rejected under the $0 rule |
| Gold options by strike | No free history found | Paid | Rejected |
| London auction rounds | Free history unconfirmed | Unknown | Licence needed for many uses |

**What I confirmed on Binance's file list,** reading names and sizes only:

| Data | Dates | Size |
|---|---|---|
| Trades, combined by price and time | 11 December 2025 to 23 December 2026, 378 daily files | About 1.7 GB |
| Order-book summaries | Same period, 376 files | About 0.2 GB |
| Open interest and position ratios | Same period, 378 files | About 4 MB |
| Funding and index price | December 2025 to November 2026, monthly | About 20 MB |
| Best bid and ask | Not available for this contract | |

**Binance's terms** (version 1.1, 21 December 2026) allow personal research and trading with your own money. Commercial use needs a separate licence. They also restrict giving research results to third parties under that permission. This repository is public, so whether even summary results could be committed is unclear. This is my reading, not legal advice.

## 6. Selection check

| Condition | Perpetual flow | Settlement hedging | Crowded positions |
|---|---|---|---|
| Genuinely different | Yes | Partly | Partly |
| Zero additional cost | Yes | Yes | Yes |
| Objectively defined signal | Yes | Yes | Yes |
| Falsifiable | Partly. One year only | **No.** Too few useful days | Partly |
| Plausible short-term link | Weak | Yes | Weak |
| Credible chance of beating costs | **No** | **No** | **No evidence** |
| **Qualifies** | **No** | **No** | **No** |

## 7. Proposed experiment

**None.** The brief asks for a full experiment only for a preferred candidate, and there is not one. Writing one anyway would be manufacturing a candidate.

**What would reopen the question:**

1. **Perpetual flow:** the full paper shows a gain that holds on unseen data, at five minutes or longer, and large enough to clear section 2. It would also need Binance's agreement on use and publication, and dates from 2027 onwards for confirmation.
2. **Lower measured costs:** real fill records well below the figures in section 2. At about 1 bp a round trip, several rejected ideas would deserve another look.
3. **Free COMEX buyer and seller data** becoming available.

## 8. Limitations

- **Some sources could not be read.** The perpetual flow paper was refused, and I saw only a search extract. Binance's own announcements and a gold news-reaction study were also unavailable.
- **Secondary sources:** the September end of weekend trading comes from a news site, and another site describes weekend pricing differently.
- **The settlement figures use a 1984 to 2020 average.** The effect could be larger or smaller now. I did not measure it, because that would have been a backtest.
- **"No free history found" is not proof that none exists.**
- **Slippage is assumed.** Nothing in this project has measured it.
- **No untouched price history remains.** Genuinely unseen data starts on 1 January 2027.
- ET Scalp's 55-point limit would have refused most entries since 2024 on OANDA spreads. It is unchanged.

## 9. Recommendation

**Stop searching for a short-term XAUUSD entry with free data.** After this many studies, the repeated obstacle is that effects are smaller than the cost of trading them. Another idea does not change that.

The most useful remaining fact is what a round trip really costs, because every conclusion here rests on it. I am noting that, not proposing a project.

## 10. Sources

| Topic | Source | How it was read |
|---|---|---|
| Hedging and the last half hour | [Baltussen, Da, Lammers and Martens, 2021](https://academicweb.nd.edu/~zda/intramom.pdf), Table B3 for gold | Relevant tables and passages |
| Gold perpetual order flow | [Xuan, SSRN 6872638](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6872638) | Search extract only |
| Weekend perpetual and weekday lag | [weekend-metals-discovery](https://github.com/edgarcoates/weekend-metals-discovery) | Project description |
| Binance files and terms | [Public data](https://github.com/binance/binance-public-data/) and its [terms](https://github.com/binance/binance-public-data/blob/master/TERMS_AND_CONDITIONS.md) | Page, plus the live file list |
| End of weekend trading | [TronWeekly](https://www.tronweekly.com/binance-ends-risky-24-7-trading-for-commodity/) and [Vozeso](https://vozeso.com/contracts/binance-tradfi-perpetuals-list/) | Secondary, and they differ |
| London auction | [Methodology](https://www.ice.com/publicdocs/LBMA_Gold_Price_and_LBMA_Silver_Price_Calculation_Methodology.pdf) and [LBMA](https://www.lbma.org.uk/prices-and-data/lbma-gold-price) | Relevant passages |
| Shanghai | [2020 spillover study](https://link.springer.com/article/10.1007/s12197-020-09517-5) and [LBMA analysis](https://www.lbma.org.uk/alchemist/issue-83/links-between-the-chinese-and-international-gold-prices) | Search extracts |
| News response | [Metal futures and news, 2012](https://ideas.repec.org/a/eee/jbfina/v36y2012i1p51-65.html) | Search extract |
| Margin increases | [Mining Weekly, February 2026](https://www.miningweekly.com/article/gold-silver-selloff-deepens-after-cme-hikes-margins-2026-02-02) | Search extract |

## 11. Boundaries kept

| Item | Status |
|---|---|
| Files changed | This report only |
| Historical market data downloaded | None. File names and sizes were listed |
| Backtests run | None |
| Application or engine code | Unchanged |
| Retirement guard, 55-point limit and six-position cap | Unchanged |
| Paid services, trials or accounts | None |
| Strategies implemented or activated | None |
| Deployments or broker orders | None |

Two small scripts computed the costs and move sizes above. They stay in the ignored `data/` folder with the price files.

Work stops here pending review.
