"""Master 19.1. Are published shares whole multiples of one step, and is that step one order?   python units.py"""
import glob, json, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "stop-orders")); import lib
D9 = os.path.join(lib.DATA, "..", "research-09")


def offgrid(v, u): r = v / u; return np.abs(r - np.round(r)) * u                                  # distance from a whole multiple, in percentage points


def full(name):
    R = []
    for r in json.load(open(os.path.join(D9, name + ".json"))):
        if not r.get("b") or not r["p"]: continue
        a = np.array(r["b"], float); v = a[:, 1:][a[:, 1:] > 0]; u = v.min(); near = np.abs(a[:, 0] / r["p"] - 1) <= .03; w = a[near][:, 1:]; k = np.round(v / u); N = k.sum(); fine = 100 / N if N else np.nan
        small = v / u <= 20; other = u * .77; R.append(dict(week=r["t"][:7], total=v.sum(), one_over=100 / u, counted=N, gap=N / (100 / u) - 1, on=np.mean(offgrid(v, fine) <= 1.01e-4), on_small=np.mean(offgrid(v[small], fine) <= 1.01e-4), wrong=np.mean(offgrid(v[small], other) <= 1.01e-4), ones=np.mean(k == 1), odd=np.mean(k % 2 == 1), window=w[w > 0].min() / u if (w > 0).any() else np.nan, zero=np.mean((a[:, 1] == 0) & (a[:, 2] == 0)), holes=np.mean(np.diff(np.sort(a[near][:, 0])) > np.median(np.diff(np.sort(a[near][:, 0]))) * 1.5) if near.sum() > 3 else np.nan))
    d = pd.DataFrame(R); print("\n" + name, len(d), "full books"); print(d.groupby("week").median().round(4).to_string()); print("counted total within 1%% of 1/step: %.1f%% | step in the 3%% window equals the full-book step: %.1f%% | largest gap %.3f" % (np.mean(abs(d.gap) < .01) * 100, np.mean(abs(d.window - 1) < .02) * 100, abs(d.gap).max()))


def month(m):
    R = []
    for b in lib.books(m):
        a = np.array(b[4], float); v = a[:, 1:][a[:, 1:] > 0]
        if len(a) < 50: continue
        u = v.min(); s = v[v / u <= 20]; k = np.round(s / u); w = b[2]; g = np.diff(np.sort(a[:, 0])); R.append((b[0], 100 / u, np.mean(offgrid(s, u) <= np.maximum(2e-4, k * 1e-4)), np.mean(k % 2 == 1), np.mean(k == 1), np.mean(g > w * 1.5), np.mean(np.abs(v * 1e4 - np.round(v * 1e4)) < 1e-6)))
    return R


if __name__ == "__main__":
    for n in ("orderBook", "positionBook"): full(n)
    ms = [os.path.basename(f)[:7] for f in sorted(glob.glob(os.path.join(lib.DATA, "books", "*.gz")))]
    with ProcessPoolExecutor(10) as p: d = pd.DataFrame([x for r in p.map(month, ms) for x in r], columns="t total on odd ones holes four".split())
    d["year"] = pd.to_datetime(d.t, unit="ms").dt.year; j = (d.total / d.total.shift(1)); d["jump"] = (abs(np.log(j)) > np.log(1.5)) & (d.t.diff() == 20 * lib.MIN)
    print("\n2018-2021 saved books"); print(d.groupby("year")[["total", "on", "odd", "ones", "holes", "four", "jump"]].agg(dict(total="median", on="mean", odd="mean", ones="mean", holes="mean", four="mean", jump="mean")).round(4).to_string())
