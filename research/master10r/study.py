"""Do free activity, spread and positioning data add anything to XAUUSD price? Rules: docs/MASTER-10R-..., section 'Rules'."""
import glob, json, os, sys
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "..", "data")
sys.path.insert(0, os.path.join(HERE, "..", "master10"))
import study as base                                                    # Master 10: bench, trades (04H fills), intervals

HOURS, WINDOW = (30, 60, 240), 30
OHLC = ("open", "high", "low", "close")
CONTROL = ["r30", "r60", "r240", "rday", "place", "range30", "trend", "r30_London", "r30_New York", "busy_r30"]
ACTIVITY = ["act_Tokyo", "act_London", "act_New York"]
ABSORB = ["exhaust", "stall"]
COMBINED = ACTIVITY + ABSORB + ["act_oanda", "mm_level", "mm_change", "oi_change"]
SETS = dict(activity=ACTIVITY, absorption=ABSORB, combined=COMBINED)
RAW = ["act", "act_o", "mm_level", "mm_change", "oi_change"]


# ---------- loading ----------
def exness():
    e = pd.concat([pd.read_pickle(f) for f in sorted(glob.glob(os.path.join(DATA, "research-10r", "min", "*.pkl")))])
    e = e[~e.index.duplicated()]
    e.insert(0, "time", e.index.as_unit("ms").asi8)
    return e


def oanda():
    o = pd.concat([pd.read_csv(os.path.join(DATA, "research-06", f + ".csv")) for f in ("dev-1m", "y25-1m")], ignore_index=True)
    o.index = pd.to_datetime(o.time, unit="ms", utc=True)
    o = o[~o.index.duplicated()].rename(columns=dict(volume="n"))
    o["spread"] = o.ask_open - o.bid_open
    return o


LATE = {"2023-01-31": "2023-02-24", "2023-02-07": "2023-03-03", "2023-02-14": "2023-03-08", "2023-02-21": "2023-03-10", "2023-02-28": "2023-03-14",
        "2023-03-07": "2023-03-16", "2023-03-14": "2023-03-21", "2025-09-30": "2025-11-19", "2025-10-07": "2025-11-21", "2025-10-14": "2025-11-25",
        "2025-10-21": "2025-12-02", "2025-10-28": "2025-12-05", "2025-11-04": "2025-12-09", "2025-11-10": "2025-12-10", "2025-11-18": "2025-12-12",
        "2025-11-25": "2025-12-15", "2025-12-02": "2025-12-17", "2025-12-09": "2025-12-19", "2025-12-16": "2025-12-23", "2025-12-23": "2025-12-29"}
UNKNOWN = (("2013-10-01", "2013-11-30"), ("2018-12-22", "2019-03-31"))   # earlier shutdowns: exact dates not collected, so not used


def positioning(rows=None):
    """One row per CFTC report. `usable`: first trading day (from 17:00 New York the evening before) allowed to know it."""
    if rows is None:
        rows = json.load(open(os.path.join(DATA, "research-10r", "cot", "gold.json")))
    d = pd.DataFrame(rows)
    r = pd.to_datetime(d.report_date_as_yyyy_mm_dd)
    f = lambda c: d[c].astype(float)
    oi = f("open_interest_all")
    net = (f("m_money_positions_long_all") - f("m_money_positions_short_all")) / oi
    com = (f("prod_merc_positions_long") + f("swap_positions_long_all") - f("prod_merc_positions_short") - f("swap__positions_short_all")) / oi
    c = pd.DataFrame(dict(report=r, oi=oi, net=net, commercial=com)).sort_values("report").reset_index(drop=True)
    c["mm_level"] = c.net.rolling(156, min_periods=104).rank(pct=True) - .5
    c["mm_change"] = c.net.diff()
    c["oi_change"] = np.log(c.oi).diff()
    known = c.report.dt.strftime("%Y-%m-%d").map(LATE)
    c["usable"] = np.maximum(c.report + pd.Timedelta(days=7), pd.to_datetime(known).fillna(pd.Timestamp("1900-01-01")) + pd.Timedelta(days=1))
    return c


# ---------- intraday ----------
def usual(v, ny):
    """Average at this clock time over the previous 20 trading days."""
    return v.groupby(ny).transform(lambda z: z.shift().rolling(20, min_periods=10).mean())


def window(s, T, k, delay=0):
    f = s.reindex(pd.date_range(s.index[0], s.index[-1], freq="min"))
    return f.rolling(k, min_periods=1).sum().reindex(T - pd.Timedelta(minutes=1 + delay)).to_numpy()


