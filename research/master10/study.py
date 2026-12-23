"""Does COMEX buyer-against-seller volume add to XAUUSD price? Rules: docs/MASTER-10-COMEX-ORDERFLOW-DATA-TRIAL-REPORT.md"""
import numpy as np
import pandas as pd

WINDOW, DELAY, SLIP, LIMIT = 30, 1, 0.05, 0.55
HORIZONS = (30, 60, 240)
PRICE = ["r30", "r60", "r240", "rday", "place", "range30", "trend"]
FLOW = ["net", "imbalance", "active_move", "unexplained", "absorption", "persistence"]
CARRIED = ["net", "imbalance", "part", "persistence"]


def bench(d):
    """d: OANDA one-minute bid and ask candles. One row per decision, every 30 minutes, prices known at the decision only."""
    t = pd.to_datetime(d.time, unit="ms", utc=True)
    q = pd.DataFrame({k: ((d["bid_" + k] + d["ask_" + k]) / 2).to_numpy() for k in ("open", "high", "low", "close")}, index=t)
    clock = lambda z, i: (lambda x: np.asarray(x.hour * 60 + x.minute))(i.tz_convert(z))
    ny = q.index.tz_convert("America/New_York").tz_localize(None)
    q["day"] = (ny + pd.Timedelta(hours=7)).normalize()
    g = q.groupby("day")
    dd = pd.DataFrame(dict(h=g.high.max(), l=g.low.min(), c=g.close.last(), o=g.open.first()))
    dd["D"] = (dd.h - dd.l).rolling(14).mean().shift()
    m = dd.c.rolling(20).mean()
    dd["trend"] = np.where((dd.c > m) & (m > m.shift()), 1, np.where((dd.c < m) & (m < m.shift()), -1, 0))
    dd["trend"] = dd.trend.shift().fillna(0)
    dd["calm"] = dd.D < (dd.h - dd.l).rolling(60, min_periods=20).mean().shift()
    q["hh"], q["ll"] = g.high.cummax(), g.low.cummin()
    T = pd.date_range(q.index[0].ceil("30min"), q.index[-1], freq="30min")
    n = clock("America/New_York", T)
    ses = session_of(T)
    last = q.reindex(T - pd.Timedelta(minutes=1))                    # the candle that closed at the decision
    x = pd.DataFrame(index=T)
    x["session"], x["ny"], x["day"] = ses, n, last.day.to_numpy()
    x = x.join(dd[["D", "trend", "calm", "o"]], on="day")
    back = lambda k: q.close.reindex(T - pd.Timedelta(minutes=k + 1)).to_numpy()
    for k in (30, 60, 240):
        x[f"r{k}"] = (last.close.to_numpy() - back(k)) / x.D
    x["rday"] = (last.close.to_numpy() - x.o) / x.D
    span = (last.hh - last.ll).to_numpy()
    x["place"] = np.where(span > 0, (last.close - last.ll).to_numpy() / np.where(span > 0, span, 1) - .5, 0)
    rr = (q.high.rolling(30).max() - q.low.rolling(30).min()).reindex(T - pd.Timedelta(minutes=1)).to_numpy()
    x["range30"] = rr / x.D
    e = q.open.reindex(T + pd.Timedelta(minutes=DELAY)).to_numpy()
    for h in HORIZONS:
        f = q.open.reindex(T + pd.Timedelta(minutes=DELAY + h)).to_numpy()
        ends_in_time = (n >= 1020) | (n + DELAY + h <= 1005)          # flat by 16:45 New York
        x[f"y{h}"] = np.where(ends_in_time, (f - e) / x.D, np.nan)
    return x[(x.session != "") & x[PRICE].notna().all(axis=1)]


def session_of(i):
    clock = lambda z: (lambda x: np.asarray(x.hour * 60 + x.minute))(i.tz_convert(z))
    n, l, j = clock("America/New_York"), clock("Europe/London"), clock("Asia/Tokyo")
    return np.where((n >= 480) & (n < 1020), "New York", np.where((l >= 480) & (l < 1020), "London", np.where((j >= 540) & (j < 1080), "Tokyo", "")))


def persistence(f):
    """Day-to-date imbalance, kept only while every session seen so far today (at least two) leans the same way."""
    day = (f.index.tz_convert("America/New_York").tz_localize(None) + pd.Timedelta(hours=7)).normalize()
    s, gap, both = session_of(f.index), f.buy - f.sell, f.buy + f.sell
    lean = sum(np.sign(gap.where(s == k, 0).groupby(day).cumsum()) for k in ("Tokyo", "London", "New York"))
    seen = sum((both.where(s == k, 0).groupby(day).cumsum() > 0).astype(int) for k in ("Tokyo", "London", "New York"))
    whole = gap.groupby(day).cumsum() / both.groupby(day).cumsum().replace(0, np.nan)
    return whole.where((seen >= 2) & (lean.abs() == seen), 0).fillna(0)


