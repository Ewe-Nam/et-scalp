"""python research/video-price-action/report.py     writes TABLES.md beside this file"""
import io, os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import video as V
D = os.path.join(V.DATA, "research-25"); x, o, l = (pd.read_pickle(os.path.join(D, s + ".pkl")) for s in ("exness", "oanda-early", "oanda-late"))
SETS = {"Exness 2023-2025": x[x.spread <= V.LIMIT], "OANDA 2018-2021": o, "OANDA 2023-2025": l[l.year < 2026], "OANDA 2026": l[l.year == 2026]}; X, O, _, L = SETS.values(); SES = {"All": 7, "Tokyo": 1, "London": 2, "New York": 4, "Overlap": 6}
MAIN = {"A": "2R", "B": "level", "C": "2R"}; OUT = io.StringIO(); main = lambda w: MAIN[w[0]]; DRAWS = {}
SIMPLE = {"A": ("A ordinary retest", "A no engulfing", "A single top"), "B": ("B ordinary pullback", "B 0.500", "B 0.700", "B 0.870"), "C": ("C level only", "C single top", "C false level")}
def p(*a): print(*a, file=OUT)
def table(head, rows): p("| " + " | ".join(head) + " |\n|" + "---|" * len(head)); [p("| " + " | ".join(map(str, r)) + " |") for r in rows]; p()
def part(d, what, ses="All"): b = SES[ses]; q = d[d.what == what]; return q[(q.open & 6) == 6] if ses == "Overlap" else q[(q.open & b) > 0]


def boot(sets, level=95, n=10000):
    """Signed sum of means, whole New York days resampled together."""
    days = sorted(set().union(*[set(d) for d, _, _ in sets])); m = len(days); est = sim = 0
    if any(len(v) == 0 for _, v, _ in sets): return np.nan, np.nan, np.nan
    if m not in DRAWS: DRAWS[m] = np.random.default_rng(1).multinomial(m, np.full(m, 1 / m), n).astype(np.float32)
    for d, v, g in sets:
        a = pd.DataFrame(dict(d=np.asarray(d), v=np.asarray(v, float))).dropna().groupby("d").v.agg(["sum", "size"]).reindex(days, fill_value=0).values.astype(float); est += g * a[:, 0].sum() / a[:, 1].sum()
        with np.errstate(all="ignore"): sim = sim + g * (DRAWS[m] @ a[:, 0]) / (DRAWS[m] @ a[:, 1])
    return est, *np.nanpercentile(sim, [(100 - level) / 2, 50 + level / 2])


def show(t): return "none" if t[0] != t[0] else f"{t[0]:+.3f} ({t[1]:+.3f} to {t[2]:+.3f})"
def rng(q, c, level=95): return boot([(q.day, q[c], 1)], level)
def minus(a, b, c): return boot([(a.day, a[c], 1), (b.day, b[c], -1)])
def matched(q, name, e, g="n", tag=""): s = q[f"main {e}"] if g == "n" else q["g " + e]; return boot([(q.day, s - q[f"{name}{tag} {g} {e}"], 1)])
def star(n): return f"{n}*" if n < 100 else str(n)
def pf(r): return f"{r[r > 0].sum() / -r[r < 0].sum():.2f}" if (r < 0).any() else "none"
def fall(r): c = np.r_[0, np.cumsum(r)]; return (np.maximum.accumulate(c) - c).max()
def cut(r, k): s = np.sort(r); return "none" if len(s) <= 10 else f"{(s[:-10] if k > 0 else s[10:]).mean():+.3f}"


HEAD = ["Trades", "Win rate", "Before costs, R", "After costs, R (95% range)", "Profit factor", "Largest fall, R", "Best point, R", "Worst point, R", "Cost, R", "Without best 10", "Without worst 10"]
def line(q, e):
    if not len(q): return [0] + ["none"] * 10
    r = q.sort_values("time")["main " + e].values; return [star(len(q)), f"{100 * (r > 0).mean():.0f}%", f"{q['g ' + e].mean():+.3f}", show(rng(q, "main " + e)), pf(r), f"{fall(r):.0f}", f"{q['f ' + e].mean():.2f}", f"{q['a ' + e].mean():.2f}", f"{(q['g ' + e] - q['main ' + e]).mean():.3f}", cut(r, 1), cut(r, -1)]


