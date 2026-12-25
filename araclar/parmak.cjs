// node parmak.cjs pulse.js [1] : ppg/ klasöründe ppg_sync/*.txt (pick.txt) olmalı, depoya konmaz.
// gerçek parmak PPG kayıtları → ekran görüntüsündeki renklerde parmak kamerası; uygulamanın tahminini sınar
const fs=require('fs'),path=require('path');const src=fs.readFileSync(process.argv[2]||path.join(__dirname,'../pulse.js'),'utf8');const w={};new Function('window',src.replace('wave: bandpass(best.sig)','wave: best.sig'))(w);const {analyze,Stabilizer}=w.Pulse;
const rng=s=>()=>{s=(s+0x6D2B79F5)|0;let t=Math.imul(s^(s>>>15),1|s);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296};
const P=fs.readdirSync(__dirname+'/ppg').sort().map(f=>{const x=fs.readFileSync(__dirname+'/ppg/'+f,'utf8').trim().split('\n').map(l=>+l.split(/\s+/)[0]);return{f,x,fps:/USB/.test(f)?30:x.length/179.5}});
function beats(x,fps){ // vuru aralığı ortancası: yumuşat, 0,33 sn içinde tek tepe
 const k=Math.max(1,Math.round(fps*.1)),b=x.map((_,i)=>{let s=0,n=0;for(let j=-k;j<=k;j++)if(x[i+j]!==undefined){s+=x[i+j];n++}return s/n}),h=Math.round(fps*.7);
 const m=b.map((v,i)=>{let s=0,n=0;for(let j=-h;j<=h;j++)if(b[i+j]!==undefined){s+=b[i+j];n++}return v-s/n});const sd=Math.sqrt(m.reduce((a,v)=>a+v*v,0)/m.length);const g=[];
 for(let i=1;i<m.length-1;i++)if(m[i]>m[i-1]&&m[i]>=m[i+1]&&m[i]>.5*sd){if(g.length&&i-g.at(-1)<fps*.38){if(m[i]>m[g.at(-1)])g[g.length-1]=i}else g.push(i)}
 const d=g.slice(1).map((v,i)=>v-g[i]).sort((a,b)=>a-b);return 60*fps/d[d.length>>1]}
function make({x,fps},start,o,seed){const r=rng(seed),G=()=>Math.sqrt(-2*Math.log(1-r()))*Math.cos(6.2832*r());
 const seg=x.slice(Math.round(start*fps),Math.round((start+35)*fps)+2),m=seg.reduce((a,b)=>a+b)/seg.length,sd=Math.sqrt(seg.reduce((a,b)=>a+(b-m)**2,0)/seg.length);
 let dr=0,v=0,step=0;const out=[],base=[o.red,3,7],pos=[1,1.06,.95,1.03,.97];
 for(let i=0;i<35*30;i++){const t=i/30,u=t*fps,j=u|0,p=(seg[j]+(seg[j+1]-seg[j])*(u-j)-m)/sd;v=v*.97+G()*.0004*o.drift;dr=dr*.995+v;if(r()<1/30/8)step=G()*.01*o.drift;
  const k=(1-o.amp*(o.none?0:p))*(1+dr+step+.6*o.first*Math.exp(-t/.6));const c=[];for(const q of pos)base.forEach((b,l)=>c.push(Math.max(0,Math.min(l?255:255-4*Math.exp(-(255-Math.min(255,b*q*k))/6),b*q*k)+G()*.05)));out.push({t,c,ok:true})}
 return out}
const S={'temiz':{red:235,amp:.008,drift:1,first:0},'zayıf':{red:235,amp:.002,drift:1,first:0},'kayan':{red:235,amp:.005,drift:4,first:.1},'doymuş':{red:252,amp:.005,drift:1,first:0},'nabızsız':{red:235,amp:.005,drift:1,first:0,none:true},'nabızsız kayan':{red:235,amp:.005,drift:4,first:.1,none:true}};
let bad=[];for(const n of Object.keys(S).filter((_,i)=>process.argv[4]===undefined||i%4==process.argv[4])){let g=0,hi=0,lo=0,z=0,N=0,G=0,B=0;P.forEach((p,i)=>{for(const st of [5,85]){const s=make(p,st,S[n],i*97+st),sb=new Stabilizer();let gg=0,h=0,l=0;for(let t=8;t<=34;t++){const e=analyze(s.filter(a=>a.t<=t&&a.t>t-18),'finger'),val=sb.update(e);if(val){const tr=beats(p.x.slice(Math.round((st+Math.max(0,t-18))*p.fps),Math.round((st+t)*p.fps)),p.fps);const d=val-tr;Math.abs(d)<=Math.max(6,.08*tr)?gg++:d>0?h++:l++;if(Math.abs(d)>10&&!S[n].none&&t%6==0)bad.push(`${n} ${p.f.slice(0,4)}@${st+t} ${val.toFixed(0)}/${tr.toFixed(0)} q${e.quality.toFixed(2)}`)}}N++;G+=gg;B+=h+l;if(!gg&&!h&&!l)z++;else if(gg>=h+l)g++;else h>=l?hi++:lo++}});console.log(n.padEnd(15),`oturum ${N}: doğru ${g}, yüksek ${hi}, düşük ${lo}, sayısız ${z} | sn doğru ${G} yanlış ${B}`)}
if(process.argv[3])console.log(bad.join('\n'))
