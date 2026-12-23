"""python -m pytest research/master10 -q     No key, network or COMEX data needed."""
import numpy as np
import pandas as pd
import pytest

import study


# ---------- study, on made-up prices ----------
def market(days=420, seed=1):
    r = np.random.default_rng(seed)
    t = pd.date_range("2022-12-01", periods=days * 1440, freq="min", tz="UTC")
    ny = t.tz_convert("America/New_York")
    t = t[(ny.hour != 17) & ~((ny.dayofweek == 5) | ((ny.dayofweek == 4) & (ny.hour >= 17)) | ((ny.dayofweek == 6) & (ny.hour < 18)))]
    step = r.normal(0, .35, len(t))
    c = 2000 + np.cumsum(step)
    o = c - step
    hi, lo = np.maximum(o, c) + .1, np.minimum(o, c) - .1
    d = pd.DataFrame(dict(time=t.as_unit("ms").asi8))
    for n, v in dict(open=o, high=hi, low=lo, close=c).items():
        d["bid_" + n], d["ask_" + n] = v - .25, v + .25
    return d


def made_up_flow(d, leak, seed=2):
    """Realistic: flow explains the same minute's move. `leak` adds knowledge of the next hour."""
    r = np.random.default_rng(seed)
    c = (d.bid_close + d.ask_close) / 2
    now = c.diff().fillna(0) / .35
    later = (c.shift(-60) - c).fillna(0) / (.35 * 60 ** .5)
    v = r.poisson(60, len(d)) + 5
    share = 1 / (1 + np.exp(-(.8 * now + leak * later + r.normal(0, 1, len(d)))))
    buy = r.binomial(v, share)
    return pd.DataFrame(dict(buy=buy, sell=v - buy, none=0), index=pd.to_datetime(d.time, unit="ms", utc=True))


@pytest.fixture(scope="module")
def world():
    d = market()
    return d, study.bench(d)


def test_nothing_after_the_decision_can_change_a_feature(world):
    d, x = world
    m = made_up_flow(d, 0)
    full = study.flow(x, m)
    for i in np.linspace(3000, len(full) - 1, 8).astype(int):
        T = full.index[i]
        cut = d[d.time < T.value // 10 ** (6 if full.index.unit == "ns" else 3 if full.index.unit == "us" else 0)]
        # one later candle only so the row exists; its values are absurd
        z = pd.concat([cut, cut.iloc[[-1]].assign(time=cut.time.iloc[-1] + 60000 * 60, bid_close=9e9)])
        y = study.flow(study.bench(z), m[m.index < T])
        cols = study.PRICE + study.CARRIED
        np.testing.assert_allclose(y.loc[T, cols].astype(float), full.loc[T, cols].astype(float), atol=1e-9)


def test_outcome_starts_after_the_delay(world):
    d, x = world
    o = ((d.bid_open + d.ask_open) / 2).set_axis(pd.to_datetime(d.time, unit="ms", utc=True))
    T = x.index[5000]
    if np.isfinite(x.y30.iloc[5000]):
        assert x.y30.iloc[5000] * x.D.iloc[5000] == pytest.approx(o[T + pd.Timedelta("31min")] - o[T + pd.Timedelta("1min")])


def test_flow_that_only_describes_the_past_does_not_pass(world):
    d, x = world
    lows = []
    for seed in range(8):
        z = study.out_of_sample(study.flow(x, made_up_flow(d, 0, seed)), 60)
        lows.append(study.ratio_ci(z.day, z.gain, z.base, 98.3)[0] > 0)
    assert sum(lows) == 0


def test_a_planted_effect_is_found_and_beats_shuffled_days(world):
    d, x = world
    f = study.flow(x, made_up_flow(d, .25))
    z = study.out_of_sample(f, 60)
    assert study.ratio_ci(z.day, z.gain, z.base, 98.3)[0] > 0
    assert study.r2(z) > study.shuffled(f, 60, 20).max()


def test_fills_pay_spread_and_slippage_and_shorts_mirror_longs(world):
    d, x = world
    flat = d.copy()
    for k in ("open", "high", "low", "close"):
        flat["bid_" + k], flat["ask_" + k] = 2000., 2000.5
    z = x.iloc[2000:2400].copy()
    for sign in (1, -1):
        z["pB"], z["cutB20"] = sign, .5
        t = study.trades(z, flat, 30, "B")
        np.testing.assert_allclose(t.r * .3 * z.D.reindex(t["T"]).to_numpy(), -.6)      # 0.50 spread + two slips
        np.testing.assert_allclose(t.gross, 0, atol=1e-12)
    assert len(study.trades(z, flat, 30, "B", limit=.4)) == 0


def test_stop_is_taken_before_anything_else(world):
    d, x = world
    z = x.iloc[[2000]].copy()
    z["pB"], z["cutB20"] = 1., .5
    crash = d.copy()
    i = np.searchsorted(crash.time, z.index.as_unit("ms").asi8[0] + 60000) + 5
    crash.loc[i, "bid_low"] = 1.
    t = study.trades(z, crash, 30, "B")
    assert t.held[0] == 5 and t.r[0] == pytest.approx(-1 - .05 / (.3 * z.D.iloc[0]))


def test_persistence_needs_two_agreeing_sessions():
    i = pd.to_datetime(["2024-03-05 01:00", "2024-03-05 09:00", "2024-03-05 14:00"], utc=True)     # Tokyo, London, New York
    f = pd.DataFrame(dict(buy=[3, 3, 0], sell=[1, 1, 3], none=0), index=i)
    assert study.persistence(f).tolist() == [0, .5, 0]


def test_validation_uses_development_scales_only(world):
    d, x = world
    f = study.flow(x, made_up_flow(d, .25))
    dev, new = f.iloc[:6000], f.iloc[6000:]
    whole, half = study.forward(dev, new, 60), study.forward(dev, new.iloc[:500], 60)
    np.testing.assert_allclose(half.pB, whole.pB.iloc[:len(half)])


def test_verdict_needs_every_mark_and_rejects_useless_flow(world):
    d, x = world
    z = study.out_of_sample(study.flow(x, made_up_flow(d, 0, 5)), 60)
    marks, _ = study.judge(z, d, 60)
    assert len(marks) == 16 and not all(marks.values())
    assert not marks["3 beats 99% of shuffled-day runs"] and not marks["9 positive with five more minutes of delay"]     # absent evidence is a fail
