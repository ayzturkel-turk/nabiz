import io
import json,sys,glob,numpy as np
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding="utf-8")
W,tag=sys.argv[1:3];gt=json.load(open(W+'/gt.json'))
def hr(a,fps):
    k=int(fps);a=a-np.convolve(np.pad(a,(k,k),'edge'),np.ones(2*k+1)/(2*k+1),'valid')
    n=16384;p=np.abs(np.fft.rfft(a*np.hanning(len(a)),n))**2;q=np.fft.rfftfreq(n,1/fps)*60;p[(q<45)|(q>180)]=0
    # temel frekans: f ve 2f enerjisi birlikte
    s=np.array([p[i]+0.6*p[min(2*i,len(p)-1)] for i in range(len(p))]);return q[np.argmax(s)]
T=R=B=D=N=0;soft=[];E=[];RE=[]
for f in sorted(glob.glob(f'{W}/out/{tag}_*.json')):
    for r in json.load(open(f)):
        if 'seen' not in r: print(r.get('name'),r.get('err'));continue
        g=gt[r['name']];x=np.array(g['ppg']);fps=g['fps'];good=bad=0;first=None;raw=[];vals=[]
        for j,(v,b,q,i,m,*_) in enumerate(r['seen']):
            true=hr(x[max(0,i-int(15*fps)):i],fps)
            if b: raw.append(abs(b-true)<=6);RE.append((q,abs(b-true)<=6))
            if v[0]=='~': soft.append(abs(float(v[1:])-true)<=6)
            elif v!='--':
                e=abs(float(v)-true);E.append(e);vals.append(int(v));first=first or j+1
                if e<=6: good+=1
                else: bad+=1
        N+=1;D+=good>0;B+=bad>good;T+=good;R+=bad
        print(f"{r['name'][:22]:22} yüz {r.get('face')} gerçek {true:.0f} | ilk {first} sn, doğru {good} sn, yanlış {bad} sn, gösterilen {sorted(set(vals))[:8]} | ham doğru %{100*np.mean(raw) if raw else 0:.0f} kalite {np.mean([s[2] for s in r['seen'] if s[2]] or [0]):.2f} {r['ms'] or 0:.0f}ms")
print(f"soluk tahmin: {len(soft)} sn, doğru %{100*np.mean(soft) if soft else 0:.0f}")
print(f"TOPLAM {N} kişi: doğru sayı gören {D}, çoğunlukla yanlış {B} | saniye doğru {T} yanlış {R} | ort. hata {np.mean(E) if E else float('nan'):.1f}")
