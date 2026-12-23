"""Trades -> validated per-minute buyer and seller volume for the active contract."""
import numpy as np
import pandas as pd

BAD_TS, BAD_BOOK, SNAPSHOT = 8, 4, 32


def trade_day(ts):
    """COMEX day: 18:00 to 17:00 New York, labelled by the date it ends on."""
    ny = pd.DatetimeIndex(ts).tz_convert("America/New_York").tz_localize(None)
    return (ny + pd.Timedelta(hours=6)).normalize()


def validate(t):
    """t: ts_recv, ts_event, instrument_id, side, price, size, flags, sequence. Returns clean trades and counts."""
    n = len(t)
    c = dict(records=n)
    dup = t.duplicated(["instrument_id", "ts_event", "sequence", "price", "size", "side"])
    invalid = ~(t["size"] > 0) | ~np.isfinite(t.price) | ~t.side.isin(list("ABN"))
    c.update(duplicates=int(dup.sum()), invalid=int(invalid.sum()), out_of_order=int((t.ts_recv.diff() < pd.Timedelta(0)).sum()),
             bad_time_flag=int((t["flags"] & BAD_TS > 0).sum()), bad_book_flag=int((t["flags"] & BAD_BOOK > 0).sum()), snapshots=int((t["flags"] & SNAPSHOT > 0).sum()))
    k = t[~dup & ~invalid & (t["flags"] & SNAPSHOT == 0)].sort_values("ts_recv", kind="stable")
    v = k["size"].sum()
    c.update(kept=len(k), side_missing_trades=float((k.side == "N").mean()), side_missing_volume=float(k.loc[k.side == "N", "size"].sum() / v),
             delay_ms_median=float((k.ts_recv - k.ts_event).dt.total_seconds().median() * 1e3), received_before_event=int((k.ts_recv < k.ts_event).sum()))
    return k, c


def active_contract(t, expiry):
    """Most-traded outright on the PREVIOUS trade day. Never rolls back to an earlier expiry."""
    o = t[t.instrument_id.isin(expiry.index)]
    v = o.groupby([trade_day(o.ts_recv), "instrument_id"])["size"].sum()
    v.index.names = ["day", "id"]
    out, current = {}, None
    days = sorted(v.index.get_level_values("day").unique())
    for prev, day in zip(days, days[1:]):
        best = v[prev].idxmax()
        if current is None or expiry[best] > expiry[current] or expiry[current] <= day:
            current = best
        out[day] = current
    return pd.Series(out, name="instrument_id")


def minutes(t, active):
    """Buyer (B), seller (A) and unlabelled volume per UTC minute of RECEIPT. No side is ever guessed."""
    d = pd.Series(trade_day(t.ts_recv), index=t.index)
    k = t[t.instrument_id == d.map(active)]
    m = k.ts_recv.dt.floor("min")
    return k.pivot_table(index=m, columns="side", values="size", aggfunc="sum", fill_value=0).reindex(columns=list("BAN"), fill_value=0).rename(columns=dict(B="buy", A="sell", N="none"))