p("# Master 25 tables\n\nMade by `report.py`. Simulated, historical. R is the distance from entry quote to stop. `*` marks fewer than 100 trades. Exness applies the 55-point limit. **OANDA tables lift it**, because it refuses most OANDA entries. Main exits: 2R for A and C, previous swing for B. London and New York both include the overlap.\n")
p("## Every version, main exit\n")
for n, d in SETS.items(): p(f"### {n}\n"); table(["Version"] + HEAD, [[w] + line(part(d, w), main(w)) for w in list(V.VERSIONS) + ["C false level"]])
p("## By session, main exit\n")
for w in "ABC":
    for n, d in SETS.items(): p(f"### {w}, {n}\n"); table(["Session"] + HEAD, [[s] + line(part(d, w, s), main(w)) for s in SES])
p("## By year, main exit\n")
for w in "ABC": p(f"### {w}\n"); table(["Source and year"] + HEAD, [[f"{n.split()[0]} {y}"] + line(part(d[d.year == y], w), main(w)) for n, d in SETS.items() for y in sorted(d.year.unique())])
p("## By year and session, main exit: before / after costs, R (trades)\n")
for w in "ABC": p(f"### {w}\n"); table(["Source and year"] + list(SES), [[f"{n.split()[0]} {y}"] + [(lambda q: f"{q['g ' + main(w)].mean():+.2f} / {q['main ' + main(w)].mean():+.2f} ({len(q)})" if len(q) else "none")(part(d[d.year == y], w, s)) for s in SES] for n, d in SETS.items() for y in sorted(d.year.unique())])
p("## Exits, same entries: before costs / after costs (95% range), median minutes\n")
for n, d in SETS.items(): p(f"### {n}\n"); table(["Version"] + list(V.EXITS), [[w] + [f"{part(d, w)['g ' + e].mean():+.3f} / {show(rng(part(d, w), 'main ' + e))}, {part(d, w)['h ' + e].median():.0f} min" for e in V.EXITS] for w in ("A", "B", "C", "A chart line", "A M15", "B M5", "C neckline", "C M15") if len(part(d, w))])
p("## Exits by session, Exness, after costs, R\n"); table(["Version", "Session"] + list(V.EXITS), [[w, s] + [show(rng(part(X, w, s), "main " + e)) for e in V.EXITS] for w in "ABC" for s in SES])
p("## Against controls, main exit, strategy minus control, R\n\nExness after costs. OANDA before costs, limit lifted.\n")
for w in "ABC":
    e = main(w); rows = []
    for n, d in SETS.items():
        q = part(d, w); ex = n[0] == "E"; c = ("main " if ex else "g ") + e; rows.append([n] + [show(matched(q, z, e, "n" if ex else "g", " in" if ex else "")) for z in ("ordinary", "random")] + [show(minus(q, part(d, z), c)) for z in SIMPLE[w]])
    p(f"### {w}\n"); table(["Data", "Ordinary", "Random"] + list(SIMPLE[w]), rows)
p("## Against controls by session, Exness, after costs\n"); table(["Version", "Session", "Ordinary", "Random", "Simpler version"], [[w, s, show(matched(part(X, w, s), "ordinary", main(w), tag=" in")), show(matched(part(X, w, s), "random", main(w), tag=" in")), show(minus(part(X, w, s), part(X, SIMPLE[w][0], s), "main " + main(w)))] for w in "ABC" for s in SES])
p("## Slippage, main exit, after costs, R (95% range)\n"); table(["Data", "Version", "None", "$0.05 (main)", "$0.25 (severe)", "Average risk, USD", "Average spread, USD"], [[n, w] + [show(rng(part(d, w), f"{c} {main(w)}")) for c in ("zero", "main", "severe")] + [f"{part(d, w).R.mean():.2f}", f"{part(d, w).spread.mean():.3f}"] for n, d in SETS.items() for w in "ABC"])
p("## Dollars an ounce, main exit, main slippage\n"); table(["Data", "Version", "Before costs", "After costs"], [[n, w, show(boot([((q := part(d, w).assign(z=lambda q: q['g ' + main(w)] * q.R)).day, q.z, 1)])), show(boot([((q := part(d, w).assign(z=lambda q: q['main ' + main(w)] * q.R)).day, q.z, 1)]))] for n, d in SETS.items() for w in ("A", "B", "B 0.500", "B 0.700", "B 0.870", "B ordinary pullback", "C")])
p("## Holding time, minutes\n")
rows = []
for n, d in SETS.items():
    for w in "ABC":
        for e in ((main(w), "trail") if n[0] == "E" else (main(w),)):
            h = part(d, w)["h " + e]; rows.append([n, w, e] + [f"{v:.0f}" for v in (h.median(), h.quantile(.75), h.quantile(.9), h.max())] + [f"{100 * (h < m).mean():.0f}%" for m in (1, 2, 5, 15, 30)])
