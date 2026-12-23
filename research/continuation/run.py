"""python research/continuation/run.py exness|oanda|oanda2026     writes data/research-17/<name>.pkl"""
import os, sys, time, zipfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "master10r")]
import lib
import exness as ex
D = os.path.join(HERE, "..", "..", "data"); OUT = os.path.join(D, "research-17")
ms = lambda i: pd.DatetimeIndex(i).as_unit("ms").asi8


def exness_bars():
    keys = ["2022_12"] + [f"{y}_{m:02d}" for y in (2023, 2024, 2025) for m in range(1, 13)]
    m = pd.concat([pd.read_pickle(os.path.join(D, "research-10r", "min", k + ".pkl")) for k in keys])
    m.index = ms(m.index)
    return lib.bars(m[~m.index.duplicated()])


def exness(a):
    month, b = a
    assert month[:4] in ("2023", "2024", "2025")
    z = zipfile.ZipFile(os.path.join(D, "research-10r", "ex", f"x_{month}.zip"))
    k, _ = ex.clean(pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"]))
    t, bid, ask = ms(k.t), k.bid.values, k.ask.values; mid = (bid + ask) / 2
    lo = pd.Timestamp(month.replace("_", "-") + "-01").value // 10**6
    q = lib.setups(b); mine = lambda d: d[(d["T"] >= lo) & (d["T"] <= t[-1])]
    q = mine(q); R, N = {}, {}

    def go(name, s, n=None, **k):
        keep, idx, c, missed = lib.fill_ticks(t, mid, s, **k)
        R[name] = lib.score_ticks(t, bid, ask, mid, s, keep, idx)
        N[name] = {**(n or {}), "signals": len(s), **c, "filled": len(R[name]), "no_exit_5m": int(R[name].m5.isna().sum()) if len(R[name]) else 0}
        return missed
    for v, o in lib.VERSIONS.items():
        s, n = lib.select(b, q, **o)
        missed = go(v, s, n, confirm=o.get("confirm", True))
        if v == "P":
            P = s; late = s.iloc[missed].drop(columns="trigger"); late = late.assign(T=late["T"] + 30_000)
    go("D3", P, delay=3000); go("D5", P, delay=5000); go("MISS", late, confirm=False, delay=0)
    go("B3", *lib.select(b, q, aligned=False))
    go("B2", mine(lib.m5_only(b)), confirm=False)
    go("B1", lib.random_like(mine(b), R["P"], np.random.default_rng(int(month.replace("_", "")))), confirm=False)
    return month, R, N


def oanda(lo, hi):
    cols = ["time"] + [f"{a}_{b}" for a in ("bid", "ask") for b in ("open", "high", "low", "close")]
    m = pd.read_csv(os.path.join(D, "history", "XAUUSD-1m.csv"), usecols=cols).set_index("time")
    m = m[m.index < pd.Timestamp(hi).value // 10**6]
    b = lib.bars(m); lo = pd.Timestamp(lo).value // 10**6; q = lib.setups(b); mine = lambda d: d[d["T"] >= lo]; q = mine(q); R, N = {}, {}
    def go(name, s, n=None):
        R[name] = lib.score_minutes(m, s); N[name] = {**(n or {}), "signals": len(s), "filled": len(R[name]), "no_exit_5m": int(R[name].m5.isna().sum())}
    for v, o in lib.VERSIONS.items():
        if v != "V5": go(v, *lib.select(b, q, **o))
    go("B3", *lib.select(b, q, aligned=False)); go("B2", mine(lib.m5_only(b)))
    go("B1", lib.random_like(mine(b), R["P"], np.random.default_rng(17)))
    return R, N


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True); what, t0 = sys.argv[1], time.time()
    if what == "exness":
        b = exness_bars(); keys = sys.argv[2:] or [f"{y}_{m:02d}" for y in (2023, 2024, 2025) for m in range(1, 13)]
        keys.sort(key=lambda k: -os.path.getsize(os.path.join(D, "research-10r", "ex", f"x_{k}.zip")))
        with ProcessPoolExecutor(8) as p:
            got = sorted(p.map(exness, [(k, b) for k in keys]), key=lambda r: r[0])
        R = {v: pd.concat([r[1][v] for r in got], ignore_index=True) for v in got[0][1]}; N = {r[0]: r[2] for r in got}
    else:
        R, N = oanda("2023-01-01", "2026-01-01") if what == "oanda" else oanda("2026-01-01", "2026-12-19")
    pd.to_pickle((R, N), os.path.join(OUT, what + ".pkl"))
    print(what, "done", round(time.time() - t0), "s")                # counts and results are read by report.py
