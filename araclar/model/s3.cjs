// gerçek pulse.js ile saniye saniye sinyaller: yüz (h: model) ve nabızsız (duvar renkleri + dondurulmuş yüz)
const fs=require('fs'),{Worker,isMainThread,parentPort}=require('worker_threads');const S=__dirname,W=S+'/work';
if(isMainThread){fs.mkdirSync(W+'/s3',{recursive:true});const J=fs.readdirSync(W+'/out').filter(f=>new RegExp(process.argv[2]).test(f)&&fs.existsSync(`${W}/bvp/${f.slice(3,-5)}.npy`)&&fs.existsSync(`${W}/null/${f.slice(3,-5)}.npy`)&&!fs.existsSync(W+'/s3/'+f));let i=0;for(let k=0;k<4;k++){const w=new Worker(__filename);const n=()=>i<J.length?w.postMessage(J[i++]):w.terminate();w.on('message',n);w.on('error',e=>{console.log(e);process.exit(1)});n()}}
else{const npy=f=>{const b=fs.readFileSync(f),h=b.readUInt16LE(8);return new Float64Array(b.buffer.slice(b.byteOffset+10+h,b.byteOffset+b.length))};
 let c=fs.readFileSync(S+'/ui/pulse.js','utf8');const a=c.indexOf('const l = likelihood(sig), model = modelWave(recent);');if(a<0)throw 1;c=c.slice(0,a)+'const model = modelWave(recent); return { sig, model: model && model.sig };'+c.slice(c.indexOf('t0: model.t0 };',a)+15);const w={};new Function('window',c)(w);
 const r=x=>x&&Array.from(x.slice(-300),v=>+v.toPrecision(5));
 parentPort.on('message',f=>{const R=JSON.parse(fs.readFileSync(W+'/out/'+f)),nm=f.slice(3,-5),h=npy(`${W}/bvp/${nm}.npy`),z=npy(`${W}/null/${nm}.npy`);const o={name:R.name,s0:R.start/R.fps,end:R.rec.at(-1)[0]-100};
  for(const k of ['face','wall']){const s=R.rec.map(([t,ok,m,cc,bg],i)=>({t:t-100,ok:!!ok&&(k==='face'||!!bg),m,c:k==='face'?cc:(bg||new Array(48).fill(0)),h:k==='face'?h[i]:z[i]}));o[k]={};if(k==='wall'&&s.filter(x=>x.ok).length<s.length*.9)continue;
   for(let st=0;st+38<=o.end+.6;st+=12)for(let t=5;t<=38;t++){const lo=Math.max(st,st+t-18),e=st+t,key=lo+'_'+e;if(key in o[k])continue;const g=w.Pulse.analyze(s.filter(x=>x.t>=lo&&x.t<=e),'face');o[k][key]=g?{g:r(g.sig),me:r(g.model)}:null}}
  fs.writeFileSync(W+'/s3/'+f,JSON.stringify(o));parentPort.postMessage(1)})}
