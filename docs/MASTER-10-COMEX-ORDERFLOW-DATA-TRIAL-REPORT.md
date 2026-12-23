# MASTER 10: COMEX gold order-flow data trial

**Status: stopped for approval. No data acquired. Spending: $0.00. No strategy is approved.**

Everything that can be done without an account is done: quotes, licence reading, the test rules and the scripts. Sections marked *pending* need the data. The rules in section 4 were fixed before any COMEX trade record was seen, and will not change after results appear.

Research only, on historical data. It is not a strategy, not approval for automated trading, and not a claim of profitability.

## 1. What would be requested

| | Development | Validation (only if development passes) |
|---|---|---|
| Dataset | `GLBX.MDP3` (CME Globex MDP 3.0) | same |
| Symbols | `GC.FUT`, parent symbology: every gold future and its calendar spreads | same |
| Dates, UTC | 2023-01-01 to 2024-12-31 | 2025-01-01 to 2025-12-31 |
| `trades` | **$62.92**, 2.4 GB | $42.79, 1.6 GB |
| `definition` (contract expiries) | $0.31, 192.8 MB | $0.29, 182.2 MB |
| `status` (halts) | $0.19, 50.1 MB | not quoted, about $0.10 |
| **Total** | **$63.42, about 2.6 GB uncompressed** | **about $43.18** |

Quotes are from Databento's public price calculator, read on 2026-12-23. Databento calls these estimates. The definitive figure needs an account, so the script reads it again and refuses to buy unless the approval names that exact total.

- Both periods together come to about **$106.60**, inside the $125 ceiling.
- **A full 2026 holdout does not fit.** January to June 2026 is quoted at $20.97, and about $18.40 would remain. The holdout would have to be a shorter 2026 period, quoted and approved separately. The limit will not be raised.
- A cheaper route exists: `GC.v.0`, one contract at a time, chosen by the previous day's volume. Its price is only visible with an account. If it is materially cheaper I will report it before asking you to approve a purchase. Section 5 describes the roll for either route.
- No live feed, subscription, depth or order-book data is included.

**Disclosure:** 2023 and 2024 gold prices were already studied in Masters 05 to 08. They are not untouched data. Only the order flow is new.

### Credit eligibility

- Databento commonly gives new customers $125 in credits for historical data, not live data. Databento decides eligibility.
- Only for someone who has never had a Databento account, and once per customer including affiliates.
- Credits expire (its pricing material says after six months) and are lost if the account is closed.
- I could not confirm whether signup requires a card. If a card is on file, usage beyond the credits is charged to it, and payments are non-refundable. A monthly usage limit can be set in the portal.

## 2. Licensing findings

This is a reading of published terms, not legal advice.

| Question | Finding |
|---|---|
| Licence fee for historical data | Databento says none is needed for data at least 24 hours old, including for professionals |
| What the user agreement permits | Use "solely for its internal business purposes" |
| Passing data on | Restricted. This covers the data **and information derived from it** |
| Building products from it | Strict limits, including on creating financial products |
| CME's own rules | Automated use of historical data must be licensed, currently with no fee. Derivative works need written consent |
| Live use later | Separate terms. Databento lists personal use inside its $199 a month plan and commercial CME use at $973 a month per exchange, more if shown to customers |

CME's site refuses automated reading, so its row rests on search extracts of its published documents. Check it against the originals.

### Effect on ET Scalp

- Private research on your own computer appears to fit the agreement.
- That does **not** cover ET Scalp as a commercial product. Running a customer-facing signal on this data would need separate terms and a paid live feed.
- **Open:** this repository is public. Detailed results made from the data could count as "derived information". Until Databento answers, I will commit only the decision and broad conclusions, and keep the detailed tables in the ignored local folder.

### Questions to send to Databento before accepting

1. May I use historical `GLBX.MDP3` trades privately to test whether they help predict spot gold, under the standard agreement and with no further licence?
2. May I publish summary statistics from that research, such as correlations and average test results, with no raw or reconstructable data?
3. If the research later informs a commercial trading application, which licences would be needed, and would the historical use need changing?

## 3. Scripts and test instructions

In [`research/master10`](../research/master10):

| File | Purpose |
|---|---|
| `acquire.py` | Quotes, and buys only when every spending gate passes |
| `ingest.py` | Validation, contract choice, per-minute buyer and seller volume |
| `study.py` | Features, both models, controls, trade simulation and pass marks |
| `test_master10.py` | 22 tests needing no account, key or COMEX data |

```powershell
python -m pytest research/master10 -q
```

**Result: 22 passed.** They show that the scripts:

- refuse a purchase without approval of the exact total, refuse a second purchase, count earlier spending toward the $125, and record a charge even if the download crashes;
- keep validation closed until development has passed;
- count trades with no aggressor side and never assign them one;
- choose the contract from the previous day's volume and never roll backwards;
- give identical features when all later data is removed;
- charge spread and slippage equally on longs and shorts, and take the stop first.

**Can the pass marks tell a real effect from nothing?** I combined real 2023 and 2024 gold prices with made-up order flow:

| Made-up flow | Result |
|---|---|
| Describes only the current minute, no forecast (18 runs) | The main test never gave a false signal |
| Same, against all 16 marks (3 runs) | Failed 15 of 16 each time |
| Clear planted effect (3 runs, one per horizon) | Passed all 16 each time |
| Weaker planted effect | Passed at 30 minutes and one hour, failed at four hours |

This check exposed a flaw in my first draft. One mark capped any session at 70% of the improvement, which nothing could pass because New York holds most of gold's movement. I replaced it before writing these rules down.

**Not yet written or tested:** the short step that reads Databento's file format, because its library is not installed.

## 4. Rules fixed in advance

### Hypothesis

