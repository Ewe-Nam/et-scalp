# Stop-order clusters: rules fixed before any result

Written 24 December 2026 and committed before any price movement after an event was calculated. Paper research only: nothing is implemented, approved or connected to the app.

**Question.** After price reaches a level where many OANDA clients have stop orders, does it travel further in the same direction than after reaching an ordinary level at a similar distance, speed, time and volatility? If ordinary levels do as well, the idea fails, even if it makes money.

## What had been seen before fixing these rules

- **Field meaning.** On eight sampled weeks, new long positions followed "long" orders and new shorts followed "short" orders when price fell through a level. In rises, shorts agreed and longs were a tie. So buy orders above price and sell orders below it are treated as stops.
- **Event counts** for 20 of the 47 development months, at minimums of 4, 5, 6 and 8 orders. Five was chosen because eight leaves only about 850 spaced cases in four years.
- **Correction to Master 19.** Its estimate of 30 to 50 clusters a week counted any level at three times the usual, but the usual level holds one or two orders. Real clusters are far rarer.
- No later price movement.

## Data

| Period | Use | Examined before? |
|---|---|---|
| Feb 2018 to Dec 2021 | Development | Prices only, as 15-minute bars for multi-day rules |
| 2022 and 2023 | Validation, once, only if development passes | 2022 as daily bars. 2023 heavily, for other questions |
| 2024 to 2026 | Final check, once, only if validation passes | Heavily, for other questions |

No period is an untouched holdout. Order books against later prices have not been examined in any of them. Only development data is downloaded until it is earned.
Books and one-minute bid and ask quotes come from the OANDA practice account. The book covers OANDA clients only, a small part of the gold market. It is not market depth. Missing books are reported.

## Events

- A book is usable from **2 minutes** after its timestamp, for 20 minutes. Its midpoint at that minute's open is **P0**. At least 15 of the 20 minutes must have quotes. Not from 15:30 to 19:00 New York.
- Shares are turned into whole orders using the smallest share in the book.
- Levels from **0.05% to 0.5%** from P0 count. A level is reached at its near edge.
- **Cluster:** at least **5** stop orders and at least **3 times** the median of levels within 1% of price (median taken as at least 1).
- **Limit-heavy:** the same test on limit orders, and not a cluster.
- **Ordinary:** not one of those or next to one, and under twice the usual stops. **Round number:** an ordinary level on a multiple of $5.
- **Touch:** the first one-minute bar whose midpoint reaches the level. The first touch of each kind per book is used. A minute that also reaches a cluster or limit-heavy level on that side is not an ordinary touch.
- **Week-old book:** the cluster rule on the book from exactly seven days earlier, moved to today's price.

## Trade

- Direction of the move. Entry at the **next** minute's first quote, buying at the ask and selling at the bid, plus **$0.05 assumed slippage** a side.
- **Stop** always present: as far from the exit-side quote as price travelled from P0 to the level, at least 0.15% of price. A gap through it fills at the worse quote.
- Exit after **60 minutes**. No entry whose exit would cross the 17:00 New York break.
- Clusters at least 60 minutes apart, so never more than one position. No averaging.
- **Gross** is the midpoint change over 60 minutes, without costs or stop. **Net** includes recorded spread, assumed slippage and the stop.

## Comparison

Each cluster gets its 3 most alike controls from the same quarter, side and session, by distance, minutes waited, volatility of the previous hour, speed of the touching minute, and movement of the hour before the book. Controls touched in the 60 minutes after a cluster are dropped, which uses only the past.
Ranges are 95%, from 4,000 resamples of whole days. Controls can overlap later cluster touches, which can shrink a real difference. Clusters often last days, so week-old books are a hard control.

## Decision

There is one main result. All of these must hold in development to open validation, and again in validation:

1. Gross minus ordinary levels: whole 95% range above zero.
2. Gross minus week-old books: whole 95% range above zero.
3. Gross above round numbers and above limit-heavy levels.
4. Gross above ordinary levels in at least 3 of 4 development years, and in both validation years.
5. Average net result above zero.

**If any fails, the study stops and later periods stay closed.** A profit claim would also need the net 95% range above zero in validation.

**Reported, cannot decide, 99% ranges:** 15 and 240 minutes, 8 or more orders, buys, sells, sessions, unspaced touches, slippage of $0, $0.10 and $0.20, movement inside the hour, and the result without the best 5% of trades.

## Checks

Tests cover level naming, the 2-minute rule, look-ahead, fills, stops, mirrored trades, a planted advantage, and no advantage. A second program recalculates events and trades from the raw files. Anything decided after seeing results is labelled so.
