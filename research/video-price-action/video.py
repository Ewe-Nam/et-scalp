"""The three video strategies, as PROTOCOL.md states them. Times are ms since 1970 UTC. side is +1 for a buy.
Rules are written once, for a buy, on an oriented view of the candles; a sell sees the same candles upside down."""
import importlib.util, os
import numpy as np, pandas as pd
_spec = importlib.util.spec_from_file_location("smc", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "session-smc", "lib.py")); S = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(S)   # loader, clocks and levels from Master 22
MIN, DAY, COLS, DATA = S.MIN, S.DAY, S.COLS, S.DATA
SLIP, SEVERE, LIMIT = .05, .25, .55
EXITS = ("1.5R", "2R", "level", "trail"); PAD, LEAST, MOST, MOST_C = .1, 1.0, 5.0, 8.0
SAME, APART, FAR, DEPTH = .5, 5, 60, 1.0                      # double top: tolerance, bars apart, depth between
LIFE, STRONG, NEAR, FAIL, EQ = 36, 1.0, .25, 1.0, .05         # A
FIB, DIP, SIZE, LEGBARS, EFF, WAIT = .786, 1.0, 3.0, 30, .5, 24   # B
BACK, RECENT, TOUCH, WIDE, QUIET, SPAN = 250, 60, 2, .25, 24, 48  # C
WINDOWS = {"Tokyo": ("Asia/Tokyo", 540, 1080), "London": ("Europe/London", 480, 1020), "New York": ("America/New_York", 480, 1020)}


class Frame:
    def __init__(f, T, v, minutes):
        f.m = minutes; f.B, f.O, f.H, f.L, f.C, f.first, f.end = S.bars(T, v["open"], v["high"], v["low"], v["close"], minutes); f.close = f.B + minutes * MIN; f.finish()

    def finish(f):
        p = np.r_[f.C[0], f.C[:-1]]; f.atr = pd.Series(np.maximum(f.H, p) - np.minimum(f.L, p)).rolling(14).mean().values; f.view = {}
        for s in (1, -1):
            o, h, l, c = (f.O, f.H, f.L, f.C) if s == 1 else (-f.O, -f.L, -f.H, -f.C); f.view[s] = (o, h, l, c, S.Market.fractal(h, 1), S.Market.fractal(l, -1))   # swing bars, known two bars later
        f.out = {}; n = len(f.B); q = np.arange(n)
        for s in (1, -1):                                       # bars that close beyond the latest opposite swing already known
            _, _, l, c, _, k = f.view[s]; j = np.searchsorted(k + 2, q, "left") - 1; f.out[s] = np.flatnonzero((j >= 0) & (c < l[k[np.maximum(j, 0)]]))

    def trend(f, s, t):
        """True if the last two known swing highs and lows both rise (for a sell: both fall), using candles closed by time t."""
        q = np.searchsorted(f.close, t, "right") - 1; _, h, l, _, a, b = f.view[s]; i, j = np.searchsorted(a + 2, q, "right"), np.searchsorted(b + 2, q, "right")
        return i > 1 and j > 1 and h[a[i - 1]] > h[a[i - 2]] and l[b[j - 1]] > l[b[j - 2]]


class Market:
    def __init__(k, d):
        k.base = S.Market(d); k.T, k.v, k.mnm = k.base.T, k.base.v, k.base.mnm; k.F = {m: Frame(k.T, k.v, m) for m in (5, 15, 60)}; k.flags = np.zeros(len(k.T), int)
        for z, (zone, a, b) in enumerate(WINDOWS.values()): _, m, w = S.clock(k.T, zone); k.flags |= ((w < 5) & (m >= a) & (m < b)).astype(int) << z   # 1 Tokyo, 2 London, 4 New York

    def closed(k): return (k.mnm >= 945) & (k.mnm < 1080)


def doubles(f, s, single=False):
    """(bar when known, second swing bar, highest high, highest close at the swings, first swing bar)"""
    o, h, l, c, a, _ = f.view[s]; out = []
    for n, y in enumerate(a):
        if y < 20 or y + 2 >= len(h): continue
        if single: out.append((y + 2, y, h[y], c[y - 1:y + 2].max(), y)); continue
        A = f.atr[y + 2]
        for x in a[:n][::-1]:
            if y - x > FAR: break
            if y - x < APART or abs(h[x] - h[y]) > SAME * A: continue
            top = max(h[x], h[y])
            if h[x:y + 1].max() > top: break
            if top - l[x:y + 1].min() >= DEPTH * A: out.append((y + 2, y, top, max(c[x - 1:x + 2].max(), c[y - 1:y + 2].max()), x)); break
    return out


