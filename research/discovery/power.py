# Counts and ordinary volatility only. Nothing after a cluster is reached is measured or printed.
import json,numpy as np,pandas as pd
d=pd.read_csv("data/history/XAUUSD-1m.csv",usecols=["time","bid_high","ask_high","bid_low","ask_low","bid_close","ask_close"]).set_index("time")
c=(d.bid_close+d.ask_close)/2;hi=(d.bid_high+d.ask_high)/2;lo=(d.bid_low+d.ask_low)/2;y=pd.to_datetime(d.index,unit="ms").year
for Y in range(2023,2027):
    v=c[y==Y];r=[ (v.reindex(v.index+h*60000).values/v.values-1)*1e4 for h in(15,60,240)];sp=((d.ask_close-d.bid_close)/c)[y==Y].median()*1e4
    print(Y,"median price",round(v.median()),"spread bp",round(sp,1),"round trip with 10c bp",round(sp+.1/v.median()*1e4,1),"ordinary sd bp 15/60/240 min",[round(float(np.nanstd(x)),1) for x in r])
tot={}
for r in json.load(open("data/research-09/orderBook.json")):
    if not r.get("b") or not r["p"] or r["t"]<"2023":continue
    a=np.array(r["b"]);p=r["p"];x=(a[:,0]-p)/p*100;stop=np.where(x>0,a[:,1],a[:,2]);lim=np.where(x>0,a[:,2],a[:,1]);near=np.abs(x)<=1
    T=int(pd.Timestamp(r["t"]).value//10**6);w=slice(T+2*60000,T+22*60000-1);H,L=hi.loc[w],lo.loc[w]
    if len(H)<15:continue
    W=r["t"][:7];q=tot.setdefault(W,dict(snaps=0,ev={k:[] for k in("stop3","stop5","lim3","ord")},round=[],allround=[]));q["snaps"]+=1
    rd=np.isclose(a[:,0]%5,0)|np.isclose(a[:,0]%5,5);far=(np.abs(x)>=.05)&(np.abs(x)<=.5)
    bs,bl=np.median(stop[near]),np.median(lim[near]);big=far&(stop>=3*bs);q["round"].append(rd[big].mean() if big.any() else np.nan);q["allround"].append(rd[far].mean())
    hit=np.where(x>0,a[:,0]<=H.max(),a[:,0]>=L.min())&far
    for k,m in(("stop3",stop>=3*bs),("stop5",stop>=5*bs),("lim3",lim>=3*bl),("ord",(stop<2*bs)&(lim<2*bl))):
        if (hit&m).any():q["ev"][k].append(T)
def spaced(v,g=60):
    n,last=0,-1e18
    for t in v:
        if t-last>=g*60000:n+=1;last=t
    return n
for W,q in sorted(tot.items()):print(W,"snapshots",q["snaps"],{k:(len(v),spaced(v)) for k,v in q["ev"].items()},"round $5 share of stop clusters",round(np.nanmean(q["round"]),2),"of all levels",round(np.mean(q["allround"]),2))
