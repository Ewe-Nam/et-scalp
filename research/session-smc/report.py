"""python research/session-smc/report.py > research/session-smc/TABLES.md"""
import os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import lib as S
try: sys.stdout.reconfigure(encoding="utf-8")
except Exception: pass
D = os.path.join(S.DATA, "research-22"); read = {s: pd.read_pickle(os.path.join(D, s + ".pkl")) for s in ("exness", "oanda-early", "oanda-late")}
x, o, l = read["exness"], read["oanda-early"], read["oanda-late"]
SETS = {"Exness 2023-2025": x, "OANDA 2018-2021": o, "OANDA 2023-2025": l[l.year < 2026], "OANDA 2026": l[l.year == 2026]}; ALL = "All sessions"; ROWS = S.SESSIONS + (ALL,); M = "2R"


DRAWS = {}


def boot(sets, level, n=10000, seed=1):
    """Signed sum of means, whole New York days resampled together."""
    parts, est = [], 0; days = sorted(set().union(*[set(d) for d, _, _ in sets]))
    if not days or any(len(v) == 0 for _, v, _ in sets): return np.nan, np.nan, np.nan
    m = len(days)
    if m not in DRAWS: DRAWS[m] = np.random.default_rng(seed).multinomial(m, np.full(m, 1 / m), n).astype(np.float32)
    w = DRAWS[m]; sim = 0
    for d, v, g in sets:
        a = pd.DataFrame(dict(d=np.asarray(d), v=np.asarray(v, float))).groupby("d").v.agg(["sum", "size"]).reindex(days, fill_value=0).values.astype(float); est += g * a[:, 0].sum() / a[:, 1].sum()
        with np.errstate(all="ignore"): sim = sim + g * (w @ a[:, 0]) / (w @ a[:, 1])
    return est, *np.nanpercentile(sim, [(100 - level) / 2, 100 - (100 - level) / 2])


def pick(d, ses, what="full", within=True):
    q = d[(d.what == what) & ((d.session == ses) | (ses == ALL))]; return q[q.spread <= S.LIMIT] if within else q


def show(t): return "none" if not np.isfinite(t[0]) else f"{t[0]:+.3f} ({t[1]:+.3f} to {t[2]:+.3f})"
def one(q, c, level): return boot([(q.day, q[c], 1)], level)
def level(ses): return 95 if ses == ALL else 98.75
def star(n): return f"{n}*" if n < 100 else str(n)
def table(head, rows): print("| " + " | ".join(head) + " |\n|" + "---|" * len(head)); [print("| " + " | ".join(map(str, r)) + " |") for r in rows]; print()


def against(d, ses, name, within, e=M, g="n"):
    q = pick(d, ses, within=within)
    if name in ("raid", "ready"): b = pick(d, ses, name, within); return boot([(q.day, q[f"{g} {e}"], 1), (b.day, b[f"{g} {e}"], -1)], 95)
    c = f"{name}{' in' if within else ''} {g} {e}"; q = q[q[c].notna()]; return boot([(q.day, q[f"{g} {e}"] - q[c], 1)], 95)


def detail(d, ses, within):
    q = pick(d, ses, within=within).sort_values("time"); every = pick(d, ses, within=False); n = len(q)
    if not n: return [ses, 0] + ["none"] * 11 + ["100%" if len(every) else "none"]
    r = q["n " + M].values; c = np.r_[0, np.cumsum(r)]; loss = -r[r < 0].sum()
    return [ses, star(n), f"{(q.side == 1).sum()} / {(q.side == -1).sum()}", f"{100 * (r > 0).mean():.0f}%", show(one(q, "g " + M, level(ses))), show(one(q, "n " + M, level(ses))), f"{r[r > 0].sum() / loss:.2f}" if loss else "none", f"{(np.maximum.accumulate(c) - c).max():.0f}", f"{q['h ' + M].mean():.0f}", f"{q.spread.mean():.2f}", f"{(q['g ' + M] - q['n ' + M]).mean():.3f}", f"{q.R.mean():.2f}", f"{100 * (every.spread > S.LIMIT).mean():.0f}%"]


