# nefes_ref.py RAW WORK : parmaktan alınan nabız kaydındaki üç nefes izinden (vuru boyu, taban, vuru aralığı) saniye saniye
# referans nefes hızı (son 25 sn). En az ikisi anlaşmıyorsa 0. Sonuç WORK/nefes.json
import sys,glob,os,json,numpy as np
RAW,WORK=sys.argv[1:3];FR=np.arange(7,40.01,.25);W=25
def smooth(x,k): k=max(1,int(k))|1;return np.convolve(np.pad(x,k//2,'edge'),np.ones(k)/k,'valid')
def spec(x):
    i=np.arange(len(x));x=x-np.polyval(np.polyfit(i,x,1),i);p=np.abs(np.exp(-2j*np.pi*np.outer(FR/60,i/4))@(x*np.hanning(len(x))))**2*FR**2;return p/p.sum()
res={}
for f in sorted(glob.glob(RAW+'/*.txt')):
    x=np.array([float(l.split()[0]) for l in open(f) if l.strip()]);fps=30. if 'USB' in f else len(x)/179.5
    b=smooth(x,fps*.1);c=b-smooth(b,fps*1.2);pk=[]
    for i in range(1,len(b)-1):
        if c[i]>c[i-1] and c[i]>=c[i+1] and c[i]>.4*c.std():
            if pk and i-pk[-1]<fps*.38:
                if c[i]>c[pk[-1]]: pk[-1]=i
            else: pk.append(i)
    pk=np.array(pk);lo=np.array([b[p:q+1].min() for p,q in zip(pk[:-1],pk[1:])]);hi=b[pk[1:]];rr=np.diff(pk)/fps
    med=np.array([np.median(rr[max(0,i-3):i+4]) for i in range(len(rr))]);rr=np.where(abs(rr-med)>.25*med,med,rr)
    g=np.arange(0,len(x)/fps,.25);V=[np.interp(g,pk[1:]/fps,v) for v in (hi-lo,(hi+lo)/2,rr)];out=[]
    for e in range(int(len(x)/fps)+1):
        if e<W: out.append(0);continue
        P=[spec(v[(e-W)*4:e*4]) for v in V];r=FR[np.argmax(sum(P))];out.append(float(r) if sum(abs(FR[np.argmax(p)]-r)<2 for p in P)>=2 and r>9 else 0)
    res[os.path.basename(f)[:-4]]=out
json.dump(res,open(WORK+'/nefes.json','w'));print({k[:4]:sum(v>0 for v in r) for k,r in res.items()})
