"""Decided AFTER the results were seen, so it can support a question, never a decision. Gives D2 its own K1 and K2 controls.
python followup.py exness|oanda2026        python followup.py checkoanda   replays OANDA 2026 trades with a plain loop"""
import sys
import numpy as np, pandas as pd
import run, lib, report
from report import ci, gap, mean, year
if __name__ == "__main__":
    what = sys.argv[1]
    if what == "checkoanda":
        R, _ = pd.read_pickle(run.os.path.join(run.OUT, "oanda2026.pkl")); m = run.oanda_minutes("2026-12-19"); m = m[m.index >= pd.Timestamp("2025-12-31").value // 10**6]
        q = {k: m[k].values for k in m.columns}; at = {t: i for i, t in enumerate(m.index)}; n = bad = 0
        for k in "ABCD":
            for r in R[k].itertuples():
                i = at[r.T]; s = r.side; pay = q["ask_open"][i] + .05 if s == 1 else q["bid_open"][i] - .05; out = "bid" if s == 1 else "ask"
                level = q[out + "_open"][i] - s * r.mult * r.atr; risk = abs(pay - level); got = None
                for j in range(i, i + 5):
                    if m.index[j] - r.T >= 300_000: break
                    o, w = q[out + "_open"][j], q[out + ("_low" if s == 1 else "_high")][j]
                    if j > i and s * (o - level) <= 1e-9: got = o; break
                    if s * (w - level) <= 1e-9: got = level; break
                if got is None: got = q[out + "_open"][at.get(r.T + 300_000, j)]
                n += 1; bad += abs((s * (got - pay) - .05) / risk - r.F300) > 1e-6
        print("OANDA 2026 trades replayed", n, "different", bad); sys.exit()
    full = lib.signals; lib.signals = lambda b: dict(D=full(b)["D2"]); run.OUT = run.os.path.join(run.OUT, "after"); run.os.makedirs(run.OUT, exist_ok=True); run.main(what)
    R, _ = pd.read_pickle(run.os.path.join(run.OUT, what + ".pkl"))
    for ys in ([2023, 2024], [2025]) if what == "exness" else ([2026],):
        r = {k: v[year(v).isin(ys)] for k, v in R.items()}; d = r["D"]; usd = d.assign(z=d.m5 * d.atr)
        print(what, ys, len(d), "| gross R", ci(mean(d, "F300g")), "| minus K1", ci(gap(d, r["DK1"], "F300g")), "| minus K2", ci(gap(d, r["DK2"], "F300g")),
              "| 5-min move $", ci(mean(usd, "z")), "| cost $", round(((d.F300g - d.F300) * d.R).mean(), 3), "| net R", ci(mean(d, "F300")), "| net minus K1", ci(gap(d, r["DK1"], "F300")))
