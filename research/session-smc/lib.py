"""Raid, displacement, gap, retracement: exactly as PROTOCOL.md states it. Times are ms since 1970 UTC. side is +1 for a buy."""
import glob, os
import numpy as np, pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__)); DATA = os.path.join(HERE, "..", "..", "data"); MIN = 60_000; DAY = 1440 * MIN
SLIP, LIMIT = .05, .55
STAND, BACK, WINDOW, WAIT, BODY, SWING_AGE, SWING_LIFE = 12, 3, 12, 120, 1.0, 60, DAY
PAD, LEAST, MOST, HOLD = .1, 1.0, 5.0, 240
COLS = [f"{s}_{k}" for s in ("bid", "ask") for k in ("open", "high", "low", "close")]
TOKYO, LONDON, NEWYORK, OVERLAP = "Tokyo", "London", "New York", "London-New York"
SESSIONS = (TOKYO, LONDON, OVERLAP, NEWYORK); EXITS = ("1.5R", "2R", "liquidity", "structure")
KINDS = ("previous day", "previous session", "current session", "M15 swing")


def load(source):
    if source == "exness":
        d = pd.concat([pd.read_pickle(f) for f in sorted(glob.glob(os.path.join(DATA, "research-10r", "min", "*.pkl")))])
        d.insert(0, "time", d.index.as_unit("ms").asi8); d = d[["time"] + COLS]
    elif source == "oanda-early": d = pd.concat([pd.read_csv(f, usecols=["time"] + COLS) for f in sorted(glob.glob(os.path.join(DATA, "research-21", "m1_*.csv")))])
    else: d = pd.read_csv(os.path.join(DATA, "history", "XAUUSD-1m.csv"), usecols=["time"] + COLS)
    return d.drop_duplicates("time").sort_values("time").reset_index(drop=True)


def clock(T, zone):
    n = pd.DatetimeIndex(pd.to_datetime(T, unit="ms", utc=True)).tz_convert(zone); local = n.tz_localize(None).as_unit("ms").asi8
    return local // DAY, (local % DAY) // MIN, np.asarray(n.weekday)


def bars(T, o, h, l, c, minutes):
    g = T // (minutes * MIN); s = np.flatnonzero(np.r_[True, g[1:] != g[:-1]]); e = np.r_[s[1:], len(T)] - 1
    return g[s] * minutes * MIN, o[s], np.maximum.reduceat(h, s), np.minimum.reduceat(l, s), c[e], s, e + 1


