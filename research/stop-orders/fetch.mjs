// Read-only GETs on the existing OANDA practice access. Prints no credential. Output stays in the git-ignored data folder.
// node fetch.mjs books 2018-02 2019-12   |   node fetch.mjs prices 2018-01 2021-12
import fs from "node:fs"; import zlib from "node:zlib";
const env=Object.fromEntries(fs.readFileSync(".dev.vars","utf8").split(/\r?\n/).map(l=>/^([A-Z_]+)=(.*)$/.exec(l)).filter(Boolean).map(m=>[m[1],m[2].trim().replace(/^"|"$/g,"")]));
const H={headers:{Authorization:`Bearer ${env.OANDA_API_TOKEN}`}},B="https://api-fxpractice.oanda.com/v3",[,,what,from,to]=process.argv,D="data/research-21",zz=n=>new Promise(r=>setTimeout(r,n));
const get=async u=>{let last;for(let k=0;k<8;k++){try{const r=await fetch(B+u,{...H,signal:AbortSignal.timeout(20000)});if(r.status===429||r.status>=500){last=r.status;await zz(1500*(k+1));continue}return{s:r.status,j:r.status===200?await r.json():null}}catch{last="X";await zz(700*(k+1))}}return{s:last}};
const months=[];for(let[y,m]=from.split("-").map(Number);`${y}-${String(m).padStart(2,"0")}`<=to;m===12?(y++,m=1):m++)months.push([y,m]);
const iso=t=>new Date(t).toISOString().slice(0,19)+"Z",t0=Date.now();
for(const[y,m]of months){const tag=`${y}_${String(m).padStart(2,"0")}`,a=Date.UTC(y,m-1,1),b=Date.UTC(y,m,1);
 if(what==="books"){const f=`${D}/books/${tag}.json.gz`;if(fs.existsSync(f))continue;
  const ts=[];for(let t=a;t<b;t+=12e5){const d=new Date(t),w=d.getUTCDay(),h=d.getUTCHours();if(w===6||(w===0&&h<22)||(w===5&&h>=22))continue;ts.push(t)}
  const out=[],n={};let i=0;await Promise.all(Array.from({length:12},async()=>{while(i<ts.length){const k=i++,r=await get(`/instruments/XAU_USD/orderBook?time=${iso(ts[k])}`),o=r.j?.orderBook;let c=r.s;if(o){const p=+o.price;c=!(p>0)?"zero":!o.buckets.length?"empty":"ok";if(c==="ok")out[k]=[ts[k],p,+o.bucketWidth,Date.parse(o.time),o.buckets.filter(z=>Math.abs(+z.price-p)<=p*.03).map(z=>[+z.price,+z.longCountPercent,+z.shortCountPercent])]}n[c]=(n[c]??0)+1}}));
  if(Object.keys(n).some(k=>k==="X"||+k>=429)){console.log(tag,"INCOMPLETE",JSON.stringify(n));continue}
  fs.writeFileSync(f,zlib.gzipSync(JSON.stringify(out.filter(Boolean))));console.log(tag,ts.length,JSON.stringify(n),Math.round((Date.now()-t0)/1e3)+"s")}
 else{const f=`${D}/m1_${tag}.csv`;if(fs.existsSync(f))continue;const L=["time,bid_open,bid_high,bid_low,bid_close,ask_open,ask_high,ask_low,ask_close"];let ok=true;
  for(let t=a;t<b;t+=3*864e5){const e=Math.min(t+3*864e5,b),r=await get(`/accounts/${env.OANDA_ACCOUNT_ID}/instruments/XAU_USD/candles?price=BA&granularity=M1&from=${iso(t)}&to=${iso(e)}`);if(r.s!==200){ok=false;console.log(tag,"FAILED",r.s);break}for(const c of r.j.candles)if(c.complete&&Date.parse(c.time)<e)L.push([Date.parse(c.time),c.bid.o,c.bid.h,c.bid.l,c.bid.c,c.ask.o,c.ask.h,c.ask.l,c.ask.c].join())}
  if(ok){fs.writeFileSync(f,L.join("\n")+"\n");console.log(tag,L.length-1,Math.round((Date.now()-t0)/1e3)+"s")}}}
