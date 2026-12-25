import sys;sys.argv=sys.argv[:1]+sys.argv[1:]
from trk import *
from concurrent.futures import ProcessPoolExecutor
D=FR[:,None]-FR[None,:];K1=np.exp(-.5*(D/1.0)**2);K1/=K1.sum(0);B=(np.abs(D)<=5).astype(float);PR=np.exp(-.5*((FR-80)/30)**2);PR/=PR.sum()
G=[np.exp(-.5*((FR-FR[k])/3.0)**2) for k in range(N)];G=[g/g.sum() for g in G]
import json;TR=json.load(open(S+'/work/truth.json'))
def ses(z,st,mod,o,T):
    b,c=mod;p=PR.copy();first=0;out=[]
    for t in range(5,37):
        e=st+t;v=z.get((max(st,e-18),e));p=K1@p;p=p*(1-o['jump'])+o['jump']/N
        if v:
            pm,pg,x,k,q=v;r=1/(1+np.exp(-(np.dot(tr(x),b)+c)));em=(1-r)/N+r*G[k]
            le=np.log(em*N)+o['wg']*np.log(pg*N+.5)+o['wm']*np.log(pm*N+.5)
            w=1 if not first else o['tau'];first=1;p=p*np.exp(w*(le-le.max()));p/=p.sum()
        m=B@p;j=int(m.argmax());bp=(FR*p*(np.abs(FR-FR[j])<=5)).sum()/m[j];out.append((m[j] if first else 0,bp,v[4] if v else 0))
    return out
def ev(o):
    A={}
    for c,n,end,(fa,wa) in R:
        for kind,z in((0,fa),(1,wa)):
            if not z: continue
            for st in(0,12,24):
                if st+36>end+.6: continue
                A.setdefault((c,kind),[]).append((n,ses(z,st,MOD[n],o,None)))
    return o,A
def score(A,hi,lo,run=2):
    res={};tot=[0]*9
    for (c,kind),L in A.items():
        r=[0]*9 # sayı doğru sn, yanlış sn, tahmin doğru, yanlış, oturum doğru, yanlış, oturum n, ilk
        for n,s in L:
            on=0;cnt=0;g=b=0;gg=0
            for m,bp,q in s:
                cnt=cnt+1 if m>=hi else 0;on=cnt>=run or(on and m>=hi-.2)
                y=(kind==0 and q and abs(bp-q)<=7)
                if kind==0 and not q: continue
                if on: g+=y;b+=not y
                elif m>=lo: r[2+(not y)]+=1
            r[0]+=g;r[1]+=b;r[4]+=g>b;r[5]+=(b>=g and b>0);r[6]+=1
        res[(c,kind)]=r
    return res
if __name__=='__main__':
    O=[dict(jump=j,tau=t,wg=g,wm=w) for j in(1e-3,) for t in(.1,.2,.35,.5) for g in(0,.3) for w in(0,.3)]
    with ProcessPoolExecutor(4) as e:
        for o,A in e.map(ev,O):
            for hi,lo in((.8,.5),(.9,.6)):
                r=score(A,hi,lo);F=[sum(v[i] for k,v in r.items() if k[1]==0) for i in range(7)];W=[sum(v[i] for k,v in r.items() if k[1]==1) for i in range(7)]
                print(f"tau{o['tau']} wg{o['wg']} wm{o['wm']} hi{hi} | oturum doğru {F[4]}/{F[6]} yanlış {F[5]} sn {F[0]}/{F[1]} | tahmin {F[2]}/{F[3]} | nabızsız {W[5]}/{W[6]} tahmin {W[3]}")
