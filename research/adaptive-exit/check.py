"""Independent check: replays random trades tick by tick with a plain loop, sharing no exit code with lib.Path.run."""
import os, sys, zipfile
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, run as R
month = sys.argv[1]; rng = np.random.default_rng(7)
z = zipfile.ZipFile(os.path.join(R.D, "research-10r", "ex", f"x_{month}.zip")); k, _ = R.ex.clean(pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"]))
t, bid, ask = R.ms(k.t), k.bid.values, k.ask.values
m = R.ex_minutes(month); mid = pd.DataFrame({c: (m["bid_" + c] + m["ask_" + c]) / 2 for c in ("open", "high", "low", "close")})
P = next(x for x in pd.read_pickle(os.path.join(R.OUT, "exness.pkl")) if x["key"] == month); E, W = P["entries"], P["rows"].set_index(["n", "m"])
o, c, idx = mid.open.values, mid.close.values, mid.index.values

def trend(T):
    q = mid.close.iloc[max(0, np.searchsorted(idx, T) - 400):np.searchsorted(idx, T)]; g = q.groupby(q.index // 300000).last(); g = g[(g.index + 1) * 300000 <= T]
    a, b, l = g.iloc[-20:].mean(), g.iloc[-21:-1].mean(), g.iloc[-1]; return 1 if l > a > b else -1 if l < a < b else 0

bad = n = 0
for r in E.iloc[rng.choice(len(E), 60, replace=False)].itertuples():
    s = r.side; i0 = np.searchsorted(t, r.t, "right") - 1; assert trend(r.T) == s
    for name in ("F60", "T1", "M1", "M5", "AD", "AT"):
        stop, best, hist, plan, when, i = -r.R, -1e9, [], None, None, i0
        nextT = (r.t // 60000 + 1) * 60000
        while True:
            if i > i0:
                g = s * ((bid[i] if s == 1 else ask[i]) - r.price)
                if name == "AT" and best >= r.R: stop = max(stop, best - r.R)
                due = plan is not None and i >= plan
                # decisions fall between ticks, so look at the clock before this tick's price
                while plan is None and nextT <= r.t + 1800000 and nextT < t[i]:
                    T = nextT; nextT += 60000; j = np.searchsorted(idx, T) - 1
                    if idx[j] + 60000 != T: continue
                    weak = s * (c[j] - o[j]) < 0 and s * (c[j-1] - o[j-1]) < 0 and s * (c[j] - c[j-5]) < 0
                    f = T % 300000 == 0; x = trend(T) if f else s; y = trend(T - 300000) if f else s
                    past = [b for (u, b) in hist if u <= T - 300000]
                    stall = T - r.t >= 300000 and best < (past[-1] if past else hist[0][1]) + .25 * r.R
                    go = dict(M1=weak, M5=x != s, AD=x == -s or (x != s and y != s and T - r.t >= 300000) or (weak and stall)).get("AD" if name == "AT" else name, False)
                    if go: when = T
                    if go: plan = -1
                lim = r.t + (60000 if name == "F60" else 1800000)
                if when is None or when > lim: when_ = lim
                else: when_ = when
                q = when_ + 1000; iq = np.searchsorted(t, q, "right") - 1
                if q - t[iq] > 3000: iq += 1
                if i > iq: net = s * ((bid[iq] if s == 1 else ask[iq]) - r.price) - .05; break
                if g <= stop: net = min(g, stop) - .05; break
                if name == "T1" and g >= r.R: net = r.R; break
                best = max(best, g)
                if i == iq: net = g - .05; break
            else:
                best = s * ((bid[i] if s == 1 else ask[i]) - r.price)
            hist.append((max(t[i], r.t), best)); i += 1
        n += 1; got = W.loc[(r.n, name)].usd
        if abs(got - net) > 1e-6: bad += 1; print("differs", name, r.n, round(got, 4), round(net, 4), W.loc[(r.n, name)].why)
print(month, "compared", n, "different", bad)
