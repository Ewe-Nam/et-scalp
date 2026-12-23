import os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
M = lib.MIN; T0 = pd.Timestamp("2024-03-04 00:00").value // 10**6


def frame(c, o=None, w=0.05, half=0.05):
    c = np.asarray(c, float); o = np.r_[c[0], c[:-1]] if o is None else o
    d = dict(open=o, high=np.maximum(o, c) + w, low=np.minimum(o, c) - w, close=c)
    return pd.DataFrame({f"{a}_{k}": v + (-half if a == "bid" else half) for a in ("bid", "ask") for k, v in d.items()}, index=T0 + np.arange(len(c)) * M)


def example():
    """A steady rise, then a three-bar pullback that slows, then a strong bar. The trigger is bar 480 (08:00)."""
    step = np.tile([0.3, 0.3, -0.1], 160)[:480]; step[-4:] = [0.4, -0.5, -0.3, -0.05]
    return frame(2000 + np.r_[np.cumsum(step), np.cumsum(step)[-1] + 0.6])


def noisy(seed=0, n=4000):
    r = np.random.default_rng(seed); return frame(2000 + np.cumsum(r.normal(0, 0.4, n)), w=0.1)


def test_finds_the_drawn_example_and_nothing_when_a_rule_breaks():
    b = lib.bars(example()); q, n = lib.select(b, lib.setups(b)); last = q[q["T"] == b["T"].iloc[-1]]
    assert len(last) == 1 and last.side.iloc[0] == 1
    assert last.H.iloc[0] == b.index[477]                          # opens at the high, so it ties, and the latest wins
    x = example(); c = ((x.bid_close + x.ask_close) / 2).values.copy(); c[479] = c[478] - 0.6; c[480] = c[479] + 1.2   # last fall is the largest
    b = lib.bars(frame(c)); q = lib.setups(b); assert not q[q["T"] == b["T"].iloc[-1]].slowed.any()


def test_no_look_ahead():
    m = noisy(); b = lib.bars(m); q, _ = lib.select(b, lib.setups(b)); assert len(q) > 5
    for r in q.iloc[::max(1, len(q) // 12)].itertuples():
        c = lib.bars(m[m.index < r.T]); z, _ = lib.select(c, lib.setups(c)); z = z[(z["T"] == r.T) & (z.side == r.side)]
        assert len(z) == 1 and np.isclose(z.trigger.iloc[0], r.trigger) and np.isclose(z.atr.iloc[0], r.atr)


def test_sells_mirror_buys():
    m = noisy(3); f = 4000 - m.rename(columns=lambda c: ("ask_" if c[0] == "b" else "bid_") + {"high": "low", "low": "high"}.get(c[4:], c[4:]))
    q, z = [(lambda b: lib.select(b, lib.setups(b))[0])(lib.bars(x)) for x in (m, f)]
    assert sorted(zip(q["T"], q.side)) == sorted(zip(z["T"], -z.side))
    a, c = lib.score_minutes(m, q).sort_values("T"), lib.score_minutes(f[m.columns], z).sort_values("T")
    for k in ("m5", "g5", "up5", "dn5"): assert np.allclose(a[k], c[k], equal_nan=True)


def test_matches_a_plain_loop():
    m = noisy(5); b = lib.bars(m); q = lib.setups(b); got = set(zip(q["T"], q.side, q.depth.round(6), q.slowed)); want = set()
    for s in (1, -1):
        h, l = (b.high.values, b.low.values) if s == 1 else (-b.low.values, -b.high.values); c, o = s * b.close.values, s * b.open.values
        for i in range(20, len(b)):
            A = b.atr.values[i]
            if not (c[i] > h[i - 1] and c[i] - o[i] >= .25 * A): continue
            j = max(range(i - 15, i), key=lambda k: (h[k], k)); pull = range(j + 1, i)
            if not 2 <= len(pull) <= 8: continue
            falls = [c[k - 1] - c[k] for k in pull]
            want.add((b["T"].iloc[i], s, round((h[j] - min(l[k] for k in pull)) / A, 6), max(falls) > 0 and falls[-1] <= .5 * max(falls)))
    assert got == want and len(got) > 50


def test_tick_fill_and_score():
    q = pd.DataFrame(dict(T=[T0], side=[1], trigger=[100.0], atr=[1.0], vol=[1.0]))
    t = T0 + np.array([500, 2000, 2900, 4000, 20_000, 300_000, 303_500, 1_900_000]); mid = np.array([99.9, 100.1, 100.2, 100.3, 101, 102, 103, 104.])
    keep, idx, n, _ = lib.fill_ticks(t, mid, q); assert idx == [(T0 + 3000, 2)]
    r = lib.score_ticks(t, mid - .1, mid + .1, mid, q, keep, idx).iloc[0]
    assert np.isclose(r.m5, 102 - 100.2) and np.isclose(r.g5, 102 - 100.2 - .2) and np.isclose(r.up5, 1.8) and r.dn5 == 0 and np.isnan(r.m10)
    assert lib.fill_ticks(t[:4], mid[:4] - 1, q)[2]["unconfirmed"] == 1
    assert lib.fill_ticks(t, np.where(t > T0 + 2500, 101.5, mid), q)[2]["chased"] == 1
    assert lib.fill_ticks(np.array([T0 + 100, T0 + 200]), np.array([99., 99.]), q, confirm=False, delay=5000)[2]["stale"] == 1


def test_a_planted_edge_is_found_and_noise_is_not():
    r = np.random.default_rng(9); day = np.repeat(np.arange(200), 20) * 1440 * M
    f = lambda edge: pd.DataFrame(dict(T=day, x=r.normal(edge, 1, len(day)) + np.repeat(r.normal(0, .2, 200), 20)))
    assert lib.boot([(f(.15), 1)], lambda d: d.x.values)[1] > 0
    lo, hi = lib.boot([(f(.1), 1), (f(.1), -1)], lambda d: d.x.values)[1:]; assert lo < 0 < hi
