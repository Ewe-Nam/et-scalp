"""python research/video-price-action/run.py     every trade and its controls -> data/research-25/<source>.pkl"""
import os, sys, zlib; from concurrent.futures import ProcessPoolExecutor
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import video as V
S = V.S; OUT = os.path.join(V.DATA, "research-25"); K = None; MATCHED = ("A", "B", "C", "A chart line", "A M15", "B M5", "C neckline", "C M15")
COST = {"zero": 0., "main": V.SLIP, "severe": V.SEVERE}


def one(r, i=None, goal_r=None):
    b = r.what[0] == "B"
    if i is None: return V.trade(K, r.i, r.side, r.units, r.atr, r.m, r.price if r.price == r.price else None, r.goal if b else None)
    f = K.F[r.m]; q = np.searchsorted(f.B, K.T[i] // (r.m * S.MIN) * r.m * S.MIN) - 1
    return V.trade(K, i, r.side, r.units, f.atr[q], r.m, goal_r=goal_r) if q >= 14 else None


def ready(src):
    global K; K = k = V.Market(S.load(src)); k.ny = S.clock(k.T, "America/New_York"); u = pd.DatetimeIndex(pd.to_datetime(k.T, unit="ms")); k.month = np.asarray(u.year * 12 + u.month); k.ok = ~k.closed() & (k.flags > 0); k.at = pd.Series(np.flatnonzero(k.ok)).groupby(k.ny[1][k.ok]).apply(np.asarray).to_dict()
    w = np.flatnonzero(k.ok); k.pool = {q: w[v] for q, v in pd.DataFrame(dict(m=k.month[w], f=k.flags[w])).groupby(["m", "f"]).indices.items()}


def block(job):
    rows, seed = job; rng = np.random.default_rng(seed); out = []
    for r in rows.itertuples(index=False):
        t = one(r); d = dict(r._asdict(), **t)
        if r.what in MATCHED:
            day = K.ny[0]; x = K.at[K.mnm[r.i]]; x = x[(abs(day[x] - day[r.i]) <= 60) & (day[x] != day[r.i])]; x = x[np.lexsort((x, abs(day[x] - day[r.i])))[:40]]
            for name, idx in (("ordinary", x), ("random", rng.choice(K.pool[(K.month[r.i], r.open)], 20))):
                c = pd.DataFrame([y for y in (one(r, int(i), t["goal_r"]) for i in idx) if y])
                for tag, z in (("", c), (" in", c[c.spread <= V.LIMIT])):
                    for e in V.EXITS: d[f"{name}{tag} g {e}"] = z["g " + e].mean(); d[f"{name}{tag} n {e}"] = (z["n " + e] - V.SLIP * z["k " + e] / z.R).mean()
        out.append(d)
    return pd.DataFrame(out)


def false(job):
    """Strategy C on levels moved to places nobody marked."""
    seeds, start, z = job; out = []
    for q in seeds:
        d = V.finish(K, V.strategy_c(K, 5, z=V.false_zones(z, np.random.default_rng(q))), 5, start)
        out += [dict(r._asdict(), **V.trade(K, r.i, r.side, r.units, r.atr, r.m), what="C false level", draw=q) for r in d.itertuples(index=False)]
    return pd.DataFrame(out)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for src in sys.argv[1:] or V.START:
        ready(src); start = pd.Timestamp(V.START[src]).value // 10**6; d, z = V.everything(K, start); d = d.sort_values(["i", "what", "side"]).reset_index(drop=True); n = 25
        with ProcessPoolExecutor(5, initializer=ready, initargs=(src,)) as p:
            f = p.map(false, [(range(q, 20, 5), start, z) for q in range(5)]); r = pd.concat(p.map(block, [(d.iloc[i::n], zlib.crc32(f"{src}{i}".encode())) for i in range(n)])); assert len(r) == len(d); r = pd.concat([r, *f]).sort_values("time")
        for e in V.EXITS:
            for c, s in COST.items(): r[f"{c} {e}"] = r["n " + e] - s * r["k " + e] / r.R
        ny = pd.DatetimeIndex(pd.to_datetime(r.time, unit="ms", utc=True)).tz_convert("America/New_York"); r["day"] = (ny + pd.Timedelta(hours=7)).strftime("%Y-%m-%d"); r["year"] = pd.to_datetime(r.time, unit="ms").dt.year; r.to_pickle(os.path.join(OUT, src + ".pkl")); print(src, "saved", len(r), flush=True)
