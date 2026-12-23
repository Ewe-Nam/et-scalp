"""Entries and exits exactly as PROTOCOL.md states them. No decision reads past its own moment."""
import numpy as np
import pandas as pd

SLIP, LAT, FRESH = 0.05, 1000, 3000          # dollars an ounce, ms, ms
FIXED = (5, 10, 15, 30, 60, 120, 300)
MIN = 60_000


def bars(m):
    """m: one row a minute, index = opening time in ms, bid_/ask_ open high low close. Adds trend and ATR known at each close."""
    b = pd.DataFrame({k: (m["bid_" + k] + m["ask_" + k]) / 2 for k in ("open", "high", "low", "close")}, index=m.index)
    pc = b.close.shift()
    b["atr"] = (np.maximum(b.high, pc) - np.minimum(b.low, pc)).rolling(14).mean()
    five = b.index.values // (5 * MIN)
    c5 = b.close.groupby(five).last()
    avg = c5.rolling(20).mean()
    tr = np.where((c5 > avg) & (avg > avg.shift()), 1, np.where((c5 < avg) & (avg < avg.shift()), -1, 0))
    ends = (c5.index.values + 1) * 5 * MIN                        # when each five-minute bar is complete
    b["T"] = b.index.values + MIN                                 # when each one-minute bar is complete
    k = np.searchsorted(ends, b["T"].values, "right") - 1         # newest five-minute bar complete by then
    b["trend"] = np.where(k >= 0, tr[np.maximum(k, 0)], 0)
    b["five"] = b["T"].values % (5 * MIN) == 0                    # a five-minute bar completes here
    d = np.sign(b.close - b.open)
    b["dir"] = d
    for s in (1, -1):
        b[f"weak{s}"] = (d == -s) & (d.shift() == -s) & (s * (b.close - b.close.shift(5)) < 0)
    # two completed five-minute bars in a row against, read at five-minute closes only
    k2 = np.maximum(k - 1, 0)
    b["trend_prev"] = np.where(k >= 1, tr[k2], 0)
    return b


def setups(b):
    """Steps 1 to 4. One row for each qualifying one-minute close."""
    out = []
    T = b["T"].values
    tod = T % (1440 * MIN)
    for s in (1, -1):
        hi, lo = (b.high, b.low) if s == 1 else (-b.low, -b.high)
        c = s * b.close
        ext, base = hi.shift().rolling(10).max(), lo.rolling(6).min()
        ok = (b.trend == s) & (b.dir == s) & (b.dir.shift() == -s) & (c > hi.shift()) & (ext - base >= 0.5 * b.atr)
        ok &= (tod >= 7 * 60 * MIN) & (tod < 19.5 * 60 * MIN) & b.atr.notna()
        # the last 11 bars must be consecutive minutes, so nothing spans a break
        ok &= (b.index.values - np.r_[np.full(11, -1), b.index.values[:-11]]) == 11 * MIN
        out.append(pd.DataFrame(dict(T=T[ok], side=s, trigger=s * hi[ok].values, base=s * base[ok].values, atr=b.atr[ok].values)))
    return pd.concat(out).sort_values("T", ignore_index=True)


def at(t, when):
    """Index of the quote to trade on: the one in force, or the next if that is too old."""
    i = np.searchsorted(t, when, "right") - 1
    return i if i >= 0 and when - t[i] <= FRESH else i + 1


def fill_entry(t, bid, ask, x):
    """Steps 5 to 7 on ticks."""
    s, a, z = x.side, *np.searchsorted(t, [x.T, x.T + 30_000], "right")
    hit = np.flatnonzero(s * ((bid[a:z] + ask[a:z]) / 2 - x.trigger) > 0)
    if not len(hit):
        return None
    when = t[a + hit[0]] + LAT
    i = np.searchsorted(t, when, "right") - 1
    if when - t[i] > FRESH:
        return None
    return finish(x, when, i, bid[i], ask[i])


def finish(x, when, i, bid, ask):
    s = x.side
    price = (ask if s == 1 else bid) + s * SLIP
    out = bid if s == 1 else ask                                  # the side the stop is watched on
    room = max(s * (out - x.base), x.atr)
    if room > 4 * x.atr:
        return None
    dist = room + s * (price - out)
    return dict(T=int(x.T), t=int(when), i=int(i), side=int(s), price=price, R=dist, bid=bid, ask=ask, atr=x.atr)


