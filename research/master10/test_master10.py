"""python -m pytest research/master10 -q     No key, network or COMEX data needed."""
import json
import types

import numpy as np
import pandas as pd
import pytest

import acquire
import ingest
import study


# ---------- spending ----------
class Client:
    def __init__(self, costs):
        self.jobs, self.asked = [], []
        self.metadata = types.SimpleNamespace(get_cost=lambda **k: (self.asked.append(k), costs[k["schema"]])[1])
        self.batch = types.SimpleNamespace(submit_job=lambda **k: (self.jobs.append(k), {"id": f"J{len(self.jobs)}"})[1])


COSTS = dict(trades=62.92, definition=.31, status=.19)
YES = "I approve USD 63.42"


def test_quote_never_buys():
    c = Client(COSTS)
    assert sum(acquire.quote(c, "dev").values()) == pytest.approx(63.42) and c.jobs == []


@pytest.mark.parametrize("said", ["", "yes", "I approve USD 63.41", "I approve USD 125.00"])
def test_needs_approval_of_the_exact_total(tmp_path, said):
    c = Client(COSTS)
    with pytest.raises(acquire.Refused):
        acquire.buy(c, "dev", said, tmp_path)
    assert c.jobs == [] and not (tmp_path / "ledger.json").exists()


def test_buys_once_and_only_the_approved_data(tmp_path):
    c = Client(COSTS)
    acquire.buy(c, "dev", YES, tmp_path)
    assert [j["schema"] for j in c.jobs] == ["trades", "definition", "status"]
    assert all(j["symbols"] == ["GC.FUT"] and j["start"] == "2023-01-01" and j["end"] == "2025-01-01" for j in c.jobs)
    with pytest.raises(acquire.Refused):
        acquire.buy(c, "dev", YES, tmp_path)
    assert len(c.jobs) == 3


def test_ceiling_counts_earlier_spending(tmp_path):
    (tmp_path / "ledger.json").write_text(json.dumps([dict(period="dev", schema="trades", usd=63.42, job="x")]))
    (tmp_path / "development-passed").touch()
    c = Client(dict(trades=61.59, definition=0., status=0.))
    with pytest.raises(acquire.Refused, match="ceiling"):
        acquire.buy(c, "validation", "I approve USD 61.59", tmp_path)
    assert c.jobs == []


def test_validation_closed_until_development_passes(tmp_path):
    with pytest.raises(acquire.Refused, match="closed"):
        acquire.buy(Client(COSTS), "validation", YES, tmp_path)


def test_a_crash_still_leaves_the_charge_recorded(tmp_path):
    c = Client(COSTS)
    c.batch.submit_job = lambda **k: (_ for _ in ()).throw(RuntimeError("lost"))
    with pytest.raises(RuntimeError):
        acquire.buy(c, "dev", YES, tmp_path)
    assert acquire.spent(tmp_path)[0]["usd"] == 62.92


# ---------- ingestion ----------
def tape(rows):
    t = pd.DataFrame(rows, columns=["ts_recv", "instrument_id", "side", "price", "size"])
    t["ts_recv"] = pd.to_datetime(t.ts_recv, utc=True, format="ISO8601")
    t["ts_event"], t["flags"], t["sequence"] = t.ts_recv - pd.Timedelta("1ms"), 0, range(len(t))
    return t


def test_missing_side_is_counted_and_never_assigned():
    t, c = ingest.validate(tape([("2024-03-05 14:00:01", 1, "B", 2100., 3), ("2024-03-05 14:00:02", 1, "N", 2100., 5), ("2024-03-05 14:00:59.9", 1, "A", 2100., 2)]))
    m = ingest.minutes(t, pd.Series({pd.Timestamp("2024-03-05"): 1}))
    assert m.iloc[0].to_dict() == dict(buy=3, sell=2, none=5) and c["side_missing_volume"] == .5


def test_bad_records_removed_and_reported():
    t = tape([("2024-03-05 14:00:02", 1, "B", 2100., 3), ("2024-03-05 14:00:01", 1, "A", 2100., 0), ("2024-03-05 14:00:03", 1, "B", np.nan, 1)])
    t = pd.concat([t, t.iloc[[0]]])
    k, c = ingest.validate(t)
    assert (len(k), c["duplicates"], c["invalid"], c["out_of_order"]) == (1, 1, 2, 2)


def test_contract_uses_yesterdays_volume_and_never_rolls_back():
    exp = pd.Series({1: pd.Timestamp("2024-03-26"), 2: pd.Timestamp("2024-04-26")})
    v = {"04": (9, 1), "05": (2, 8), "06": (9, 1), "07": (1, 9)}
    t = tape([(f"2024-03-{d} 15:00", i + 1, "B", 1., n) for d, p in v.items() for i, n in enumerate(p)])
    a = ingest.active_contract(t, exp)
    assert a.to_dict() == {pd.Timestamp("2024-03-05"): 1, pd.Timestamp("2024-03-06"): 2, pd.Timestamp("2024-03-07"): 2}


def test_trade_day_follows_new_york_through_the_clock_change():
    d = ingest.trade_day(pd.to_datetime(["2024-03-08 22:59", "2024-03-08 23:00", "2024-03-11 21:59", "2024-03-11 22:00"], utc=True))
    assert [str(x.date()) for x in d] == ["2024-03-08", "2024-03-09", "2024-03-11", "2024-03-12"]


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