> Adding COMEX aggressive buying against selling to a price-only model improves its forecast of the XAUUSD move over the next 30 minutes, one hour or four hours, by enough to survive trading costs.

The default conclusion is that it does not.

### Timing

- A decision every 30 minutes in Tokyo, London and New York hours.
- Order flow counts only once **received** by Databento, up to the decision.
- Entry is one full minute later, with a control at five more minutes.
- Everything is flat by 16:45 New York time.

### Measurements, over the last 30 minutes

"Usual" means the average for the same clock time over the previous 20 trading days. Moves are divided by the average daily range of the previous 14 days.

| Measurement | Definition |
|---|---|
| Net aggressive volume | Buyer minus seller volume, divided by usual volume |
| Imbalance | Buyer minus seller, divided by their sum |
| Relative participation | Volume against usual, multiplied by the 30-minute price move |
| Large activity against price | The part of net volume the price move does not explain, when in the largest 10% |
| Possible absorption | Direction of imbalance when volume is in the busiest 20% and the price move in the smallest 40% |
| Persistence across sessions | Imbalance for the day so far, only when at least two sessions agree |

Aggressive buying is not treated as evidence of institutional buying.

### Comparison

- **A, price only:** moves over the last 30, 60 and 240 minutes and the day, position in the day's range, 30-minute range, and daily trend.
- **B:** the same plus the six measurements above.
- Both are the same simple linear model with a fixed penalty. Nothing is tuned.
- Each quarter is predicted from the other quarters, with a two-day gap. Some training quarters therefore come later than the one predicted. The 2025 test has no such weakness.

### Simulated trades

The Master 04H fills: buy at the ask, sell at the bid, 5 points of slippage, a 55-point spread limit, and the stop taken first. One position at a time, with a stop at 0.3 of the average daily range. Trades are taken on the strongest 20% of forecasts. COMEX prices are never used as an XAUUSD entry, stop or target.

### Pass marks

A horizon passes development only if **all 16** hold.

| # | Mark |
|---|---|
| 1 | B's forecast error is below A's, with the 98.3% interval above zero (allows for testing three horizons) |
| 2 | B beats predicting no move |
| 3 | B's improvement beats 99% of 500 runs with whole days of flow shuffled |
| 4 | Improvement in both years |
| 5 | Improvement in at least six of eight quarters |
| 6 | Improvement in every session, and still above zero (95%) without the largest session |
| 7 | Improvement in both calm and busy markets |
| 8 | Improvement remains without its ten best days |
| 9 | Improvement remains with five more minutes of delay |
| 10 | Improvement remains outside two days either side of each contract roll |
| 11 | At least 300 trades |
| 12 | Profit after costs, with the 95% interval above zero |
| 13 | Better average trade than A |
| 14 | Profit when taking the strongest 10% and 30% |
| 15 | Profit in each year |
| 16 | Profit with slippage doubled |

**Validation, 2025, once.** The model is fitted on 2023 and 2024 and frozen. It must beat A with the 95% interval above zero, improve in every session, make at least 150 trades, profit after costs in both halves of the year, and beat A's average trade.

**2026** opens only if validation passes, and only with a further quote and approval.

If nothing passes, the conclusion is that order flow did not demonstrate a usable advantage, and the work stops. No replacement measurement will be tried.

### Data-quality stop

The study does not run if any of these is true: more than 10% of outright volume has no aggressor side, more than 2% of trading days are missing or marked degraded, or minute returns correlate with XAUUSD below 0.8 or best at any offset other than zero. A half-hour with more than 20% unlabelled volume is dropped, not repaired.

## 5. Contract roll

The contract used for a trading day is the outright with the most volume on the **previous** trading day. A day runs 18:00 to 17:00 New York time. Once rolled forward it never rolls back. Spreads are excluded. Expiries come from the `definition` file. Only volume is used across contracts, so no price adjustment is needed.

## 6. Pending results

| Item | Status |
|---|---|
| Coverage, gaps, halts, duplicates, ordering | Pending data |
| Missing-side rate | Pending data |
| Price-only against order-flow comparison | Pending data |
| Results by horizon, year and session | Pending data |
| Execution-cost sensitivity | Pending data |
| Pass or fail | **Not decided** |

## 7. Limitations known now

- Two years give about 19,000 overlapping decisions, but only about 500 trading days. Intervals are therefore based on days.
- The four-hour test is the weakest: a modest real effect could be missed.
- XAUUSD prices are OANDA's, not your Exness account's.
- Order flow largely describes a move already made. The price-only model exists to remove that.

## 8. Recommendation

Go ahead with the development period only, for a quoted $63.42 covered by the free credit, once Databento has answered question 1. The cost is small, the test is fixed, and a negative answer would settle the matter.

### What you would do yourself

1. Send Databento the three questions.
2. If you are satisfied, create the account and accept the agreement.
3. Confirm the portal shows $125 of credit, and set the lowest monthly usage limit that allows the purchase.
4. Put the key in `data/research-10/.env` as `DATABENTO_API_KEY=...`. Git ignores that file. Do not paste the key into chat.

I would then install Databento's Python library, read the definitive quote and return with the exact total. **Nothing is bought until you approve that figure.**

## 9. Boundaries and final status

| Item | Status |
|---|---|
| App, Worker, Durable Objects, trading loop, engine, database | Unchanged |
| Risk, spread and execution settings | Unchanged |
| Deployed, started or connected | Nothing |
| Actual spending | **$0.00** |
| Account created or terms accepted | No |
| Raw data or credentials committed | None |
| Tests run | 22 research tests, passed. App and engine suites not re-run, as none of their code changed |
| Approved strategies | **None.** All three originals remain retired |
| Branch | `feature/python-engine-foundation`; `main` untouched |
