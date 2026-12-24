"""Written AFTER the development result. Explains it, cannot change the verdict."""
import os
import numpy as np, pandas as pd
import lib
d = pd.read_pickle(os.path.join(lib.DATA, "dev.pkl")); K = {k: g.sort_values("T") for k, g in d.groupby("kind")}; allc = K["cluster"]; main = lib.spaced(allc); plain = lib.fresh(K["plain"], allc); f = lambda e: f"{e[0]:+.2f} ({e[1]:+.2f} to {e[2]:+.2f})"
o = K["old"]; key = {}
for t, a in zip(o["T"], o["at"]): key.setdefault(t, []).append(a)
print("clusters also marked by the week-old book, same minute: %.1f%%" % (np.mean([any(abs(x / a - 1) < 3e-4 for x in key.get(t, [])) for t, a in zip(main["T"], main["at"])]) * 100))
e, n, _ = lib.against(main, o); print("minus week-old books, overlaps kept", f(e), n)
e, n, _ = lib.against(main, K["plain"]); print("minus ordinary, no controls dropped", f(e), n)
same = plain[plain.book.isin(set(main.book))]; print("ordinary touches from a book that also had a cluster touch: %.0f%% of controls" % (len(same) / len(plain) * 100))
c, who = lib.match(main, plain); a = main.iloc[who]; X = lambda q: np.c_[np.log(q.d), np.log(q.wait), np.log(q.vol), np.log(q.speed.clip(lower=.1)), (q.ran / q.vol / 8).clip(-3, 3)]
dx = X(a) - X(c); dy = a.g60.values - c.g60.values; z = np.c_[np.ones(len(dx)), dx]; b = np.linalg.lstsq(z, dy, rcond=None)[0]; rng = np.random.default_rng(1); day = a.entry.values // 86_400_000; u, g = np.unique(day, return_inverse=True); sims = []
ZZ = np.array([z[g == i].T @ z[g == i] for i in range(len(u))]); ZY = np.array([z[g == i].T @ dy[g == i] for i in range(len(u))])
for _ in range(2000): w = rng.multinomial(len(u), np.full(len(u), 1 / len(u))); sims.append(np.linalg.solve(np.tensordot(w, ZZ, 1), w @ ZY)[0])
print("minus ordinary, remaining differences in the five features removed", f((b[0], *np.percentile(sims, [2.5, 97.5]))))
for k in (1, 5, 10):
    c, who = lib.match(main, plain, k); m = main.iloc[np.unique(who)]; print("controls per cluster", k, f(lib.boot([(m.entry, m.g60, 1), (c.entry, c.g60, -1)])))
print("round trip cost, bp by year:", {y: round(float((g.spread + 2 * lib.SLIP / g.p0 * 1e4).mean()), 2) for y, g in main.groupby("year")}, "all", round(float((main.spread + 2 * lib.SLIP / main.p0 * 1e4).mean()), 2))
hit = main.g60 - main.spread - 2 * lib.SLIP / main.p0 * 1e4; print("net without the stop %+.2f" % hit.mean()); s = lib.spaced(allc[allc.stops >= 8]); print("8 or more orders, gross", f(lib.boot([(s.entry, s.g60, 1)]))); print("clusters a week", round(len(main) / (47 * 4.345), 1), "| net wins %.0f%%" % ((main.n60 > 0).mean() * 100))
