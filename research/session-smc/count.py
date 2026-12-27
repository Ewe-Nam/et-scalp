"""Counts only. Prints no price move and no result.   python research/session-smc/count.py"""
import sys; from concurrent.futures import ProcessPoolExecutor
import pandas as pd; import lib as S
START = {"exness": "2023-01-01", "oanda-early": "2018-02-08", "oanda-late": "2023-01-01"}
def one(src):
    k = S.Market(S.load(src)); c = {}; d = S.setups(k, pd.Timestamp(START[src]).value // 10**6, c); d["year"] = pd.to_datetime(d.time if "time" in d else k.T[d.i], unit="ms").dt.year if "time" in d else pd.DatetimeIndex(pd.to_datetime(k.T[d.i.values], unit="ms")).year
    d["in"] = (k.v["ask_open"][d.i.values] - k.v["bid_open"][d.i.values]) <= S.LIMIT; f = d[d.what == "full"]
    return src, pd.DataFrame(c)[[s for s in S.SESSIONS if s in c]], f.pivot_table(index="year", columns="session", values="in", aggfunc=["size", "sum"]), f.units.describe().round(2).to_dict(), f.kind.value_counts().to_dict(), f.side.value_counts().to_dict()
if __name__ == "__main__":
    with ProcessPoolExecutor(3) as p:
        for r in p.map(one, START): print("\n==", r[0]); [print(x if isinstance(x, dict) else x.to_string()) for x in r[1:]]
