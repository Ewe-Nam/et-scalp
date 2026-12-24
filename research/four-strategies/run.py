"""python research/four-strategies/run.py count|exness|oanda|oanda2026     writes data/research-18/<name>.pkl"""
import os, sys, time, zipfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "master10r")]
import lib
D = os.path.join(HERE, "..", "..", "data"); OUT = os.path.join(D, "research-18")
ms = lambda i: pd.DatetimeIndex(i).as_unit("ms").asi8
YEARS = [f"{y}_{m:02d}" for y in (2023, 2024, 2025) for m in range(1, 13)]


def exness_minutes():
    m = pd.concat([pd.read_pickle(os.path.join(D, "research-10r", "min", k + ".pkl")) for k in ["2022_12"] + YEARS])
    m.index = ms(m.index); return m[~m.index.duplicated()]


def oanda_minutes(hi):
    cols = ["time", "volume"] + [f"{a}_{b}" for a in ("bid", "ask") for b in ("open", "high", "low", "close")]
    m = pd.read_csv(os.path.join(D, "history", "XAUUSD-1m.csv"), usecols=cols).set_index("time").rename(columns={"volume": "n"})
    return m[m.index < pd.Timestamp(hi).value // 10**6]


def count():
    for name, m in (("exness", exness_minutes()), ("oanda", oanda_minutes("2026-01-01"))):
        t = time.time(); S = lib.signals(lib.bars(m)); y = lambda q: pd.to_datetime(q["T"], unit="ms").dt.year.value_counts()
        print(name, round(time.time() - t), "s"); print(pd.DataFrame({k: y(q) for k, q in S.items()}).T.fillna(0).astype(int).to_string())


def job(a):
    src, month, b, S, m = a
    if src == "exness":
        import exness as ex
        z = zipfile.ZipFile(os.path.join(D, "research-10r", "ex", f"x_{month}.zip"))
        k, _ = ex.clean(pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"]))
        got = (ms(k.t), k.bid.values, k.ask.values, None); quotes = lambda s: got
    else:
        quotes = lib.minute_quotes(m)
    return month, *lib.study(b, S, quotes, int(month.replace("_", "")))


def main(what):
    t0 = time.time(); months = YEARS if what != "oanda2026" else [f"2026_{k:02d}" for k in range(1, 13)]
    m = exness_minutes() if what == "exness" else oanda_minutes("2026-01-01" if what == "oanda" else "2026-12-19")
    b = lib.bars(m); S = lib.signals(b); jobs = []
    for k in months:
        a = pd.Timestamp(k.replace("_", "-") + "-01"); lo, hi = a.value // 10**6, (a + pd.offsets.MonthBegin()).value // 10**6
        cut = lambda d: d[(d["T"] > lo) & (d["T"] <= hi)]
        jobs.append((what, k, cut(b), {n: cut(q) for n, q in S.items()}, None if what == "exness" else m[(m.index >= lo) & (m.index < hi)]))
    if what == "exness": jobs.sort(key=lambda j: -os.path.getsize(os.path.join(D, "research-10r", "ex", f"x_{j[1]}.zip")))
    with ProcessPoolExecutor(8) as p: got = sorted(p.map(job, jobs), key=lambda r: r[0])
    R = {n: pd.concat([g[1][n] for g in got if n in g[1]], ignore_index=True) for n in got[0][1]}; N = {g[0]: g[2] for g in got}
    pd.to_pickle((R, N), os.path.join(OUT, what + ".pkl")); print(what, "done", round(time.time() - t0), "s")


if __name__ == "__main__":
    count() if sys.argv[1] == "count" else main(sys.argv[1])
