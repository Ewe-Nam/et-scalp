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


if __name__ == "__main__":
    {"count": count}[sys.argv[1]]()
