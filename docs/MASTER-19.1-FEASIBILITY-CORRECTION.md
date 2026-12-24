# Master 19.1: feasibility and method check for the stop-order experiment

24 December 2026. Branch `feature/python-engine-foundation`. Parent: [Master 19](MASTER-19-NEW-MECHANISM-DISCOVERY.md). Audit only.
No application or engine code, risk control or setting was changed. No new trading outcome was calculated.

## Read this first: the experiment has already run

This brief asks whether the experiment *should* run. It was approved earlier, its rules were committed in `c357630`, and it ran on 2018 to 2021. **It failed after costs** ([Master 20](MASTER-20-STOP-ORDER-CLUSTER-RESEARCH.md)).
So this audit answers two questions: was the method sound enough to run, and can the failure be trusted?

## Decision: READY WITH RESTRICTIONS, and already used

**The method was good enough for one limited experiment. That experiment is done, so nothing further should be run.**

| Question | Answer |
|---|---|
| Is the event count large enough? | **Yes, but Master 19 overstated it.** About 640 a year, not 2,000 |
| Are the order counts real? | **Yes.** They follow from OANDA's definition and pass an exact check |
| Are stops told apart from limits? | **Yes when price falls. Less certain when it rises** |
| Could a worthwhile effect be seen? | **Yes.** About 1.2 bp after costs was detectable, and break-even needed about 5 |
| Does it fit a seconds-to-minutes scalper? | **No.** It is a separate, slower idea |
| Could the desk have traded it? | **Mostly not.** The 55-point limit would have refused about 80% of entries |

**The failure stands.** None of the corrections below could turn a loss of 4.79 bp a trade into a gain. (1 bp is 0.01% of price.)

## 1. How many events there really are

Counted from every saved book, February 2018 to December 2021 (47 months).

| Step | 2018 | 2019 | 2020 | 2021 | All |
|---|---|---|---|---|---|
| Books saved, of 73,578 requested | 17,043 | 18,776 | 17,310 | 18,375 | **71,504** |
| Usable: enough prices, outside the daily break | 14,328 | 14,999 | 14,566 | 15,516 | **59,409** |

Every rule below also needs at least 3 times the usual number of stops, 0.05% to 0.5% from price.

| Minimum size | Qualifying levels | First touches | After 60-minute spacing | 2018 | 2019 | 2020 | 2021 | Typical week (middle 80%) |
|---|---|---|---|---|---|---|---|---|
| None (Master 19) | 224,997 | 6,256 | **4,076** | 553 | 755 | 1,334 | 1,434 | 19 (6 to 35) |
| **5 orders (used)** | 135,097 | 3,466 | **2,497** | 328 | 530 | 706 | 933 | 12 (4 to 21) |
| 8 orders | 73,955 | 1,833 | **1,410** | 190 | 349 | 319 | 552 | 7 (2 to 12) |
| 12 orders | 37,830 | 981 | **744** | 104 | 225 | 100 | 315 | 3 (1 to 8) |

A minimum of 3 orders gives the same counts as none, because the usual level is never taken as less than one order. The same level is counted again in each new book. Master 20 traded 2,478, slightly fewer, because it also dropped touches without enough prices before or after them, or whose exit would cross the daily break.

| Spaced touches | Asia | London | New York | Price falling | Price rising |
|---|---|---|---|---|---|
| None (Master 19) | 1,140 | 1,057 | 1,879 | 2,136 | 1,940 |
| 5 orders | 654 | 636 | 1,207 | 1,335 | 1,162 |
| 8 orders | 364 | 338 | 708 | 788 | 622 |
| 12 orders | 188 | 174 | 382 | 435 | 309 |

Five orders, by month:

| | Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct | Nov | Dec |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2018 | no data | 23 | 23 | 15 | 31 | 35 | 16 | 31 | 29 | 56 | 31 | 38 |
| 2019 | 20 | 17 | 34 | 16 | 23 | 63 | 60 | 73 | 74 | 68 | 52 | 30 |
| 2020 | 60 | 64 | 37 | 19 | 18 | 55 | 73 | 61 | 74 | 100 | 78 | 67 |
| 2021 | 69 | 66 | 89 | 78 | 68 | 81 | 69 | 64 | 104 | 123 | 45 | 77 |

