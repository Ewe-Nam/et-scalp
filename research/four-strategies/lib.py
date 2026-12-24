"""The four signals, fills, exits and controls exactly as PROTOCOL.md states them. Times are ms since 1970."""
import importlib.util, os
import numpy as np
import pandas as pd

_p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "adaptive-exit", "lib.py")
_s = importlib.util.spec_from_file_location("adaptive", _p); adaptive = importlib.util.module_from_spec(_s); _s.loader.exec_module(adaptive)
Path = adaptive.Path

MIN, SLIP, LAT, FRESH, GAP = 60_000, 0.05, 1000, 3000, 6 * 60_000
SHUT = int(19.5 * 60) * MIN
FIXED = (30, 60, 120, 300, 600, 900, 1800)
LOOK = (1, 2, 5, 10, 15, 30)
MAIN = "F300"


def bars(m):
    """m: one row a minute, index = opening time, bid_/ask_ open high low close, n = quote updates."""
    b = pd.DataFrame({k: (m["bid_" + k] + m["ask_" + k]) / 2 for k in ("open", "high", "low", "close")}, index=m.index)
    b["n"] = m["n"].astype(float)
    pc = b.close.shift(); tr = np.maximum(b.high, pc) - np.minimum(b.low, pc)
    b["tr"], b["U"], b["N"] = tr, tr.rolling(60).mean().shift(10), b.n.rolling(60).mean().shift(10)
    b["heat"] = tr.rolling(14).mean() / b.U
    i = b.index.values; b["T"] = i + MIN
    span = lambda k, most: np.r_[np.zeros(k, bool), i[k:] - i[:-k] <= most * MIN]
    b["ok"] = span(30, 30) & span(70, 75) & (b["T"].values % (1440 * MIN) < SHUT) & (b.U.values > 0)
    b["wide"] = span(240, 250)
    return b


