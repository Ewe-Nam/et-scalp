# Master 09: XAUUSD volume and order-flow data research

Feasibility research only. No strategy was created or tested, nothing was bought, no
account was opened, and no application code changed. Prices and pages were read on
23 December 2026.

## 1. Result

**Suitable data exists at a reasonable cost.** I recommend one combination:

1. **COMEX gold futures (GC) trades from Databento, pay as you go.** Each record is a real
   trade with its size and, for most trades, whether the buyer or seller started it. History
   starts in June 2010. The last five years are quoted at **$172.56** and the whole history at
   **$561.52**. New accounts get $125 of credit.
2. **OANDA's own order book and position book for gold, free.** The project's existing
   practice access already serves these. They show where OANDA clients' orders and positions
   sit, every 20 minutes, back to early 2017.

**This does not mean there is an edge.** It means the next test can use information that the
price does not already contain. Published work mostly finds that order flow explains price
moves *while they happen* and fades quickly afterwards. That is a real reason for caution.

| What was ruled out | Why |
|---|---|
| Tick volume, from any broker | Mostly restates how far price moved, and showed no direction |
| Exness historical ticks as order flow | Bid and ask only. No volume, trades or depth |
| Full order-book history | Far more data and work. Not justified until trades show something |
| Dukascopy | Its terms limit use to non-commercial and forbid automated collection |

**Two decisions sit with you:** opening a Databento account, and confirming in writing that
your intended use counts as personal or commercial (section 6).

## 2. What each type of data really is

| Data | What is directly observed | What would only be inferred |
|---|---|---|
| **A. Tick volume** | How often one broker changed its quote | Any claim about traded volume or who is active |
| **B. Futures volume** | Contracts actually traded on COMEX | That the CFD saw the same activity |
| **C. Quotes** | One broker's bid and ask | Trade direction. XAUUSD CFD quotes contain no trades |
| **C. Futures trades** | Price, size, time and the side that started the trade | Who the trader was, or why |
| **D. Futures order book** | Orders displayed on the exchange | That they will still be there when price arrives |
| **D. OANDA books** | Share of OANDA clients' orders and positions at each price | What the wider market is doing |

- **There is no central volume for XAUUSD.** Spot and CFD gold trade privately. COMEX is the
  nearest public record.
- **None of these identify institutions.** A large trade is a large trade, nothing more.
- **Displayed orders can be cancelled at any moment**, so depth is evidence of intention and
  not of guaranteed liquidity.
- **Buyer and seller side is genuine in the CME data.** The exchange's own trade file has a
  "Trade_Aggressor" field, and Databento carries the side through. It is blank for some
  trades, such as those implied from spreads.

## 3. What I measured

### Tick volume mostly repeats price movement

OANDA, 141,892 five-minute bars, 2023 and 2024.

| Test | Result |
|---|---|
| Link between tick volume and the size of the bar | 0.71 (1.0 is identical) |
| The same, after removing time of day and busy days | 0.55 |
| Next bar's move in the same direction, unusually quiet bars | -0.07 pips (±0.11) |
| Next bar's move in the same direction, unusually busy bars | +0.03 pips (±0.14) |

- **Unusually high tick volume said nothing about direction.**
- **The count is not stable.** OANDA's typical minute went from 49 updates in 2023 to 130 in
  2024. A fixed threshold would mean different things in different years.
- **Brokers disagree on the number.** Exness and OANDA rise and fall together (0.84 to 0.90),
  but the ratio between them went from 0.78 to 0.46 in nine months.

### Futures volume does contain something extra

FirstRateData's free sample of COMEX one-minute volume against Exness ticks, 13,775 shared
minutes from 6 to 18 December 2026. This was a feed comparison only.

| Test | Result |
|---|---|
| Futures and Exness price changes, same minute | 0.977 |
| The same, one minute earlier or later | 0.00 to 0.01 |
| Futures volume explained by tick count and price range together | 62% |
| **Futures volume not explained by either** | **38%** |
| Futures price minus CFD price | Fell from 24.8 to 17.6 USD in two weeks |

- **The two markets line up to the minute**, so the time zones are right and the join works.
- **The price gap is large and shrinks towards expiry.** Futures price levels cannot be used
  as XAUUSD levels. Volume and side can.
- **Neither market led at one-minute steps.** Any lead is shorter than that.
- **Tick counts mislead by session.** Exness updated more often in Tokyo hours than in London
  (234 against 178 a minute), yet fewer futures contracts traded (41 against 50).
- New York had 56% of futures volume, Tokyo hours 24% and London-only hours 17%.

Two weeks is enough to test the join. It is not enough to judge usefulness.

