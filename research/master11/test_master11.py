"""python -m pytest research/master11 -q     Tests needing downloaded data skip themselves without it."""
import importlib.util
import os
import sys

import numpy as np
import pandas as pd
import pytest

HERE = os.path.dirname(os.path.abspath(__file__))


def load(name, file):
    s = importlib.util.spec_from_file_location(name, os.path.join(HERE, file))
    m = importlib.util.module_from_spec(s)
    sys.modules[name] = m
    s.loader.exec_module(m)
    return m


P, S = load("prep11", "prep.py"), load("study11", "study.py")
CROSS = os.path.join(S.DATA, "research-11", "cross.pkl")
needs = pytest.mark.skipif(not os.path.exists(CROSS), reason="needs the downloaded free data")


def test_dollar_basket_matches_the_published_formula_and_rises_with_the_dollar():
    c = pd.DataFrame(dict(EUR_USD=[1.1, 1.0], USD_JPY=[150., 150.], GBP_USD=[1.25, 1.25], USD_CAD=[1.35, 1.35], USD_SEK=[10.5, 10.5], USD_CHF=[.88, .88]))
    b = P.basket(c)
    assert b[1] / b[0] == pytest.approx(1.1 ** .576) and 100 < b[0] < 110


def test_old_quotes_are_not_carried_forward_for_long():
    g = pd.date_range("2024-03-05 10:00", periods=30, freq="min", tz="UTC")
    s = P.carry(pd.Series([1.], index=g[:1]), g)
    assert s.notna().sum() == P.STALE + 1


@pytest.mark.parametrize("utc,want", [("2024-01-10 13:30", "London-New York overlap"), ("2024-07-10 12:30", "London-New York overlap"), ("2024-07-10 11:30", "London"),
                                      ("2024-01-10 08:30", "Tokyo-London overlap"), ("2024-07-10 07:30", "Tokyo-London overlap"), ("2024-01-10 02:00", "Tokyo"), ("2024-01-10 20:00", "New York"),
                                      ("2024-03-20 12:30", "London-New York overlap"), ("2024-01-10 12:30", "London")])
def test_sessions_follow_local_clocks_through_daylight_saving(utc, want):
    assert S.segment(pd.DatetimeIndex([utc], tz="UTC"))[0] == want


def test_official_yield_is_never_used_before_the_second_day():
    day = pd.bdate_range("2020-01-01", "2021-12-31")
    r = np.random.default_rng(1)
    gold = pd.DataFrame(dict(open=1500 + r.normal(size=len(day)).cumsum(), close=1500 + r.normal(size=len(day)).cumsum()), index=day)
    rates = pd.DataFrame(r.normal(size=(len(day), 3)).cumsum(0), index=day, columns=["DGS2", "DGS10", "DFII10"])
    x = S.daily(gold, rates)
    n = pd.Series(range(len(day)), index=day)
    assert ((x.day.map(n) - x.dated.map(n)) == 2).all()
    changed = rates.copy()
    changed.iloc[300:] = 99
    a, b = x[x.dated < day[300]], S.daily(gold, changed)
    pd.testing.assert_frame_equal(a, b.loc[a.index])


@needs
def test_nothing_after_the_decision_changes_a_feature():
    lo, hi = pd.Timestamp("2022-12-01", tz="UTC"), pd.Timestamp("2023-04-05", tz="UTC")
    e = S.free.exness()
    c = pd.read_pickle(CROSS)
    e, c = e[(e.index >= lo) & (e.index < hi)], c[(c.index >= lo) & (c.index < hi)]
    full = S.table(e, c)
    cols = [k for k in full if not k.startswith("y") or k.startswith(("y2_", "y10_"))]
    cols = [k for k in cols if not k.startswith("size") and k not in ("session", "segment", "day", "calm")]
    for T in full.index[[100, 900, 1500, len(full) - 3]]:
        far = T + pd.Timedelta(minutes=500)
        spoil = lambda z: pd.concat([z[z.index < T], z[(z.index >= T) & (z.index < far)].assign(**{k: 9e6 for k in z if k != "time"})])
        got = S.table(spoil(e), spoil(c))
        np.testing.assert_allclose(got.loc[T, cols].astype(float), full.loc[T, cols].astype(float), atol=1e-9)


@needs
def test_yield_sign_and_confirmation_flags():
    c = pd.read_pickle(CROSS)["2023-01-01":"2023-03-15"]
    x = S.table(S.free.exness()["2022-12-01":"2023-03-15"], pd.read_pickle(CROSS)["2022-12-01":"2023-03-15"])
    i = x.index[1000]
    a, b = c.y10.loc[i - pd.Timedelta("1min")], c.y10.loc[i - pd.Timedelta("31min")]
    assert np.sign(x.y10_30[i]) == -np.sign(a - b)                      # note price down, yield up
    d = S.derive(x, x)
    ok = d.ok_usd != 0
    assert (np.sign(d.usd30[ok]) == -np.sign(d.r30[ok])).all() and (d.ok_usd[ok] == d.r30[ok]).all()
