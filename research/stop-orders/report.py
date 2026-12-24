"""Prints every table for one period, and the verdict of PROTOCOL.md.   python report.py dev"""
import os, sys
import numpy as np, pandas as pd
import lib
P = sys.argv[1]; d = pd.read_pickle(os.path.join(lib.DATA, P + ".pkl")); K = {k: g.sort_values("T") for k, g in d.groupby("kind")}
allc = K["cluster"]; main = lib.spaced(allc); plain, rnd, heavy, old = (lib.fresh(K[k], allc) for k in ("plain", "round", "heavy", "old")); f = lambda e: f"{e[0]:+.2f} ({e[1]:+.2f} to {e[2]:+.2f})"
print("spaced clusters", len(main), "all", len(allc), "| buys", int((main.side == 1).sum()), "| pools", {k: len(v) for k, v in dict(plain=plain, round=rnd, heavy=heavy, old=old).items()})
print("medians: orders %.0f, distance %.2f%%, wait %.0f min, spread %.2f bp, stop %.1f bp, entry past level %.2f bp" % (main.stops.median(), main.d.median() * 100, main.wait.median(), main.spread.median(), main.R.median(), main.over.median()))
near = np.array([((old["T"] == t) & (abs(old["at"] / p - 1) < 2e-4)).any() for t, p in zip(main["T"], main["at"])]); print("week-old book marks the same level and minute: %.1f%%" % (near.mean() * 100))
gross = lib.boot([(main.entry, main.g60, 1)]); net = lib.boot([(main.entry, main.n60, 1)]); print("\nMAIN 60 min, bp. gross", f(gross), "| net", f(net), "| net R %.3f" % main.r60.mean(), "| stopped %.0f%%" % (main.s60.mean() * 100))
A = {}
for name, pool in dict(ordinary=plain, old_book=old, round=rnd, limit_heavy=heavy).items():
    e, n, c = lib.against(main, pool); A[name] = e; en, _, _ = lib.against(main, pool, "n60"); print(f"minus {name:12s} gross {f(e)}  net {f(en)}  matched {n}/{len(main)}  control gross {c.g60.mean():+.2f}")
    if name == "ordinary": print("   balance (cluster / control):", ", ".join(f"{q} {main[q].median():.4g}/{c[q].median():.4g}" for q in ("d", "wait", "vol", "speed", "ran", "spread")))
Y = {}
print("\nyear  n  gross  net  minus ordinary (gross)")
for y, g in main.groupby("year"): e, n, _ = lib.against(g, plain); Y[y] = e[0]; print(y, len(g), "%+.2f %+.2f" % (g.g60.mean(), g.n60.mean()), f(e))
print("\nSECONDARY, 99% ranges, cannot decide"); strict = lib.spaced(allc[allc.stops >= 8])
for h in lib.HOLDS: e, n, _ = lib.against(main[main[f"g{h}"].notna()], plain[plain[f"g{h}"].notna()], f"g{h}", 99); print(f"hold {h}: gross {main[f'g{h}'].mean():+.2f} net {main[f'n{h}'].mean():+.2f} minus ordinary {f(e)}")
for name, g in {"8 or more orders": strict, "buys": main[main.side == 1], "sells": main[main.side == -1], "Asia": main[main.session == 0], "London": main[main.session == 1], "New York": main[main.session == 2], "all touches, not spaced": allc}.items():
    e, n, _ = lib.against(g, plain, level=99); print(f"{name}: n {len(g)} gross {g.g60.mean():+.2f} net {g.n60.mean():+.2f} minus ordinary {f(e)}")
print("slippage a side -> net bp:", {s: round(float((main.n60 + 2 * (lib.SLIP - s) / (main.p0) * 1e4).mean()), 2) for s in (0, .05, .1, .2)})
print("best and worst inside the hour, bp:", round(main.best.mean(), 1), round(main.worst.mean(), 1)); s = np.sort(main.n60)[::-1]; print("net without the best 5%% of trades: %+.2f" % s[int(len(s) * .05):].mean())
early = A["ordinary"][1] > 0; need = 3 if P == "dev" else len(Y); tests = {"beats ordinary levels": early, "beats week-old books": A["old_book"][1] > 0, "ahead of round numbers": A["round"][0] > 0, "ahead of limit-heavy levels": A["limit_heavy"][0] > 0, "ahead of ordinary levels in enough years": sum(v > 0 for v in Y.values()) >= need, "above zero after costs": net[0] > 0}
print("\nVERDICT", P); [print("  ", "yes" if v else "NO ", k) for k, v in tests.items()]; print("PASS" if all(tests.values()) else "FAIL")
