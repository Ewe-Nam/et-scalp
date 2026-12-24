"""Builds events and results for one period.   python run.py dev|val|final"""
import os, sys
import pandas as pd
from concurrent.futures import ProcessPoolExecutor
import lib
SPAN = dict(dev=("2018-02", "2021-12"), val=("2022-01", "2023-12"), final=("2024-01", "2026-12"))


def step(month, by): return (pd.Period(month.replace("_", "-"), "M") + by).strftime("%Y_%m")


def one(month):
    f = [os.path.join(lib.DATA, f"m1_{step(month, k)}.csv") for k in (-1, 0, 1)]; m = lib.prices([x for x in f[:2] if os.path.exists(x)]); full = lib.prices([x for x in f if os.path.exists(x)] if month != LAST.get(month) else f[:2])
    e = lib.events(month, m); old = {}
    for q in (step(month, -1), month):
        if os.path.exists(os.path.join(lib.DATA, "books", q + ".json.gz")): old.update({b[0]: b for b in lib.books(q)})
    o = lib.events(month, m, old); o = o[o.kind == "cluster"].assign(kind="old") if len(o) else o
    return lib.follow(pd.concat([e, o], ignore_index=True), full)


LAST = {b.replace("-", "_"): b.replace("-", "_") for _, b in SPAN.values()}                        # never read prices past the end of a period

if __name__ == "__main__":
    period = sys.argv[1]; a, b = SPAN[period]; months = [x.strftime("%Y_%m") for x in pd.period_range(a, b, freq="M")]
    missing = [x for x in months if not os.path.exists(os.path.join(lib.DATA, "books", x + ".json.gz"))]; assert not missing, missing
    with ProcessPoolExecutor(10) as p: d = pd.concat(p.map(one, months), ignore_index=True)
    d = d.sort_values(["kind", "T"]).reset_index(drop=True); d.to_pickle(os.path.join(lib.DATA, period + ".pkl")); print(period, len(d)); print(d.groupby(["year", "kind"]).size().unstack())
