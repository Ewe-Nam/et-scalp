"""python research/dealer-gap/report.py > research/dealer-gap/TABLES.md"""
from lib import *
E, C, F = (pd.read_pickle(os.path.join(OUT, n + ".pkl")) for n in ("events", "controls", "five")); C = C[C.age <= 5000]; ALL = "All"; ROWS = SES + (ALL,); W = {}
E["year"] = pd.to_datetime(E["T"], unit="ms").dt.year
for k in ("k1", "k2"):
    m = C[C.key == k].groupby("event")[[c for c in C if c[0] in "gn" and "d" in c]].mean(); E = E.join(m.add_prefix(k + " "), on="T")


def boot(d, v, level, n=10000):
    v = np.asarray(v, float); ok = np.isfinite(v); a = pd.DataFrame(dict(d=np.asarray(d)[ok], v=v[ok])).groupby("d").v.agg(["sum", "size"]).values; m = len(a)
    if m < 5: return (v[ok].mean() if ok.any() else np.nan), np.nan, np.nan
    if m not in W: W[m] = np.random.default_rng(1).multinomial(m, np.full(m, 1 / m), n).astype(np.float32)
    s = (W[m] @ a[:, 0]) / (W[m] @ a[:, 1]); return v[ok].mean(), *np.percentile(s, [(100 - level) / 2, 50 + level / 2])


def show(t): return f"{t[0]:+.3f} ({t[1]:+.3f} to {t[2]:+.3f})" if np.isfinite(t[1]) else f"{t[0]:+.3f}"
def lev(s): return 95 if s == ALL else 98.75
def pick(z, s): return z if s == ALL else z[z.session == s]
def table(h, r): print("| " + " | ".join(h) + " |\n|" + "---|" * len(h)); [print("| " + " | ".join(map(str, q)) + " |") for q in r]; print()
def acc(v): v = v[np.isfinite(v) & (abs(v) > 1e-9)]; return f"{100 * (v > 0).mean():.0f}%"
def net(q, h=60, d=3, slip=.05): return q[f"n{h}d{d}"] - 2 * slip