def fives(b):
    """Five-minute bars. A bar counts as known only once b.T reaches its end."""
    f = b.groupby(b.index.values // (5 * MIN)).agg(open=("open", "first"), high=("high", "max"), low=("low", "min"), close=("close", "last"))
    f["end"] = (f.index.values + 1) * 5 * MIN
    pc = f.close.shift(); f["atr"] = (np.maximum(f.high, pc) - np.minimum(f.low, pc)).rolling(12).mean()
    f["avg"] = f.close.rolling(12).mean()
    f["whole"] = f.end.diff(12) == 60 * MIN
    f["hi6"], f["lo6"] = f.high.rolling(6).max(), f.low.rolling(6).min()
    rng = (f.hi6 - f.lo6).where(f.end.diff(5) == 25 * MIN)
    usual = rng.groupby(f.end % (1440 * MIN)).transform(lambda x: x.shift().rolling(20, min_periods=10).median())
    f["usual"], f["quiet"] = usual, rng / usual
    return f


def turn(b, s):
    """Prices as a buyer sees them. For sells everything is flipped."""
    return (b.open.values, b.high.values, b.low.values, b.close.values) if s == 1 else (-b.open.values, -b.low.values, -b.high.values, -b.close.values)


def lag(x, k):
    return np.r_[np.full(k, np.nan), x[:-k]]


def roll(x, k, how):
    return getattr(pd.Series(x).rolling(k), how)().values


def rows(b, i, s, base, **more):
    i = np.asarray(i, int)
    return pd.DataFrame(dict(T=b["T"].values[i], side=s, base=s * np.asarray(base, float), U=b.U.values[i], heat=b.heat.values[i], row=i, **more))


def spaced(q):
    """At least six minutes between a strategy's signals, first come first served."""
    q = q.sort_values(["T", "side"], ignore_index=True); keep, last = [], -10**18
    for k, T in enumerate(q["T"].values):
        if T - last >= GAP: keep.append(k); last = T
    return q.iloc[keep].reset_index(drop=True)


def later(b, q):
    """The same setups one minute on, if that minute also closed further the right way."""
    r = q.row.values + 1; ok = r < len(b); q, r = q[ok], r[ok]
    good = (b["T"].values[r] == q["T"].values + MIN) & (q.side.values * (b.close.values[r] - b.close.values[r - 1]) > 0) & b.ok.values[r]
    return q[good].assign(T=q["T"].values[good] + MIN, row=r[good])


def acceleration(b, f, busy=True, faster=True):
    out = []; U, k = b.U.values, np.searchsorted(f.end.values, b["T"].values - 9 * MIN, "right") - 1
    for s in (1, -1):
        o, h, l, c = turn(b, s); d = c - lag(c, 1)
        v3, v2, v1 = c - lag(c, 3), lag(c, 3) - lag(c, 6), lag(c, 6) - lag(c, 9)
        run6, path = c - lag(c, 6), roll(np.abs(d), 6, "sum"); eff = run6 / path
        q = b.ok.values & (k >= 0) & (v3 >= 1.5 * U) & (v2 > 0) & (eff >= 0.6) & (roll(d, 6, "max") <= 0.5 * run6)
        g = f.iloc[np.maximum(k, 0)]; q &= g.whole.values & (s * (g.close.values - g.avg.values) <= g.atr.values)
        if faster: q &= (v3 > v2) & (v2 > v1) & (v3 - v1 >= U) & (eff > lag(eff, 6))
        if busy: q &= roll(b.n.values, 3, "mean") >= 1.25 * b.N.values
        i = np.flatnonzero(q); out.append(rows(b, i, s, roll(l, 6, "min")[i]))
    return pd.concat(out)


def expansion(b, f, quiet=(0, 0.6)):
    out = []; k = np.searchsorted(f.end.values, b.index.values, "right") - 1      # newest five-minute bar complete before this minute opened
    g = f.iloc[np.maximum(k, 0)]; near = (k >= 0) & (b.index.values - g.end.values < 5 * MIN)
    calm = (g.quiet.values > quiet[0]) & (g.quiet.values <= quiet[1])
    r = np.searchsorted(b.index.values, g.end.values) - 1; usual = roll(b.tr.values, 30, "mean")[np.maximum(r, 0)]
    for s in (1, -1):
        o, h, l, c = turn(b, s); edge = g.hi6.values if s == 1 else -g.lo6.values
        q = b.ok.values & near & calm & (c > edge) & (b.tr.values >= 2 * usual) & (c - o >= 0.6 * (h - l))
        i = np.flatnonzero(q); out.append(rows(b, i, s, l[i], quiet=g.quiet.values[i], usual=g.usual.values[i]))
    return pd.concat(out)


def after_pullback(b, q):
    """Wait up to five minutes for a third of the expansion bar to be given back, then for a minute that closes the right way."""
    out = []
    for r in q.itertuples():
        o, h, l, c = TURN[r.side]; i = r.row; size = h[i] - l[i]; low = np.inf
        for j in range(i + 1, min(i + 6, len(b))):
            if b["T"].values[j] - r.T != (j - i) * MIN or c[j] < l[i]: break
            low = min(low, l[j])
            if h[i] - low >= size / 3 and c[j] > o[j]:
                if b.ok.values[j]: out.append((j, r.side, l[i]))
                break
    return pd.concat([rows(b, [x[0] for x in out if x[1] == s], s, [x[2] for x in out if x[1] == s]) for s in (1, -1)])


TURN = {}


def prepare(b):
    TURN.clear(); TURN.update({s: turn(b, s) for s in (1, -1)})


def edges(b):
    """Where the middle 70% of the last 240 minute closes sat, known before each minute opens."""
    r = b.close.rolling(240); return r.quantile(0.15).shift().values, r.quantile(0.85).shift().values


def failed_auction(b, move=0.0, late=False):
    """Fade a trip beyond the busy area that was not accepted. move shifts the edge outward by that share of the area's width."""
    lo, hi = edges(b); width = hi - lo; out = []; U = b.U.values
    for s in (1, -1):                                               # s=1: price dipped below the lower edge and is bought
        o, h, l, c = turn(b, s); edge = (lo if s == 1 else -hi) - move * width
        inside = c > edge; ten = roll(lag(inside.astype(float), 1), 10, "sum") == 10
        start = np.flatnonzero(b.ok.values & b.wide.values & ten & (l <= edge - U)); free = -1
        for a in start:
            if a <= free: continue
            e, u, out_n, low = edge[a], U[a], 0, np.inf
            for j in range(a, min(a + (31 if late else 11), len(b))):
                if b.index.values[j] - b.index.values[a] != (j - a) * MIN: break
                low = min(low, l[j]); out_n += c[j] < e
                if not late and out_n >= 5: break
                if c[j] >= e + 0.25 * u and c[j] > o[j]:
                    if (out_n >= 5) == late and b.ok.values[j]: out.append((j, s, low - 0.25 * u))
                    break
            free = j
    return pd.concat([rows(b, [x[0] for x in out if x[1] == s], s, [x[2] for x in out if x[1] == s]) for s in (1, -1)])


def exhaustion(b, f, stall=True, busy=True):
    out = []; U, n, T, op = b.U.values, b.n.values, b["T"].values, b.index.values; E = f.end.values
    for s in (1, -1):
        o, h, l, c = turn(b, s); fc = s * f.close.values
        fh, fl = (f.high.values, f.low.values) if s == 1 else (-f.low.values, -f.high.values)
        net = fc - lag(fc, 3); size = lag(f.atr.values, 3); span = roll(fh, 3, "max") - roll(fl, 3, "min")
        push = np.flatnonzero((net >= 2.5 * size) & (net >= 0.7 * span) & (E - lag(E.astype(float), 3) == 15 * MIN)); done = set()
        for k in push:
            a, z = np.searchsorted(op, E[k] - 15 * MIN), np.searchsorted(T, E[k], "right") - 1      # first and last minute of the push
            low0 = l[a:z + 1].min()
            for j in range(z + 1, min(z + 31, len(b))):
                if T[j] - E[k] != (j - z) * MIN: break
                x = a + int(np.flatnonzero(h[a:j + 1] == h[a:j + 1].max())[-1]); away = j - x       # minutes since the extreme
                if away > 20 or (x, s) in done: break
                if away < 6 or not b.ok.values[j]: continue
                low = l[x + 1:j + 1].min(); back = (h[x] - low) / (h[x] - low0)
                if not 0.25 <= back <= 0.62: continue
                if stall:
                    before, old = l[x + 1:j - 2].min(), min(l[x + 1:j - 5].min() if j - 5 > x + 1 else h[x], h[x])
                    new = l[j - 2:j + 1].min(); mid = (h[j - 2:j + 1].max() + new) / 2
                    if not (old - before >= 0.5 * U[j] and before - new <= 0.25 * U[j] and c[j] >= mid): continue
                    if busy and n[j - 2:j + 1].mean() < n[x + 1:j - 2].mean(): continue
                done.add((x, s)); out.append((j, s, low - 0.25 * U[j], h[j - 2:j + 1].max())); break
    return pd.concat([rows(b, [x[0] for x in out if x[1] == s], s, [x[2] for x in out if x[1] == s], trigger=[s * x[3] for x in out if x[1] == s]) for s in (1, -1)])


def signals(b):
    """Every version of every strategy, spaced and in time order."""
    f = fives(b); prepare(b)
    A, B, C, D = acceleration(b, f), expansion(b, f), failed_auction(b), exhaustion(b, f)
    S = dict(A=A, A1=acceleration(b, f, busy=False), A2=acceleration(b, f, faster=False), A3=later(b, A),
             B=B, B1=expansion(b, f, (0.6, 99)), B2=after_pullback(b, B), B3=expansion(b, f, (0, 0.45)),
             C=C, C1=pd.concat([failed_auction(b, 0.25), failed_auction(b, -0.25)]), C2=failed_auction(b, late=True), C3=later(b, C),
             D=D, D1=D, D2=exhaustion(b, f, stall=False), D3=exhaustion(b, f, busy=False))
    return {k: spaced(q) for k, q in S.items()}


# ---------------------------------------------------------------- fills and exits

def fill(t, bid, ask, q, kind=None, delay=LAT, confirm=False):
    """Fill each signal. t, bid, ask: quotes, or for minute bars four points a minute with kind 0 open, 1 worst, 2 best, 3 close.
    q has either base (a stop price) or mult (a stop distance in U). Returns trades and why the others were refused."""
    out, no = [], dict(unconfirmed=0, stale=0, chased=0, wide_stop=0)
    for r in q.itertuples():
        T, s, U = r.T, r.side, r.U
        if kind is None:
            was = np.searchsorted(t, T, "right") - 1; when = T
            if confirm:
                a, z = np.searchsorted(t, [T, T + MIN], "right"); hit = np.flatnonzero(s * ((bid[a:z] + ask[a:z]) / 2 - r.trigger) > 0)
                if not len(hit): no["unconfirmed"] += 1; continue
                when = t[a + hit[0]]
            when += delay; i = np.searchsorted(t, when, "right") - 1
            if was < 0 or when - t[i] > FRESH: no["stale"] += 1; continue
        else:
            i = np.searchsorted(t, T, "left"); was = i - 1                 # the open of the minute that starts at T
            if i >= len(t) or was < 0 or t[i] - T > FRESH: no["stale"] += 1; continue
            when = t[i]
        if s * (bid[i] + ask[i] - bid[was] - ask[was]) / 2 > 2 * U: no["chased"] += 1; continue
        price = (ask[i] if s == 1 else bid[i]) + s * SLIP; exit_side = bid[i] if s == 1 else ask[i]
        room = r.mult * U if hasattr(r, "mult") else max(s * (exit_side - r.base), 2 * U)
        if room > 6 * U: no["wide_stop"] += 1; continue
        out.append(dict(T=int(T), t=int(when), i=int(i), side=int(s), price=price, R=room + s * (price - exit_side), bid=bid[i], ask=ask[i], atr=U,
                        mult=room / U, heat=r.heat, sig=r.Index))
    return out, no


def exits(p, C, every_exit):
    """after = planned holding time in ms, or None for the 30-minute limit. C: minute closes T, open, close."""
    names = {f"F{h}": dict(after=h * 1000.0) for h in (FIXED if every_exit else (300,)) if p.kind is None or h >= 60}
    if every_exit:
        k = slice(np.searchsorted(C["T"], p.t0, "right"), np.searchsorted(C["T"], p.t0 + 30 * MIN, "right"))
        T, o, c = C["T"][k], C["open"][k], C["close"][k]; s = p.s; before = C["close"][np.maximum(np.arange(k.start, k.stop) - 5, 0)]
        first = lambda q: float(T[np.argmax(q)] - p.t0) if q.any() else None
        g = p.g[np.maximum(np.searchsorted(p.t, T, "right") - 1, 0)]; bad = s * (c - o) < 0
        names["INV"] = dict(after=first(g <= -0.5 * p.R))
        names["MOM"] = dict(after=first(bad & np.r_[False, bad[:-1]] & (s * (c - before) < 0)) if len(T) else None)
        names["TRAIL"] = dict(trail=True)
    return names


def trade(e, t, bid, ask, C, kind=None, every_exit=True):
    """One trade under each exit, plus what the midpoint did."""
    p = Path(e, t, bid, ask, dict(T=C["T"]), cap_min=30, kind=kind); d = {k: e[k] for k in ("T", "side", "R", "atr", "mult", "heat")}
    d["spread"] = e["ask"] - e["bid"]; rel = p.t - p.t0
    for h in LOOK:
        j = np.searchsorted(rel, h * MIN + (0 if kind is None else -1), "right") - 1
        good = rel[-1] >= h * MIN and h * MIN - rel[j] <= MIN; d[f"m{h}"] = p.m[j] / e["atr"] if good else np.nan
        if h in (5, 15, 30): d[f"rng{h}"] = np.ptp(p.m[:j + 1]) / e["atr"] if good else np.nan
    d["whole"] = np.isfinite(d["m30"])
    if not d["whole"]: return d
    for k, x in exits(p, C, every_exit).items():
        r = p.run(cap=30, **x); d.update({k: r["net"], k + "g": r["mid"] / e["R"], k + "h": r["hold"], k + "s": r["why"] in ("stop", "trail")})
        if k == MAIN: d["mfe"], d["mae"] = r["mfe"], r["mae"]
    if every_exit and kind is None: d["slow_stop"] = p.run(after=300_000.0, every=3)["net"]
    return d


def controls(b, e, rng, times=3):
    """K1 and K2 for filled trades e, from this month's bars b."""
    c = b[b.ok.values & np.isfinite(b.heat.values)]; T = c["T"].values; hour, clock, day = T // (60 * MIN) % 24, T % (1440 * MIN), T // (1440 * MIN)
    band = lambda x: np.searchsorted([0.8, 1.25, 1.8], x, "right"); B = band(c.heat.values); k1, k2 = [], []
    pools, clocks = {}, pd.Series(np.arange(len(c))).groupby(clock).apply(lambda x: x.values)
    for x in e:
        key = (x["T"] // (60 * MIN) % 24, int(band(x["heat"])))
        if key not in pools: pools[key] = np.flatnonzero((hour == key[0]) & (B == key[1]))
        pool = pools[key]
        for r in rng.choice(pool, times, replace=len(pool) < times): k1.append((r, x))
        same = clocks.get(x["T"] % (1440 * MIN), np.array([], int)); same = same[day[same] != x["T"] // (1440 * MIN)]
        for r in rng.choice(same, min(times, len(same)), replace=False): k2.append((r, x))
    f = lambda k: pd.DataFrame(dict(T=T[[r for r, _ in k]], side=[x["side"] for _, x in k], mult=[x["mult"] for _, x in k],
                                    U=c.U.values[[r for r, _ in k]], heat=c.heat.values[[r for r, _ in k]])).sort_values("T", ignore_index=True)
    return f(k1), f(k2)


def study(b, S, quotes, seed):
    """Everything for one month. quotes(side) -> t, bid, ask, kind."""
    C = {k: b[k].values for k in ("T", "open", "close")}; R, N, F = {}, {}, {}
    def go(name, q, full, **k):
        got, no = [], {}
        for s in (1, -1):
            t, bid, ask, kind = quotes(s); e, n = fill(t, bid, ask, q[q.side == s], kind, **k); no = {x: no.get(x, 0) + v for x, v in n.items()}
            got += [(x, trade(x, t, bid, ask, C, kind, full)) for x in e]
        got.sort(key=lambda x: x[0]["T"]); R[name] = pd.DataFrame([d for _, d in got]); F[name] = [e for e, d in got if d["whole"]]
        N[name] = dict(signals=len(q), **no, no_30_minutes=len(got) - len(F[name]), trades=len(F[name]))
    ticks = quotes(1)[3] is None; rng = np.random.default_rng(seed)
    for name, q in S.items():
        if name == "D1" and not ticks: continue
        go(name, q, len(name) == 1, **(dict(confirm=True) if name == "D1" else {}))
        if len(name) == 1:
            for k, c in zip(("K1", "K2"), controls(b, F[name], rng) if F[name] else ()): go(name + k, c, True)
            if ticks:
                for w in (3, 5): go(f"{name}+{w}s", q, False, delay=w * 1000)
    return {k: v[v.whole] if len(v) else v for k, v in R.items()}, N


def minute_quotes(m):
    """Each minute as open, worst, best, close for the side that is trading."""
    t = (m.index.values[:, None] + [1, 2, 3, MIN - 1]).ravel(); kind = np.tile([0, 1, 2, 3], len(m)); out = {}
    for s, (x, y) in {1: ("low", "high"), -1: ("high", "low")}.items():
        out[s] = (t, *(m[[f"{a}_open", f"{a}_{x}", f"{a}_{y}", f"{a}_close"]].values.ravel() for a in ("bid", "ask")), kind)
    return out.__getitem__


def boot(sets, n=4000, seed=1, level=95):
    """Mean of each (T, x) set, resampling whole days together, and the signed sum of the means."""
    rng = np.random.default_rng(seed); parts = []
    for T, x, sign in sets:
        T, x = np.asarray(T), np.asarray(x, float); ok = np.isfinite(x)
        parts.append((pd.DataFrame(dict(x=x[ok], d=T[ok] // (1440 * MIN))).groupby("d").x.agg(["sum", "size"]), sign))
    days = sorted(set().union(*[p.index for p, _ in parts])); w = rng.multinomial(len(days), np.full(len(days), 1 / len(days)), n); est, sim = 0, 0
    with np.errstate(all="ignore"):
        for p, sign in parts:
            a = p.reindex(days, fill_value=0).values.astype(float); est += sign * a[:, 0].sum() / a[:, 1].sum(); sim = sim + sign * (w @ a[:, 0]) / (w @ a[:, 1])
    return est, *np.nanpercentile(sim, [(100 - level) / 2, 100 - (100 - level) / 2])