### OANDA's gold books are real and already available

I requested 2,880 snapshots of each book: eight weeks spread over 2017 to 2024.

| Check | Order book | Position book |
|---|---|---|
| First history found | Between January and April 2017 | Same |
| Usable from | Between June 2017 and October 2018 (June 2017 came back empty) | June 2017 |
| Frequency | Every 20 minutes | Every 20 minutes |
| Usable in the seven weeks from October 2018 | 2,451 of 2,520 | 2,451 of 2,520 |
| Missing | Most of 16 March 2020, and 5 snapshots on 19 October 2018 | Same |
| Published after its timestamp | 4 seconds, one live check | Same |
| Price in the snapshot against OANDA's price at that minute | Typically 0.02 USD apart | Same |
| Link between a change in the book and price in the same 20 minutes | 0.18 | 0.24 |

- **The books are not price in disguise.** The link with price is weak.
- **They move slowly.** Net client position typically changed by 0.04 percentage points in
  20 minutes, so this suits context over hours or days more than entry timing.
- **They give percentages, not amounts.** The step sizes suggest a few thousand orders or
  positions. That is my estimate.
- One snapshot had a price of zero (12 September 2023, 02:00 UTC). A loader must reject such
  records.
- These are one broker's mostly retail clients, not the market.

### Exness history is good for prices only

| Check, four sample months | Result |
|---|---|
| Fields | Time, bid, ask. **No volume, last trade, side or depth** |
| History | August 2015 to today, free and public |
| Out-of-order or crossed records | None |
| Exact duplicates | 11 in 13.9 million, all in December 2026 |
| Gaps over 5 minutes | Only daily breaks, weekends and one holiday |
| Agreement with OANDA, one-minute changes | 0.991 and 0.995 |

- **The spread in the file is a constant.** In October 2024 it was the same number for at
  least 98% of ticks: 0.112 for XAUUSD, 0.16 for XAUUSDm, 0.037 for Raw Spread and 0.0 for
  Zero Spread. It cannot be used to study how spreads widen.
- **A side finding on costs.** Those figures are far below the 0.65 OANDA spread typical of
  2024 that Masters 05 to 08 were charged. Exness describes the archive as indicative, and
  commissions are not in it, so it is not proof of real trading cost. It would not rescue
  Master 08, whose rules lost before costs. No setting was changed.

## 4. Providers

| | Exness and MT5 | OANDA practice | Databento (CME) | CME DataMine | FirstRateData |
|---|---|---|---|---|---|
| Real traded volume | No | No | **Yes** | **Yes** | **Yes** |
| Buyer or seller side | No | No | **Yes** | **Yes**, in files from August 2022 | No |
| Depth | Live only through MT5, if the broker offers it | Client books, 20 minutes | Yes, 10 levels. Every order from May 2017 | Yes, COMEX from 2007 | No |
| History | August 2015 | Candles from 2006, books from 2017 | June 2010 | Trades from December 1999 | January 2008 |
| Finest detail | Each quote | 5-second candles | Each trade, nanoseconds | Each trade | 1 minute |
| Python | Yes | Yes | Yes, official library | Files | CSV files |
| Backtesting | Prices only | Yes | **Yes** | Yes | Volume only |
| Price | Free | Free | From $21, see below | Not published where I could read it | $199.95 once, updates $99.95 a year |

- **MT5's tick format has volume and buy or sell flags**, but a CFD broker need not fill them.
  Exness's own archive has none. I did not sign in to Exness to check the live terminal.
- **OANDA's live price stream sends at most four updates a second.** OANDA defines candle
  volume as the number of prices created, which is tick volume.
- **MT5's market depth function describes live data only.** I found no history.
- FirstRateData sells tick data for shares, not for gold futures.

### Databento prices for all gold futures contracts

| Data | Price per GB | Quote |
|---|---|---|
| 1-minute bars with volume, 5 years | $70 | **$21.26** |
| 1-minute bars with volume, from 2010 | $70 | About $59, from the size shown |
| **Trades with side, 5 years** | $28 | **$172.56** (6.6 GB) |
| **Trades with side, from 2010** | $28 | **$561.52** (21.5 GB) |
| Trades with best bid and ask, from 2010 | $28 | About $936, from the size shown |
| Ten levels of depth | $0.50 | Not confirmed. Very large |
| Every order | $1.80 | Not confirmed |

Lines without "about" are the site's own totals. No sign-up was needed to see them.

## 5. Could it help answer the questions?

