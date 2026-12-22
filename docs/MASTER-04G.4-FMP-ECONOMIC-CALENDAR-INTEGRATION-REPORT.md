# Master 04G.4: FMP economic calendar

**Status: 1. Adapter implemented; live access not configured.**

Paper trading only. Nothing was deployed, no desk was started, nothing was
bought and no terms were accepted.

The desk now reads its calendar through a Financial Modeling Prep (FMP) adapter
instead of the FXStreet one. There is no FMP key, so no real calendar has been
received. An account with news blackout on takes no new entries.

## Decisions needed before connecting

1. **Licence.** FMP's individual plans are for personal use only. Its data use
   policy counts use for a trading or business purpose as commercial, and
   separately lists building the data into an application that anyone else uses.
   ET Scalp should be assumed to need a commercial agreement until FMP says
   otherwise in writing. Its terms say support or sales staff cannot waive them.
2. **Display and storage.** The strategy page shows the next event's name and
   time, and the journal keeps the name, currency and times of any event that
   blocked an entry. FMP requires a separate Data Display and Licensing Agreement
   to display or redistribute its data. Ask about both uses.
3. **Plan.** The free plan does not include this calendar. Starter does, with
   one year of history. Premium and Ultimate list full access.

## Commits

| | |
|---|---|
| Branch | `feature/python-engine-foundation` |
| Starting commit | `8fb773f2f35239975bc306fef697c7ad5b515be3` |
| Code commit | `e2f01ae3f6834a4b66c3cfadde0032282df2c1e2` |
| Final commit | The one that adds this report, directly after the code commit |
| `main` | `9c10f729666a0f50688585b1b0dafae23582196d`, unchanged |

04G.1, 04G.2 and 04G.3 were all complete at the start, and the tree was clean.

## Files changed

| File | Change |
|---|---|
| `src/lib/news/fmp.ts` | The FMP adapter. Replaces `fxstreet.ts`, which was never connected |
| `src/lib/news/fmp.test.ts` | Its tests. Replaces `fxstreet.test.ts` |
| `src/lib/news/server.ts` | Uses FMP |
| `src/lib/news/provider.ts` | Records a failed refresh; drops the old calendar when an answer is incomplete |
| `src/lib/news/calendar.ts` | Event ids optional; `incomplete` failure; reason renamed |
| `src/lib/strategy/decision.ts`, `src/lib/desk/reduce.ts` | Events without an id told apart by name, currency and time |
| `src/components/workspace/NewsPolicyCard.tsx` | New texts and badge |
| `src/lib/news/fixtures.ts`, `calendar.test.ts`, `src/lib/desk/news-admission.test.ts` | Tests |
| `docs/STRATEGY-RULES.md`, `.dev.vars.example` | Provider details |

## Provider interface and adapter

The interface from 04G.2 is reused: an id, and one function that returns every
event in a date range or a typed failure. Trading Economics could be added as
another adapter and chosen in `server.ts`, with no change to strategy or
admission code. It has not been started.

| | |
|---|---|
| Endpoint | `GET https://financialmodelingprep.com/stable/economic-calendar` |
| Parameters used | `from` and `to`, as dates |
| Range limit | 90 days, documented. A longer request is refused before it is sent |
| Authentication | `apikey` request header. FMP documents this and a URL parameter; the header keeps the key out of URLs |
| Secret | `FMP_API_KEY`, read only on the server |

FMP's documentation shows one sample row, with these fields: `date`,
`country`, `event`, `currency`, `previous`, `estimate`, `actual`, `change`,
`impact`, `changePercentage`, `unit`.

**Not supplied, and left empty:** event identifier, cancelled or tentative
status, last-updated time, category and link. "Released" is worked out from
`actual` having a number.

**Times.** FMP documents calendar times as UTC, but the text carries no zone. The
adapter accepts only that exact format, reads it as UTC, and rejects dates that
do not exist.

**Impact.** Only "Medium" appears in the documentation. Low, Medium and High are
recognised. Anything else, including "None" or no value, is unrated, and the
policy blocks on unrated events.

## Access and licensing: what could be verified

From FMP's public pages, read on 2026-12-22. Terms are dated November 17, 2026.

| Question | Finding |
|---|---|
| Does the intended account have access? | **Unknown.** No account or key was provided |
| Which plans include it? | Basic: no. Starter: yes, one year of history. Premium and Ultimate: "Full Access" |
| History for 2023 to 2026? | Starter's one year is too short. Premium is the lowest plan that might cover it. **Not verified** |
| USD, JPY and CNY coverage? | FMP claims 150+ countries. **Not verified** |
| Reliable impact ratings? | The field exists. Its values are undocumented and **reliability is not verified** |
| Rate limits | Basic 250 a day; Starter 300, Premium 750, Ultimate 3,000 a minute |
| Bandwidth over 30 days | 500 MB, 20 GB, 50 GB, 150 GB |
| Revisions and cancellations? | No field for either |
| Storage | Archives that stand in for a subscription are not allowed. All data must be deleted when the subscription ends |
| Commercial use | Not permitted on individual plans |
| Display agreement | Required to display or redistribute |