def strategy_a(k, m=5, line="candle", structure="double", entry="engulf", count=None):
    f, g = k.F[m], k.F[{5: 15, 15: 60}[m]]; out = []; n = len(f.B); C = {} if count is None else count; say = lambda x: C.__setitem__(x, C.get(x, 0) + 1)
    for s in (1, -1):
        o, h, l, c, _, _ = f.view[s]; seen = {}
        for kn, y, top, body, x in doubles(f, s, structure == "single"):
            say("structures"); w = np.flatnonzero(c[kn + 1:kn + 1 + LIFE] > top)
            if len(w): seen[kn + 1 + w[0]] = (y, top, body, x)                        # one break: the most recent structure
        for b, (y, top, body, x) in sorted(seen.items()):
            say("broken"); 
            if not g.trend(s, f.close[b]): continue
            say("with the trend"); e = b + 1
            while e < n and c[e] > c[e - 1]: e += 1                                    # the move ends at the first close that is not higher
            if e >= n: continue
            j = np.arange(b, e); good = j[(c[j] - o[j] >= STRONG * f.atr[j - 1])]; r = e - 1; ups = 0
            while r >= 0 and c[r] > o[r]: ups += 1; r -= 1
            if not len(good) or ups < 2: continue
            say("strong break"); level = c[good[np.argmax(c[good] - o[good])]] if line == "candle" else body; A = f.atr[e]; hit = None; touched = False
            for j in range(e, min(e + LIFE, n)):
                if c[j] < top - FAIL * A: break
                near = l[j] <= level + NEAR * A; touched |= near
                if entry == "touch":
                    if near: hit = j; break
                elif j > e and (near or l[j - 1] <= level + NEAR * A) and c[j - 1] < o[j - 1] and c[j] > o[j - 1] and o[j] <= c[j - 1] + EQ * A: hit = j; break
            if touched: say("retested")
            if hit is None: continue
            say("confirmed"); out.append(dict(i=int(f.end[hit]), side=s, far=s * l[hit], atr=f.atr[hit], setup=int(f.B[x]), level=s * level))
    return out


def strategy_b(k, m=15, frac=FIB, entry="limit", count=None):
    f = k.F[m]; out = []; n = len(f.B); C = {} if count is None else count; say = lambda x: C.__setitem__(x, C.get(x, 0) + 1); shut = k.closed(); v = k.v
    for s in (1, -1):
        o, h, l, c, a, _ = f.view[s]; ask_l, ask_o, hi = (v["ask_low"], v["ask_open"], v["high"]) if s == 1 else (-v["bid_high"], -v["bid_open"], -v["low"])
        def dip(b, A):                                                                # latest earlier swing high followed by a real pullback, and the low after it
            for x in a[:np.searchsorted(a, b)][::-1]:
                if b - x > 200: return None
                w = l[x:b + 1]
                if h[x] - w.min() >= DIP * A: return x, x + int(np.argmin(w))
        for b in a:
            if b < 20 or b + 2 >= n: continue
            A = f.atr[b + 2]; p = dip(b, A)
            if p is None: continue
            say("swings"); x, z = p; q = dip(x, A)
            if q is None or not (h[b] > h[x] and l[z] > l[q[1]]): continue
            say("in a trend"); size = h[b] - l[z]; path = abs(np.diff(c[z:b + 1])).sum()
            if size < SIZE * A or b - z > LEGBARS or b == z or c[b] - c[z] < EFF * path: continue
            say("impulses"); level = h[b] - frac * size; i, stop = f.end[b + 2], np.searchsorted(k.T, f.close[b + 2] + WAIT * m * MIN)
            row = dict(side=s, far=s * l[z], atr=A, setup=int(f.B[z]), goal=s * h[b], level=s * level)
            if entry == "limit":
                if l[b:b + 3].min() <= level: say("already there"); continue
                g = np.flatnonzero(ask_l[i:stop] <= level); t = i + g[0] if len(g) else stop
                if t == stop: say("never reached"); continue
                if shut[i:t + 1].any() or (hi[i:t] > h[b]).any(): say("cancelled first"); continue
                say("filled"); out.append(dict(row, i=int(t), price=s * min(ask_o[t], level)))
            else:
                down = (c[b + 1:b + 3] < o[b + 1:b + 3]).any()
                for j in range(b + 3, min(b + 3 + WAIT, n)):
                    if h[j] > h[b] or l[j] < l[z]: break
                    if down and c[j] > o[j] and c[j] > h[j - 1]: out.append(dict(row, i=int(f.end[j]))); break
                    down |= c[j] < o[j]
    return out


