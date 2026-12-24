// Read-only GETs on the practice host. Coverage only: no price outcome is looked at. Prints no credential.
import fs from "node:fs";
const env=Object.fromEntries(fs.readFileSync(".dev.vars","utf8").split(/\r?\n/).map(l=>/^([A-Z_]+)=(.*)$/.exec(l)).filter(Boolean).map(m=>[m[1],m[2].trim().replace(/^"|"$/g,"")]));
const H={headers:{Authorization:`Bearer ${env.OANDA_API_TOKEN}`}},b=process.argv[2];
const get=async t=>{let last="X";for(let k=0;k<6;k++){try{const r=await fetch(`https://api-fxpractice.oanda.com/v3/instruments/XAU_USD/${b}${t?`?time=${t}`:""}`,H);if(r.status===429||r.status>=500){last=String(r.status);await new Promise(z=>setTimeout(z,1500));continue}const x=await r.text();if(r.status!==200)return{c:"-",s:r.status};const o=JSON.parse(x)[b];return{c:!o?"?":!o.buckets?.length?"E":+o.price>0?"Y":"0",o}}catch{last="X";await new Promise(z=>setTimeout(z,1000))}}return{c:"X",s:last}};
const pool=async(xs,f,n=5)=>{const out=[];let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<xs.length){const k=i++;out[k]=await f(xs[k])}}));return out};
const T0=Date.now(),l=await get("");console.log(b,"latest",l.o?.time,"asked",new Date().toISOString().slice(0,19));
const ts=[];for(let m=0;m<115;m++){const y=2017+Math.floor((m+5)/12),mo=(m+5)%12;[[4,2],[11,8],[18,14]].forEach(([d,h])=>{const D=new Date(Date.UTC(y,mo,d,h));while([0,6].includes(D.getUTCDay()))D.setUTCDate(D.getUTCDate()+1);if(D<new Date())ts.push(D.toISOString().slice(0,19)+"Z")})}
const r=await pool(ts,get),M={},S={};ts.forEach((t,i)=>{(M[t.slice(0,7)]??=[]).push(r[i].c);S[r[i].c]=(S[r[i].c]??0)+1});
for(let y=2017;y<=2026;y++)console.log(y,Object.entries(M).filter(([k])=>k.startsWith(y)).map(([k,v])=>k.slice(5)+v.join("")).join(" "));console.log("totals",JSON.stringify(S));
for(const d of["2022-05-18","2025-06-18","2026-11-18"]){const g=Array.from({length:25},(_,i)=>new Date(Date.parse(d+"T13:00:00Z")+i*3e5).toISOString().slice(0,19)+"Z"),q=await pool(g,get);console.log(d,"5-min steps",q.map(x=>x.c).join(""),"distinct",new Set(q.filter(x=>x.o).map(x=>x.o.time)).size)}
console.log("seconds",(Date.now()-T0)/1e3);