table(["Data", "Version", "Exit", "Median", "75%", "90%", "Longest", "Under 1", "Under 2", "Under 5", "Under 15", "Under 30"], rows)
p("### By session, Exness, main exit\n"); table(["Version", "Session", "Median", "75%", "90%", "Longest"], [[w, s] + [f"{v:.0f}" for v in (lambda h: (h.median(), h.quantile(.75), h.quantile(.9), h.max()))(part(X, w, s)["h " + main(w)])] for w in "ABC" for s in SES])
p("## 55-point limit: share of entries it allows\n"); table(["Data"] + list("ABC"), [[f"{n} {y}"] + [f"{100 * (part(d[d.year == y], w).spread <= V.LIMIT).mean():.0f}% of {len(part(d[d.year == y], w))}" for w in "ABC"] for n, d in (("Exness", x), ("OANDA", o), ("OANDA", l)) for y in sorted(d.year.unique())])
p("## OANDA entries within the limit, main exit, after costs\n"); table(["Data", "Version"] + HEAD, [[n, w] + line((q := part(d, w))[q.spread <= V.LIMIT], main(w)) for n, d in list(SETS.items())[1:] for w in "ABC"])
p("## Sides, main exit: before / after costs (trades)\n"); table(["Data", "Version", "Buys", "Sells"], [[n, w] + [(lambda q: f"{q['g ' + main(w)].mean():+.3f} / {q['main ' + main(w)].mean():+.3f} ({len(q)})")((q := part(d, w))[q.side == s]) for s in (1, -1)] for n, d in SETS.items() for w in "ABC"])
p("## C: weekly or daily level, main exit: before / after costs (trades)\n"); table(["Data", "Weekly swing inside", "Daily only"], [[n] + [(lambda q: f"{q['g 2R'].mean():+.3f} / {q['main 2R'].mean():+.3f} ({len(q)})" if len(q) else "none")((q := part(d, "C"))[q.week.astype(bool) == b]) for b in (True, False)] for n, d in SETS.items()])
p("## Verdict marks\n"); rows = []
for w in "ABC":
    e = main(w); q = part(X, w); t = rng(q, "main " + e, 98.333); r = rng(q, "main " + e); a, b = q[q.year < 2025]["main " + e].mean(), q[q.year == 2025]["main " + e].mean(); by = q.groupby("year").size().reindex([2023, 2024, 2025], fill_value=0).min(); k = [matched(q, "ordinary", e, tag=" in"), matched(q, "random", e, tag=" in"), minus(q, part(X, SIMPLE[w][0]), "main " + e)]; g = [part(d, w)["g " + e].mean() for d in (O, L)]
    m = [t[1] > 0, a > 0 and b > 0, len(q) >= 100 and by >= 20, all(z[1] > 0 for z in k), min(g) > 0]; early = part(O, w)["main " + e].mean(); v = "PASS" if all(m) else "NOT TESTABLE" if len(q) < 30 else "FAIL" if r[2] < .1 or (r[0] <= 0 and early <= 0) else "INCONCLUSIVE"
    rows.append([w, show(t), f"{a:+.3f} / {b:+.3f}", f"{len(q)}, least {by} a year", " / ".join(f"{z[0]:+.3f}" for z in k), " / ".join(f"{z:+.3f}" for z in g), " ".join("yes" if z else "no" for z in m), f"{r[2]:+.3f}", f"{early:+.3f}", v])
table(["Strategy", "1 After costs (98.33% range)", "2 2023-24 / 2025", "3 Trades", "4 Minus ordinary / random / simpler", "5 Before costs O1 / O3", "Marks 1 to 5", "Top of 95% range", "O1 after costs", "Verdict by rule"], rows)
p("Most setups open at once, main exit:", {f"{n} {w}": int(max(((q.time.values[:, None] >= q.time.values) & (q.time.values[:, None] < q.time.values + q["h " + main(w)].values * 60000)).sum(1))) for n, d in SETS.items() for w in "ABC" for q in [part(d, w)]})
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "TABLES.md"), "w", encoding="utf-8").write(OUT.getvalue())
