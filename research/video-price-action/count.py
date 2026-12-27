"""Counts only. Prints no price move and no result.   python research/video-price-action/count.py"""
from concurrent.futures import ProcessPoolExecutor
import pandas as pd; import video as V
def one(src):
    k = V.Market(V.S.load(src)); c = {}; d, z = V.everything(k, pd.Timestamp(V.START[src]).value // 10**6, c); d["year"] = pd.to_datetime(k.T[d.i.values], unit="ms").year; d["in"] = k.v["ask_open"][d.i.values] - k.v["bid_open"][d.i.values] <= V.LIMIT
    return src, c, d.pivot_table(index="what", columns="year", values="in", aggfunc=["size", "sum"]), d.groupby("what").units.describe().round(2), sum(map(len, z.values())) / max(len(z), 1), {n: [int(((d.what == n) & (d.open & b > 0)).sum()) for b in (1, 2, 4)] for n in "ABC"}
if __name__ == "__main__":
    with ProcessPoolExecutor(3) as p:
        for r in p.map(one, V.START):
            print("\n==", r[0], "| zones a day", round(r[4], 1), "| Tokyo, London, New York", r[5]); [print(n, x) for n, x in r[1].items()]; print(r[2].to_string()); print(r[3].to_string())