**Why the earlier figures disagreed**

- **30 to 50 a week** came from four sampled weeks in 2023 and 2024, with no minimum size. Recounted under today's rules, those weeks give 24 to 48. With 5 orders they give 33, 16, 8 and 8.
- **2,000 a year** stretched those four weeks over whole years. The full 2018 to 2021 count is about **1,040** a year on that rule and **640** on the rule used.
- **850 in four years** was a projection for 8 orders from the first 20 months downloaded. A rounding fault also missed some levels then. The full count is **1,410**.

2022 to 2026 has not been counted, apart from those four weeks. Any figure for it would be a projection.

## 2. Are the order counts justified?

**Yes.** OANDA's own client library describes each share as "the percentage of the total number of orders" [1]. A share is therefore a whole number of orders divided by the total.

**Calculation:** orders at a level = share ÷ smallest share above zero in that book, rounded. This assumes some level holds exactly one order. Tested on 2,450 full order books:

| Check | Result |
|---|---|
| Shares that are whole multiples of one step, within published rounding | All, in the median book of every week |
| The same test with a deliberately wrong step | None, in the median book of every week |
| Counts added up, against the total implied by the step | Agree within 0.3% in **every** book |
| Smallest share near price equals the smallest in the full book | Every book |

**Sensitivity**, on every fourth month:

| Change | Spaced touches | Original touches kept |
|---|---|---|
| As used | 751 | 100% |
| Shares moved at random within rounding | 751 | 100% |
| Levels OANDA leaves out counted as zero | 777 | 98% |
| 5% of levels deleted at random | 733 | 93% |
| **Minimum scaled to the size of the book** | **434** | **50%** |

**The last row is the real weakness.** The number of orders in the book rose from about 520 in February 2018 to 3,200 that October, and to 4,000 to 5,000 in 2021. Five orders was about 1% of the book at first and 0.1% later. The same rule therefore does not mean the same thing across years. (The scaled version used 5 orders per 2,200, an arbitrary choice.)

**What the measure shows:** how many OANDA client orders sit at a price.
**What it cannot show:** their size in ounces, the number of clients, total market orders, or market depth. If every order were somehow counted twice, the check could not reveal it. The definition gives no reason to think so.

## 3. Are stops really stops?

| Field | Stated by OANDA [1] | Not stated in anything I could read |
|---|---|---|
| Order book, long and short | Share of all orders that are long or short, by price | Whether "long" means *buy*. Which order types are included |
| Position book, long and short | Share of all positions, by price | Anything about closing orders |

There is **no published split between stops and limits**. It is inferred. A buy order waiting above price cannot be an ordinary limit, which would fill at once. It must be triggered by price rising: a stop entry, the stop-loss of a short, or a similar trigger order. This works only if "long" means buy.

The alternative is that labels follow the trade being protected. Then a "long" order above price could be a long trade's take-profit, and the conclusion would reverse for those orders.

**Original check, now with ranges: weaker than reported.** It looked at new positions opened where price crossed a level (2,760 levels, 35 days). All four results lean the right way, but only one range excludes zero: new shorts when price fell.

**Stronger check, new here.** When price runs through stops, they should close positions on the **opposite** side. Under the alternative, they would close their **own** side.

| Price | Extra closing on the opposite side, per order crossed (95% range) | Weeks that agree |
|---|---|---|
| Fell | **+0.230 (+0.091 to +0.399)** | 7 of 7 |
| Rose | +0.055 (-0.004 to +0.486) | 6 of 7, one slightly against |

- **Falling price: confirmed.** Orders labelled short below price act as sell stops.
- **Rising price: likely, not proven.** The range just touches zero.
- **Dates:** no week clearly reversed. None of the seven weeks falls in 2019 or 2022, and the check is thin for any single week. The 2017 week has no order book.
- **Side of price:** only 429 of 135,097 levels (0.3%) changed side between the book's timestamp and its use.
- **Missing levels:** OANDA leaves empty ones out [1]. Treating them as zero changed little.