| Question | Tick volume | Futures trades | Futures depth | OANDA books |
|---|---|---|---|---|
| Genuine participation or ordinary movement | Weak | **Yes, measurable** | Partly | No |
| Strong or weak directional participation | No | **Yes, buyer against seller volume** | Partly | No |
| Absorption or a simple reversal | No | **Possible.** Heavy one-sided volume, little movement | Better | No |
| Real breakout or false move | No sign of it | **Testable** | Testable | Possibly, from clustered orders |
| Session changes | Misleading | **Yes** | Yes | Slowly |

"Measurable" means the facts exist to test the idea. It does not mean the idea works.

**What published research says**

- Imbalance between buying and selling explains much of the price move over the same short
  period. Plain volume is noisier.
- Its power to predict the next move is mostly short-lived. One study of US share-index
  futures found effects fading within about a second.
- COMEX futures play a larger part than London spot in setting the gold price on average,
  though this varies.
- I found **no study showing that COMEX order flow predicts gold after CFD costs.**

**This sets the bar for the next phase.** The laptop agent works over minutes, so only effects
lasting minutes to hours could be used.

## 6. Licensing

This is my reading, not legal advice.

| Source | What the terms say | Practical meaning |
|---|---|---|
| OANDA | Own personal trading on your own accounts. OANDA rates must not be disclosed to anyone (European agreement, April 2026) | Fine for private research. Your own OANDA entity's version applies. Never commit the data |
| Databento and CME | Databento adds no limits of its own but passes on the exchange's. Personal and commercial use are separate | **Ask before relying on it commercially** |
| CME historical data | A 2025 CME document says automated use of historical data must be licensed, with no fee at that time | Confirm that it still holds |
| CME live data | A paid licence. From March 2027 CME narrows who counts as non-professional | Matters only if a strategy survives |
| FirstRateData | Permanent licence. Models and published research allowed, raw data must not be shared | Clear and simple |
| Exness archive | Public download, described as indicative. I found no licence | Use as a price cross-check only |

**The repository is public**, so raw data from any source must stay in the ignored `data`
folder.

**If ET Scalp is ever sold or offered to others, the personal terms would no longer fit.**
Databento's guide lists a CME commercial fee of $973 per exchange, before distribution
charges. It does not clearly state the billing period.

## 7. Cost and fit

| | Setup | Monthly | Storage | Work to connect |
|---|---|---|---|---|
| OANDA books | Free | Free | About 3.4 GB a year as raw text, much less packed | Low. About 15 minutes to fetch a year |
| Databento trades, 5 years | $172.56, less $125 credit | None | 6.6 GB | Low to medium |
| Databento 1-minute bars, 5 years | $21.26, covered by the credit | None | 0.3 GB | Low |
| FirstRateData 1-minute bars | $199.95 | None | Small | Low |
| **Databento live, only if needed later** | None | **$199** | Small | Medium |

- **It fits the current design.** Research runs on the laptop in Python, which has 151 GB
  free. Later, a live feed could connect outwards from the laptop with no open port, and the
  desk would still make every decision.
- **The live price matters now.** $199 a month is a fixed cost that any future strategy must
  earn back before it makes anything.
- FirstRateData costs more than Databento's bars and has no side, so I would not buy it.

## 8. Data quality and backtest risks

| Risk | What to do |
|---|---|
| **Contracts expire.** Futures volume moves from one contract to the next | Choose the active contract from the *previous* day's volume, never the same day's |
| **Price gap to XAUUSD** | Use futures for volume and side only. Take prices and fills from OANDA |
| **Look-ahead** | Use a bar only after it closes, and add a delay for delivery |
| **Change of source in May 2017** | Databento's earlier records lack capture times. Prefer data after that |
| **Missing side** | Count and report trades without a side. Do not guess |
| **Known gaps** | CME lists a COMEX depth gap on 13 September 2024. Databento's daily quality flags must be checked on delivery |
| **Revisions** | FirstRateData may correct without notice. For OANDA and Exness I found no statement. Save a copy with a checksum |
| **History and live differ** | Databento uses the same format for both. For OANDA's books, record live and compare |
| **Time zones** | Databento, Exness and OANDA use UTC. FirstRateData uses New York time. CME's files changed zone twice |
| **Survivorship** | Not a concern for one metal if expired contracts are included, as they are |
| **Years already used** | 2023 and 2024 have been studied repeatedly. The next protocol must name its unseen years first |

I have not seen a Databento gold file, because that needs an account. Its gold quality is
documented, not verified by me.

## 9. Ranking

1 is best.

