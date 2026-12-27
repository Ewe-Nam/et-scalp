"""Prints the tables in TABLES.md from data/research-24/results.pkl. Dollars an ounce unless a heading says otherwise."""
import os, pickle, sys
import numpy as np, pandas as pd
from run import BINS, H, OUT, SES
sys.stdout.reconfigure(encoding="utf-8"); R = pickle.load(open(os.path.join(OUT, "results.pkl"), "rb")); X = R["ex"]; Y = (2023, 2024, 2025); NAME = dict(Tokyo="Tokyo", London="London", NewYork="New York", Overlap="Overlap")
SLIP = dict(zero=0, conservative=.05, severe=.25)      # assumed, each market order
STOPS = (1.0, 2.5, 4.5)


def q(c, p): return np.searchsorted(np.cumsum(c), p * c.sum()) / 1000
def add(field, key, yr=None): return sum(m[field][key] for m in X if yr in (None, m["year"]))
def table(head, rows): print("| " + " | ".join(head) + " |\n|" + "---|" * len(head)); [print("| " + " | ".join(map(str, r)) + " |") for r in rows]; print()
def when(ms): return pd.to_datetime(ms, unit="ms").strftime("%Y-%m-%d %H:%M:%S")


print("# Master 24 tables\n\nMade by `report.py`. Exness figures come from its indicative archive, not from fills.\n")
for field, what in (("seconds", "each second's standing quote"), ("quotes", "every recorded quote")):
    print(f"## Exness spread, counting {what}\n"); rows = []
    for y in Y:
        for n in SES:
            c = add(field, n, y); hi = max((m["max"][n] for m in X if m["year"] == y)); mx = f"{hi[0]/1000:.3f} ({when(hi[1])})" if field == "quotes" else f"{np.flatnonzero(c)[-1]/1000:.3f}"
            rows.append([y, NAME[n], f"{c.sum():,}", *(f"{q(c, p):.3f}" for p in (.5, .75, .9, .95, .99, .999)), mx, f"{100*c[:551].sum()/c.sum():.3f}%", f"{c[551:].sum():,}"])
    table(["Year", "Session", "Observations", "Median", "75%", "90%", "95%", "99%", "99.9%", "Maximum (UTC)", "At or under $0.55", "Over"], rows)
print("## Exness spread by month\n"); table(["Month", "Median", "95%", "99.9%", "Median price", "Ask below bid"], [[m["month"].replace("_", "-"), *(f"{q(sum(m['seconds'][n] for n in ('Tokyo','London','NewYork')) - m['seconds']['Overlap'], p):.3f}" for p in (.5, .95, .999)), f"{m['price']:,.0f}", m["bad"]] for m in X])
print("## Session opens and closes, 15 minutes either side, Exness, all years\n"); rows = []
for n in ("Tokyo", "London", "NewYork"):
    for tag in ("open", "close"):
        for side in ("before", "after")[: 1 if (n, tag) == ("NewYork", "close") else 2]: c = add("edge", (n, tag, side)); rows.append([NAME[n], tag, side, f"{c.sum():,}", *(f"{q(c, p):.3f}" for p in (.5, .95, .99, .999)), f"{100*c[551:].sum()/c.sum():.3f}%"])
table(["Session", "Point", "Side", "Seconds", "Median", "95%", "99%", "99.9%", "Over $0.55"], rows)
print("## Round the daily break, Exness, New York clock\n"); rows = []
for y in Y:
    c = pd.concat([m["clock"] for m in X if m["year"] == y])
    for lo, hi in ((960, 1005), (1005, 1015), (1015, 1020), (1020, 1080), (1080, 1085), (1085, 1095), (1095, 1110), (1110, 1140), (1140, 1200)):
        w = c[(c.index >= lo) & (c.index < hi)]; f = lambda v: f"{v//60:02d}:{v%60:02d}"
        rows.append([y, f"{f(lo)} to {f(hi)}", f"{int(w.n.sum()):,}", *( [f"{w['sum'].sum()/w.n.sum()/1000:.3f}", f"{w['max'].max()/1000:.3f}", f"{100*w.over.sum()/w.n.sum():.2f}%"] if len(w) else ["-"] * 3)])
table(["Year", "New York time", "Seconds with a quote", "Mean", "Maximum", "Over $0.55"], rows)
print("## OANDA practice spread at each minute's end\n"); rows = []
for y in (2023, 2024, 2025, 2026, "Dec26"):
    for n in SES: c = R["oanda"][y, n]; rows.append(["7 to 18 Dec 2026" if y == "Dec26" else y, NAME[n], f"{c.sum():,}", *(f"{q(c, p):.2f}" for p in (.5, .75, .9, .95)), f"{100*c[:551].sum()/c.sum():.1f}%"])
table(["Year", "Session", "Minutes", "Median", "75%", "90%", "95%", "At or under $0.55"], rows)
print("## Exness movement needed, by commission and slippage, 2025\n\nSpread is half paid at entry and half at exit, from both recorded quotes. Commission per ounce is the round trip.\n"); rows = []
for acc, com in (("No commission", 0), ("Raw Spread rate", .07), ("Zero rate", .11)):
    for s, v in SLIP.items():
        for h in H: c = sum(add("pair", (n, h), 2025) for n in ("Tokyo", "London", "NewYork")) - add("pair", ("Overlap", h), 2025); rows.append([acc, s, h, *(f"{q(c, p) + com + 2*v:.3f}" for p in (.5, .95, .999))])
table(["Commission", "Slippage", "Hold, s", "Median", "95%", "99.9%"], rows)
print("## How often gold moved far enough, either way, Exness mid price\n\nThe larger-than-cost share for a perfect forecast of direction. Not a result anyone could plan to get.\n")
def share(n, h, y, need): c = add("move", (n, h), y); return 100 * c[int(round(need * 100)):].sum() / c.sum()
def med(n, h, y): c = add("move", (n, h), y); return np.searchsorted(np.cumsum(c), .5 * c.sum()) / 100
rows = [[y, NAME[n], h, f"{add('move', (n, h), y).sum():,}", f"{med(n, h, y):.2f}", *(f"{share(n, h, y, v):.0f}%" for v in (.11, .19, .21, .29, .51, .69, 1.0))] for y in Y for n in SES for h in H]
table(["Year", "Session", "Hold, s", "Entries", "Median move", *(f"Over ${v:.2f}" for v in (.11, .19, .21, .29, .51, .69, 1.0))], rows)
print("## How often direction would have to be right, 2025, fixed-time exit\n\nAssumes right and wrong calls catch the same average move. Costs: $0.212 is the recorded spread plus assumed $0.05 an order; $0.612 uses assumed $0.25 an order. 'Never' means the average move is smaller than the cost.\n"); rows = []
mid = (np.arange(6000) + .5) / 100
for n in SES:
    for h in H:
        c = add("move", (n, h), 2025); m = (c * mid).sum() / c.sum(); f = lambda k: f"{50*(1+k/m):.0f}%" if k < m else "Never"; rows.append([NAME[n], h, f"{m:.2f}", f(.112), f(.212), f(.612), f(1.0)])
table(["Session", "Hold, s", "Average move", "Cost $0.112", "Cost $0.212", "Cost $0.612", "OANDA 2025, $1.00"], rows)