class Path:
    """Everything one trade can see from its fill onward. g is the executable gain in dollars an ounce."""

    def __init__(self, e, t, bid, ask, B, cap_min=60, kind=None):
        s = self.s = e["side"]
        self.e, self.R, self.t0 = e, e["R"], e["t"]
        z = np.searchsorted(t, self.t0 + (cap_min + 11) * MIN, "right")
        a = e["i"]
        self.t = t[a:z].copy(); self.t[0] = self.t0
        self.g = s * ((bid if s == 1 else ask)[a:z] - e["price"])
        self.m = s * ((bid[a:z] + ask[a:z]) / 2 - (e["bid"] + e["ask"]) / 2)
        self.best = np.maximum.accumulate(self.g)
        self.kind = None if kind is None else kind[a:z]          # bar data: 0 open, 1 worst, 2 best, 3 close
        k = np.searchsorted(B["T"], self.t0, "right")
        self.b = slice(k, np.searchsorted(B["T"], self.t0 + cap_min * MIN, "right"))
        self.B = B

    def signals(self):
        """First decision time of each market-reading exit, in ms after the fill. None if it never comes."""
        B, s, b = self.B, self.s, self.b
        T = B["T"][b]
        weak, five, tr, prev = B[f"weak{s}"][b], B["five"][b], B["trend"][b], B["trend_prev"][b]
        j = np.searchsorted(self.t, T, "right") - 1
        old = np.searchsorted(self.t, T - 5 * MIN, "right") - 1
        late = T - self.t0 >= 5 * MIN
        stalled = late & (self.best[j] < self.best[np.maximum(old, 0)] + 0.25 * self.R)
        # the bar before must also have closed after the fill for "two in a row"
        gone = five & (tr != s) & (prev != s) & (T - self.t0 >= 5 * MIN)
        flip = five & (tr == -s)
        first = lambda q: float(T[np.argmax(q)] - self.t0) if q.any() else None
        return dict(M1=first(weak), M5=first(five & (tr != s)), AD=first(gone | flip | (weak & stalled)))

    def run(self, after=None, cap=30, target=None, trail=False, every=None):
        """One exit. `after`: planned holding time in ms. `every`: seconds between looks at the price."""
        R, t, g = self.R, self.t, self.g
        end = min(cap * MIN, np.inf if after is None else after)
        why = "time" if after is None or after >= cap * MIN else "signal"
        if every:
            q = np.unique(np.searchsorted(t, self.t0 + np.arange(1, int(end // (every * 1000)) + 3) * every * 1000, "right") - 1)
            look = self.t0 + np.arange(1, int(end // (every * 1000)) + 3) * every * 1000
            idx = np.searchsorted(t, look, "right") - 1
            plan = int(np.searchsorted(look, self.t0 + end))
            tt, gg, mm = look, g[idx], self.m[idx]
        else:
            when = self.t0 + end + (0 if self.kind is not None else LAT)
            plan = min(at(t, when), len(t) - 1)
            tt, gg, mm = t, g, self.m
        z = plan + 1
        seen = np.maximum.accumulate(gg[:z])
        level = np.full(z, -R)
        if trail:
            prev = np.r_[0.0, seen[:-1]]
            level = np.where(prev >= R, np.maximum(level, prev - R), level)
        hit = gg[:z] <= level
        if not every:
            hit[0] = False
        goal = gg[:z] >= target * R if target else np.zeros(z, bool)
        h, k = (np.argmax(hit) if hit.any() else z), (np.argmax(goal) if goal.any() else z)
        if h < z and h <= k:                                      # the stop is checked first
            i, inside = h, self.kind is not None and self.kind[h] in (1, 2)
            got, why, slip = (level[h] if inside else min(level[h], gg[h])), ("trail" if level[h] > -R else "stop"), SLIP
            half = got - gg[h]
            mid = mm[h] + half
        elif k < z:
            i, got, why, slip = k, target * R, "target", 0.0
            mid = mm[k] + got - gg[k]
        else:
            i, got, slip, mid = plan, gg[plan], SLIP, mm[plan]
        net = got - slip
        # scoring only: what came next
        x = int(np.searchsorted(t, tt[i], "right")) if every else i + 1
        w = g[x:np.searchsorted(t, tt[i] + 10 * MIN, "right")]
        early = False
        if net > 0 and len(w):
            back = np.argmax(w <= 0) if (w <= 0).any() else len(w)
            early = bool((w[:back] >= got + 0.5 * R).any())
        top, low = max(0.0, float(seen[: i + 1].max())), min(0.0, float(gg[: i + 1].min()))
        if why in ("stop", "trail"):
            low = min(low, got) if self.kind is None else -R if why == "stop" else low
        top = max(top, got)
        return dict(net=net / R, usd=net, mid=mid, cost=mid - net, mfe=top / R, mae=low / R, give=(top - got) / R,
                    hold=(tt[i] - self.t0) / 1000, why=why, early=early, reached=top >= 0.5 * R)


CAPS = (5, 15, 30, 60)


def methods(cap_list=CAPS):
    m = [(f"F{h}", dict(after=h * 1000.0)) for h in FIXED]
    for c in cap_list:
        tag = "" if c == 30 else f"@{c}"
        m += [(f"T1{tag}", dict(target=1, cap=c)), (f"T2{tag}", dict(target=2, cap=c))]
        m += [(f"{k}{tag}", dict(sig=k, cap=c)) for k in ("M1", "M5", "AD")] + [(f"AT{tag}", dict(sig="AD", cap=c, trail=True))]
    return m


def trade_all(paths, seed, cap_list=CAPS, delays=(3, 8)):
    """Every exit on every entry. Returns rows of (entry number, method, result)."""
    rows, sig = [], [p.signals() for p in paths]
    rng = np.random.default_rng(seed)
    for n, p in enumerate(paths):
        for name, k in methods(cap_list):
            k = dict(k); s = k.pop("sig", None)
            if s:
                k["after"] = sig[n][s]
            rows.append(dict(n=n, m=name, **p.run(**k)))
        for every in delays:
            for name, k in methods((30,)):
                k = dict(k); s = k.pop("sig", None)
                if s:
                    k["after"] = sig[n][s]
                rows.append(dict(n=n, m=f"{name}~{every}s", **p.run(every=every, **k)))
    for s in ("M1", "M5", "AD"):                                  # control: same holding times, dealt to other trades
        for rep in range(5):
            order = rng.permutation(len(paths))
            for n, p in enumerate(paths):
                rows.append(dict(n=n, m=f"{s}?{rep}", **p.run(after=sig[order[n]][s])))
    return pd.DataFrame(rows)
