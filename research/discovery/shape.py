# How the books look in the eight sampled weeks. No price after a snapshot is used.
import json,numpy as np,pandas as pd
for b in("orderBook","positionBook"):
    R=[]
    for r in json.load(open(f"data/research-09/{b}.json")):
        if not r.get("b") or not r["p"]: continue
        a=np.array(r["b"]);p=r["p"];x=(a[:,0]-p)/p*100;L,S=a[:,1],a[:,2];w=np.median(np.diff(np.sort(a[:,0])))
        ab=(x>0)&(x<=1);be=(x<0)&(x>=-1)
        if b=="orderBook":
            st=np.r_[L[ab],S[be]];li=np.r_[S[ab],L[be]];pos=st[st>0]
            nr=(np.abs(x)>=.1)&(np.abs(x)<=.5);sv=np.where(x>0,L,S);lv=np.where(x>0,S,L);base=np.median(sv[(np.abs(x)<=1)])
            rnd=np.abs(a[:,0]/10-np.round(a[:,0]/10))*10<=w/2+1e-9
            R.append(dict(week=r["t"][:7],width=w,buckets=len(a),stop1=st.sum(),limit1=li.sum(),base=base,top=sv[nr].max(),toplim=lv[nr].max(),c3=int((sv[nr]>=3*max(base,1e-9)).sum()),rs=sv[(np.abs(x)<=2)&rnd].mean()/max(sv[(np.abs(x)<=2)&~rnd].mean(),1e-9),rl=lv[(np.abs(x)<=2)&rnd].mean()/max(lv[(np.abs(x)<=2)&~rnd].mean(),1e-9)))
        else: R.append(dict(week=r["t"][:7],width=w,L=L.sum(),S=S.sum(),longs_losing=L[x>0].sum()/L.sum(),shorts_losing=S[x<0].sum()/S.sum()))
    d=pd.DataFrame(R);print(b);print(d.groupby("week").median().round(3).to_string())
    if b=="orderBook":print("share of snapshots with a stop bucket 3x usual, 0.1-0.5% away",(d.c3>0).mean().round(3),d.groupby("week").c3.mean().round(1).to_dict())