def zones(k):
    """For each 17:00 New York trading day: centre, half width, weekly or not, and touches, from days already finished."""
    b = k.base; f = k.F[5]; day = b.day; s = np.flatnonzero(np.r_[True, day[1:] != day[:-1]]); e = np.r_[s[1:], len(day)]; ok = e - s >= 100; s, e = s[ok], e[ok]
    def group(s, e):
        g = Frame.__new__(Frame); g.B, g.O, g.C = f.B[s], f.O[s], f.C[e - 1]; g.H = np.array([f.H[i:j].max() for i, j in zip(s, e)]); g.L = np.array([f.L[i:j].min() for i, j in zip(s, e)]); g.finish(); return g
    D = group(s, e); wk = (day[s] + 3) // 7; a = np.flatnonzero(np.r_[True, wk[1:] != wk[:-1]]); W = group(s[a], np.r_[e[a[1:] - 1], e[-1]])
    q = (b.day * 10 + ((S.clock(f.B, "America/New_York")[1] - 1020) % 1440) // 240); a4 = np.flatnonzero(np.r_[True, q[1:] != q[:-1]]); H4 = group(a4, np.r_[a4[1:], len(q)]); out = {}
    def pivots(g): _, h, _, _, a, c = g.view[1]; return np.r_[a, c], np.r_[g.H[a], g.L[c]], np.r_[np.ones(len(a)), -np.ones(len(c))]
    di, dp, dr = pivots(D); wi, wp, _ = pivots(W); hi, hp, _ = pivots(H4); H1 = k.F[60]; wend = f.close[np.r_[e[a[1:] - 1], e[-1]] - 1]; hend = f.close[np.r_[a4[1:], len(q)] - 1]
    for d in range(60, len(s)):
        now = f.B[s[d]]; g = (di + 2 < d) & (di >= d - BACK); p, r, at = dp[g], dr[g], di[g]; w = WIDE * D.atr[d - 1]; near = abs(p[:, None] - p[None]) <= w; n = near.sum(1)
        ww = wp[(wi + 2 < len(wend)) & (wend[np.minimum(wi + 2, len(wend) - 1)] <= now) & (f.B[s[0]] <= now)]; h4 = hp[(hi + 2 < len(hend)) & (hend[np.minimum(hi + 2, len(hend) - 1)] <= now) & (H4.B[hi] >= now - 90 * DAY)]
        x = np.searchsorted(H1.close, now, "right") - 1; half = min(H1.atr[x], w); got = []
        for j in np.lexsort((-at, -n)):
            m = near[j]
            if n[j] < TOUCH or not ((r[m] > 0).any() and (r[m] < 0).any()) or at[m].max() < d - RECENT or any(abs(p[j] - z[4]) < 2 * w for z in got): continue
            c4 = h4[abs(h4 - p[j]) <= w]; got.append((float(np.median(c4)) if len(c4) else p[j], half, bool((abs(ww - p[j]) <= w).any()), int(n[j]), p[j], D.atr[d - 1]))
        out[int(day[s[d]])] = got
    return out


def strategy_c(k, m=5, how="double", z=None, count=None):
    """how: double (the strategy), neckline, touch, single."""
    f = k.F[m]; n = len(f.B); z = zones(k) if z is None else z; ny, nm, _ = S.clock(f.B, "America/New_York"); day = ny + (nm >= 1020); cut = np.flatnonzero(np.r_[True, day[1:] != day[:-1]]); C = {} if count is None else count; say = lambda x: C.__setitem__(x, C.get(x, 0) + 1); out = []; quiet = QUIET * 5 // m
    span = SPAN * 5 // m
    for s in (1, -1):
        o, h, l, c, _, lows = f.view[s]; busy = -1
        for a, b in zip(cut, np.r_[cut[1:], n]):
            for mid, half, week, touches, *_ in z.get(int(day[a]), []):
                top, bottom = s * mid + half, s * mid - half; w = np.flatnonzero(l[a:b] <= top)
                for j in a + w:
                    if j < quiet + 20 or l[j - quiet:j].min() <= top: continue           # price must have stayed clear above it for two hours
                    if c[j] < bottom: continue
                    say("arrivals"); base = dict(side=s, setup=int(f.B[j]), level=mid, week=week, touches=touches, zone=mid)
                    if how == "touch": out.append(dict(base, i=int(f.end[j]), far=s * bottom, atr=f.atr[j])); continue
                    last = min(j + span, n - 1); g = np.flatnonzero(c[j:last + 1] < bottom); last = j + g[0] if len(g) else last; e = lows[(lows >= j) & (lows + 2 <= last)]; e = e[l[e] >= bottom - half]; first = e[l[e] <= top]; pick = None
                    if how == "single": pick = [(y, l[y]) for y in first[:1]]
                    else:
                        for y in e:
                            A = f.atr[y + 2]; q = [x for x in first if APART <= y - x and abs(l[x] - l[y]) <= SAME * A and l[x:y + 1].min() >= min(l[x], l[y]) and h[x:y + 1].max() - min(l[x], l[y]) >= DEPTH * A]
                            if q: pick = [(y, min(l[q[-1]], l[y]), h[q[-1]:y + 1].max())]; break
                    if not pick: continue
                    say("patterns"); y, low = pick[0][:2]; bar = h[y] if how != "neckline" else pick[0][2]
                    for t in range(y + 2, min(y + (6 if how != "neckline" else 26), last + 1)):
                        if l[t] < low: break
                        if c[t] > o[t] and c[t] > bar: say("confirmed"); out.append(dict(base, i=int(f.end[t]), far=s * low, atr=f.atr[t])); break
    return out


def false_zones(z, rng):
    """Every real level moved up or down by half to one average day."""
    return {d: [(p + rng.choice([-1, 1]) * rng.uniform(.5, 1) * a, h, w, t, q, a) for p, h, w, t, q, a in v] for d, v in z.items()}


def finish(k, rows, m, start, widen=True, count=None):
    """Hours, stop distance and session. One trade per entry minute and side."""
    out = {}; C = {} if count is None else count; shut = k.closed()
    for r in rows:
        i, s = r["i"], r["side"]
        if i >= len(k.T) or k.T[i] < start or not k.flags[i]: continue
        if shut[i] or (i and k.T[i] - k.T[i - 1] > 3 * MIN and "price" not in r): C["closed or no quote"] = C.get("closed or no quote", 0) + 1; continue
        mid = r["price"] if "price" in r else k.v["open"][i]; u = s * (mid - r["far"]) / r["atr"] + PAD
        if not PAD < u <= (MOST if r.get("zone") is None else MOST_C): C["stop too far"] = C.get("stop too far", 0) + 1; continue
        out.setdefault((i, s), dict(r, units=max(u, LEAST) if widen else u, m=m, open=int(k.flags[i])))
    return pd.DataFrame(list(out.values())).sort_values("i").reset_index(drop=True) if out else pd.DataFrame()


def trade(k, i, s, units, atr, m, price=None, goal=None, goal_r=None, exits=EXITS):
    """Every exit for one entry in minute i. price: a limit order's fill. n is in R before slippage; k counts the orders that pay it."""
    v, T, f = k.v, k.T, k.F[m]; ent, ex, bad, good = ("ask_open", "bid_open", "bid_low", "bid_high") if s == 1 else ("bid_open", "ask_open", "ask_high", "ask_low"); wide = v["ask_open"][i] - v["bid_open"][i]
    fill = v[ent][i] if price is None else price; mid = v["open"][i] if price is None else price - s * wide / 2; stop = (mid if price is None else price) - s * units * atr; R = s * (fill - stop)
    now = k.mnm[i]; left = 1005 - now if now < 1005 else 2445 - now; j = min(np.searchsorted(T, T[i] + left * MIN), len(T) - 1)
    if T[j] - T[i] > (left + 10) * MIN and j - 1 > i: j -= 1
    w = np.flatnonzero(s * (v[bad][i:j] - stop) <= 0); hit = i + w[0] if len(w) else j; lead = i + (price is not None); found = True
    if goal is not None: goal_r = s * (goal - fill) / R
    if goal_r is None: t = k.base.target(s, int(np.searchsorted(k.base.B, T[i] // (5 * MIN) * 5 * MIN)), fill + s * R); found = bool(np.isfinite(t)); goal_r = s * (t - fill) / R if found else 2.
    out = dict(R=R, goal_r=goal_r, found=found, spread=wide, time=int(T[i]))
    for name in exits:
        z, raw, slips = hit, None, 2
        if name == "trail":
            q = f.out[s]; b = np.searchsorted(f.end, i, "right"); x = np.searchsorted(q, b)
            if x < len(q) and f.end[q[x]] <= hit and f.end[q[x]] < j: z = f.end[q[x]]; raw = v[ex][z]
        else:
            t = fill + s * R * {"1.5R": 1.5, "2R": 2., "level": goal_r}[name]; w = np.flatnonzero(s * (v[good][lead:hit] - t) >= 0) if hit > lead else []
            if len(w): z, raw, slips = lead + w[0], t, 1
        if raw is None: raw = (stop if z == i or s * (v[ex][z] - stop) > 0 else v[ex][z]) if z < j else v[ex][j]
        half = (v["ask_open"][z] - v["bid_open"][z]) / 2; out.update({"n " + name: s * (raw - fill) / R, "k " + name: slips, "g " + name: s * (raw + s * half - mid) / R, "h " + name: (T[z] - T[i]) / MIN})
        a, b = (s * (v[good][i:z] - fill)).max(initial=0), (s * (v[bad][i:z] - fill)).min(initial=0); last = s * (raw - fill); out.update({"f " + name: max(a, last, 0) / R, "a " + name: min(b, last, 0) / R})
    return out


# name: (strategy, timeframe, maker). The first of each letter is the primary version.
VERSIONS = {
    "A": (5, lambda k, z, c: strategy_a(k, 5, count=c)), "A chart line": (5, lambda k, z, c: strategy_a(k, 5, "line", count=c)), "A M15": (15, lambda k, z, c: strategy_a(k, 15, count=c)),
    "A no engulfing": (5, lambda k, z, c: strategy_a(k, 5, entry="touch", count=c)), "A single top": (5, lambda k, z, c: strategy_a(k, 5, structure="single", count=c)), "A ordinary retest": (5, lambda k, z, c: strategy_a(k, 5, structure="single", entry="touch", count=c)),
    "B": (15, lambda k, z, c: strategy_b(k, 15, count=c)), "B M5": (5, lambda k, z, c: strategy_b(k, 5, count=c)), "B ordinary pullback": (15, lambda k, z, c: strategy_b(k, 15, entry="close", count=c)),
    "B 0.500": (15, lambda k, z, c: strategy_b(k, 15, .5, count=c)), "B 0.700": (15, lambda k, z, c: strategy_b(k, 15, .7, count=c)), "B 0.870": (15, lambda k, z, c: strategy_b(k, 15, .87, count=c)),
    "C": (5, lambda k, z, c: strategy_c(k, 5, z=z, count=c)), "C neckline": (5, lambda k, z, c: strategy_c(k, 5, "neckline", z, c)), "C M15": (15, lambda k, z, c: strategy_c(k, 15, z=z, count=c)),
    "C level only": (5, lambda k, z, c: strategy_c(k, 5, "touch", z, c)), "C single top": (5, lambda k, z, c: strategy_c(k, 5, "single", z, c))}
START = {"exness": "2023-01-01", "oanda-early": "2018-02-08", "oanda-late": "2023-01-01"}


def everything(k, start, counts=None, names=VERSIONS):
    z = zones(k); out = []
    for name in names:
        c = {} if counts is None else counts.setdefault(name, {}); m, make = VERSIONS[name]; d = finish(k, make(k, z, c), m, start, name[0] != "B", c); c["TRADES"] = len(d); out.append(d.assign(what=name))
    return pd.concat(out, ignore_index=True), z