def table(d, other, cot, delay=0):
    """One row per half-hour decision. d supplies prices and activity, other supplies the second broker's activity and spread."""
    x = base.bench(d).copy()
    T, ny = x.index, x.ny.to_numpy()
    ser = lambda v: pd.Series(np.asarray(v, float), index=T)
    log = lambda v: np.log(v.where(v > 0))
    for name, s in (("act", d.n), ("act_o", other.n)):
        v = ser(window(s, T, WINDOW, delay))
        x[name] = log(v / usual(v, ny)).clip(-3, 3)
    v = ser(window(d.n, T, 240, delay))
    x["act240"] = log(v / usual(v, ny)).clip(-3, 3)
    x["busy"] = log(x.range30 / usual(x.range30, ny)).clip(-3, 3)
    q = pd.DataFrame({k: (d["bid_" + k] + d["ask_" + k]) / 2 for k in ("high", "low")})
    q = q.reindex(pd.date_range(q.index[0], q.index[-1], freq="min"))
    back = lambda k: ser((q.high.rolling(k, min_periods=1).max() - q.low.rolling(k, min_periods=1).min()).reindex(T - pd.Timedelta(minutes=1)))
    x["log30"], x["log240"] = log(x.range30), log(back(240) / x.D)
    for h in HOURS:
        r = (q.high.rolling(h, min_periods=h // 2).max() - q.low.rolling(h, min_periods=h // 2).min()).reindex(T + pd.Timedelta(minutes=base.DELAY + h - 1)).to_numpy()
        x[f"size{h}"] = log(ser(r) / x.D).where(x[f"y{h}"].notna())
        # the usual size at this clock time; the previous day's window ended long before now
        x[f"usual_size{h}"] = usual(x[f"size{h}"], ny)
    sp, one = window(other.spread, T, WINDOW), window(other.spread * 0 + 1, T, WINDOW)
    x["cost_now"] = log(ser(sp / one))
    x["cost_usual"] = usual(x.cost_now, ny)
    nx = T + pd.Timedelta(minutes=WINDOW + 1)
    x["cost_next"] = log(ser(window(other.spread, nx, WINDOW) / window(other.spread * 0 + 1, nx, WINDOW)))
    if cot is not None:
        c = cot.dropna(subset=["mm_level"]).sort_values("usable").drop_duplicates("usable", keep="last")
        i = np.searchsorted(c.usable.to_numpy("datetime64[ns]"), x.day.to_numpy("datetime64[ns]"), side="right") - 1
        for k in ("mm_level", "mm_change", "oi_change"):
            x[k] = c[k].to_numpy()[i]
    need = ["act", "act_o", "act240", "busy", "log30", "log240", "cost_now", "cost_usual"] + (["mm_level", "mm_change", "oi_change"] if cot is not None else [])
    return x[x[need].notna().all(axis=1) & (x.day >= "2023-01-01")]


def derive(x, train):
    """Everything built from raw activity. Cut-offs come from the training rows only."""
    x = x.copy()
    for s in ("London", "New York"):
        x["r30_" + s] = x.r30 * (x.session == s)
    x["busy_r30"] = x.busy * x.r30
    for s in ("Tokyo", "London", "New York"):
        x["act_" + s] = x.act * x.r30 * (x.session == s)
    x["act_oanda"] = x.act_o * x.r30
    flag = (x.act >= train.act.quantile(.8)) & (x.r30.abs() <= train.r30.abs().quantile(.4))
    x["exhaust"], x["stall"] = np.sign(x.r240) * flag, np.sign(x.r30) * flag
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


def compare(x, y, cols, control=CONTROL, later=None):
    """A: control only. B: control plus cols. Without `later`, each quarter is predicted from the others; with it, x is frozen."""
    x = x[x[y].notna()]
    if later is not None:
        parts = [(x, later[later[y].notna()].copy())]
    else:
        q = x.day.dt.to_period("Q")
        two = pd.Timedelta(days=2)
        parts = [(x[(x.day < x.day[q == k].min() - two) | (x.day > x.day[q == k].max() + two)], x[q == k].copy()) for k in q.unique()]
    for tr, te in parts:
        for m, c in (("A", []), ("B", cols)):
            te["p" + m], inside = fit(tr, te, y, c, control)
            te[f"cut{m}20"] = np.quantile(np.abs(inside), .8)
        te["mean"] = tr[y].mean()
    z = pd.concat([te for _, te in parts])
    z["gain"] = (z[y] - z.pA) ** 2 - (z[y] - z.pB) ** 2
    z["base"] = (z[y] - z["mean"]) ** 2
    return z


def shuffled(x, y, cols, times, seed=10):
    """Whole days of the added data swapped between days, clock kept. Prices and outcomes stay put."""
    r = np.random.default_rng(seed)
    t = x.pivot_table(index="day", columns="ny", values=RAW)
    out = []
    for _ in range(times):
        z = t.copy()
        z.index = r.permutation(t.index)
        z = z.stack("ny", future_stack=True).reset_index()
        z = z.rename(columns={z.columns[0]: "day"})
        k = x.drop(columns=RAW).reset_index(names="T").merge(z, on=["day", "ny"], how="left").dropna(subset=RAW).set_index("T")
        out.append(base.r2(compare(k, y, cols)))
    return np.array(out)


# ---------- weekly ----------
W_CONTROL = ["w5", "w20", "w60", "w250"]
W_SETS = dict(open_interest=["oi_change", "oi_move"], positioning=["mm_level", "mm_change", "mm_extreme"], both=["oi_change", "oi_move", "mm_level", "mm_change", "mm_extreme"])


def daily():
    d = pd.read_csv(os.path.join(DATA, "research-10r", "daily.csv"))
    t = pd.to_datetime(d.time, utc=True)
    d.index = (t.dt.tz_convert("America/New_York").dt.tz_localize(None) + pd.Timedelta(hours=7)).dt.normalize()
    return d[(d.index.dayofweek < 5) & (d.volume > 0)]


def weekly(d, cot):
    """One decision per report, at the open of the first trading day allowed to know it."""
    o, c = np.log(d.open), np.log(d.close)
    vol = c.diff().rolling(60).std().shift()
    rows = []
    for z in cot.dropna(subset=["mm_level"]).sort_values("usable").drop_duplicates("usable", keep="last").itertuples():
        if any(pd.Timestamp(a) <= z.report <= pd.Timestamp(b) for a, b in UNKNOWN):
            continue
        i = d.index.searchsorted(z.usable)
        if i < 252 or i >= len(d) or (d.index[i] - z.usable).days > 3:
            continue
        v = vol.iloc[i]
        r = dict(day=d.index[i], report=z.report, vol=v, oi_change=z.oi_change, mm_level=z.mm_level, mm_change=z.mm_change, mm_extreme=float(np.sign(z.mm_level) * (abs(z.mm_level) >= .4)))
        for k in (5, 20, 60, 250):
            r[f"w{k}"] = (c.iloc[i - 1] - c.iloc[i - 1 - k]) / v / k ** .5
        r["oi_move"] = z.oi_change * r["w5"]
        for h in (5, 20):
            r[f"y{h}"] = (o.iloc[i + h] - o.iloc[i]) / v / h ** .5 if i + h < len(d) else np.nan
        rows.append(r)
    return pd.DataFrame(rows).set_index("day", drop=False).rename_axis(None)


def w_compare(x, y, cols, later=None):
    """Same idea on weekly rows: each year predicted from the others, 45 days apart."""
    x = x[x[y].notna()]
    gap = pd.Timedelta(days=45)
    if later is not None:
        parts = [(x, later[later[y].notna()].copy())]
    else:
        parts = [(x[(x.day < x.day[x.day.dt.year == k].min() - gap) | (x.day > x.day[x.day.dt.year == k].max() + gap)], x[x.day.dt.year == k].copy()) for k in x.day.dt.year.unique()]
    for tr, te in parts:
        for m, c in (("A", W_CONTROL), ("B", W_CONTROL + cols)):
            mu, sd = tr[c].mean(), tr[c].std().replace(0, 1)
            X, Z = (np.c_[np.ones(len(z)), ((z[c] - mu) / sd).clip(-5, 5)] for z in (tr, te))
            P = np.eye(X.shape[1]) * .05 * len(X)
            P[0, 0] = 0
            te["p" + m] = Z @ np.linalg.solve(X.T @ X + P, X.T @ tr[y].to_numpy())
        te["mean"] = tr[y].mean()
    z = pd.concat([te for _, te in parts])
    z["gain"], z["base"] = (z[y] - z.pA) ** 2 - (z[y] - z.pB) ** 2, (z[y] - z["mean"]) ** 2
    return z
