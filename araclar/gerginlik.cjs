// gerginlik.cjs WORK : gerginlik.html kayıtlarını (etiket lk) tension.js'e oynatır; sakin kişilerde yanlış alarmı sayar
const fs=require('fs'),g={};new Function('window',fs.readFileSync(__dirname+'/../tension.js','utf8'))(g);const S=process.argv[2]+'/out/';
let up=0,tot=0;for(const f of fs.readdirSync(S).filter(f=>/^lk_/.test(f)))for(const r of JSON.parse(fs.readFileSync(S+f))){if(!r.look){console.log(r);continue}
 const T=new g.Tension(),K=['blink','brow','lips','jaw','yaw','pitch'];let sec=0,lv=[],bl=0,why=new Set,D={};const n=(x)=>/^\d/.test(x)?+x:null;
 for(const l of r.look){const t=l?l[0]:null;if(t===null){T.look(null,0);continue}const b0=T.blinks.length;T.look(Object.fromEntries(K.map((k,i)=>[k,l[i+1]])),t);if(T.blinks.length>b0)bl++;
  if(Math.floor(t)>sec){sec=Math.floor(t);const s=r.seen[Math.min(sec-1,r.seen.length-1)];T.update(t,n(s[0]),n(s[5]),true);if(T.ready){lv.push(T.level);tot++;up+=T.level>0;if(T.level)why.add(T.reason)}for(const k in T.signs){const q=T.signs[k];if(q.calm!==null&&q.now!=null)D[k]=Math.max(D[k]??-99,q.now-q.calm)}}}
 console.log(r.name.slice(0,4),'göz kırpma/dk',(bl/r.look.at(-1)?.[0]*60).toFixed(0),'hazır sn',lv.length,'yüksek sn',lv.filter(x=>x).length,JSON.stringify(Object.fromEntries(Object.entries(D).map(([k,v])=>[k,+v.toFixed(2)]))),[...why].slice(0,2).join(' | '))}
console.log('yanlış alarm',up,'/',tot,'sn')
