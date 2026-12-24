// node ev.cjs variants.json WORK  → her ayar: gerçek yüz (doğru/yanlış oturum) ve duvar (uydurma)
const fs=require('fs'),{Worker,isMainThread,workerData,parentPort}=require('worker_threads');
const path=require('path'),W=process.argv[3]||workerData?.W;
if(isMainThread){(async()=>{
 const V=JSON.parse(fs.readFileSync(process.argv[2])),rec=fs.readdirSync(W+'/out').filter(f=>/^rec_/.test(f)).sort();
 const jobs=rec.flatMap(f=>Object.keys(V).map(v=>({f,v}))),res={};let i=0;
 await Promise.all(Array.from({length:4},()=>new Promise(ok=>{const w=new Worker(__filename,{workerData:{V,W}});const next=()=>i<jobs.length?w.postMessage(jobs[i++]):(w.terminate(),ok());w.on('message',m=>{(res[m.v]??={})[m.f]=m.r;next()});w.on('error',e=>{console.log(e);process.exit(1)});next()})));
 for(const v in V){let g=0,b=0,n=0,z=0,zn=0,late=[],G=0,B=0,per=[];
  for(const f of rec){const r=res[v][f];let pg=0,pb=0;for(const x of r.face){n++;G+=x.g;B+=x.b;if(x.g>x.b){g++;pg++;late.push(x.first)}else if(x.b){b++;pb++}}for(const x of r.wall){zn++;if(x.g+x.b)z++}
   per.push(f.slice(4,8)+':'+pg+(pb?'!'+pb:''))}
  late.sort((a,b)=>a-b);console.log(v.padEnd(26),`doğru ${g}/${n} yanlış ${b} | sn ${G}/${B} | duvar ${z}/${zn} | ilk ${late[late.length>>1]||'-'} | ${per.join(' ')}`)}
 })()}
else{const src=fs.readFileSync(path.join(__dirname,'../pulse.js'),'utf8'),truth=JSON.parse(fs.readFileSync(W+'/truth.json'));let cur,R;const P={};
 const mk=v=>{let c=src;for(const[a,b]of workerData.V[v]){if(!c.includes(a))throw Error(v+': '+a);c=c.replace(a,b)}const w={};new Function('window',c)(w);return w.Pulse};
 parentPort.on('message',({f,v})=>{const p=P[v]??=mk(v);if(cur!==f){R=JSON.parse(fs.readFileSync(W+'/out/'+f));cur=f}
  const T=truth[R.name],s0=R.start/R.fps,out={};
  for(const k of ['face','wall']){const s=R.rec.map(([t,ok,m,c,bg])=>({t:t-100,ok:!!ok&&(k==='face'||!!bg),m,c:k==='face'?c:(bg||new Array(48).fill(0))}));out[k]=[];const cache={};
   const end=s.at(-1).t;for(let st=0;st+40<=end+.05;st+=15){const fo=new p.Follower();let g=0,b=0,first=0;
    for(let t=1;t<=40;t++){const lo=Math.max(st,st+t-19);const key=lo+'_'+(st+t);const e=cache[key]??=[p.analyze(s.filter(x=>x.t>=lo&&x.t<=st+t),'face')];const val=fo.update(e[0]);
     if(val){const tr=T[Math.round(s0+st+t)];if(k==='wall')g++;else if(tr){first=first||t;Math.abs(val-tr)<=7?g++:b++}}}
    out[k].push({g,b,first})}}
  parentPort.postMessage({f,v,r:out})})}