| | Reliable | History | Relevant to XAUUSD | Real order flow | Cost | Ease | **Overall** |
|---|---|---|---|---|---|---|---|
| **Databento trades** | 1 | 2 | 1 | 1 | 3 | 2 | **1** |
| **OANDA books** | 3 | 4 | 3 | 3 | 1 | 1 | **2** |
| CME DataMine | 1 | 1 | 1 | 1 | Unknown | 4 | 3 |
| FirstRateData bars | 2 | 2 | 2 | 4, volume only | 4 | 2 | 4 |
| Exness ticks | 3 | 3 | 2 | None | 1 | 1 | 5, prices only |
| Tick volume | 4 | 2 | 3 | None | 1 | 1 | 6, not recommended |

## 10. Recommendation

**Go ahead with a small, capped data trial. Do not subscribe to anything monthly.**

**Smallest useful setup**

| Step | Data | Cost |
|---|---|---|
| 1 | OANDA order and position books, October 2018 to 2024 | Free |
| 2 | Databento GC trades for two development years | Roughly $70 at the five-year average, inside the $125 credit. Get the exact quote first |
| 3 | Later years for validation, only if something passes | Up to the rest of the $172.56 |

**Suggested order for the next phase**

1. Ask Databento whether your use is personal or commercial, and keep the answer.
2. Fetch step 1 and step 2, then repeat the quality checks above on the real files.
3. Write the questions and pass marks before looking at any result, as in Masters 06 to 08.
4. Ask one question first: **does buyer against seller volume say anything about XAUUSD's next
   30 minutes to 4 hours, beyond what price already says?**
5. **Stop if it does not.** Do not move on to order-book depth as a rescue.

If it does pass, it must still clear trading costs and the $199 a month before any further
work.

## 11. Limits of this research

- CME's own website refused automated reading. CME facts come from its public technical wiki
  and from search extracts of its documents, so treat fees as unconfirmed. I found no DataMine
  price.
- Exness's tick-history page also refused. "Indicative" comes from a search extract.
- The futures comparison covers two weeks in December 2026. The books were sampled, not
  downloaded in full.
- The 2023 and 2024 check of tick volume used one broker and one simple measure.
- The Exness and FirstRateData samples are free public files. The December 2026 prices in them
  were used only to compare feeds.
- Application test suites were not run, because no application code changed.

## 12. Sources

| Topic | Source |
|---|---|
| Databento prices and plans | https://databento.com/pricing |
| Databento gold futures | https://databento.com/catalog/cme/GLBX.MDP3/futures/GC |
| Databento CME notes | https://databento.com/docs/venues-and-datasets/glbx-mdp3 |
| Databento trade side | https://databento.com/docs/schemas-and-data-formats/trades |
| Databento live licensing | https://databento.com/docs/portal/live-data |
| CME trades file | https://cmegroupclientsite.atlassian.net/wiki/spaces/EPICSANDBOX/pages/457223239/Time+and+Sales |
| CME depth file | https://cmegroupclientsite.atlassian.net/wiki/spaces/EPICSANDBOX/pages/457091894/Market+Depth |
| CME fees, search extract only | https://www.cmegroup.com/market-data/files/january-2027-market-data-fee-list.pdf |
| CME licensing FAQ, search extract only | https://www.cmegroup.com/market-data/distributor/files/cme-group-data-licensing-policy-guidelines-and-non-display-licensing-faq.pdf |
| FirstRateData gold | https://firstratedata.com/i/futures/GC and https://firstratedata.com/about/license |
| Exness tick archive | https://ticks.ex2archive.com/ticks/XAUUSD/ |
| MT5 tick fields | https://www.mql5.com/en/docs/constants/structures/mqltick |
| MT5 market depth | https://www.mql5.com/en/docs/python_metatrader5/mt5marketbookget_py |
| OANDA candle volume | https://developer.oanda.com/rest-live-v20/instrument-df/ |
| OANDA price stream | https://developer.oanda.com/rest-live-v20/pricing-ep/ |
| OANDA books | https://www.oanda.com/bvi-en/cfds/tools/orderbook |
| OANDA API licence | https://legal.oanda.com/?code=api_licence_agreement&language=en |
| Dukascopy terms | https://www.dukascopy.com/swiss/english/legal-pages/terms-of-use/ |
| Order flow and price moves | https://arxiv.org/abs/1011.6402 and https://arxiv.org/abs/2112.13213 |
| Order flow fading within a second | https://arxiv.org/abs/2508.06788 |
| Futures and spot price discovery | https://opus.lib.uts.edu.au/handle/10453/41414 |

The academic papers were read as search extracts, not in full. The measurement scripts are on
the research machine in `data/research-09/`, which Git ignores together with every price and
book file.

| | Commit |
|---|---|
| Start | `765512c1651dc2f632b219c5bc3b876bf8cf50ef` |
| Final | the commit that adds this report |
