"""Master 19.1. How much do the event counts move if the measure is computed differently? Counts only.   python sense.py"""
import glob, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "stop-orders")); import lib
REAL = lib.books; lib.KINDS = ("cluster",)


def filled(b):
    have = {round(z[0] / b[2]): z for z in b[4]}; k = range(min(have), max(have) + 1); return [*b[:4], [have.get(i, [i * b[2], 0, 0]) for i in k]]


def noisy(b): r = np.random.default_rng(b[0] // 1000); return [*b[:4], [[z[0]] + [max(0, v + r.uniform(-5e-5, 5e-5)) if v > 0 else 0 for v in z[1:]] for z in b[4]]]


def dropped(b): r = np.random.default_rng(b[0] // 1000); return [*b[:4], [z for z in b[4] if r.random() > .05]]


def share(b):
    a = np.array(b[4]); u = a[:, 1:][a[:, 1:] > 0].min(); n = 100 / u; return [*b[:4], [[z[0], *(np.round(v / u) * u if np.round(v / u) * 2200 / n >= 5 else min(v, 4 * u) for v in z[1:])] for z in b[4]]]


CASES = {"as used": lambda b: b, "empty levels counted as zero": filled, "shares moved within rounding": noisy, "5% of levels deleted at random": dropped, "5 units per 2,200 in the book": share}


def one(m):
    a = pd.Period(m.replace("_", "-"), "M"); f = [os.path.join(lib.DATA, f"m1_{(a + k).strftime('%Y_%m')}.csv") for k in (-1, 0)]; q = lib.prices([x for x in f if os.path.exists(x)]); bk = REAL(m); out = {}
    for n, g in CASES.items(): lib.books = lambda _: [g(b) for b in bk]; out[n] = lib.events(m, q)
    n = [100 / min(v for z in b[4] for v in z[1:] if v > 0) for b in bk]; return m, out, np.median(n), np.median([b[2] for b in bk])


if __name__ == "__main__":
    ms = [os.path.basename(f)[:7] for f in sorted(glob.glob(os.path.join(lib.DATA, "books", "*.gz")))][::4]                 # every fourth month keeps this to a minute
    with ProcessPoolExecutor(12) as p: R = list(p.map(one, ms))
    base = pd.concat([r[1]["as used"] for r in R]); k = lambda e: set(zip(e["T"], e.side)); print("months", len(ms), ms[0], "to", ms[-1])
    for n in CASES: e = pd.concat([r[1][n] for r in R]); print(f"{n:34s} touches {len(e)}  spaced {len(lib.spaced(e))}  same as used {len(k(e) & k(base)) / len(k(base)) * 100:.1f}%")
    print("orders in the book and level width by month:", {r[0]: (int(r[2]), r[3]) for r in R})