class Market:
    def __init__(self, d):
        self.T = T = d.time.values; self.v = v = {k: d[k].values.astype(float) for k in COLS}
        for k in ("open", "high", "low", "close"): v[k] = np.round((v["bid_" + k] + v["ask_" + k]) / 2, 6)
        self.B, self.O, self.H, self.L, self.C, self.first, self.end = bars(T, v["open"], v["high"], v["low"], v["close"], 5)
        B, H, L, C = self.B, self.H, self.L, self.C; p = np.r_[C[0], C[:-1]]; tr = np.maximum(H, p) - np.minimum(L, p); self.atr = pd.Series(tr).rolling(14).mean().values   # known at each bar's close
        ny, nm, nw = clock(B, "America/New_York"); self.day = ny + (nm >= 17 * 60); self.windows()
        self.mnm = clock(T, "America/New_York")[1]
        self.hi, self.lo = self.swings5(H, 1), self.swings5(L, -1); self.levels()

    def windows(self):
        """Session of each M5 bar by its start, plus one id per open session so that ranges never cross two of them."""
        B = self.B; inside, ident = {}, {}
        for name, zone, a, b in ((TOKYO, "Asia/Tokyo", 540, 1080), (LONDON, "Europe/London", 480, 1020), (NEWYORK, "America/New_York", 480, 1020)):
            d, m, w = clock(B, zone); inside[name] = (w < 5) & (m >= a) & (m < b); ident[name] = d
        self.inside, self.ident = inside, ident; t, l, n = inside[TOKYO], inside[LONDON], inside[NEWYORK]
        self.session = np.select([l & n, l, n, t], [OVERLAP, LONDON, NEWYORK, TOKYO], ""); self.shared = t & l

    @staticmethod
    def fractal(x, s):
        k = np.zeros(len(x), bool); y = s * x
        k[2:-2] = (y[2:-2] > y[1:-3]) & (y[2:-2] > y[:-4]) & (y[2:-2] > y[3:-1]) & (y[2:-2] > y[4:]); return np.flatnonzero(k)

    def swings5(self, x, s):
        k = self.fractal(x, s); return k + 2, x[k], k                                  # known once bar k+2 has closed

    def levels(self):
        """Every reference level: price, side (+1 a high), kind, first bar on which it may be used, last bar, and the bar that first trades beyond it."""
        B, H, L, n = self.B, self.H, self.L, len(self.B); out = []
        s = np.flatnonzero(np.r_[True, self.day[1:] != self.day[:-1]]); e = np.r_[s[1:], n]
        for i in range(len(s) - 1):
            if e[i] - s[i] >= 100: out += [(H[s[i]:e[i]].max(), 1, 0, e[i], e[i + 1]), (L[s[i]:e[i]].min(), -1, 0, e[i], e[i + 1])]
        self.run = {1: np.full(n, np.nan), -1: np.full(n, np.nan)}
        for name in (TOKYO, LONDON, NEWYORK):
            w = np.flatnonzero(self.inside[name]); cut = np.flatnonzero(np.r_[True, np.diff(self.ident[name][w]) != 0]); spans = [(w[a], w[b - 1] + 1) for a, b in zip(cut, np.r_[cut[1:], len(w)])]
            for i, (a, b) in enumerate(spans):
                last = spans[i + 1][1] if i + 1 < len(spans) else n
                if b < n and b - a >= 60: out += [(H[a:b].max(), 1, 1, b, last), (L[a:b].min(), -1, 1, b, last)]
                for x, side in ((H, 1), (L, -1)):                                      # a range so far counts once its extreme has stood for STAND bars
                    best, at = side * x[a], a
                    for j in range(a + 1, b):
                        if j - at > STAND:
                            old = self.run[side][j]; self.run[side][j] = side * best if np.isnan(old) else side * max(side * old, best)
                            if side * x[j] > best: out.append((side * best, side, 2, j, j + 1))
                        if side * x[j] > best: best, at = side * x[j], j
        T15, _, h, l, _, _, _ = bars(self.T, self.v["open"], self.v["high"], self.v["low"], self.v["close"], 15)
        for x, side in ((h, 1), (l, -1)):
            k = self.fractal(x, side); known = np.searchsorted(B, T15[k + 2] + 15 * MIN); last = np.searchsorted(B, T15[k + 2] + 15 * MIN + SWING_LIFE)
            out += [(x[q], side, 3, a, b) for q, a, b in zip(k, known, last)]
        z = pd.DataFrame(out, columns=["price", "side", "kind", "a", "b"]); z = z[z.a < z.b].reset_index(drop=True); hit = np.full(len(z), n)
        for i, (p, s, a, b) in enumerate(zip(z.price.values, z.side.values, z.a.values, z.b.values)):
            w = np.flatnonzero(s * ((H if s == 1 else L)[a:b] - p) > 0); hit[i] = a + w[0] if len(w) else n
        z["hit"] = hit; self.lev = z; self.pa = {s: z[z.side == s] for s in (1, -1)}

    def target(self, side, bar, floor):
        """Nearest unbroken opposing level at least as far as floor, known at the close of the bar before `bar`."""
        z = self.pa[side]; q = z.price.values[(z.a.values <= bar) & (z.b.values > bar) & (z.hit.values >= bar) & (z.kind.values != 2)]; r = self.run[side][bar] if bar < len(self.B) else np.nan
        q = np.r_[q, r] if np.isfinite(r) else q; q = q[side * (q - floor) >= 0]; return side * (side * q).min() if len(q) else np.nan


