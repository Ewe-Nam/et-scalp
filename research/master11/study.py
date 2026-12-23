"""Do the dollar and Treasury yields add anything to XAUUSD price? Rules: docs/MASTER-11-..., section 'Rules'."""
import importlib.util, os, sys
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "..", "data")


def _load(name, path):
    s = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(s)
    sys.modules[name] = m
    s.loader.exec_module(m)
    return m


free = _load("study10r", os.path.join(HERE, "..", "master10r", "study.py"))      # gold loaders
base = free.base                                                                 # Master 10: bench, 04H fills, intervals
HOURS, SPANS = (30, 60, 240), (30, 60, 240)
SEGMENTS = ("Tokyo", "Tokyo-London overlap", "London", "London-New York overlap", "New York")
PRICE = ["r30", "r60", "r240", "rday", "place", "range30", "trend", "r30_London", "r30_New York", "busy_r30"]
USD = ["usd30", "usd60", "usd240", "ok_usd"]
YIELD = ["y2_30", "y2_60", "y2_240", "y10_30", "y10_60", "y10_240", "ok_y2", "ok_y10"]
GAP = ["gap30", "gap240", "gap_big"]
BOTH = USD + YIELD
RAW = [f"{a}{k}" for a in ("usd", "y2_", "y10_") for k in SPANS]
BY_SESSION = [f"{c}_{s}" for c in ("usd30", "y10_30", "ok_usd", "ok_y10") for s in ("London", "New York")]
SIZE = ["usual_size", "log30", "log240", "busy", "lrv", "lpath", "l5", "lbars"]
# name: added columns, control, rows used
TESTS = dict(H1=(USD, PRICE, None), H2=(YIELD, PRICE, None), H3=(GAP, PRICE, None), H4=(BOTH, PRICE, "New York"), H5=(BY_SESSION, PRICE + BOTH, None))


def segment(i):
    m = lambda z: (lambda x: np.asarray(x.hour * 60 + x.minute))(i.tz_convert(z))
    n, l, j = m("America/New_York"), m("Europe/London"), m("Asia/Tokyo")
    N, L, J = (n >= 480) & (n < 1020), (l >= 480) & (l < 1020), (j >= 540) & (j < 1080)
    return np.select([N & L, N, L & J, L, J], ["London-New York overlap", "New York", "Tokyo-London overlap", "London", "Tokyo"], "")


def usual(v, ny):
    return v.groupby(ny).transform(lambda z: z.shift().rolling(20, min_periods=10).mean())


def scale(s, day):
    """Average daily range of the previous 14 trading days, known before the day starts."""
    g = s.groupby(day)
    r = (g.max() - g.min())
    r = r[g.count() > 600]
    return r.rolling(14).mean().shift()


