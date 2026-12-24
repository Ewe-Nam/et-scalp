import os, sys
import numpy as np, pandas as pd, pytest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
M = lib.MIN; T0 = pd.Timestamp("2024-03-04 00:00").value // 10**6; DAY = 1440


def frame(c, n=None, w=0.1, half=0.05, seed=0, idx=None):
    c = np.asarray(c, float); o = np.r_[c[0], c[:-1]]; r = np.random.default_rng(seed)
    d = dict(open=o, high=np.maximum(o, c) + w * r.random(len(c)), low=np.minimum(o, c) - w * r.random(len(c)), close=c)
    x = pd.DataFrame({f"{a}_{k}": v + (-half if a == "bid" else half) for a in ("bid", "ask") for k, v in d.items()}, index=T0 + (np.arange(len(c)) if idx is None else idx) * M)
    x["n"] = r.integers(40, 90, len(c)) if n is None else n
    return x


@pytest.fixture(scope="module")
def noisy():
    """25 days with changing volatility, so all four strategies fire."""
    r = np.random.default_rng(4); n = 25 * DAY; vol = 0.3 * np.exp(pd.Series(r.normal(0, 1, n)).ewm(span=40).mean().values * 4)
    x = pd.Series(r.normal(0, 1, n)); step = (x + 0.5 * x.shift(fill_value=0)).values * vol
    return frame(2000 + np.cumsum(step), n=(60 * (1 + np.abs(step) / 0.3)).astype(int), seed=5)


@pytest.fixture(scope="module")
def signals(noisy):
    return lib.signals(lib.bars(noisy))


def test_every_version_fires_and_is_spaced(signals):
    print({k: len(q) for k, q in signals.items()})
    for k, q in signals.items():
        assert len(q) >= 5, k
        assert (np.diff(q["T"].values) >= 6 * M).all() and (q["T"].values % (DAY * M) < lib.SHUT).all()


def raw(b):
    f = lib.fives(b); lib.prepare(b); A, B = lib.acceleration(b, f), lib.expansion(b, f)
    return dict(A=A, A2=lib.acceleration(b, f, faster=False), A3=lib.later(b, A), B=B, B1=lib.expansion(b, f, (.6, 99)), B2=lib.after_pullback(b, B), C=lib.failed_auction(b), C1=lib.failed_auction(b, .25),
                C2=lib.failed_auction(b, late=True), D=lib.exhaustion(b, f), D2=lib.exhaustion(b, f, stall=False))


def test_no_look_ahead(noisy):
    """Cut the data at the moment of decision. The signal must still be there, unchanged, and nothing extra may appear."""
    full = raw(lib.bars(noisy)); r = np.random.default_rng(1); checked = 0
    for k, q in full.items():
        for x in q.iloc[r.choice(len(q), min(4, len(q)), replace=False)].itertuples():
            c = raw(lib.bars(noisy[noisy.index < x.T]))[k]; c = c[(c["T"] == x.T) & (c.side == x.side)]
            assert len(c) == 1 and np.isclose(c.base.iloc[0], x.base) and np.isclose(c.U.iloc[0], x.U), k; checked += 1
    assert checked >= 40


def flip(m):
    return (4000 - m.drop(columns="n")).rename(columns=lambda c: ("ask_" if c[0] == "b" else "bid_") + {"high": "low", "low": "high"}.get(c[4:], c[4:])).assign(n=m.n)[m.columns]


def test_sells_mirror_buys(noisy):
    z = flip(noisy); a, c = raw(lib.bars(noisy)), raw(lib.bars(z))
    for k in a:
        assert sorted(zip(a[k]["T"], a[k].side)) == sorted(zip(c[k]["T"], -c[k].side)), k
    for k in "ABCD":
        got = []
        for m, q, sign in ((noisy, a[k], 1), (z, c[k], -1)):
            b = lib.bars(m); C = {x: b[x].values for x in ("T", "open", "close")}; rows = []
            for s in (1, -1):
                t, bid, ask, kind = lib.minute_quotes(m)(s)
                rows += [{**lib.trade(e, t, bid, ask, C, kind), "side": e["side"] * sign} for e in lib.fill(t, bid, ask, q[q.side == s], kind)[0]]
            got.append(pd.DataFrame(rows).sort_values(["T", "side"], ignore_index=True))
        for x in ("F300", "INV", "MOM", "TRAIL", "m5", "rng15"): assert np.allclose(got[0][x].astype(float), got[1][x].astype(float), equal_nan=True), (k, x)