def raids(k):
    """One event per side and closing bar. The close back inside must come on the piercing bar or one of the next two."""
    C, H, L, n = k.C, k.H, k.L, len(k.B); z = k.lev[k.lev.hit < n]; got = {}
    for p, s, kind, h in zip(z.price.values, z.side.values, z.kind.values, z.hit.values):
        for r in range(h, min(h + BACK, n)):
            if s * (C[r] - p) < 0:
                far = H[h:r + 1].max() if s == 1 else -L[h:r + 1].min(); e = got.setdefault((r, -s), [far, kind, h]); e[0] = max(e[0], far); e[1] = min(e[1], kind); e[2] = min(e[2], h); break
    return [dict(r=r, side=side, far=-side * v[0], kind=KINDS[v[1]], pierce=v[2]) for (r, side), v in sorted(got.items())]


def sequence(k, e, count=None):
    """Follow one raid to the bar at whose close the setup is ready. None if a step is missing."""
    r, s, far = e["r"], e["side"], e["far"]; B, O, H, L, C, A = k.B, k.O, k.H, k.L, k.C, k.atr; n = len(B); say = lambda x: count.__setitem__(x, count.get(x, 0) + 1) if count is not None else None
    known, price, at = k.hi if s == 1 else k.lo; j = np.searchsorted(known, r, "right") - 1; swing = None
    while j >= 0 and at[j] >= r - SWING_AGE:
        if s * (price[j] - C[r]) > 0: swing = price[j]; break
        j -= 1
    if swing is None: return None
    say("has a swing to break"); last = min(r + WINDOW, n - 2); broke = d = None; strong = False; low = L if s == 1 else -H
    for j in range(r + 1, last + 2):
        if s * ((L if s == 1 else H)[j] - far) < 0: break                              # the raid extreme has gone
        if j <= last:
            if broke is None and s * (C[j] - swing) > 0: broke = j
            if s * (C[j] - O[j]) >= BODY * A[j - 1]: strong = True
        q = j - 1                                                                     # bar j closes the three-candle pattern around q
        if d is None and q > r and q <= last and s * (C[q] - O[q]) >= BODY * A[q - 1] and B[j] - B[q - 1] == 10 * MIN:
            near, edge = (L[j], H[q - 1]) if s == 1 else (H[j], L[q - 1])
            if s * (near - edge) > 0: d = (q, j, near, edge)
        if d is not None and broke is not None:
            ready = max(d[1], broke)
            if any(s * (C[x] - d[3]) < 0 for x in range(d[1] + 1, ready + 1)): return None
            say("strong candle"); say("structure break"); say("gap"); return dict(swing=swing, disp=d[0], broke=broke, near=d[2], edge=d[3], ready=ready)
    if strong: say("strong candle"); broke is not None and say("structure break")
    return None


def confirm(k, e, q):
    """First M1 confirmation after a retracement into the gap. Returns the minute index that closes it, or a reason."""
    s, T, v = e["side"], k.T, k.v; a = k.end[q["ready"]]; b = np.searchsorted(T, k.B[q["ready"]] + (5 + WAIT) * MIN); touched = False; o, h, l, c = v["open"], v["high"], v["low"], v["close"]
    for i in range(a, b):
        if s * ((l if s == 1 else h)[i] - e["far"]) < 0 or s * (c[i] - q["edge"]) < 0: return "invalidated"
        touched |= s * ((l if s == 1 else h)[i] - q["near"]) <= 0
        if touched and s * (c[i] - o[i]) > 0 and s * (c[i] - (h if s == 1 else l)[i - 1]) > 0: return i
    return "touched, not confirmed" if touched else "never retraced"


