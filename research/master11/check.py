"""Second, separately written implementation. Uses only the raw minute tables, its own clock, features and least squares.

    python research/master11/check.py
Also answers one question the registered run could not: does the dollar help when decisions without a Treasury quote are kept?
"""
import os
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(HERE, "..", "..", "data")


def gold():
    import glob
    d = pd.concat([pd.read_pickle(f) for f in sorted(glob.glob(os.path.join(D, "research-10r", "min", "*.pkl")))])
    d = d[~d.index.duplicated()].sort_index()
    return (d.bid_close + d.ask_close) / 2


def main():
    c = pd.read_pickle(os.path.join(D, "research-11", "cross.pkl"))
    g = gold().reindex(c.index).ffill()                                  # last known price, so Mondays keep a lookback
    fresh = g.index.isin(gold().index)
    L = {k: np.log(v).to_numpy() for k, v in dict(g=g, u=c.usd, a=c.y2, b=c.y10).items()}
    t = c.index
    ny = t.tz_convert("America/New_York")
    mins = ny.hour * 60 + ny.minute
    rows = np.flatnonzero((t.minute % 30 == 0) & (ny.dayofweek < 5) & (mins < 16 * 60) & (mins >= 0) & fresh & np.roll(fresh, 1))
    rows = rows[(rows > 1500) & (rows < len(t) - 300)]
    vol = pd.Series(L["g"]).diff().rolling(1440 * 10, min_periods=5000).std().to_numpy()
    move = lambda k, m: L[k][rows - 1] - L[k][rows - 1 - m]
    v = vol[rows - 1]
    P = np.c_[tuple(move("g", m) / v / m ** .5 for m in (30, 60, 240, 1200))]
    own = {k: pd.Series(L[k]).diff().rolling(1440 * 10, min_periods=5000).std().to_numpy()[rows - 1] for k in "uab"}
    X = {k: np.c_[tuple(move(k, m) / own[k] / m ** .5 for m in (30, 60, 240))] for k in "uab"}
    year = ny.year.to_numpy()[rows]
    day = pd.Series(ny.date).to_numpy()[rows]
    month = (ny.year * 12 + ny.month).to_numpy()[rows]
    sets = {"dollar, all decisions": ["u"], "yields": ["a", "b"], "dollar and yields": ["u", "a", "b"]}
    rng = np.random.default_rng(5)
    for name, ks in sets.items():
        for h in (30, 60, 240):
            y = (L["g"][rows + 1 + h] - L["g"][rows + 1]) / v / h ** .5
            y[mins[rows] + h + 1 > 1005] = np.nan
            A, B = P, np.hstack([P] + [X[k] for k in ks])
            ok = np.isfinite(y) & np.isfinite(B).all(1)
            y_, A_, B_, yr, mo, dy = np.clip(y[ok], -8, 8), np.clip(A[ok], -5, 5), np.clip(B[ok], -5, 5), year[ok], month[ok], day[ok]
            pred = {}
            for n, Z in (("A", A_), ("B", B_)):
                Z = np.c_[np.ones(len(Z)), Z]
                p = np.full(len(y_), np.nan)
                for m in np.unique(mo[(yr == 2023) | (yr == 2024)]):                 # leave one month out
                    tr = ((yr == 2023) | (yr == 2024)) & (mo != m)
                    p[mo == m] = Z[mo == m] @ np.linalg.lstsq(Z[tr], y_[tr], rcond=None)[0]
                tr = (yr == 2023) | (yr == 2024)
                p[yr == 2025] = Z[yr == 2025] @ np.linalg.lstsq(Z[tr], y_[tr], rcond=None)[0]
                pred[n] = p
            out = []
            for k in ((2023, 2024), (2025,)):
                s = np.isin(yr, k)
                gain, tot = (y_[s] - pred["A"][s]) ** 2 - (y_[s] - pred["B"][s]) ** 2, y_[s] ** 2
                q = pd.DataFrame(dict(g=gain, t=tot)).groupby(dy[s]).sum().to_numpy()
                i = rng.integers(0, len(q), (2000, len(q)))
                bs = 100 * q[i, 0].sum(1) / q[i, 1].sum(1)
                out.append(f"n={s.sum()} {100 * gain.sum() / tot.sum():+.3f} [{np.percentile(bs, 2.5):+.3f},{np.percentile(bs, 97.5):+.3f}]")
            print(f"{name:24s}{h:4d} min   2023-24: {out[0]}   2025: {out[1]}")


if __name__ == "__main__":
    main()
