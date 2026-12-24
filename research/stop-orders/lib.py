"""Events, matching, trades and statistics exactly as PROTOCOL.md states them. Times are ms since 1970, UTC."""
import glob, gzip, json, os
import numpy as np, pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__)); DATA = os.path.join(HERE, "..", "..", "data", "research-21"); MIN = 60_000
SLIP, HOLDS, MAIN, NEAR, FAR, LEAST = 0.05, (15, 60, 240), 60, .0005, .005, 5


def books(month): return json.loads(gzip.open(os.path.join(DATA, "books", month + ".json.gz")).read())


def prices(files):
    d = pd.concat([pd.read_csv(f) for f in files]).drop_duplicates("time").sort_values("time").set_index("time")
    for k in ("open", "high", "low", "close"): d[k] = (d["bid_" + k] + d["ask_" + k]) / 2
    return d


def levels(book, p0):
    """Every price level 0.05% to 0.5% from p0, with its kind. p0 is the midpoint when the book becomes usable."""
    t, p, width, _, b = book; a = np.array(b, float)
    if len(a) < 50: return None
    unit = a[:, 1:][a[:, 1:] > 0].min(); buy, sell = np.round(a[:, 1] / unit), np.round(a[:, 2] / unit); up = a[:, 0] > p0
    at = np.where(up, a[:, 0], a[:, 0] + width); d = np.where(up, at / p0 - 1, 1 - at / p0)       # a level is met at its near edge
    stop, limit = np.where(up, buy, sell), np.where(up, sell, buy); near = np.abs(a[:, 0] / p0 - 1) <= .01
    if near.sum() < 10: return None
    us, ul = max(np.median(stop[near]), 1), max(np.median(limit[near]), 1); x = pd.DataFrame(dict(at=at, up=up, d=d, stop=stop, limit=limit, width=width))
    x["cluster"] = (stop >= LEAST) & (stop >= 3 * us); x["heavy"] = (limit >= LEAST) & (limit >= 3 * ul) & ~x.cluster
    busy = (x.cluster | x.heavy).values; beside = busy | np.r_[busy[1:], False] | np.r_[False, busy[:-1]]
    x["plain"] = ~beside & (stop < 2 * us); five = np.minimum(a[:, 0] % 5, 5 - a[:, 0] % 5) < width / 2 + 1e-9; x["round"] = x.plain & five
    return x[(d >= NEAR) & (d <= FAR)]


KINDS = ("cluster", "heavy", "plain", "round")


def events(month, m, old=None):
    """First touch of each kind of level while each book is the newest usable one. old: books by time, to use one from a week earlier instead."""
    T = m.index.values; O, H, L = m.open.values, m.high.values, m.low.values; out = []
    for bk in books(month):
        use = bk[0] + 2 * MIN; i = np.searchsorted(T, use); j = np.searchsorted(T, use + 20 * MIN)
        if j - i < 15 or T[i] != use: continue
        ny = pd.Timestamp(use, unit="ms", tz="UTC").tz_convert("America/New_York"); clock = ny.hour * 60 + ny.minute
        if 15 * 60 + 30 <= clock < 19 * 60: continue
        p0 = O[i]; src = bk
        if old is not None:
            src = old.get(bk[0] - 7 * 1440 * MIN)
            if src is None: continue
            f = p0 / src[1]; src = [src[0], p0, src[2] * f, src[3], [[z[0] * f, z[1], z[2]] for z in src[4]]]
        x = levels(src, p0)
        if x is None or not len(x): continue
        hi, lo = np.maximum.accumulate(H[i:j]), np.minimum.accumulate(L[i:j]); at, up = x["at"].values, x.up.values
        k = np.where(up, np.searchsorted(hi, at), np.searchsorted(-lo, -at)); live = k < j - i
        if not live.any(): continue
        done = set()
        for kind in KINDS:
            q = np.flatnonzero(live & x[kind].values)
            if not len(q): continue
            z = q[np.lexsort((x.d.values[q], k[q]))[0]]
            if kind in ("plain", "round") and (k[z], up[z]) in done: continue                      # that minute also met a busy level
            if kind in ("cluster", "heavy"): done.add((k[z], up[z]))
            out.append(dict(kind=kind, book=bk[0], T=int(T[i + k[z]]), side=1 if up[z] else -1, at=at[z], p0=p0, d=x.d.values[z], wait=int(k[z]) + 1, stops=x.stop.values[z], limits=x.limit.values[z], tail=x.stop.values[z] / max(np.median(x.stop), 1)))
    return pd.DataFrame(out)


def spaced(e, gap=60):
    keep, last = [], -10**15
    for i, t in enumerate(e["T"].values):
        if t - last >= gap * MIN: keep.append(i); last = t
    return e.iloc[keep]