if __name__ == "__main__":
    print("# Master 23 tables\n\nSimulated, historical. US dollars an ounce. Entry 3 seconds after the event unless stated. Net is after recorded spread and an assumed $0.05 slippage on each order.\n\n## Events\n")
    table(["Session", "Events", "Days", "Usable at 60 s", "Median gap", "2023", "2024", "2025", "OANDA spread over $0.55"], [[s, len(q), q.day.nunique(), int(q.g60d3.notna().sum()), f"{q.x.abs().median():.2f}"] + [int((q.year == y).sum()) for y in (2023, 2024, 2025)] + [f"{100 * (q.spread > .55).mean():.0f}%"] for s in ROWS for q in [pick(E, s)]])
    for s in ROWS:
        q = pick(E, s); print(f"## {s}\n"); table(["Seconds", "Usable", "Right way", "Gross", "Net", "Best", "Worst", "Gross minus K1", "Gross minus K2"], [[h, int(q[f"g{h}d3"].notna().sum()), acc(q[f"g{h}d3"].values), show(boot(q.day, q[f"g{h}d3"], lev(s))), show(boot(q.day, net(q, h), lev(s))), f"{q[f'up{h}'].mean():+.2f}", f"{q[f'down{h}'].mean():+.2f}"] + [show(boot(q.day, q[f"g{h}d3"] - q[f"{k} g{h}d3"], 95)) for k in ("k1", "k2")] for h in H])
    print("## Average of the baselines at 60 seconds: gross / net\n"); table(["Session", "K1", "matched", "K2", "matched"], [[s] + sum([[f"{q[k + ' g60d3'].mean():+.3f} / {q[k + ' n60d3'].mean() - .1:+.3f}", f"{100 * q[k + ' g60d3'].notna().mean():.0f}%"] for k in ("k1", "k2")], []) for s in ROWS for q in [pick(E, s)]])
    print("## By period, 60 seconds: gross / net (events)\n"); table(["Session", "2023", "2024", "2023-2024", "2025"], [[s] + [f"{q.g60d3.mean():+.3f} / {net(q).mean():+.3f} ({len(q)})" for y in ((2023,), (2024,), (2023, 2024), (2025,)) for q in [pick(E[E.year.isin(y)], s)]] for s in ROWS])
    print("## Entry delay: gross 60 seconds later / net\n"); table(["Session"] + [f"{d} s" for d in DELAYS], [[s] + [f"{q[f'g60d{d}'].mean():+.3f} / {net(q, 60, d).mean():+.3f}" for d in DELAYS] for s in ROWS for q in [pick(E, s)]])
    print("## Slippage on each order: net at 60 seconds\n"); table(["Session", "$0", "$0.05", "$0.10", "$0.20"], [[s] + [f"{net(q, slip=x).mean():+.3f}" for x in (0, .05, .1, .2)] for s in ROWS for q in [pick(E, s)]])
    q = E; print("## Gap of at least $0.30, exploratory: gross / net at 60 seconds\n"); table(["Session", "Events", "Gross", "Net", "Gross minus K2"], [[s, len(q), show(boot(q.day, q.g60d3, lev(s))), show(boot(q.day, net(q), lev(s))), show(boot(q.day, q.g60d3 - q["k2 g60d3"], 95))] for s in ROWS for q in [pick(E[E.x.abs() >= .3], s)]])
    print("## Which way the gap pointed\n"); table(["Side", "Events", "Gross 60 s", "Net 60 s"], [[n, len(q), f"{q.g60d3.mean():+.3f}", f"{net(q).mean():+.3f}"] for n, q in (("Buy Exness", E[E.side > 0]), ("Sell Exness", E[E.side < 0]))])
    w = np.sign(E.move) == -E.side; print(f"Exness had moved away from OANDA in the event's last minute in {100 * w.mean():.0f}% of events.\n")
    print("## Five-second data, 153 sampled days\n"); table(["Session", "Events", "Days", "Exness gross 60 s", "Exness net 60 s", "OANDA gross 60 s", "OANDA net 60 s", "OANDA spread"], [[s, len(q), q.day.nunique(), show(boot(q.day, q.g60d3, lev(s))), show(boot(q.day, net(q), lev(s))), show(boot(q.day, q.og60, lev(s))), show(boot(q.day, q.on60 - .1, lev(s))), f"{q.spread.median():.2f}"] for s in ROWS for q in [pick(F, s)]])
    table(["Seconds, all sessions", "Exness gross", "Exness net", "OANDA gross", "OANDA net", "OANDA right way"], [[h, show(boot(F.day, F[f"g{h}d3"], 95)), show(boot(F.day, net(F, h), 95)), show(boot(F.day, F[f"og{h}"], 95)), show(boot(F.day, F[f"on{h}"] - .1, 95)), acc(F[f"og{h}"].values)] for h in H])
    print("## Decision marks, 60 seconds on Exness\n"); r = []; five = net(F).mean() > 0
    for s in ROWS:
        q = pick(E, s); t = boot(q.day, net(q), lev(s)); a, b = net(q[q.year < 2025]).mean(), net(q[q.year == 2025]).mean(); k = [boot(q.day, q.g60d3 - q[f"{j} g60d3"], 95) for j in ("k1", "k2")]
        r.append([s] + ["yes" if v else "no" for v in (t[1] > 0, a > 0 and b > 0, len(q) >= 100, all(j[1] > 0 for j in k), net(q, 60, 5).mean() > 0 and net(q, slip=.1).mean() > 0, five)])
    table(["Session", "1 Net above zero", "2 Both periods", "3 Events", "4 Beats K1 and K2", "5 Delay and slippage", "6 Five-second data"], r)
