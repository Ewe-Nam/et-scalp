"""The signal, fills and scoring exactly as PROTOCOL.md states them. Times are ms since 1970."""
import numpy as np
import pandas as pd

MIN = 60_000
HORIZONS = (1, 2, 5, 10, 15, 30)
OPEN, SHUT = 7 * 60 * MIN, int(19.5 * 60) * MIN


def bars(m):
    """m: one row a minute, index = opening time, bid_/ask_ open high low close. Everything is known at T, the bar's close."""
    b = pd.DataFrame({k: (m["bid_" + k] + m["ask_" + k]) / 2 for k in ("open", "high", "low", "close")}, index=m.index)
    pc = b.close.shift()
    b["atr"] = (np.maximum(b.high, pc) - np.minimum(b.low, pc)).rolling(14).mean()
    b["vol"] = b.atr / b.atr.rolling(28_000, min_periods=5_000).median().shift()
    five = b.index.values // (5 * MIN)
    c = b.close.groupby(five).last()
    avg = c.rolling(20).mean()
    eff = (c - c.shift(12)) / c.diff().abs().rolling(12).sum()
    trend = np.where((c > avg) & (avg > avg.shift()), 1, np.where((c < avg) & (avg < avg.shift()), -1, 0))
    ends = (c.index.values + 1) * 5 * MIN
    b["T"] = b.index.values + MIN
    k = np.searchsorted(ends, b["T"].values, "right") - 1          # newest M5 bar complete by T
    ok = k >= 0; k = np.maximum(k, 0)
    b["trend"] = np.where(ok, trend[k], 0)
    b["eff"] = np.where(ok, eff.values[k], np.nan)
    b["five"] = b["T"].values % (5 * MIN) == 0
    i = b.index.values
    b["run"] = np.r_[np.zeros(20, bool), i[20:] - i[:-20] == 20 * MIN] if len(i) > 20 else False   # 21 consecutive minutes
    day = b["T"].values % (1440 * MIN)
    b["hours"] = (day >= OPEN) & (day < SHUT)
    return b


def bias(b, need=0.30):
    """1, -1 or 0. need=None drops the efficiency test."""
    t = b.trend.values
    return t if need is None else np.where(t * np.nan_to_num(b.eff.values) >= need, t, 0)


def setups(b):
    """Every one-minute pullback with a renewed-momentum bar, before the depth, slowing, hours and M5 rules."""
    out = []
    for s in (1, -1):
        hi, lo = (b.high.values, b.low.values) if s == 1 else (-b.low.values, -b.high.values)
        c, o, atr = s * b.close.values, s * b.open.values, b.atr.values
        i = np.arange(20, len(b))
        i = i[b.run.values[i] & (atr[i] > 0)]
        i = i[(c[i] > hi[i - 1]) & (c[i] - o[i] >= 0.25 * atr[i])]
        W = hi[i[:, None] - np.arange(1, 16)]                      # the 15 bars before the trigger, newest first
        n = W.argmax(1)                                            # first hit from the newest = latest if tied
        keep = (n >= 2) & (n <= 8); i, n = i[keep], n[keep]
        inside = np.arange(1, 9) <= n[:, None]
        low = np.where(inside, lo[i[:, None] - np.arange(1, 9)], np.inf).min(1)
        fall = np.where(inside, c[i[:, None] - np.arange(2, 10)] - c[i[:, None] - np.arange(1, 9)], -np.inf)
        big = fall.max(1)
        top = hi[i - 1 - n]
        out.append(pd.DataFrame(dict(T=b["T"].values[i], side=s, trigger=s * hi[i], H=b.index.values[i - 1 - n], atr=atr[i], vol=b.vol.values[i],
                                     depth=(top - low) / atr[i], slowed=(big > 0) & (fall[:, 0] <= 0.5 * big),
                                     hours=b.hours.values[i], row=i)))
    return pd.concat(out).sort_values(["T", "side"], ignore_index=True)


VERSIONS = dict(P={}, V1=dict(need=None), V2=dict(need=0.50), V3=dict(deep=1.0), V4=dict(slow=False), V5=dict(confirm=False))


def select(b, q, need=0.30, deep=0.5, slow=True, confirm=True, aligned=True):
    """Signals for one version, and how many setups each rule turned away."""
    q = q[(q.depth >= deep) & (q.depth <= 3.0)]
    if slow:
        q = q[q.slowed]
    n = dict(m1_setups=len(q)); q = q[q.hours]; n["outside_hours"] = n["m1_setups"] - len(q)
    way = bias(b, need)[q.row.values] * q.side.values
    n.update(no_bias=int((way == 0).sum()), opposite=int((way == -1).sum()))
    q = q[way == 1] if aligned else q[way != 1]
    k = len(q); q = q.drop_duplicates(["H", "side"]); n["repeat"] = k - len(q)
    return q, n


def fill_ticks(t, mid, q, confirm=True, delay=1000):
    """When each signal fills, and why the others do not. Returns rows, tick index, and counts."""
    keep, idx, n = [], [], dict(unconfirmed=0, stale=0, chased=0)
    missed = []
    for r, (T, s, trig, atr) in enumerate(zip(q["T"].values, q.side.values, q.trigger.values if "trigger" in q else np.full(len(q), np.nan), q.atr.values)):
        when = T
        if confirm:
            a, z = np.searchsorted(t, [T, T + 30_000], "right")
            hit = np.flatnonzero(s * (mid[a:z] - trig) > 0)
            if not len(hit):
                n["unconfirmed"] += 1; missed.append(r); continue
            when = t[a + hit[0]]
        when += delay
        i = np.searchsorted(t, when, "right") - 1
        if i < 0 or when - t[i] > 3000:
            n["stale"] += 1; continue
        if trig == trig and s * (mid[i] - trig) > atr:
            n["chased"] += 1; continue
        keep.append(r); idx.append((when, i))
    return keep, idx, n, missed


