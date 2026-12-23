"""Second check, OANDA sample: replays random trades bar by bar with a plain loop."""
import os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import run as R
Z = np.load(os.path.join(R.D, "research-15", "oanda-s5.npz")); rng = np.random.default_rng(3); n = bad = 0
for P in pd.read_pickle(os.path.join(R.OUT, "oanda.pkl")):
    W = P["rows"].set_index(["n", "m"])
    for r in P["entries"].iloc[rng.choice(len(P["entries"]), 60, replace=False)].itertuples():
        x = Z[r.day]; t = np.round(x[:, 0]).astype("int64") * 1000; s = r.side
        for name in ("F60", "F300", "T1"):
            lim = r.t + dict(F60=60, F300=300, T1=1800)[name] * 1000; net = None
            for i in range(np.searchsorted(t, r.t - 5000) + 1, len(t)):
                o, h, l, c = x[i, 1:5] if s == 1 else x[i, 5:9]; bad_, good = (l, h) if s == 1 else (h, l)
                f = lambda p: s * (p - r.price)
                if t[i] + 1 > lim and name != "": 
                    # the planned time has passed: use the last close if it is fresh, else this bar's open
                    prev = x[i - 1, 4 if s == 1 else 8]; net = f(prev if lim - (t[i - 1] + 5000) <= 3000 else o) - .05; break
                if f(o) <= -r.R: net = f(o) - .05; break
                if name == "T1" and f(o) >= r.R: net = r.R; break
                if f(bad_) <= -r.R: net = -r.R - .05; break
                if name == "T1" and f(good) >= r.R: net = r.R; break
                if t[i] + 5000 >= lim and t[i] + 5000 <= lim: net = f(c) - .05; break
            if net is None: net = f(x[-1, 4 if s == 1 else 8]) - .05
            n += 1; got = W.loc[(r.n, name)].usd
            if abs(got - net) > 1e-6: bad += 1; print("differs", r.day, name, round(got, 3), round(net, 3), W.loc[(r.n, name)].why) if bad < 12 else None
print("oanda compared", n, "different", bad)
