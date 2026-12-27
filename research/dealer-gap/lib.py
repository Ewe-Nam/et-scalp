"""Dealer gap study, as PROTOCOL.md states it. Times are ms since 1970 UTC. side +1 buys Exness."""
import glob, os, zipfile
import numpy as np, pandas as pd
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data"); OUT = os.path.join(DATA, "research-23")
H = (5, 15, 30, 60, 120, 300); DELAYS = (0, 3, 5, 10); FLOOR, TIMES, COOL = .22, 4, 300_000; SES = ("Tokyo", "London", "Overlap", "New York")


def session(ms):
    u = pd.to_datetime(ms, unit="ms", utc=True); inside = lambda z, a, b: (lambda x: np.asarray((x.weekday < 5) & (x.hour >= a) & (x.hour < b)))(u.tz_convert(z))
    t, l, n = inside("Asia/Tokyo", 9, 18), inside("Europe/London", 8, 17), inside("America/New_York", 8, 17); return np.select([l & n, l, n, t], ["Overlap", "London", "New York", "Tokyo"], "")


def day(ms): return (pd.to_datetime(ms, unit="ms", utc=True).tz_convert("America/New_York") + pd.Timedelta(hours=7)).strftime("%Y-%m-%d")


def gaps(ex, oa, window, least):
    """Excess gap and its usual size, both from earlier readings only."""
    g = pd.Series(ex - oa); m = g.shift(1).rolling(window, min_periods=least).median(); q = (g.shift(1) - m).abs()
    # the usual size measures each earlier gap against its own normal, all known before this reading
    return (g - m).values, q.rolling(window, min_periods=least).median().values


def events(T, x, usual, ok):
    out, last = [], -10**18
    with np.errstate(invalid="ignore"): c = np.flatnonzero(ok & (abs(x) >= FLOOR) & (abs(x) >= TIMES * usual))
    for i in c:
        if T[i] - last >= COOL: out.append(i); last = T[i]
    return np.array(out, int)


def ticks(path):
    z = zipfile.ZipFile(path); d = pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"]); t = pd.to_datetime(d.Timestamp, utc=True, format="ISO8601").dt.tz_localize(None).values.astype("datetime64[ms]").astype("int64")
    o = np.argsort(t, kind="stable"); return t[o], d.Bid.values[o], d.Ask.values[o]


def outcome(t, b, a, T, side, delays=DELAYS):
    """Standing quotes at entry and each horizon. Returns gross g, cost-free-of-slippage n, and best/worst for the 3 second entry."""
    r = {}; T, side = np.asarray(T), np.asarray(side); at = lambda w: np.searchsorted(t, w, "right") - 1; m = (a + b) / 2
    for d in delays:
        w = T + d * 1000; i = at(w); fresh = w - t[i] <= 20_000; fill = np.where(side > 0, a[i], b[i])
        for h in H:
            j = at(w + h * 1000); ok = fresh & (w + h * 1000 - t[j] <= 20_000); r[f"g{h}d{d}"] = np.where(ok, side * (m[j] - m[i]), np.nan); r[f"n{h}d{d}"] = np.where(ok, side * (np.where(side > 0, b[j], a[j]) - fill), np.nan)
        if d == 3:
            k = at(w[:, None] + np.arange(301) * 1000); p = side[:, None] * (m[k] - m[i][:, None])
            for h in H: r[f"up{h}"] = np.where(np.isfinite(r[f"g{h}d3"]), p[:, :h + 1].max(1), np.nan); r[f"down{h}"] = np.where(np.isfinite(r[f"g{h}d3"]), p[:, :h + 1].min(1), np.nan)
    return pd.DataFrame(r)


def minutes():
    """Both dealers at each minute's end."""
    e = pd.concat([pd.read_pickle(f) for f in sorted(glob.glob(os.path.join(DATA, "research-10r", "min", "*.pkl")))]); e = e[~e.index.duplicated()]; e.index = e.index.as_unit("ms").asi8
    o = pd.read_csv(os.path.join(DATA, "history", "XAUUSD-1m.csv"), usecols=["time", "volume", "bid_close", "ask_close"]).drop_duplicates("time").set_index("time")
    j = o.join(e[["bid_close", "ask_close"]], rsuffix="_e", how="inner"); d = pd.DataFrame(dict(T=j.index + 60_000, ex=(j.bid_close_e + j.ask_close_e).values / 2, oa=(j.bid_close + j.ask_close).values / 2, updates=j.volume.values, spread=(j.ask_close - j.bid_close).values))
    d["x"], d["usual"] = gaps(d.ex.values, d.oa.values, 30, 20); d["session"] = session(d["T"].values); step = pd.Series(d.ex.diff().where(d["T"].diff() == 60_000)); d["move"] = step; d["vol"] = step.abs().rolling(30, min_periods=20).mean(); return d


def matched(d, i, rng, key):
    """Up to 10 ordinary minutes. key 'k1': same clock. 'k2': same last-minute Exness move, any clock in the session."""
    e = d.loc[i]; p = d.pool[(e.session, e.month)]; q = p[(abs(p.vol - e.vol) <= .25 * e.vol) & (p.day != e.day)]
    if key == "k1": c = abs(q.clock - e.clock); q = q[np.minimum(c, 1440 - c) <= 30]
    else: q = q[(q.move * e.move > 0) & (abs(q.move - e.move) <= .25 * abs(e.move))]
    return rng.choice(q.index.values, min(10, len(q)), replace=False) if len(q) >= 3 else []