def flow(x, m, delay=0):
    """Join minute flow. Only minutes that ended by the decision (less any extra delay) are used."""
    f = m.reindex(pd.date_range(m.index[0], m.index[-1], freq="min"), fill_value=0)
    s = f.rolling(WINDOW).sum()
    w = s.reindex(x.index - pd.Timedelta(minutes=1 + delay))
    w.index = x.index
    v = w.sum(axis=1, min_count=1)
    clock = x.ny.to_numpy()
    usual = v.where(v > 0).groupby(clock).transform(lambda z: z.shift().rolling(20, min_periods=10).mean())
    x = x.copy()
    x["V"], x["net"] = v, (w.buy - w.sell) / usual
    x["imbalance"] = (w.buy - w.sell) / (w.buy + w.sell).where(lambda z: z > 0)
    x["persistence"] = persistence(f).reindex(x.index - pd.Timedelta(minutes=1 + delay)).to_numpy()
    x["part"] = np.log(v.where(v > 0) / usual).clip(-3, 3)
    return x[x[CARRIED].notna().all(axis=1) & (w.none <= .2 * v)]


def design(tr, te, use_flow):
    """Features for both sets. Every cut-off and scale comes from the training rows."""
    cols = list(PRICE)
    a, b = tr.copy(), te.copy()
    if use_flow:
        beta = (a.net * a.r30).sum() / (a.r30 ** 2).sum()
        big = (a.net - beta * a.r30).abs().quantile(.9)
        busy, still = a.part.quantile(.8), a.r30.abs().quantile(.4)
        for z in (a, b):
            u = z.net - beta * z.r30
            z["active_move"] = z.part * z.r30
            z["unexplained"] = u.where(u.abs() >= big, 0)
            z["absorption"] = np.sign(z.imbalance) * ((z.part >= busy) & (z.r30.abs() <= still))
        cols += FLOW
    mu, sd = a[cols].mean(), a[cols].std().replace(0, 1)
    return [np.c_[np.ones(len(z)), ((z[cols] - mu) / sd).clip(-5, 5)] for z in (a, b)]


def fit_predict(tr, te, y, use_flow):
    X, Z = design(tr, te, use_flow)
    P = np.eye(X.shape[1]) * .01 * len(X)
    P[0, 0] = 0
    w = np.linalg.solve(X.T @ X + P, X.T @ tr[y].to_numpy())
    return Z @ w, X @ w, w


def out_of_sample(x, h):
    """Each quarter predicted from the other quarters, leaving a two-day gap either side."""
    y = f"y{h}"
    x = x[x[y].notna()].copy()
    q = x.day.dt.to_period("Q")
    for c in ("pA", "pB", "sA", "sB"):
        x[c] = np.nan
    for k in q.unique():
        te = q == k
        lo, hi = x.day[te].min() - pd.Timedelta(days=2), x.day[te].max() + pd.Timedelta(days=2)
        tr = x[(x.day < lo) | (x.day > hi)]
        for c, f in (("A", False), ("B", True)):
            p, inside, _ = fit_predict(tr, x[te], y, f)
            x.loc[te, "p" + c] = p
            for s in (.1, .2, .3):
                x.loc[te, f"cut{c}{int(s * 100)}"] = np.quantile(np.abs(inside), 1 - s)
    x["gain"] = (x[y] - x.pA) ** 2 - (x[y] - x.pB) ** 2
    x["base"] = x[y] ** 2
    return x


def forward(dev, new, h):
    """The single validation run: everything fitted on development, nothing refitted."""
    y = f"y{h}"
    dev, x = dev[dev[y].notna()], new[new[y].notna()].copy()
    for c, f in (("A", False), ("B", True)):
        x["p" + c], inside, _ = fit_predict(dev, x, y, f)
        for s in (.1, .2, .3):
            x[f"cut{c}{int(s * 100)}"] = np.quantile(np.abs(inside), 1 - s)
    x["gain"] = (x[y] - x.pA) ** 2 - (x[y] - x.pB) ** 2
    x["base"] = x[y] ** 2
    return x