**Could mislabelling have hidden a winner?** Not on the confirmed side. Trades on falling price lost 4.56 bp after costs in Master 20, much like the 5.05 lost on rising price.

## 4. Could a worthwhile effect have been seen?

Main comparison, fixed before the result: clusters minus matched ordinary levels, 60 minutes, before costs. The table uses the spread of outcomes already recorded in Master 20, with whole days resampled. "Detectable" means an 80% chance of a clear result.

| Comparison | Detectable with 2,478 trades | With one year (640) |
|---|---|---|
| **Clusters minus ordinary levels** | **1.9 bp** | 3.7 bp |
| Clusters minus week-old books | 2.4 bp | 4.8 bp |
| Average after costs | 1.2 bp | 2.3 bp |

**Break-even** is the recorded spread plus the assumed $0.05 slippage a side: 5.7 bp in 2018, 5.1 in 2019, 6.1 in 2020 and 4.1 in 2021. At all hours it was about 3.4 in 2023, 3.2 in 2024, 3.0 in 2025 and 2.3 in 2026.

- **Enough data to judge profit.** An effect big enough to trade would have been obvious.
- **Not enough to prove a tiny one.** The measured +1.39 bp is below the 1.9 bp this sample detects reliably, which fits how fragile it proved.
- **Master 19's claim was too optimistic.** It promised about 1 bp, based on 8,000 events that do not exist.

## 5. Does it suit ET Scalp?

**Treat it as a separate, medium-duration candidate, and one that failed.** It is not a fast scalper.

- Nothing here shows an effect over seconds. At 15 minutes, the shortest time tested, it moved 0.21 bp before costs and lost 4.89 after.
- Books arrive every 20 minutes, and a level was typically reached 11 minutes after its book became usable. That could mark places to watch. It cannot time a fast entry.
- A shorter hold pays the same spread for a smaller move.

**The 55-point limit ($0.55)**

| | 2018 | 2019 | 2020 | 2021 | 2023 | 2024 | 2025 | 2026 |
|---|---|---|---|---|---|---|---|---|
| Typical spread | $0.57 | $0.56 | $0.81 | $0.59 | $0.55 | $0.66 | $0.91 | $0.90 |
| Minutes within the limit | 33% | 45% | 14% | 32% | 50% | **2.0%** | **0.3%** | 5.0% |
| Cluster entries within it | 18% | 22% | 9% | 26% | not run | not run | not run | not run |

On this feed the desk would have refused nearly every entry in 2024 and 2025, whatever the strategy. The limit is a fixed dollar amount, while gold's price and dollar spread have risen. As a share of price, the spread has actually **fallen**. This is an observation, not a request: the limit was not changed.

## 6. Restrictions, and why nothing more should run

An experiment was justified only with these limits, and Master 20 met them:

1. One main rule, one holding time, and rules committed first.
2. Judged after costs, against ordinary levels and week-old books.
3. Later years closed unless development passed. It did not, so they stay closed.
4. Rising and falling price reported separately, since only one label is confirmed.

**Locked protocol:** [`research/stop-orders/PROTOCOL.md`](../research/stop-orders/PROTOCOL.md), committed before any result. I propose no new one. Rerunning with a scaled minimum or 8 orders, now that results are known, would be searching for a winner.

**Recommendation: close the stop-order idea.** No strategy is proposed, approved or active.

## Limits of this audit

- OANDA's API page for order books returned an error today, and its definitions page no longer describes them. The definitions come from its published client library.
- Section 4 uses outcomes already seen in Master 20, so it is not an independent forecast.
- The position check covers 35 days. A swing in price could affect both orders and positions, although the size of the move was held fixed.
- Slippage is assumed. Spreads are recorded practice-account quotes, not fills. 2022 is left out because only December is on disk.

## Sources and code

[1] OANDA v20 client library, `instrument.py`: https://raw.githubusercontent.com/oanda/v20-python/master/src/v20/instrument.py
[2] OANDA order types: https://developer.oanda.com/rest-live-v20/order-df/

Run from `research/feasibility/`, using data already on disk: `funnel.py` (section 1), `units.py` and `sense.py` (2), `side.py` (3), `cost.py` (4 and 5). No raw OANDA data is committed.
