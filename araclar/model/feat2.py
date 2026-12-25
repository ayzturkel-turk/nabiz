import json,os,numpy as np,pickle,sys
from concurrent.futures import ProcessPoolExecutor
S=__import__('os').path.dirname(__import__('os').path.abspath(__file__));W=S+'/work/';FS=30;FR=np.arange(42,180.01,.5);N=len(FR)
def spec(x):
    x=x-x.mean();n=len(x);w=x*np.hanning(n);E=EX.get(n)
    if E is None: E=EX[n]=np.exp(-2j*np.pi*np.outer(FR/60/FS,np.arange(n)))
    p=np.abs(E@w)**2*FR**.75;s=p.sum();return p/s if s>0 else np.ones(N)/N
EX={}
def feats(me,g):
    pm=spec(me);pg=spec(g[-300:]);k=int(np.argmax(pm));f=FR[k];o=pm.copy();o[np.abs(FR-f)<=10]=0
    return pm,pg,[np.log(me.std()+1e-6),pm[np.abs(FR-f)<=6].sum(),pg[np.abs(FR-f)<=6].sum(),o.max()/pm[k],len(me)/300],k
def job(fn):
    TR=json.load(open(W+'truth.json'));d=json.load(open(W+'s3/'+fn));out=[]
    for kind in('face','wall'):
        c={}
        for key,v in d[kind].items():
            if v and v['me'] and len(v['me'])>=120 and len(v['g'])>=120:
                lo,e=key.split('_');i=round(d['s0']+int(e));q=TR[d['name']][i] if i<len(TR[d['name']]) else 0
                c[(int(lo),int(e))]=(*feats(np.array(v['me']),np.array(v['g'])),q)
        out.append(c)
    return fn[3:].split('_')[0] or 'normal',d['name'][:4],d['end'],out
if __name__=='__main__':
    with ProcessPoolExecutor(4) as e: R=list(e.map(job,sorted(os.listdir(W+'s3'))))
    pickle.dump(R,open(S+'/f2.pkl','wb'));print(len(R))
