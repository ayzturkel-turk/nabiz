# python me.py regex : ME-rPPG'yi kaydedilen yüz karelerinde çalıştırır, dalgayı work/bvp'ye yazar, 10 sn'lik pencerelerde sınar
import sys,json,re,os,time,glob,numpy as np,onnxruntime as ort
from concurrent.futures import ProcessPoolExecutor
S=os.path.dirname(os.path.abspath(__file__));W=S+'/work/out';FS=30
def spec(x):
    x=x-x.mean();n=4096*2;p=np.abs(np.fft.rfft(x*np.hanning(len(x)),n))**2;f=np.fft.rfftfreq(n,1/FS)*60;m=(f>=42)&(f<=180);return f[m],p[m]
def run(f):
    nm=f[3:-5];out=f'{S}/work/bvp/{nm}.npy'
    d=json.load(open(f'{W}/{f}'));t=np.array([r[0] for r in d['rec']])-100;ok=[r[1] for r in d['rec']]
    if not os.path.exists(out):
        T=np.fromfile(f'{W}/tile{nm}.bin',dtype='<u2').reshape(-1,36,36,3);o=ort.SessionOptions();o.intra_op_num_threads=1
        m=ort.InferenceSession(S+'/dl/me/model.onnx',o);st={k:np.array(v,np.float32) for k,v in json.load(open(S+'/dl/me/state.json')).items()};inn=[i.name for i in m.get_inputs()];b=[];last=None;c0=time.time()
        for i in range(len(T)):
            if not ok[i]: b.append(b[-1] if b else 0);continue
            dt=np.array(1/30 if last is None else max(1/90,t[i]-last),np.float32);last=t[i]
            r=m.run(None,{inn[0]:(T[i].astype(np.float32)/65280)[None,None],inn[37]:dt,**st});b.append(float(r[0][0,0]));st=dict(zip(st,r[1:]))
        np.save(out,np.array(b));ms=(time.time()-c0)/len(T)*1000
    else: ms=0
    b=np.load(out);g=np.arange(0,t[-1],1/FS);x=np.interp(g,t,b);tr=json.load(open(S+'/work/truth.json'))[d['name']];s0=d['start']/d['fps'];h=[]
    for e in range(12,int(t[-1])+1,2):
        q=tr[round(s0+e)] if round(s0+e)<len(tr) else 0
        if not q: continue
        F,p=spec(x[(e-10)*FS:e*FS]);h.append(abs(F[np.argmax(p)]-q)<=6)
    return nm,np.mean(h),ms
if __name__=='__main__':
    os.makedirs(S+'/work/bvp',exist_ok=True);F=[f for f in sorted(os.listdir(W)) if re.match(sys.argv[1],f) and f.startswith('rec')];A={}
    with ProcessPoolExecutor(4) as e:
        for nm,h,ms in e.map(run,F): A.setdefault(nm.split('_')[0] or 'normal',[]).append((nm.split('_')[1],h,ms))
    for k,v in A.items(): print(k,f"%{100*np.mean([x[1] for x in v]):.0f}",' '.join(f'{a}:{100*h:.0f}' for a,h,_ in v),f'{max(x[2] for x in v):.1f} ms/kare')