def table(d, cross, delay=0, usd="usd"):
    """One row per half-hour decision. Everything on a row was known by the decision, less any extra delay."""
    x = base.bench(d).copy()
    T = x.index
    ny = x.ny.to_numpy()
    x["segment"] = segment(T)
    at = lambda s, k: s.reindex(T - pd.Timedelta(minutes=1 + delay + k)).to_numpy()
    day = (cross.index.tz_convert("America/New_York").tz_localize(None) + pd.Timedelta(hours=7)).normalize()
    for name, col, sign in (("usd", usd, 1), ("y2_", "y2", -1), ("y10_", "y10", -1)):      # a falling note price is a rising yield
        s = np.log(cross[col])
        D = scale(s, day).reindex(x.day.to_numpy()).to_numpy()
        for k in SPANS:
            x[f"{name}{k}"] = sign * (at(s, 0) - at(s, k)) / D
    ser = lambda v: pd.Series(np.asarray(v, float), index=T)
    log = lambda v: np.log(v.where(v > 0))
    x["busy"] = log(x.range30 / usual(x.range30, ny)).clip(-3, 3)
    q = pd.DataFrame({k: (d["bid_" + k] + d["ask_" + k]) / 2 for k in ("open", "high", "low", "close")})
    q = q.reindex(pd.date_range(q.index[0], q.index[-1], freq="min"))
    end = T - pd.Timedelta(minutes=1)
    rng = lambda k, e, m=1: ser((q.high.rolling(k, min_periods=m).max() - q.low.rolling(k, min_periods=m).min()).reindex(e))
    step = q.close.diff()
    x["log30"], x["log240"], x["l5"] = log(x.range30), log(rng(240, end) / x.D), log(rng(5, end) / x.D)
    x["lrv"] = log(ser((step ** 2).rolling(29, min_periods=15).sum().reindex(end)) / x.D ** 2)
    x["lpath"] = log(ser(step.abs().rolling(29, min_periods=15).sum().reindex(end)) / x.D)
    x["lbars"] = log(ser((q.high - q.low).rolling(30, min_periods=15).sum().reindex(end)) / x.D)
    for h in HOURS:
        x[f"size{h}"] = log(rng(h, T + pd.Timedelta(minutes=base.DELAY + h - 1), h // 2) / x.D).where(x[f"y{h}"].notna())
        x[f"usual_size{h}"] = usual(x[f"size{h}"], ny)
    x = x[x[RAW + ["busy", "log30", "log240", "l5", "lrv", "lpath", "lbars"]].notna().all(axis=1)]
    return betas(x)


def betas(x, days=20):
    """Gold's usual response to the dollar and 10-year yield, from the previous 20 trading days only."""
    x = x.copy()
    p = pd.DataFrame(dict(uu=x.usd30 ** 2, yy=x.y10_30 ** 2, uy=x.usd30 * x.y10_30, gu=x.r30 * x.usd30, gy=x.r30 * x.y10_30, gg=x.r30 ** 2)).groupby(x.day.to_numpy()).sum()
    p = p.rolling(days).sum().shift()
    det = p.uu * p.yy - p.uy ** 2
    b = pd.DataFrame(dict(b_usd=(p.gu * p.yy - p.gy * p.uy) / det, b_y=(p.gy * p.uu - p.gu * p.uy) / det, c_usd=p.gu / (p.uu * p.gg) ** .5, c_y=p.gy / (p.yy * p.gg) ** .5))
    x = x.join(b, on="day")
    return x[x.b_usd.notna() & (x.day >= "2023-01-01")]


def derive(x, train):
    x = x.copy()
    for s in ("London", "New York"):
        x["r30_" + s] = x.r30 * (x.session == s)
    x["busy_r30"] = x.busy * x.r30
    for a, k in (("usd", "usd30"), ("y2", "y2_30"), ("y10", "y10_30")):
        x["ok_" + a] = x.r30 * (np.sign(x[k]) == -np.sign(x.r30))               # gold's move, only when the other market confirms it
    for k in (30, 240):
        x[f"gap{k}"] = x[f"r{k}"] - x.b_usd * x[f"usd{k}"] - x.b_y * x[f"y10_{k}"]
    if "gap240" not in train:
        train = train.assign(gap240=train.r240 - train.b_usd * train.usd240 - train.b_y * train.y10_240)
    x["gap_big"] = np.sign(x.gap240) * (x.gap240.abs() >= train.gap240.abs().quantile(.9))
    x["gap_size"], x["cross_size"] = np.log(x.gap240.abs() + .02), np.log(x.usd30.abs() + x.y10_30.abs() + .02)
    for c in ("usd30", "y10_30", "ok_usd", "ok_y10"):
        for s in ("London", "New York"):
            x[f"{c}_{s}"] = x[c] * (x.session == s)
    return x


def fit(tr, te, y, cols, control):
    a, b = derive(tr, tr), derive(te, tr)
    c = control + cols
    mu, sd = a[c].mean(), a[c].std().replace(0, 1)
    X, Z = (np.c_[np.ones(len(z)), ((z[c] - mu) / sd).clip(-5, 5)] for z in (a, b))
    P = np.eye(X.shape[1]) * .01 * len(X)
    P[0, 0] = 0
    w = np.linalg.solve(X.T @ X + P, X.T @ a[y].to_numpy())
    return Z @ w, X @ w


def compare(x, y, cols, control, later=None):
    """A: control only. B: control plus cols. Each quarter predicted from the others, or `later` predicted once by a frozen fit."""
    x = x[x[y].notna()]
    two = pd.Timedelta(days=2)
    if later is not None:
        parts = [(x, later[later[y].notna()].copy())]
    else:
        q = x.day.dt.to_period("Q")
        parts = [(x[(x.day < x.day[q == k].min() - two) | (x.day > x.day[q == k].max() + two)], x[q == k].copy()) for k in q.unique()]
    for tr, te in parts:
        for m, c in (("A", []), ("B", cols)):
            te["p" + m], inside = fit(tr, te, y, c, control)
            te[f"cut{m}20"] = np.quantile(np.abs(inside), .8)
        te["mean"] = tr[y].mean()
    z = pd.concat([te for _, te in parts])
    z["gain"], z["base"] = (z[y] - z.pA) ** 2 - (z[y] - z.pB) ** 2, (z[y] - z["mean"]) ** 2
    return z


def shuffled(x, y, cols, control, times, seed=11):
    """Whole days of dollar and yield moves swapped between days, clock kept. Gold and outcomes stay put."""
    r = np.random.default_rng(seed)
    t = x.pivot_table(index="day", columns="ny", values=RAW)
    out = []
    for _ in range(times):
        z = t.copy()
        z.index = r.permutation(t.index)
        z = z.stack("ny", future_stack=True).reset_index()
        z = z.rename(columns={z.columns[0]: "day"})
        k = x.drop(columns=RAW).reset_index(names="T").merge(z, on=["day", "ny"], how="left").dropna(subset=RAW).set_index("T")
        out.append(base.r2(compare(k, y, cols, control)))
    return np.array(out)


# ---------- daily, official yields ----------
D_CONTROL, D_ADD = ["g1", "g5", "g20", "g60"], ["d2", "d10", "real", "d2_5", "d10_5"]


def daily(gold, rates):
    """gold: daily candles by trading day. rates: FRED DGS2, DGS10, DFII10 by date.
    A yield dated D is published on the evening of D or the next day; it is first used at the open of the second trading day after D."""
    o, c = np.log(gold.open), np.log(gold.close)
    vol = c.diff().rolling(60).std().shift()
    r = rates.dropna()
    ch = pd.DataFrame(dict(d2=r.DGS2.diff(), d10=r.DGS10.diff(), real=r.DFII10.diff(), d2_5=r.DGS2.diff(5), d10_5=r.DGS10.diff(5)))
    x = pd.DataFrame(dict(day=gold.index, vol=vol), index=gold.index)
    for k in (1, 5, 20, 60):
        x[f"g{k}"] = (c.shift() - c.shift(1 + k)) / vol / k ** .5
    for h in (1, 5):
        x[f"y{h}"] = (o.shift(-h) - o) / vol / h ** .5
    i = r.index.searchsorted(gold.index.to_series().shift(2).fillna(pd.Timestamp("1900-01-01")), side="right") - 1
    x["dated"] = pd.DatetimeIndex(np.where(i >= 0, r.index.to_numpy()[i], np.datetime64("NaT")))
    for k in ch:
        x[k] = np.where(i >= 0, ch[k].to_numpy()[i], np.nan)
    return x.dropna(subset=D_CONTROL + D_ADD + ["dated"])


def d_compare(x, y, later=None):
    x = x[x[y].notna()]
    gap = pd.Timedelta(days=15)
    yr = x.day.dt.year
    parts = [(x, later[later[y].notna()].copy())] if later is not None else [(x[(x.day < x.day[yr == k].min() - gap) | (x.day > x.day[yr == k].max() + gap)], x[yr == k].copy()) for k in yr.unique()]
    for tr, te in parts:
        for m, c in (("A", D_CONTROL), ("B", D_CONTROL + D_ADD)):
            mu, sd = tr[c].mean(), tr[c].std()
            X, Z = (np.c_[np.ones(len(z)), ((z[c] - mu) / sd).clip(-5, 5)] for z in (tr, te))
            P = np.eye(X.shape[1]) * .01 * len(X)
            P[0, 0] = 0
            te["p" + m] = Z @ np.linalg.solve(X.T @ X + P, X.T @ tr[y].to_numpy())
        te["mean"] = tr[y].mean()
    z = pd.concat([te for _, te in parts])
    z["gain"], z["base"] = (z[y] - z.pA) ** 2 - (z[y] - z.pB) ** 2, (z[y] - z["mean"]) ** 2
    return z
