"""Shape of each burst before it is known, and ordinary movement. Added after the main results; description only."""
import os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import lib, run
from report import sessions


def one(month):
    s, x, ok = lib.grid(*run.ticks(month)); out = []; live = ok & (s % 86400 * 1000 < lib.SHUT); move = {}; hours = pd.Series(np.flatnonzero(live)); t = pd.DataFrame(dict(T=s[live] * 1000))
    hrs = {k: v.sum() / 3600 for k, v in sessions(t).items()}
    for h in (1, 3, 5, 10, 15, 30, 60, 120, 180, 300):
        d = np.abs(x[h:] - x[:-h])[ok[h:] & ok[:-h] & (s[h:] % 86400 * 1000 < lib.SHUT)]; move[h] = (np.median(d), np.quantile(d, .9), np.quantile(d, .99))
    for kind, (w, step, _) in lib.BURSTS.items():
        for r in lib.detect(s, x, ok, kind).itertuples():
            p = r.side * (x[r.i - w:r.i + 1:step] - x[r.i - w]); d = np.diff(p); top = np.maximum.accumulate(p); steps = len(d); a = np.flatnonzero(p >= .1 * r.D)[0]; b = np.flatnonzero(p >= .9 * r.D)[0]
            half = r.side * (x[r.i] - x[r.i - w // 2]) / r.D
            neg = d < -1e-9; runs = int((neg & ~np.r_[False, neg[:-1]]).sum())
            out.append(dict(kind=kind, T=r.T, D=r.D, straight=r.D / max(np.abs(d).sum(), 1e-9), counter=runs, deepest=(top - p).max() / r.D, build=max(b - a, 1) * step, late=half, speed=r.D / w, big=np.abs(d).max() / r.D))
    return month, pd.DataFrame(out), move, hrs


if __name__ == "__main__":
    with ProcessPoolExecutor(8) as p: g = list(p.map(one, run.YEARS))
    B = pd.concat([v[1] for v in g]); Y = pd.to_datetime(B["T"], unit="ms").dt.year
    print("Typical month: absolute move, median / top 10% / top 1%"); print(pd.DataFrame({y: {h: " / ".join(f"{np.median([v[2][h][k] for v in g if v[0][:4] == str(y)]):.2f}" for k in range(3)) for h in g[0][2]} for y in (2023, 2024, 2025)}).to_string())
    for n, q in (("2023-24", Y < 2025), ("2025", Y == 2025)):
        b = B[q]; print(n); print(b.groupby("kind")[["straight", "counter", "deepest", "build", "late", "speed", "big"]].median().round(3).to_string()); print("no counter-move", b.groupby("kind").counter.agg(lambda v: (v == 0).mean()).round(3).to_dict())
        hrs = pd.DataFrame([v[3] for v in g if (v[0] < "2025") == (n != "2025")]).sum(); print("bursts per active hour"); print(pd.DataFrame({k: {z: m.sum() / hrs[z] for z, m in sessions(d).items()} for k, d in b.groupby("kind")}).round(2).to_string())