def ratio_ci(day, top, bottom, level, draws=4000, seed=10):
    _, c = np.unique(day, return_inverse=True)
    a, b = np.bincount(c, top), np.bincount(c, bottom)
    r = np.random.default_rng(seed)
    out = [(lambda k: a[k].sum(1) / b[k].sum(1))(r.integers(0, len(a), (draws // 8, len(a)))) for _ in range(8)]
    return np.percentile(np.concatenate(out), [50 - level / 2, 50 + level / 2])


def r2(x):
    return x.gain.sum() / x.base.sum()


def shuffled(x, h, times, seed=10):
    """Whole days of flow swapped between days, keeping the clock. Price and outcome stay put."""
    r = np.random.default_rng(seed)
    keep = CARRIED
    t = x.pivot_table(index="day", columns="ny", values=keep)
    out = []
    for _ in range(times):
        z = t.copy()
        z.index = r.permutation(t.index)
        z = z.stack("ny", future_stack=True).reset_index().rename(columns={"level_0": "day"})
        k = x.drop(columns=keep).reset_index(names="T").merge(z, on=["day", "ny"], how="left").dropna(subset=keep).set_index("T")
        out.append(r2(out_of_sample(k, h)))
    return np.array(out)


def trades(x, d, h, model, share=.2, limit=None, slip=SLIP):
    """04H fills: buy at ask, sell at bid, slippage on market and stop fills, stop first. One position at a time."""
    t = d.time.to_numpy()
    bid = d[["bid_open", "bid_high", "bid_low"]].to_numpy()
    ask = d[["ask_open", "ask_high", "ask_low"]].to_numpy()
    free, out = 0, []
    p, cut = x["p" + model].to_numpy(), x[f"cut{model}{int(round(share * 100))}"].to_numpy()
    T = x.index.as_unit("ms").asi8
    for i in np.where(np.abs(p) >= cut)[0]:
        at = T[i] + DELAY * 60000
        j = np.searchsorted(t, at)
        if at < free or j >= len(t) or t[j] != at:
            continue
        spread = ask[j, 0] - bid[j, 0]
        if limit and spread > limit + 1e-9:
            continue
        g = np.searchsorted(t, at + h * 60000)
        if g >= len(t):
            continue
        up, D = p[i] > 0, x.D.iloc[i]
        stop = .3 * D
        # a short is walked as a mirrored long
        E = bid[j:g + 1] if up else -ask[j:g + 1][:, [0, 2, 1]]
        entry = (ask[j, 0] if up else -bid[j, 0]) + slip
        hit = np.where(E[:-1, 2] <= entry - stop)[0]
        if len(hit):
            k = hit[0]
            px = (min(E[k, 0], entry - stop) if k else entry - stop) - slip
        else:
            k, px = g - j, E[-1, 0] - slip
        mid = lambda n: (bid[n, 0] + ask[n, 0]) / 2 * (1 if up else -1)
        out.append(dict(T=x.index[i], day=x.day.iloc[i], session=x.session.iloc[i], side=1 if up else -1, r=(px - entry) / stop, spread=spread,
                        gross=((mid(j + k) if not len(hit) else px + slip + spread / 2) - mid(j)) / stop, held=(t[j + k] - at) / 60000))
        free = t[j + k] + 1
    return pd.DataFrame(out)


def mean_ci(t, level):
    return ratio_ci(t.day, t.r, np.ones(len(t)), level)


def judge(x, d, h, null=None, later=None, rolls=()):
    """The pass marks. Every one must be True. null: shuffled scores; later: same test with five more minutes' delay."""
    by = lambda k: x.gain.groupby(k).sum()
    ses, quarter = by(x.session), by(x.day.dt.to_period("Q"))
    rest = x[x.session != ses.idxmax()]
    day = by(x.day).sort_values()
    away = np.ones(len(x), bool)
    for r in rolls:
        away &= (x.day - r).abs().to_numpy() > np.timedelta64(2, "D")
    t = {(m, s): trades(x, d, h, m, s, LIMIT) for m in "AB" for s in (.1, .2, .3)}
    b, a = t["B", .2], t["A", .2]
    dear = trades(x, d, h, "B", .2, LIMIT, 2 * SLIP)
    r = lambda z: z.r.mean() if len(z) else -np.inf
    marks = {
        "1 beats price-only, 98.3% interval above zero": ratio_ci(x.day, x.gain, x.base, 98.3)[0] > 0,
        "2 beats predicting nothing": (x.base - (x[f"y{h}"] - x.pB) ** 2).sum() > 0,
        "3 beats 99% of shuffled-day runs": null is not None and (r2(x) > null).mean() >= .99,
        "4 every year positive": (by(x.day.dt.year) > 0).all(),
        "5 three quarters in four positive": (quarter > 0).mean() >= .75,
        "6 all sessions positive, and passes without the largest": (ses > 0).all() and ratio_ci(rest.day, rest.gain, rest.base, 95)[0] > 0,
        "7 calm and busy markets positive": (by(x.calm) > 0).all(),
        "8 positive without its ten best days": day.iloc[:-10].sum() > 0,
        "9 positive with five more minutes of delay": later is not None and later.gain.sum() > 0,
        "10 positive away from contract rolls": x.gain[away].sum() > 0,
        "11 at least 300 trades": len(b) >= 300,
        "12 profit after costs, 95% interval above zero": len(b) > 1 and mean_ci(b, 95)[0] > 0,
        "13 better than price-only trades": r(b) > r(a),
        "14 profit at 10% and 30% selection": r(t["B", .1]) > 0 and r(t["B", .3]) > 0,
        "15 profit in every year": len(b) > 0 and (b.groupby(b.day.dt.year).r.mean() > 0).all(),
        "16 profit with doubled slippage": r(dear) > 0,
    }
    return {k: bool(v) for k, v in marks.items()}, t
