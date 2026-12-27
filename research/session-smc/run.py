"""python research/session-smc/run.py     every trade and its baselines -> data/research-22/<source>.pkl"""
import os, sys, zlib; from concurrent.futures import ProcessPoolExecutor
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import lib as S
from count import START
OUT = os.path.join(S.DATA, "research-22"); K = None


def ordinary(k, r):
    """Minutes at the same New York clock time on the 40 nearest other weekdays within 60 days."""
    day, m, _ = k.ny; x = np.flatnonzero((m == m[r.i]) & (abs(day - day[r.i]) <= 60) & (day != day[r.i]) & (k.ny[2] < 5))
    return x[np.lexsort((x, abs(day[x] - day[r.i])))[:40]]


def random(k, r, rng):
    x = k.pool[(k.month[r.i], r.session)]; return rng.choice(x, 20)


def controls(k, r, base, idx):
    a = []
    for i in idx:
        q = S.risk(k, int(i), r.side, k.v["open"][i])
        if q is not None and np.isfinite(q["atr"]): a.append(S.trade(k, int(i), r.side, r.units, q["atr"], q["bar"], goal=base["goal"]))
    return pd.DataFrame(a)


def block(job):
    rows, seed = job; rng = np.random.default_rng(seed); out = []
    for r in rows.itertuples():
        t = S.trade(K, r.i, r.side, r.units, r.atr, r.bar); d = dict(r._asdict(), **t)
        if r.what == "full":
            for name, idx in (("k1", ordinary(K, r)), ("k3", random(K, r, rng))):
                c = controls(K, r, t, idx)
                for tag, z in (("", c), (" in", c[c.spread <= S.LIMIT] if len(c) else c)):
                    d[f"{name}{tag} size"] = len(z)
                    for e in S.EXITS:
                        for g in "ng": d[f"{name}{tag} {g} {e}"] = z[f"{g} {e}"].mean() if len(z) else np.nan
        out.append(d)
    return pd.DataFrame(out)


def ready(src):
    global K; K = k = S.Market(S.load(src)); k.ny = S.clock(k.T, "America/New_York"); n = pd.DatetimeIndex(pd.to_datetime(k.T, unit="ms")); k.month = np.asarray(n.year * 12 + n.month)
    b = np.searchsorted(k.B, k.T // (5 * S.MIN) * 5 * S.MIN); s = k.session[b]; ok = ~((k.ny[1] >= 945) & (k.ny[1] < 1080)) & (b >= 20); g = pd.DataFrame(dict(m=k.month, s=s))[ok & (s != "")].groupby(["m", "s"]).indices; w = np.flatnonzero(ok & (s != "")); k.pool = {q: w[v] for q, v in g.items()}


def whole(src, workers=12):
    ready(src); d = S.setups(K, pd.Timestamp(START[src]).value // 10**6)
    parts = [d[d.what != "full"].iloc[i::4] for i in range(4)] + [d[d.what == "full"].iloc[i::workers * 3] for i in range(workers * 3)]
    return d, [(p, zlib.crc32(f"{src}{i}".encode())) for i, p in enumerate(parts)]


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for src in sys.argv[1:] or START:
        d, jobs = whole(src)
        with ProcessPoolExecutor(5, initializer=ready, initargs=(src,)) as p: r = pd.concat(p.map(block, jobs)).sort_values("time")
        assert len(r) == len(d); n = pd.DatetimeIndex(pd.to_datetime(r.time, unit="ms", utc=True)).tz_convert("America/New_York"); r["day"] = (n + pd.Timedelta(hours=7)).strftime("%Y-%m-%d"); u = pd.to_datetime(r.time, unit="ms"); r["year"], r["month"] = u.dt.year, u.dt.month
        r.drop(columns="Index").to_pickle(os.path.join(OUT, src + ".pkl")); print(src, "saved", len(r), flush=True)
