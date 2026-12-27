# Master 23 protocol: does a price gap between two gold dealers close, and can it be traded?

Written on 27 December 2026 after looking at **gap sizes and event counts only**. No price after an event had been calculated. Research only.

## Idea

Exness and OANDA quote the same gold. Their midpoints normally differ by about $0.03. When they briefly differ by much more, at least one is out of line. **Hypothesis:** the gap closes partly through Exness moving toward OANDA, so the other dealer's quote tells us which way Exness goes next. If only OANDA moves, there is nothing to trade on Exness.

## Data

| Set | Use |
|---|---|
| **Exness ticks, January 2023 to December 2025,** with OANDA one-minute bid and ask | **Main.** OANDA is seen only at each minute's end. Everything after the event uses Exness ticks |
| Exness and OANDA five-second quotes, 153 sampled weekdays, about 07:00-20:05 UTC | Second check, and the only seconds-level view of OANDA. Tokyo is covered for its last two hours at most |

2023-2024 and 2025 have both been examined many times in Masters 05 to 22. **Neither is an untouched holdout.** The gap between the two dealers has not been related to later prices before; Master 10R only compared their one-minute changes. Nothing is downloaded.

## Event, known at the end of minute T

- Gap = Exness midpoint minus OANDA midpoint, each its last quote in the minute.
- Normal gap = median of the previous 30 minutes' gaps, at least 20 present. Excess = gap minus normal.
- Event if the excess is at least **$0.22** and at least **4 times** the median absolute excess of those 30 minutes. $0.22 is one Exness round trip.
- OANDA must have updated at least 30 times in that minute. Exness must have quoted in the last 5 seconds.
- After an event, none for 5 minutes. Only inside the sessions below.
- **Direction:** Exness toward OANDA. Sell Exness if it is high, buy if it is low.
- One subset is fixed in advance: excess of at least $0.30.

On five-second data: same rule with 360 earlier five-second readings (at least 240), both dealers having quoted in that five seconds, and no update-count rule.

## Sessions, by event time, with daylight saving

Tokyo 09:00-18:00, London 08:00-17:00, New York 08:00-17:00 local, Monday to Friday. London and New York both open: Overlap. London open without New York: London, even if Tokyo is open. Each event is counted once.

## Measurement

- **Entry 3 seconds after T**, at the first price then standing: ask for a buy, bid for a sell. Three seconds is about the desk's best case. Delays of 0, 5 and 10 seconds are sensitivity checks.
- Exit at the standing price 5, 15, 30, 60, 120 and 300 seconds after entry. **60 seconds is the main horizon.** Refused if the quote is over 20 seconds old at entry or exit.
- **Gross:** midpoint to midpoint. **Net:** recorded bid and ask, less **assumed** slippage of $0.05 on each order. Sensitivity: 0, 0.10 and 0.20.
- Best and worst point: midpoint sampled each second up to 300 seconds.
- Accuracy: share of events where the midpoint moved the right way, ignoring no change.
- The 55-point limit uses the desk's own feed, so the share of events with an OANDA spread above $0.55 is reported. It is not used to remove events, because the entry is on Exness.
- OANDA leg, five-second data only: trade OANDA toward Exness, entering at the open of the candle that begins 5 seconds after the event. Reported, but it cannot decide a pass.

Holding for a fixed time has no protective stop, so this measures a signal, not a complete strategy.

## Baselines

| | Ordinary entries on Exness, same direction, delay and costs, each up to 10 per event |
|---|---|
| **K1** | Same session and month, clock time within 30 minutes, previous 30-minute volatility within 25%, excess gap below its normal size, other days |
| **K2, the key one** | As K1 but any clock time in the session, **and Exness's own last-minute move within 25% and the same sign**. Shows whether the other dealer adds anything to Exness's own price |

Volatility is the mean absolute one-minute midpoint change over the previous 30 minutes. An event with fewer than 3 matches is left out of that comparison, and the share left out is reported.

## Statistics

Whole New York trading days resampled 10,000 times. Main tests: four sessions at 60 seconds, 98.75% ranges. Combined, 95%. Other horizons, delays, years and the $0.30 subset are exploratory.

## Verdict

**A session passes** only if, at 60 seconds on Exness: (1) net is above zero, whole range; (2) net is positive in 2023-2024 and in 2025; (3) at least 100 events; (4) gross beats K1 and K2, whole 95% range; (5) net stays positive with a 5-second delay and with $0.10 slippage; (6) five-second data gives positive net for all sessions together.

| Verdict | When |
|---|---|
| READY FOR A CONTROLLED STRATEGY TEST | A session or the combined result passes all six, and no execution barrier rules it out |
| PROMISING BUT INSUFFICIENT EVIDENCE | Not ready, but combined net is above zero in both periods and gross beats K2, whole 95% range |
| REJECTED | Anything else |