if __name__ == "__main__":
    print("# Master 22 tables\n\nSimulated, historical. R is the amount risked. `*` marks fewer than 100 trades. Ranges: 98.75% for a session, 95% for all sessions and for differences.\n")
    H = ["Session", "Trades", "Long / short", "Win rate", "Before costs, R", "After costs, R", "Profit factor", "Largest fall, R", "Minutes held", "Spread, USD", "Cost, R", "Average risk, USD", "Refused by 55-point limit"]
    for name, d in SETS.items():
        for within in (True, False):
            print(f"## {name}, 2R exit, {'within the limit (main)' if within else 'limit lifted'}\n"); table(H, [detail(d, s, within) for s in ROWS])
    for name, d in SETS.items():
        for within in ((True,) if name[0] == "E" else (True, False)):
            print(f"## Against baselines: {name}, {'within the limit' if within else 'limit lifted'}, after costs, setup minus baseline\n"); table(["Session", "K1 ordinary", "K2 raid only", "K3 random", "K2b no retracement"], [[s] + [show(against(d, s, b, within)) for b in ("k1", "raid", "k3", "ready")] for s in ROWS])
        print(f"### Before costs, limit lifted: {name}\n"); table(["Session", "K1 ordinary", "K2 raid only", "K3 random", "K2b no retracement"], [[s] + [show(against(d, s, b, False, g="g")) for b in ("k1", "raid", "k3", "ready")] for s in ROWS])
        print(f"### Average of each baseline, R, limit lifted: {name}\n"); rows = []
        for s in ROWS:
            q = pick(d, s, within=False); a, b = pick(d, s, "raid", False), pick(d, s, "ready", False); rows.append([s, len(a), f"{a['g 2R'].mean():+.3f} / {a['n 2R'].mean():+.3f}", len(b), f"{b['g 2R'].mean():+.3f} / {b['n 2R'].mean():+.3f}", f"{q['k1 g 2R'].mean():+.3f} / {q['k1 n 2R'].mean():+.3f}", f"{q['k3 g 2R'].mean():+.3f} / {q['k3 n 2R'].mean():+.3f}"])
        table(["Session", "Raids", "Raid only, before / after", "No-retracement entries", "before / after", "Ordinary, before / after", "Random, before / after"], rows)
    print("## Exits, same entries (exploratory)\n")
    for name, d in SETS.items():
        w = name[0] == "E"; print(f"### {name}, {'within the limit' if w else 'limit lifted'}: before / after costs, with the 99.7% range after costs\n"); rows = []
        for s in ROWS:
            q = pick(d, s, within=w); rows.append([s] + [f"{q['g ' + e].mean():+.3f} / {show(one(q, 'n ' + e, 99.7))}" for e in S.EXITS])
        table(["Session"] + list(S.EXITS), rows)
        q = pick(d, ALL, within=w); print(f"Share of liquidity targets that used a real level: {100 * q.found.mean():.0f}%. Median liquidity target {q.goal.median():.2f} R. Average minutes held: " + ", ".join(f"{e} {q['h ' + e].mean():.0f}" for e in S.EXITS) + "\n")
    print("## By year, 2R, before / after costs (trades)\n"); rows = []
    for name, d in SETS.items():
        for y in sorted(d.year.unique()):
            r = [f"{name.split()[0]} {y}"]
            for s in ROWS: q = pick(d[d.year == y], s, within=False); z = q[q.spread <= S.LIMIT]; r.append(f"{q['g 2R'].mean():+.2f} / {q['n 2R'].mean():+.2f} ({len(q)}; {len(z)} within limit)" if len(q) else "none")
            rows.append(r)
    table(["Year, limit lifted"] + list(ROWS), rows)
    print("## By calendar month, all sessions, 2R, before / after costs (trades), limit lifted\n"); table(["Month"] + list(SETS), [[pd.Timestamp(2024, m, 1).strftime("%b")] + [(lambda q: f"{q['g 2R'].mean():+.2f} / {q['n 2R'].mean():+.2f} ({len(q)})" if len(q) else "none")(pick(d[d.month == m], ALL, within=False)) for d in SETS.values()] for m in range(1, 13)])
    q = pick(x, ALL); t = q.groupby(["year", "month"])["n 2R"].sum(); print(f"Exness months with a net gain: {(t > 0).sum()} of {len(t)}\n")
    print("## Sides, level kinds, Tokyo-London hours, limit lifted, before / after costs (trades)\n"); rows = []
    cut = [("Buys", lambda d: d[d.side == 1]), ("Sells", lambda d: d[d.side == -1])] + [(k, lambda d, k=k: d[d.kind == k]) for k in S.KINDS] + [("London while Tokyo open", lambda d: d[(d.session == S.LONDON) & d.shared]), ("London after Tokyo", lambda d: d[(d.session == S.LONDON) & ~d.shared])]
    table(["Group"] + list(SETS), [[n] + [(lambda q: f"{q['g 2R'].mean():+.2f} / {q['n 2R'].mean():+.2f} ({star(len(q))})" if len(q) else "none")(f(pick(d, ALL, within=False))) for d in SETS.values()] for n, f in cut])
    print("## Decision marks, 2R\n"); rows = []
    for s in ROWS:
        q = pick(x, s); t = one(q, "n 2R", level(s)); a, b = q[q.year < 2025]["n 2R"].mean(), q[q.year == 2025]["n 2R"].mean(); by = q.groupby("year").size().min(); k = [against(x, s, z, True) for z in ("k1", "raid", "k3")]; g = [pick(d, s, within=False)["g 2R"].mean() for d in (o, SETS["OANDA 2026"])]
        m = [t[1] > 0, a > 0 and b > 0, len(q) >= 100 and by >= 20, all(z[1] > 0 for z in k), min(g) > 0]; rows.append([s, show(t), f"{a:+.3f} / {b:+.3f}", f"{len(q)}, least {by} a year", " / ".join(f"{z[0]:+.3f}" for z in k), " / ".join(f"{z:+.3f}" for z in g), " ".join("yes" if z else "no" for z in m)])
    table(["Session", "1 Net above zero", "2 2023-24 / 2025", "3 Trades", "4 Minus K1 / K2 / K3", "5 Before costs O1 / O3", "Marks 1 to 5"], rows)
    q, z = pick(x, ALL), pick(o, ALL); t = one(q, "n 2R", 95); f = t[2] < .10 or (t[0] <= 0 and z["n 2R"].mean() <= 0); print("Combined Exness 95% range tops out below +0.10 R:", "yes" if t[2] < .10 else "no", "| combined net at or below zero on Exness and O1:", "yes" if t[0] <= 0 and z["n 2R"].mean() <= 0 else "no", "| FAIL rule met:", "yes" if f else "no")
    print("\nLargest number of setups open at once, 2R:", {n: int(max((((v := pick(d, ALL, within=False)).time.values[:, None] >= v.time.values) & (v.time.values[:, None] < v.time.values + v["h 2R"].values * S.MIN)).sum(1))) for n, d in SETS.items()})
