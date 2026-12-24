# Directional bursts: rules fixed before any result

Written 24 December 2026 and committed before anything that happens after a burst was calculated. Only burst **counts and sizes at detection** had been seen, for six sample months, at thresholds of 3, 4 and 5. The middle one was chosen for all windows.
Paper research only. Nothing is implemented, approved or connected to the app. Separate from the four Master 17 strategies.

## What is already known

- The movement study: moves of up to a minute rarely cover OANDA's costs, and direction is close to a coin toss **when nothing is selected**.
- Masters 06, 08, 13 and 17 tested surges on minutes or longer and found no continuation. Master 16 and the exit study found nothing after pullbacks.
- **New here:** bursts of 5 to 180 seconds, detected on ticks, and what follows second by second.

## Data

| Set | Use | Examined before? |
|---|---|---|
| Exness ticks, 2023 and 2024 | Development | Yes, many times |
| Exness ticks, 2025 | Validation | Yes, for other questions. **Not a holdout** |
| OANDA five-second bid and ask, 153 sampled weekdays, 2023 to 2025 | Second source at the desk's own spread | Movement sizes and exits only |

No untouched period is used. Exness 2022 and 2026 ticks are not on disk and are not downloaded. Master 17's OANDA minutes for 2026 cannot show bursts of seconds, so they are not used. Sources are never mixed.

## Bursts

The midpoint is read once a second. A second counts only if its quote is at most 3 seconds old (5 for OANDA).
**U** is the standard deviation of 15-second changes over the 30 minutes that ended when the window began, scaled by the square root of the window's length.

| Code | Window | Straightness (net move over distance travelled) | Path read every |
|---|---|---|---|
| S5 | 5 s | at least 0.7 | 1 s |
| S15 | 15 s | at least 0.5 | 1 s |
| S60 | 60 s | at least 0.6 | 5 s |
| S180 | 180 s | at least 0.6 | 15 s |

A burst is a move across the window of at least **4 U** and at least **$0.25**, about one Exness round trip. It is known at **T**, the end of the window, never earlier. **D** is its size. **Origin** is the price at the window's start. After one, the same code waits 180 seconds. Hours: 00:00 to 20:30 UTC.

**Do they exist beyond chance?** The same detection runs on the same seconds with each one-second change's direction flipped at random. That keeps every change's size and the busy and quiet spells, and removes any tendency to run.

## Life of a burst (measurement only, uses the future)

It ends when price gives back half of its whole run from the origin, or after 15 minutes. Reported: extra distance after T, time from T to the extreme, and how often it adds less than a tenth of D.
**Race:** from a fill, does the midpoint move half of D further before half of D back? A coin toss gives 50%.

## Entries

Each is decided on a whole second and filled at the quote in force 1 second later (3 and 5 seconds also shown; 5 only for OANDA).

| Code | Decision |
|---|---|
| **NOW, main** | At T |
| CONFIRM | 5 seconds after T, if price is still at or beyond its level at T |
| DIP | First time in 60 s that price is a quarter of D back from its best. Cancelled at half of D back |
| PAUSE | In 60 s, at least 10 s without a new best, less than half of D back, then a new best |
| MORE | First time in 60 s that price is another half of D beyond T. Cancelled at half of D back |

No entry if the fill quote is over 3 seconds old.
**Stop:** at the origin, but at least $0.50 and at least half of D from the exit-side quote. R is the distance from fill to stop.

## Exits

All keep the stop. Decisions are read each second and filled 1 second later.

| Code | Rule |
|---|---|
| F15, F30, F60, **F120 main**, F180, F300 | Fixed seconds |
| WEAK | From 15 s on: no new best for 15 s and price is below where it was 15 s ago. Limit 5 minutes |
| INVALID | Price is half of D back from its level at T. Limit 5 minutes |
| TRAIL | Once 0.5 R ahead, the stop follows 0.5 R behind the best. Limit 5 minutes |
| FLEX | No new best for 60 s and price is below where it was 30 s ago. Limit 15 minutes |

With 3 minutes between bursts and a 15-minute limit, at most six of one code are open. With the main exit there is never more than one, so nothing is added to a loser.

## Costs

- **From the archives:** bid, ask and spread. Indicative, not broker fills.
- **Assumed:** delay, and slippage of $0.05 an ounce each side in the main result. Also shown: none (spread only), $0.10 and $0.20. A stop fills at the worse of its level and the quote that triggered it, plus slippage; also with stops seen only every 3 seconds.
- **Break-even movement** is spread plus both slippages.

## Controls, all entered 1 second after their moment, with the same exits

| Code | Entry |
|---|---|
| K1 | Random second, random side. Same month (quarter for OANDA), UTC hour and volatility band |
| K2 | The same, on the burst's side |
| K3 | Ordinary momentum: a move over the same window of 1 to 2 U, on its side, same matching |
| K4 | The same burst, entered 60 seconds after T |

K1 to K3 use two draws for each burst. Their D is the burst's size in U, times their own U, at least $0.25. Volatility band: 14-minute range over its own median of the previous 28,000 minutes, at the window's start. Low is below 0.8, high above 1.25.

## Statistics

Whole days resampled 4,000 times. The four main results (each code, NOW, F120) use 98.75% ranges, sharing 5%. The 20 code and entry pairs use 99.75%. Everything else is 95% and descriptive.
Sessions: Tokyo 09:00 to 18:00 JST, London 08:00 to 17:00 and New York 08:00 to 17:00 local time. They overlap.
**Concentration:** the result without the best 1% and best 10 trades, and the share of days above zero.

## Decision

1. **Exist:** more bursts than in the flipped data, in both periods.
2. **Direction predictable:** race above 50% and movement better than K2 (95%), in both periods.
3. **Capturable:** gross R above zero after the delay, in both periods.
4. **Worth it:** net R above zero.

- **PASS:** a main result has net R above zero at 98.75% in development and at 95% in 2025, beats K1, K2 and K3, stays above zero without its best 1%, and is above zero on OANDA.
- **CONDITIONAL:** some code and entry pair with F120 has gross R above zero at 99.75% in development and 95% in 2025, beats K2 in development, and is above zero in both periods with the spread alone.
- **INCONCLUSIVE:** neither, and every main result has under 300 development trades or a 95% range reaching above +0.10 R.
- **FAIL:** anything else.
