import os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
S0 = pd.Timestamp("2024-03-04 06:00").value // 10**9


def feed(x, half=0.05, start=S0):
    t = (start + np.arange(len(x))) * 1000; return t, x - half, x + half


def walk(seed=0, n=40_000, jumps=60, after=0.0, run=10):
    """A quiet walk with sudden 10-second runs. after: drift a second for the 60 seconds that follow each run."""
    r = np.random.default_rng(seed); d = r.normal(0, .03, n)
    for a in np.arange(2500, n - 1200, (n - 3700) // jumps): k = r.choice([-1, 1]); d[a:a + run] += k / run; d[a + run:a + run + 60] += after * k
    return 2000 + np.cumsum(d)


def vol(n=40_000): return pd.Series(1.0, index=np.arange((S0 - 7200) // 60, (S0 + n) // 60 + 2) * lib.MIN)


def test_detection_uses_only_the_past():
    x = walk(); s, g, ok = lib.grid(*feed(x)); n = 0
    for kind in lib.BURSTS:
        q = lib.detect(s, g, ok, kind); w = lib.BURSTS[kind][0]
        assert (np.diff(q["T"]) >= 180_000).all()
        for r in q.iloc[::6].itertuples():
            c = lib.detect(s[:r.i + 1], g[:r.i + 1], ok[:r.i + 1], kind); c = c[c["T"] == r.T]
            assert len(c) == 1 and np.isclose(c.D.iloc[0], r.D) and np.isclose(c.U.iloc[0], r.U); n += 1
            y = np.array([g[k] - g[k - 15] for k in range(r.i - w - 1799, r.i - w + 1)]); assert np.isclose(y.std(), r.U)          # plain loop
            assert abs(g[r.i] - g[r.i - w]) >= 4 * r.U * np.sqrt(w / 15) - 1e-9
    assert n > 10


def test_entries_follow_their_rules():
    q = pd.DataFrame(dict(T=[S0 * 1000], i=[0], side=[1], D=[1.0], size=[4.0], U=[.1], x0=[100.0], band=[1])); ok = np.ones(61, bool)
    at = lambda g, how: list(lib.decide(100 + np.r_[g, np.full(61 - len(g), g[-1])], ok, q, how).get("wait", []))
    assert at([0, .1, .2, .1, 0, 0], "CONFIRM") == [5] and at([0, 0, 0, 0, 0, -.1], "CONFIRM") == []
    assert at([0, .2, .1, -.1], "DIP") == [3] and at([0, .2, -.4], "DIP") == [] and at([0, .2], "DIP") == []
    assert at([0, .2] + [.1] * 10 + [.3], "PAUSE") == [12] and at([0, .2] + [.1] * 8 + [.3], "PAUSE") == [] and at([0, .2] + [-.4] * 10 + [.3], "PAUSE") == []
    assert at([0, .2, .5], "MORE") == [2] and at([0, -.5, .5], "MORE") == []


def go(x, D=1.0, side=1, half=.05):
    t, b, a = feed(x, half); q = pd.DataFrame(dict(T=[S0 * 1000], i=[0], side=[side], D=[D], size=[4.0], U=[.1], x0=[x[0]], band=[1])); s, g, ok = lib.grid(t, b, a)
    return lib.trades(t, b, a, s[0] - 0, np.r_[g], q.assign(T=(s[0]) * 1000, x0=g[0]))[0].iloc[0]


def test_fills_stops_and_exits():
    x = np.full(1200, 100.0); x[60:] = 98.5; r = go(x)                                           # origin 99: stop is .95 below the bid, R adds spread and slippage
    assert np.isclose(r.R, 1.10) and np.isclose(r.F30, -.20 / 1.10) and np.isclose(r.F120, (98.45 - .05 - 100.10) / 1.10) and r.F120s and not r.F30s and r.race == 0 and r.useful == 0
    assert np.isclose(r.F30g, 0) and r.mae == -1
    x = 100 + .01 * np.arange(1200.); r = go(x); assert np.isclose(r.F60h, 61) and np.isclose(r.F60g * r.R, .61) and r.WEAKh > 290 and r.FLEXh > 890 and r.race == 1 and r.useful == 1
    x = np.r_[100 + .02 * np.arange(100.), np.full(20, 101.98) - .02 * np.arange(20), np.full(1080, 101.6)]; r = go(x)
    assert 112 <= r.WEAKh <= 118 and r.INVALIDh > 290 and r.FLEXh > 890          # flat for 30 s is not falling
    x = np.r_[100 + .05 * np.arange(60.), 102.95 - .05 * np.arange(1140.)]; r = go(x); assert r.TRAILs and 1.0 < r.TRAIL * r.R < 2.6
    x = np.full(1200, 100.0); x[30:] = 99.45; r = go(x); assert 29 <= r.INVALIDh <= 31 and not r.INVALIDs


def test_sells_mirror_buys():
    x = walk(3); t, b, a = feed(x); A, _, _ = lib.study(t, b, a, vol(), 1, delays=(1,)); B, _, _ = lib.study(t, 4000 - a, 4000 - b, vol(), 1, delays=(1,))
    assert len(A["S15", "NOW"]) > 30
    for k in A:
        if k[1] in ("K1", "K2", "K3"): continue
        p, q = A[k], B[k]; assert len(p) == len(q), k
        if not len(p): continue
        assert (p.side.values == -q.side.values).all(), k
        for e in lib.EXITS + ["race", "useful", "slow"]: assert np.allclose(p[e], q[e], equal_nan=True), (k, e)


def test_planted_continuation_is_found_and_noise_is_not():
    """One-second jumps, so nothing of the jump itself is left to catch."""
    res = {}
    for after in (0, .01):
        R, L, N = lib.study(*feed(walk(5, 80_000, 150, after, run=1)), vol(80_000), 1, delays=(1,)); a, k = R["S15", "NOW"], R["S15", "K2"]
        res[after] = (a.race.mean(), a.m60.mean(), a.m60.sem(), len(a))
    print(res); assert res[.01][1] > .4 and res[.01][0] > .8 and abs(res[0][1]) < 3 * res[0][2] and abs(res[0][0] - .5) < .15


def test_runs_exceed_flipped_data_but_jumps_do_not():
    n = {}
    for run in (1, 10):
        s, x, ok = lib.grid(*feed(walk(6, 80_000, 150, run=run))); f = lib.flipped(x, ok, np.random.default_rng(1)); n[run] = [len(lib.detect(s, y, ok, "S15")) for y in (x, f)]
    print(n); assert n[10][0] > 2 * n[10][1] and .8 < n[1][0] / n[1][1] < 1.25


def test_controls_match_hour_and_side():
    x = walk(7); t, b, a = feed(x); s, g, ok = lib.grid(t, b, a); q = lib.detect(s, g, ok, "S15"); band = np.ones(len(s), np.int8); q = q.assign(x0=g[q.i.values], band=1)
    c = lib.controls(s, g, ok, "S15", q, band, np.random.default_rng(1)); h = lambda d: sorted(d["T"] // 3_600_000)
    assert h(c["K1"]) == h(c["K2"]) == sorted(np.repeat(q["T"] // 3_600_000, 2)) and (c["K2"].side.values == np.repeat(q.side.values, 2)).all() and len(set(c["K1"].side)) == 2
    assert ((c["K4"]["T"] - q["T"]) == 60_000).all()
