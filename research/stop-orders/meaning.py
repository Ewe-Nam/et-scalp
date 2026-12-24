"""What do OANDA's order-book fields mean? Uses only changes inside the same 20 minutes, on the weeks Master 09 sampled."""
import json, numpy as np, pandas as pd
O={r["t"]:r for r in json.load(open("data/research-09/orderBook.json")) if r.get("b") and r["p"]}; P={r["t"]:r for r in json.load(open("data/research-09/positionBook.json")) if r.get("b") and r["p"]}
ts=sorted(set(O)&set(P)); R=[]
for a,b in zip(ts,ts[1:]):
    if pd.Timestamp(b)-pd.Timestamp(a)!=pd.Timedelta("20min"): continue
    p,q=O[a]["p"],O[b]["p"]
    if abs(q/p-1)<.0005: continue
    o={round(z[0],2):z for z in O[a]["b"]}; o2={round(z[0],2):z for z in O[b]["b"]}; x={round(z[0],2):z for z in P[a]["b"]}; y={round(z[0],2):z for z in P[b]["b"]}; up=q>p
    for k,z in o.items():
        if min(p,q)*1.0001<k<max(p,q)*.9999 and k in x and k in y: R.append((a[:4],up,z[1],z[2],y[k][1]-x[k][1],y[k][2]-x[k][2],(o2.get(k) or [0,0,0])[1],(o2.get(k) or [0,0,0])[2]))
d=pd.DataFrame(R,columns="y up ol os dL dS ol2 os2".split()); print("levels crossed",len(d))
for up,g in d.groupby("up"):
    A=np.c_[np.ones(len(g)),g.ol,g.os]
    print("price","rose" if up else "fell",len(g),"| new long positions there per unit of long / short orders",np.linalg.lstsq(A,g.dL,rcond=None)[0][1:].round(3),"| new short positions",np.linalg.lstsq(A,g.dS,rcond=None)[0][1:].round(3),"| orders left after crossing: long",round(g.ol2.sum()/g.ol.sum(),2),"short",round(g.os2.sum()/g.os.sum(),2))
print("Size of steps and clusters, by sampled week")
for w in sorted({t[:7] for t in O}):
    u=[];base=[];near=[];sh=[]
    for t in [t for t in O if t[:7]==w][::6]:
        a=np.array(O[t]["b"]);p=O[t]["p"];v=a[:,1:][a[:,1:]>0];u.append(v.min());m=np.abs(a[:,0]/p-1)<=.01;s=np.where(a[:,0]>p,a[:,1],a[:,2]);base.append(np.median(s[m])/v.min());f=m&(np.abs(a[:,0]/p-1)<=.005)&(np.abs(a[:,0]/p-1)>=.0005);r=s[f]/v.min();near.append(np.quantile(r,.95));sh.append(np.mean((s[f]>=3*np.median(s[m]))&(r>=8)))
    print(w,"orders behind 100% about",round(100/np.median(u)),"| usual level holds",np.median(base).round(1),"orders | top 5% of levels hold",np.median(near).round(1),"| share of levels with 3x usual and 8+ orders",np.mean(sh).round(3))