def risk(k, i, side, far):
    """Stop distance from the midpoint in M5 ATR units, for an entry at minute i. None if the entry is not allowed."""
    if i >= len(k.T): return None
    m = k.mnm[i]; b = np.searchsorted(k.B, k.T[i] // (5 * MIN) * 5 * MIN) - 1
    if 945 <= m < 1080 or b < 14: return None
    a = k.atr[b]; return dict(i=i, atr=a, bar=b + 1, units=side * (k.v["open"][i] - far) / a + PAD)


def trade(k, i, side, units, atr, bar, goal=None, exits=EXITS):
    """Every exit for one entry at the open of minute i. goal: the liquidity target in R, or None to look it up."""
    v, T = k.v, k.T; s = side; ent, ex, adverse, good = ("ask_open", "bid_open", "bid_low", "bid_high") if s == 1 else ("bid_open", "ask_open", "ask_high", "ask_low")
    mid = v["open"][i]; fill = v[ent][i] + s * SLIP; stop = mid - s * units * atr; R = s * (fill - stop); m = k.mnm[i]; left = 1005 - m if m < 1005 else 1005 + 1440 - m
    j = np.searchsorted(T, T[i] + min(HOLD, left) * MIN); j = min(j, len(T) - 1)
    if T[j] - T[i] > (min(HOLD, left) + 10) * MIN and j - 1 > i: j -= 1                                  # quotes ended first: leave at the last one
    w = np.flatnonzero(s * (v[adverse][i:j] - stop) <= 0); hit = i + w[0] if len(w) else j; found = True
    if goal is None: t = k.target(s, bar, fill + s * R); found = np.isfinite(t); goal = s * (t - fill) / R if found else 2.0
    out = dict(R=R, goal=goal, found=found, spread=v["ask_open"][i] - v["bid_open"][i], minute=i, time=int(T[i]))
    for name in exits:
        z, raw, slip = hit, None, SLIP
        if name == "structure":
            known, price, _ = k.lo if s == 1 else k.hi; b = bar
            while b < len(k.B) and k.end[b] <= hit and k.end[b] < j:                                       # a bar that closes at minute end[b] is acted on there
                q = np.searchsorted(known, b, "left") - 1
                if q >= 0 and s * (k.C[b] - price[q]) < 0: z = k.end[b]; raw = v[ex][z]; break
                b += 1
        else:
            t = fill + s * R * {"1.5R": 1.5, "2R": 2.0, "liquidity": goal}[name]; w = np.flatnonzero(s * (v[good][i:hit] - t) >= 0)
            if len(w): z, raw, slip = i + w[0], t, 0.0
        if raw is None:
            if z < j: raw = stop if z == i or s * (v[ex][z] - stop) > 0 else v[ex][z]
            else: raw = v[ex][j]
        half = (v["ask_open"][z] - v["bid_open"][z]) / 2; out["n " + name] = (s * (raw - fill) - slip) / R; out["g " + name] = s * (raw + s * half - mid) / R; out["h " + name] = (T[z] - T[i]) / MIN
    return out


def setups(k, start, count=None):
    """Full setups, plus the two shorter versions used as baselines: 'raid' alone, and 'ready' without the retracement."""
    rows, used = [], set(); C = {} if count is None else count
    for e in raids(k):
        r = e["r"]; ses = k.session[r]
        if k.B[r] < start or not ses: continue
        f = C.setdefault(ses, {}); say = lambda x: f.__setitem__(x, f.get(x, 0) + 1); say("raids"); base = dict(e, session=ses, shared=bool(k.shared[r]), raid_time=int(k.B[r] + 5 * MIN))
        def add(what, i, **more):
            q = risk(k, i, e["side"], e["far"])
            if q is None: return "too late in the day"
            if q["units"] > MOST or q["units"] <= PAD: return "stop too far"
            q["units"] = max(q["units"], LEAST); rows.append(dict(base, what=what, **q, **more)); return "entered"
        add("raid", k.end[r]); q = sequence(k, e, f)
        if q is None: continue
        key = (q["disp"], e["side"])
        if key in used: say("same gap as an earlier raid"); continue
        used.add(key); more = dict(disp_time=int(k.B[q["disp"]] + 5 * MIN), break_time=int(k.B[q["broke"]] + 5 * MIN), near=q["near"], edge=q["edge"], swing=q["swing"]); add("ready", k.end[q["ready"]], **more); i = confirm(k, e, q)
        if isinstance(i, str): say(i); continue
        say("valid setups")
        if i + 1 >= len(k.T) or k.T[i + 1] - k.T[i] > 3 * MIN: say("no quote"); continue
        say(add("full", i + 1, wait=int((k.T[i + 1] - k.B[q["ready"]]) / MIN) - 5, **more))
    return pd.DataFrame(rows)