def score_ticks(t, bid, ask, mid, q, keep, idx):
    out = []
    for r, (when, i) in zip(keep, idx):
        x = q.iloc[r]; s = x.side; d = dict(T=int(x["T"]), at=int(when), side=int(s), atr=x.atr, vol=x.vol, spread=ask[i] - bid[i])
        enter = ask[i] if s == 1 else bid[i]
        for h in HORIZONS:
            j = np.searchsorted(t, when + h * MIN, "right") - 1
            good = when + h * MIN - t[j] <= MIN and t[-1] >= when + h * MIN
            d[f"m{h}"] = s * (mid[j] - mid[i]) if good else np.nan
            d[f"g{h}"] = s * ((bid[j] if s == 1 else ask[j]) - enter) if good else np.nan   # executable, before slippage
            if h in (5, 30):
                w = s * (mid[i:j + 1] - mid[i])
                d[f"up{h}"], d[f"dn{h}"] = (w.max(), w.min()) if good else (np.nan, np.nan)
        out.append(d)
    return pd.DataFrame(out)


def score_minutes(m, q):
    """OANDA: enter at the first quote of the next minute bar, leave at the close of the bar ending h minutes later."""
    v, ix = m.values, {c: i for i, c in enumerate(m.columns)}
    pos = pd.Series(np.arange(len(m)), index=m.index)
    a = pos.reindex(q["T"]).values
    ok = ~np.isnan(a); q, a = q[ok], a[ok].astype(int)
    s = q.side.values; g = lambda r, k: v[r, ix[k]]
    mid = lambda r, k: (g(r, "bid_" + k) + g(r, "ask_" + k)) / 2
    m0 = mid(a, "open"); enter = np.where(s == 1, g(a, "ask_open"), g(a, "bid_open"))
    d = dict(T=q["T"].values, at=q["T"].values, side=s, atr=q.atr.values, vol=q.vol.values, spread=g(a, "ask_open") - g(a, "bid_open"))
    for h in HORIZONS:
        z = pos.reindex(q["T"].values + (h - 1) * MIN).values; good = ~np.isnan(z); z = np.where(good, z, 0).astype(int)
        d[f"m{h}"] = np.where(good, s * (mid(z, "close") - m0), np.nan)
        d[f"g{h}"] = np.where(good, s * (np.where(s == 1, g(z, "bid_close"), g(z, "ask_close")) - enter), np.nan)
        if h in (5, 30):
            up, dn = np.zeros(len(a)), np.zeros(len(a)); H, L = mid(slice(None), "high"), mid(slice(None), "low")
            for i in np.flatnonzero(good):
                x, y = H[a[i]:z[i] + 1].max() - m0[i], L[a[i]:z[i] + 1].min() - m0[i]
                up[i], dn[i] = (x, y) if s[i] == 1 else (-y, -x)
            d[f"up{h}"], d[f"dn{h}"] = np.where(good, np.maximum(up, 0), np.nan), np.where(good, np.minimum(dn, 0), np.nan)
    return pd.DataFrame(d)


def random_like(b, e, rng, times=5):
    """B1: random minute closes in the same month and UTC hour as each entry, same direction."""
    c = b[b.hours & b.run & (b.atr > 0)]
    key = lambda T: (lambda x: x.year * 10000 + x.month * 100 + x.hour)(pd.DatetimeIndex(pd.to_datetime(T, unit="ms")))
    pool = pd.Series(np.arange(len(c))).groupby(np.asarray(key(c["T"].values))).apply(lambda x: x.values)
    rows = np.concatenate([rng.choice(pool[k], times) for k in np.asarray(key(e["T"].values))])
    r = c.iloc[rows]
    return pd.DataFrame(dict(T=r["T"].values, side=np.repeat(e.side.values, times), atr=r.atr.values, vol=r.vol.values))


def m5_only(b):
    w = bias(b); k = b.five.values & b.hours.values & b.run.values & (w != 0) & (b.atr.values > 0)
    return pd.DataFrame(dict(T=b["T"].values[k], side=w[k], atr=b.atr.values[k], vol=b.vol.values[k]))


def boot(sets, f, n=4000, seed=1, level=95):
    """Mean of f over each set, resampling whole days together. sets: list of (frame, sign). Returns estimate, low, high of the signed sum."""
    rng = np.random.default_rng(seed); parts = []
    for d, sign in sets:
        x = f(d); ok = np.isfinite(x)
        parts.append((pd.DataFrame(dict(x=x[ok], day=d["T"].values[ok] // (1440 * MIN))).groupby("day").x.agg(["sum", "size"]), sign))
    days = sorted(set().union(*[p.index for p, _ in parts])); w = rng.multinomial(len(days), np.full(len(days), 1 / len(days)), n)
    est, sim = 0, 0
    for p, sign in parts:
        a = p.reindex(days, fill_value=0).values.astype(float)
        est += sign * a[:, 0].sum() / a[:, 1].sum(); sim = sim + sign * (w @ a[:, 0]) / (w @ a[:, 1])
    return est, *np.percentile(sim, [(100 - level) / 2, 100 - (100 - level) / 2])