The terms also forbid using the data to evaluate or develop AI or machine
learning models. That matters if calendar data is ever passed to such a model.

This is a reading of public pages, not legal advice.

## Blackout policy

Values are unchanged from 04G.2.

| Currency | Impact | Before | After |
|---|---|---:|---:|
| USD | High | 30 min | 30 min |
| JPY | High | 30 min | 30 min |
| CNY | High | 30 min | 30 min |

For XAUUSD. An event with no usable rating, or naming no currency, also counts.
The window includes its first moment and excludes its last.

The strategy page badge now reads "Approved for paper, not validated", because
your brief approves the policy for paper evaluation. Its internal name is still
`proposed-news-1`, so earlier journal records keep their meaning.

## Refusals

| Reason | When |
|---|---|
| `news-feed-unavailable` | No key, key refused, plan without access, rate limited, timed out or unreachable |
| `news-feed-stale` | The last good calendar is over 20 minutes old |
| `news-data-invalid` | Unreadable answer, or any event without a valid name or time |
| `news-coverage-incomplete` | The range does not reach across the window, or a weekday has no events. Was `news-coverage-missing` |
| `news-event-blackout` | A relevant event is inside its window |

- An empty answer is refused, never read as "no events".
- One unreadable event refuses the whole calendar, even for an unrelated country.
- Refusals are journalled. Open positions are still managed and closed.
- Blackout is never switched off automatically. Switching it off is journalled,
  and entries made without it are marked unprotected.

## Fetching and freshness

- Fetched by the Worker before the Durable Object's critical section. The Durable
  Object still makes the decision. Python has no part in it.
- Covers yesterday to three days ahead, refreshed every 5 minutes, with a
  3-second limit. Requests are shared through the cache.
- After a failure it waits 60 seconds, or as long as FMP asks, up to 15 minutes.
- After a timeout, outage or rate limit, the last good calendar is used until it
  is 20 minutes old. The failure is now shown and journalled meanwhile.
- After a refused key, or an invalid or incomplete answer, it is dropped at once.

## Historical data

**Not tested, and no claim is made that the blackout improves past results.**

Even with access, the documented fields could not support a fair replay:

- There is no original time beside a revised one, and no cancellation.
- Nothing dates the impact rating, so today's rating may not be the one shown then.
- Nothing says whether past figures were later revised.

FMP would need to confirm point-in-time records. No historical events were
invented, and no backtest was run.

## Checks

| Check | Result |
|---|---|
| App tests (Vitest) | 1,414 passed, 45 files |
| Engine tests (pytest) | 527 passed |
| Type check | No errors |
| Production build | Complete |
| Ten safeguards broken on purpose | All ten caught by the tests |
| Browser files searched for the key name and FMP's address | None found |

| Kind of test | Done? |
|---|---|
| Mocked FMP answers, with invented events | Yes |
| Both entry paths, fed by the adapter: USD, JPY and CNY at the window's edges | Yes, in the desk's decision code |
| A real request to FMP | One, with a placeholder key. FMP answered 401 and the adapter reported it as refused credentials |
| A successful FMP request | **No** |
| Real historical events | **No** |
| A real Durable Object runtime | **No** |

The 401 does not prove the header is accepted: FMP gives the same answer with no
key at all.

**Existing tests.** The FXStreet test file was replaced because its adapter was.
Cases that still apply were carried over. Cases for FXStreet's tokens, event ids,
update times and all-day flags have no FMP equivalent and are gone. Three
expectations changed for the renamed reason. The strategy page was not opened,
because it needs the operator's sign-in.

## Limits to check with a real key

- A moved or cancelled event is noticed only at the next refresh.
- An event with no confirmed time cannot be recognised, so its listed time is used.
- A missing weekday is detected; rows missing within a day are not.
- A holiday with no listed events in any country would refuse entries for the
  days around it.

## To connect it later

1. Get FMP's written answer on commercial use, display and storage.
2. Choose a plan that includes the calendar.
3. Add `FMP_API_KEY` to `secrets.required` in `cloudflare.config.ts`, set it in
   `.dev.vars`, and set it as a Worker secret. Never paste it into chat.
4. Check a real answer: impact values, JPY and CNY events, holidays, times.