def one(prices, side=1, stop=99.0, U=0.5, start=T0, step=1000):
    t = start + np.arange(len(prices)) * step; p = np.asarray(prices, float); return t, p - .05, p + .05, pd.DataFrame(dict(T=[start], side=[side], base=[stop], U=[U], heat=[1.0]))


def test_fill_stop_and_costs():
    x = np.full(2000, 100.0); x[100:] = 98.5; t, bid, ask, q = one(x, U=0.4); (e,), no = lib.fill(t, bid, ask, q)
    assert e["t"] == T0 + 1000 and np.isclose(e["price"], 100.10) and np.isclose(e["R"], 1.0 - .05 + .15)       # stop 99 is 0.95 below the bid, plus spread and slippage
    C = dict(T=T0 + np.arange(1, 40) * M, open=np.full(39, 100.0), close=np.full(39, 100.0)); r = lib.trade(e, t, bid, ask, C)
    assert np.isclose(r["F300"], (98.45 - .05 - 100.10) / 1.1) and r["F300s"] and np.isclose(r["F60"], (99.95 - .05 - 100.10) / 1.1)    # gaps through the stop fill at the worse quote
    assert lib.fill(t, bid, ask, q.assign(base=96.0))[1]["wide_stop"] == 1
    assert np.isclose(lib.fill(t, bid, ask, q.assign(base=99.9))[0][0]["mult"], 2)
    assert lib.fill(t[:1], bid[:1], ask[:1], q, delay=5000)[1]["stale"] == 1
    y = np.full(2000, 100.0); y[1:] = 101.5; assert lib.fill(*one(y))[1]["chased"] == 1


def test_market_reading_exits():
    x = np.full(2500, 100.0); x[90:] = 99.4; t, bid, ask, q = one(x, stop=99.0); (e,), _ = lib.fill(t, bid, ask, q); c = np.full(39, 100.0); c[1:] = 99.4
    C = dict(T=T0 + np.arange(1, 40) * M, open=np.r_[100.0, c[:-1]], close=c); r = lib.trade(e, t, bid, ask, C)
    assert abs(r["INVh"] - 120) <= 1 and r["MOMh"] > 1700                                 # first close at -0.5 R or worse; one bad bar is not two
    c = 100 - .1 * np.arange(39.); C.update(open=c + .1, close=c); r = lib.trade(e, t, bid, ask, C); assert abs(r["MOMh"] - 120) <= 1
    up = np.r_[np.linspace(100, 103, 600), np.linspace(103, 100, 1900)]; t, bid, ask, q = one(up, stop=99.0); (e,), _ = lib.fill(t, bid, ask, q); r = lib.trade(e, t, bid, ask, C)
    assert 0 < r["TRAIL"] < 2.9 and r["TRAILs"] and r["TRAIL"] > r["F1800"]


def test_controls_match(noisy, signals):
    b = lib.bars(noisy); t, bid, ask, kind = lib.minute_quotes(noisy)(1); e, _ = lib.fill(t, bid, ask, signals["A2"].query("side == 1"), kind)
    k1, k2 = lib.controls(b, e, np.random.default_rng(1)); assert len(k1) == 3 * len(e) and set(k1.side) == {1} == set(k2.side)
    assert sorted(k1["T"] // (60 * M) % 24) == sorted(x["T"] // (60 * M) % 24 for x in e for _ in range(3))
    assert set(k2["T"] % (DAY * M)) <= {x["T"] % (DAY * M) for x in e}


def test_planted_edge_is_found_and_noise_is_not():
    """A drift planted after real C signals must show up in the bench, and a driftless walk must not beat its controls."""
    r = np.random.default_rng(8); n = 28 * DAY; c = 2000 + np.cumsum(r.normal(0, .3, n)); m = frame(c, seed=9, half=0.0)
    b = lib.bars(m); q = lib.signals(b)["C"]; q = q[q["T"] < b["T"].iloc[-60]]; got = {}
    for edge in (0, 1.5):
        push = np.zeros(n)
        for x in q.itertuples(): push[x.row + 1: x.row + 6] += x.side * edge / 5
        z = frame(c + np.cumsum(push), seed=9, half=0.0); R, _ = lib.study(b, dict(C=q), lib.minute_quotes(z), 1)
        got[edge] = lib.boot([(R["C"]["T"], R["C"].F300g, 1), (R["CK1"]["T"], R["CK1"].F300g, -1)])
    print(got); assert got[1.5][1] > 0 and got[0][1] < 0 < got[0][2]
