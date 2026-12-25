# nabızsız sınama: tek yüz karesi dondurulur; üstüne ışık oynaması, hücre altı kayma ve gürültü eklenir → model dalgası
import sys,json,re,os,numpy as np,onnxruntime as ort
from concurrent.futures import ProcessPoolExecutor
S=__import__('os').path.dirname(__import__('os').path.abspath(__file__));W=S+'/work'
def run(f):
    nm=f[3:-5];out=f'{W}/null/{nm}.npy'
    if os.path.exists(out): return
    d=json.load(open(f'{W}/out/{f}'));t=np.array([r[0] for r in d['rec']])-100;T=np.fromfile(f'{W}/out/tile{nm}.bin',dtype='<u2').reshape(-1,36,36,3);r=np.random.default_rng(abs(hash(nm))%9999 if 0 else sum(map(ord,nm)));n=len(t)
    base=T[T.reshape(len(T),-1).max(1)>0][:150].mean(0)/65280
    def ou(tau,m=1):
        a=np.exp(-1/30/tau);z=np.zeros((n,m));v=r.normal(size=m)
        for i in range(n): v=v*a+r.normal(size=m)*np.sqrt(1-a*a);z[i]=v
        return z
    L=1+.01*ou(1.0,3)+.01*ou(.8);X=.25*ou(.6);Y=.25*ou(.6)
    gy,gx=np.gradient(base,axis=(0,1));o=ort.SessionOptions();o.intra_op_num_threads=1;m=ort.InferenceSession(S+'/dl/me/model.onnx',o);st={k:np.array(v,np.float32) for k,v in json.load(open(S+'/dl/me/state.json')).items()};inn=[i.name for i in m.get_inputs()];b=[];last=None
    for i in range(n):
        I=((base+gx*X[i]+gy*Y[i])*L[i]+r.normal(size=base.shape)*.002).clip(0,1).astype(np.float32);dt=np.array(1/30 if last is None else max(1/90,t[i]-last),np.float32);last=t[i]
        q=m.run(None,{inn[0]:I[None,None],inn[37]:dt,**st});b.append(float(q[0][0,0]));st=dict(zip(st,q[1:]))
    np.save(out,np.array(b))
if __name__=='__main__':
    os.makedirs(W+'/null',exist_ok=True)
    with ProcessPoolExecutor(4) as e: list(e.map(run,[f for f in sorted(os.listdir(W+'/out')) if re.match(sys.argv[1],f)]))
