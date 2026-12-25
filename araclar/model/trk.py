import numpy as np,pickle,sys,itertools
S=__import__('os').path.dirname(__import__('os').path.abspath(__file__));FR=np.arange(42,180.01,.5);N=len(FR);R=pickle.load(open(S+'/f2.pkl','rb'))
def tr(x): return [x[0],x[1],np.log(x[2]+.03),x[3],x[4]]
def rows(sel):
    X=[];Y=[]
    for c,n,_,(fa,wa) in R:
        if not sel(n): continue
        for kind,z in((0,fa),(1,wa)):
            for (lo,e),(pm,pg,x,k,q) in z.items():
                if kind==0 and not q: continue
                X.append(tr(x));Y.append(0 if kind else abs(FR[k]-q)<=6)
    return np.array(X),np.array(Y,float)
def fit(X,Y):
    m,s=X.mean(0),X.std(0);Z=np.c_[(X-m)/s,np.ones(len(X))];w=np.zeros(Z.shape[1])
    for _ in range(30):
        p=1/(1+np.exp(-Z@w));w+=np.linalg.solve((Z*(p*(1-p))[:,None]).T@Z+1*np.eye(len(w)),Z.T@(Y-p)-1*w)
    b=w[:-1]/s;return b,w[-1]-(m*b).sum()
NM=sorted({r[1] for r in R});MOD={}
for n in NM: MOD[n]=fit(*rows(lambda a:a!=n))
ALL=fit(*rows(lambda a:True))
if __name__=='__main__':
    X,Y=rows(lambda a:True);print('katsayılar',np.round(ALL[0],3).tolist(),round(ALL[1],3))
    P=[];Q=[]
    for n in NM:
        x,y=rows(lambda a:a==n);b,c=MOD[n];P+=list(1/(1+np.exp(-(x@b+c))));Q+=list(y)
    P=np.array(P);Q=np.array(Q)
    for a in np.arange(0,1,.1):
        m=(P>=a)&(P<a+.1);print(f'{a:.1f} n{m.sum()} gerçek {Q[m].mean():.2f}' if m.sum() else a)