def follow(e, m):
    """Enter at the first quote of the minute after the touch. Adds results in basis points of the entry price, and in R."""
    T = m.index.values; ny = pd.DatetimeIndex(pd.to_datetime(T, unit="ms", utc=True)).tz_convert("America/New_York"); clock = np.asarray(ny.hour * 60 + ny.minute)
    v = {k: m[k].values for k in ("open", "high", "low", "close", "bid_open", "bid_high", "bid_low", "ask_open", "ask_high", "ask_low")}
    r1 = np.r_[0, np.diff(np.log(v["close"]))]; vol = pd.Series(r1).rolling(60).std().values * 1e4; out = []
    for r in e.itertuples():
        i = np.searchsorted(T, r.T) + 1; b = np.searchsorted(T, r.T - (r.wait - 1) * MIN)            # b: the minute the book became usable
        if i >= len(T) or T[i] != r.T + MIN or b < 121 or T[b - 61] < T[b] - 70 * MIN or not vol[b - 1] > 0: continue
        s = r.side; ent, ex, bad = ("ask_open", "bid_open", "bid_low") if s == 1 else ("bid_open", "ask_open", "ask_high")
        q = v[ent][i]; price = q + s * SLIP; room = max(abs(r.at - r.p0), .0015 * q); stop = v[ex][i] - s * room; R = s * (price - stop); mid = v["open"][i]
        d = dict(e=r.Index, entry=int(T[i]), R=R / price * 1e4, spread=(v["ask_open"][i] - v["bid_open"][i]) / price * 1e4, vol=vol[b - 1], ran=s * (v["open"][b] / v["open"][b - 60] - 1) * 1e4,
                 speed=(v["high"][i - 1] - v["low"][i - 1]) / v["open"][i - 1] * 1e4 / vol[b - 1], over=s * (mid - r.at) / price * 1e4)
        for h in HOLDS:
            j = np.searchsorted(T, T[i] + h * MIN); ok = j < len(T) and T[j] <= T[i] + (h + 5) * MIN and clock[i] + h < (17 * 60 if clock[i] < 17 * 60 else 41 * 60)
            if not ok: d[f"g{h}"] = d[f"n{h}"] = np.nan; continue
            d[f"g{h}"] = s * (v["open"][j] / mid - 1) * 1e4; w = v[bad][i:j]; hit = np.flatnonzero(s * (w - stop) <= 0)
            if len(hit): z = i + hit[0]; out_at = stop if z == i or s * (v[ex][z] - stop) > 0 else v[ex][z]
            else: out_at = v[ex][j]
            d[f"n{h}"] = s * (out_at - price) / price * 1e4 - SLIP / price * 1e4; d[f"s{h}"] = bool(len(hit))
            if h == MAIN: x = v["open"][i:j + 1]; d["best"], d["worst"] = max(0, (s * (x / mid - 1)).max()) * 1e4, min(0, (s * (x / mid - 1)).min()) * 1e4
        out.append(d)
    f = pd.DataFrame(out).set_index("e"); f = e.join(f, how="inner"); f = f[np.isfinite(f.g60)].copy(); f["r60"] = f.n60 / f.R
    n = pd.DatetimeIndex(pd.to_datetime(f.entry, unit="ms", utc=True)); c = np.asarray(n.tz_convert("America/New_York").hour); f["session"] = np.where((c >= 19) | (c < 3), 0, np.where(c < 8, 1, 2)); f["quarter"] = np.asarray(n.year * 4 + n.quarter); f["year"] = np.asarray(n.year); return f


def match(a, pool, k=3):
    """For each row of a, the k most alike rows of pool from the same quarter, side and session. Returns pool rows and which row of a each belongs to."""
    def z(f): return np.c_[np.log(f.d), np.log(f.wait), np.log(f.vol), np.log(f.speed.clip(lower=.1)), (f.ran / f.vol / 8).clip(-3, 3)]
    P = z(pool); mu, sd = P.mean(0), P.std(0); P = (P - mu) / sd; A = (z(a) - mu) / sd; groups = pool.reset_index(drop=True).groupby(["quarter", "side", "session"]).indices; pick, who = [], []
    for i, key in enumerate(zip(a.quarter, a.side, a.session)):
        g = groups.get(key)
        if g is None or len(g) < k: continue
        o = g[np.argpartition(((P[g] - A[i]) ** 2).sum(1), k - 1)[:k]]; pick += list(o); who += [i] * k
    return pool.iloc[pick], np.array(who)


def boot(sets, n=4000, seed=1, level=95):
    """Mean of each (entry time, values, sign) set, whole days resampled together, and the signed sum."""
    rng = np.random.default_rng(seed); parts = []
    for t, v, sign in sets:
        v = np.asarray(v, float); g = np.isfinite(v); parts.append((pd.DataFrame(dict(x=v[g], d=np.asarray(t)[g] // (1440 * MIN))).groupby("d").x.agg(["sum", "size"]), sign))
    days = sorted(set().union(*[p.index for p, _ in parts])); w = rng.multinomial(len(days), np.full(len(days), 1 / len(days)), n); est, sim = 0, 0
    for p, sign in parts:
        a = p.reindex(days, fill_value=0).values.astype(float); est += sign * a[:, 0].sum() / a[:, 1].sum(); sim = sim + sign * (w @ a[:, 0]) / (w @ a[:, 1])
    return est, *np.percentile(sim, [(100 - level) / 2, 100 - (100 - level) / 2])


def against(a, pool, col="g60", level=95):
    """Mean of a minus the mean of its matched controls, using only rows of a that have controls."""
    c, who = match(a, pool); b = a.iloc[np.unique(who)]; return boot([(b.entry, b[col], 1), (c.entry, c[col], -1)], level=level), len(b), c


def fresh(pool, a):
    """Controls whose touch is not within the 60 minutes after a cluster touch. Uses only what was known at the control's own touch."""
    t = np.sort(a["T"].values); i = np.searchsorted(t, pool["T"].values, "right") - 1; return pool[(i < 0) | (pool["T"].values - t[np.maximum(i, 0)] >= 60 * MIN)]
