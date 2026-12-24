# Master 19: new trading mechanism discovery

24 December 2026. Branch `feature/python-engine-foundation`. Discovery and feasibility only.
**No strategy was built or backtested.** No price movement after any candidate signal was calculated. No application code, limit or guard was changed.

## Result

**One candidate qualifies for a controlled experiment: clusters of real stop orders in OANDA's client order book.**

- **It is new information.** Every rule tested so far on this project guessed where stops sit from price charts. This data shows where one broker's clients have actually placed them.
- **It is free and still available.** I checked it today through the project's existing practice access. It has usable snapshots every 20 minutes from February 2018 to today.
- **It has never been tested here.** Master 09 found it. Master 10R recorded that it was still untested.
- **It can give a clear answer.** There should be enough events to detect an effect much smaller than trading costs.

**This is not evidence of an edge.** I found no published test of this data as a trading signal. Every earlier strategy study here has failed, so another failure is more likely than a pass. The case for testing is that the result would teach us something new either way.

**Nothing further happens until you approve it.** [Section 7](#7-proposed-experiment-for-approval) has the draft experiment.

## 1. What has already been tested

| Study | Mechanism | Outcome |
|---|---|---|
| Master 05 | Momentum pullback, mean reversion, breakout, and 3,384 alternative settings | Two settings passed development. Both lost in 2025 |
| Master 06 | Previous-day sweeps, failed breakouts, compression, session change, time of day, daily trend, shock follow-through | None beat its control |
| Master 07 | Multi-day trend and pullback, 2006 to 2021 | Two passed development. Both failed on later years |
| Master 08 | Liquidity sweeps, displacement and failed sweeps | Real levels behaved like false ones |
| Master 09 | Data survey, no strategy | Found the OANDA books. Tick volume mostly repeats price |
| Master 10 | COMEX order flow | Stopped: it needs paid data |
| Master 10R | Quote activity, absorption, spread, weekly positioning and open interest | 0 of 9 direction tests passed |
| Master 11 | Dollar and Treasury yields | They move with gold in the same minute. No lead |
| Masters 13 and 14 | 25 price-action, supply and demand, SMC and ICT concepts, plus 7 combinations | None passed |
| Adaptive exits | 13 exits on one entry | No exit rescued an entry without direction |
| Master 16 | M5 and M1 continuation | Right 46% to 49% of the time |
| Master 17 | Acceleration, volatility expansion, failed auction, pullback exhaustion | All four failed |
| Master 18 | Bursts of 5 to 180 seconds | No continuation. Slight reversal |

The repository has no Master 12 report.

### Assumptions that kept failing

1. **"A strong move carries on."** Tested from five seconds to several days. It came out close to a coin toss each time.
2. **"Price levels hold hidden orders."** Real levels mostly did no better than false ones. The orders were always **assumed**, never seen.
3. **"A better exit will fix it."** An exit can only reshape what the entry provides.
4. **"Waiting for confirmation helps."** By then, most of the move has gone.
5. **"Costs are the problem."** Costs made results worse, but most ideas averaged about zero before costs.

**The common cause:** almost every test used the price's own past. The exceptions were quote activity, weekly positioning, the dollar and yields. None of those shows where orders are waiting.

### Still genuinely untested

| Behaviour | Can we test it honestly? |
|---|---|
| Price reaching observed client stop orders | **Yes** |
| Crowded client positions | Yes, with difficulty |
| The London gold auction | Partly |
| Reopening after the daily break and weekend | Yes |
| Round-number levels on their own | Yes |
| News measured against expectations | **No.** The forecasts are not available free |
| Real traded volume and buyer or seller flow | **No.** Paid data only |
| Market-wide depth | **No.** None on hand |

## 2. The data

| Source | What it shows | What it does not show |
|---|---|---|
| **OANDA order book** | Share of clients' pending orders at each price, split into buy and sell, every 20 minutes | Order amounts, who placed them, or the wider market |
| **OANDA position book** | Share of clients' open positions by entry price, every 20 minutes | Position sizes, or other brokers |
| OANDA candles | Bid and ask by minute, and by five seconds on sampled days | Order of prices inside a candle |
| Exness ticks, 2023 to 2025 | Bid and ask to the millisecond | Volume, trades or depth. Its spread is almost fixed |

**These books are not market depth.** They describe one broker's mostly retail clients.

### Availability, checked today

Three samples a month, June 2017 to December 2026:

| | Order book | Position book |
|---|---|---|
| Usable samples | 316 of 345 | 339 of 345 |
| Empty | 24, all before February 2018 | 0 |
| Missing | 5, scattered | 6, including all three in September 2020 |
| Interval, on three test days | 20 minutes | 20 minutes |
| Newest at 12:36 UTC today | 12:20 | 12:20 |

My first check was wrong: connection timeouts were counted as successes. I fixed the script and reran it. The table shows only the corrected result.

**Access could disappear.** One [developer's blog](https://dekalogblog.blogspot.com/2024/09/discontinuation-of-oandas-orderbook-and.html) reported in 2024 that OANDA had withdrawn these downloads, and [others report](https://github.com/rivers-research-hq/opentrader/issues/389) mixed information. They work on this account today, but OANDA could stop them without notice.

## 3. How costs compare with movement

OANDA, all hours. One basis point is 0.01% of the price.

| | 2023 | 2024 | 2025 | 2026 |
|---|---|---|---|---|
| Round trip, with $0.05 assumed slippage each side | 3.4 | 3.2 | 3.0 | 2.3 |
| Typical size of a 15-minute move (standard deviation) | 8.4 | 9.2 | 11.8 | 18.7 |
| 60 minutes | 16.8 | 18.6 | 23.7 | 37.2 |
| 4 hours | 34.4 | 36.9 | 46.5 | 72.2 |

So a new mechanism should act over **about an hour**, not seconds. It must then add roughly 2 to 3.5 basis points on average just to break even.

Spread around the timed events considered below, typical / worst 10%, in dollars:

| Time | 2023 | 2024 | 2025 | 2026 |
|---|---|---|---|---|
| Normal hours, 07:00 to 20:00 UTC | 0.54 / 0.61 | 0.66 / 0.73 | 0.88 / 1.12 | 0.87 / 1.22 |
| London afternoon auction, first 15 min | 0.55 / 0.63 | 0.66 / 0.75 | 0.91 / 1.18 | 0.91 / 1.32 |
| 08:30 New York, first 5 min | 0.58 / 0.71 | 0.67 / 0.86 | 0.96 / 1.43 | 0.93 / 1.56 |
| Reopening, 18:00 New York, first 15 min | 0.66 / 0.85 | 0.75 / 1.05 | 1.22 / 2.11 | 1.22 / 2.39 |

The 08:30 row covers every day, not only news days, so it understates spreads on major releases.

## 4. Candidates

### A. Observed stop-order clusters: **qualifies**

1. **Behaviour.** When price reaches a level holding unusually many stop orders, they become market orders in the direction price is already moving.
2. **Why it could repeat.** The trades are forced, not chosen. [New York Fed research](https://www.newyorkfed.org/research/staff_reports/sr150.html) on currencies found unusually fast trends at levels where stops cluster, significant for hours but not days. [Earlier work](https://www.newyorkfed.org/medialibrary/media/research/staff_reports/sr125.pdf) found that take-profit orders tend to do the opposite. Stops and take-profits therefore make opposite predictions, which can be tested against each other.
3. **Entry and exit.** Section 7.
4. **Data.** Order book from February 2018. One-minute OANDA bid and ask for 2018 to 2022 would need a free download.
5. **Costs.** Can be modelled from recorded bid and ask. Slippage stays assumed, and may be worse here because stops trigger in fast moves.
6. **Different from before?** The entry can look like a breakout, which has failed here. The difference is the reason for choosing the level. **If ordinary levels do equally well, the idea fails,** even if it makes money.
7. **Bias control.** Section 7.

**Doubts**

- **OANDA's clients are a tiny part of the gold market.** Their stops cannot move it alone. The idea needs them to resemble other traders' stops.
- The supporting research used one bank's currency orders from decades ago, not gold.
- Any effect may be over in seconds. Master 18 suggests that would be uncatchable.

### B. Crowded client positions: reserve

1. **Behaviour.** When clients are heavily on one side and losing, their forced exits may push price further against them.
2. **Why.** [Research using OANDA client data](https://eprints.lancs.ac.uk/id/eprint/71649) found that client order flow carried short-term information in currencies. That was private order-flow data, not these books.
3. **Test.** Trade against the crowd when an unusually large share is losing. Exit after a fixed number of hours.
4. **Data.** Yes, from June 2017.
5. **Costs.** Can be modelled within the day. Longer holds add overnight charges, for which Master 07 could not find Exness history.
6. **Different?** Partly. Clients tend to sell rises, so in a rising market this may be trend following in disguise. In both 2024 sample weeks, about 99% of short positions were losing.
7. **Bias control.** It would have to beat a rule using past price alone.

**Not chosen:** positions change slowly, so there are far fewer independent cases, and trend is hard to separate out. It should not be combined with A.

### C. London gold auction: rejected for now

1. **Behaviour.** Large orders meet at 10:30 and 15:00 London time.
2. **Why.** [Research on the old London fix](https://ideas.repec.org/a/wly/jfutmk/v34y2014i11p1003-1039.html) found advantages lasting a few minutes for informed traders. It found no significant returns after the result was published.
3. **Test.** Follow, or fade, the first move after the start.
4. **Data.** Prices yes. The buy and sell imbalance in each auction round is not in our data.
5. **Costs.** Normal spreads at those times.
6. **Different?** The event is new, but following a move lasting minutes repeats Masters 17 and 18.
7. **Bias control.** Same clock time on both sides of the auction. About 500 events a year.

**Rejected:** the old process ended in 2015, and I found no study of its replacement. Without the imbalance, only the price move is left.

### D. Scheduled economic news: rejected

1. **Behaviour.** Gold adjusts to surprises in US data.
2. **Why.** The first reaction could be incomplete.
3. **Test.** Trade in the direction of the surprise after the release.
4. **Data.** **No.** Release times are public. A free, reliable record of what was expected beforehand is not on hand. Master 04G.4 found that the calendar service it reviewed keeps this in paid plans.
5. **Costs.** Poorly. Spreads widen and fills are least certain at that moment.
6. **Different?** Only with the surprise. Without it, this is Master 06's shock follow-through.
7. **Bias control.** Not possible without knowing what was expected at the time.

[A study of gold futures](https://econpapers.repec.org/RePEc:eee:finana:v:41:y:2015:i:c:p:292-302) reports most of the reaction complete within 90 seconds. Federal Reserve decisions may take longer, but at eight a year there are too few.

### E. Reopening and weekend gaps: rejected

1. **Behaviour.** Price jumps while the market is shut, then may return.
2. **Why.** Thin trading at the reopening could overshoot.
3. **Test.** Trade back toward the last close.
4. **Data.** Yes.
5. **Costs.** Yes, and they are the problem. Typical spreads were about 40% wider than normal in 2025 and 2026, and the worst tenth was about double normal.
6. **Different?** The event is. The trade is mean reversion.
7. **Bias control.** Weekends give only about 50 cases a year.

The only evidence I found was two [retail](https://www.mql5.com/en/blogs/post/781610) [blog posts](https://www.mql5.com/en/blogs/post/784106). Both say small gaps usually close and large ones often do not, so the gaps big enough to pay for the spread are the unreliable ones.

### F. Spread and quote behaviour: rejected

1. **Behaviour.** Dealers may widen or shift quotes before a move.
2. **Why.** They may see orders first.
3. **Test.** Trade after unusual spread changes.
4. **Data.** **Not suitable.** Exness's recorded spread changes in only 1.1% of minutes. OANDA's is mostly predicted by its own recent level (Master 10R).
5. **Costs.** Yes, but entries would come when the spread is widest.
6. **Different?** Direction from spread is new, but a wider spread has no direction.
7. **Bias control.** Pointless without usable data.

### G. Liquidity imbalance from ticks: rejected

1. **Behaviour.** More buying than selling pressure moves price.
2. **Why.** Well supported in markets that publish trades.
3. **Test.** Count upward against downward quote changes.
4. **Data.** **No.** Our ticks contain no size, trades or depth. An "imbalance" would be the price move under another name.
5. **Costs.** Yes.
6. **Different?** No. It repeats Masters 10R and 18.
7. **Bias control.** Cannot fix a measurement that is not there.

### H. Asymmetric response: rejected as a stand-alone idea

1. **Behaviour.** Gold may react differently to rises and falls, or in calm and busy markets.
2. **Why.** Possible, but I have no specific cause that says which way to trade.
3. **Test.** Split earlier rules by side and condition.
4. **Data.** Yes.
5. **Costs.** Yes.
6. **Different?** No. Earlier studies already reported these splits, and none produced a dependable edge.
7. **Bias control.** Weak. Searching more splits is how false results appear.

### Others, rejected briefly

| Idea | Reason |
|---|---|
| **Round numbers alone** | Another price-level test, like Masters 08 and 13. More useful as a **control** for A |
| **One broker's price leading the other's** | No lead at one minute (Master 10R). Faster needs a live Exness feed the desk does not have, and would exploit an old quote, not a market behaviour |
| **Resting orders that earn the spread** | Cannot be tested honestly. We cannot see queues, or know which orders would have filled |
| **Silver, shares or oil as a signal** | Free, but Master 11 found related markets moving in the same minute. Weak reason to expect better |
| **Month-end, option expiry** | Too few events, and no free positioning data for gold options was identified |
| **COMEX order flow** | The best information, but paid. Outside this brief |

## 5. Comparison

| Candidate | New information? | Data good enough? | Costs modelled? | Enough events? | Verdict |
|---|---|---|---|---|---|
| **A. Stop-order clusters** | **Yes** | **Yes** | **Yes** | **Yes, about 2,000 a year** | **Qualifies** |
| B. Crowded positions | Yes | Yes | Within the day | Doubtful | Reserve |
| C. London auction | No, only a new time | Price only | Yes | About 500 a year | Reject for now |
| D. Economic news | Yes, if we had it | **No** | Poorly | Few major ones | Reject |
| E. Reopening gaps | No | Yes | Yes, costly | Weekends few | Reject |
| F. Spread behaviour | Hardly | **No** | Yes | Not applicable | Reject |
| G. Tick imbalance | **No** | **No** | Yes | Not applicable | Reject |
| H. Asymmetry | No | Yes | Yes | Yes | Reject |

## 6. Why A is testable

**Stops can be separated from other orders.** A buy order above the price, or a sell order below it, is a stop: either protecting a position or entering a breakout. A buy order below, or a sell order above, is a limit or take-profit. The book gives the side and the price. This reading of OANDA's fields must be confirmed first.

**Clusters are real and varied.** In seven sampled weeks from 2018 to 2024, 84% of snapshots had a price band holding at least three times the usual share of stops, between 0.1% and 0.5% away.

**It is partly round numbers.** About 19% to 26% of clusters sat on $5 multiples, against 10% to 13% of all levels. So round numbers explain some, not most, and need a control.

**There are enough cases.** I counted how often price reached a cluster in four sampled weeks from 2023 and 2024. After spacing them an hour apart, there were 30 to 50 a week. I did **not** look at what followed.

**A useful effect would be visible.** With about 2,000 cases a year and ordinary one-hour movement of 17 to 24 basis points, four years could detect an average effect of roughly **1 basis point**. That allows for some clustering of cases and is an estimate. Break-even needs 2 to 3.5. So a null result would be a real answer, not a shortage of data.

## 7. Proposed experiment, for approval

**A draft, not a strategy.** The final numbers would be committed before any result is calculated.

**Question:** does price continue further after reaching a stop-heavy level than after reaching an ordinary level at a similar distance, time and speed?

| Part | Draft rule |
|---|---|
| Snapshot | The latest order book, used no earlier than 2 minutes after its timestamp and until the next one is usable |
| Cluster | A price band with at least 3 times the median stop share of bands within 1% of the price, and 0.05% to 0.5% away |
| Trigger | The first one-minute bar whose midpoint reaches the cluster |
| Entry | In the direction of the move, at the next minute's first quote. Buy at the ask, sell at the bid |
| Protective stop | Always present. As far back as price had travelled from the snapshot price to the cluster, with a fixed minimum |
| Exit | **60 minutes.** 15 and 240 minutes are reported but cannot decide the result |
| Spacing | One trade at a time, at least 60 minutes apart. No averaging, and well inside the six-position limit |
| Costs | Recorded bid and ask, plus $0.05 assumed slippage a side. Also $0.10 and $0.20 |

**Controls, which decide the outcome**

1. **Ordinary levels:** matched on distance, speed, hour, side and volatility.
2. **Round numbers** without a cluster.
3. **Limit-heavy levels,** where the theory predicts the opposite.
4. **Old books:** the same rule using a snapshot from a week earlier, moved to today's price. If that works as well, the live orders add nothing.

**Periods**

| Period | Use | Seen before? |
|---|---|---|
| February 2018 to 2021 | Development | Only 15-minute prices, for multi-day rules. Books: three weeks sampled for data quality |
| 2022 and 2023 | Validation, once | 2023 prices heavily used. 2022 only for daily and weekly work. Books: two weeks of 2023 sampled |
| 2024 to 2026 | Final check, once, only if validation passes | Prices used before. Two 2024 weeks of books sampled |
| From 1 January 2027 | Forward check | Nobody has seen it |

**No year here is a pristine holdout.** What is new is the link between these books and later prices. Master 09 compared the two only within the same 20 minutes.

**Bias controls**

- **Looking ahead:** only snapshots already published, and tests that deleting later data changes nothing.
- **Selection:** one main rule, one main exit, and missing snapshots reported.
- **Multiple tests:** every variation counted, with wider ranges for the main result.
- **Uncertainty:** whole days resampled together.
- **Independent recheck** of trades from the raw files.

**Stop early if** development shows no advantage over ordinary levels before costs. Validation and the final check would then stay closed.

**To pass,** it must beat ordinary levels and the old-book control, and be above zero after costs in both development and validation.

### What would need your approval

1. **Free downloads** through the existing OANDA practice access: order books from 2018 to 2026, and one-minute prices for 2018 to 2022. Master 09 estimated about 3.4 GB a year for the books as raw text, and much less once packed. It estimated about 15 minutes per year of data to fetch.
2. **Running the experiment** under rules committed first.

The January to October 2022 **Exness** ticks would stay untouched. No live use, account or purchase is involved.

## 8. Limitations

- **I read the published research through abstracts and search summaries,** not full papers. It shaped the ideas, and no result here depends on it.
- **The event counts come from four sampled weeks.** The real rate could differ. Limit-heavy levels varied most: 27 to 40 cases a week in three weeks, and none in the fourth.
- **Client behaviour changes.** Order patterns in 2018 may not match 2026.
- **OANDA's terms** allow personal research and forbid sharing its rates. The books must never be committed to this public repository.
- **The desk's 55-point spread limit** would have refused most entries in 2024 and 2025. A pass in research would not mean the desk could trade it.

## 9. Reproduce it

Read-only scripts are in [research/discovery](../research/discovery). They need the git-ignored `data/` folder. The first also needs OANDA practice access, and prints no credential.

```
node research/discovery/cover.mjs orderBook       availability, about 1 minute
node research/discovery/cover.mjs positionBook
python research/discovery/cost.py                 spreads around timed events
python research/discovery/shape.py                shape of the sampled books
python research/discovery/power.py                event counts and ordinary movement
```

**Not run:** the application and engine tests, because no application code changed.
