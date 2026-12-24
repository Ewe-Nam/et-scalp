import numpy as np, pandas as pd
d=pd.read_csv("data/history/XAUUSD-1m.csv",usecols=["time","bid_open","ask_open"]); print(d.shape)
t=pd.to_datetime(d.time,unit="ms",utc=True); d["s"]=d.ask_open-d.bid_open; d["y"]=t.dt.year
L=t.dt.tz_convert("Europe/London"); N=t.dt.tz_convert("America/New_York"); lm=L.dt.hour*60+L.dt.minute; nm=N.dt.hour*60+N.dt.minute
W={"all 07-20 UTC":t.dt.hour.between(7,19),"AM auction 10:30-10:45 Ldn":lm.between(630,644),"PM auction 15:00-15:15 Ldn":lm.between(900,914),"US data 08:30-08:35 NY":nm.between(510,514),"FOMC minute 14:00-14:05 NY":nm.between(840,844),"reopen 18:00-18:15 NY":nm.between(1080,1094),"reopen +1h":nm.between(1140,1154),"last hour 16:00-16:59 NY":nm.between(960,1019)}
print(pd.DataFrame({k:{**{y:f"{d.s[m&(d.y==y)].median():.2f}/{d.s[m&(d.y==y)].quantile(.9):.2f}" for y in range(2023,2027)}} for k,m in W.items()}).T.to_string())
