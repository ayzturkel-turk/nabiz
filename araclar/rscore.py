import json,glob,sys
sys.stdout.reconfigure(encoding='utf-8');W,tag=sys.argv[1:3];A=[]
for f in glob.glob(f'{W}/out/{tag}_*.json'):A+=json.load(open(f,encoding='utf-8'))
for name,res in sorted(A):
    if not res:print(name);continue
    P={}
    for p,st,g,b,f,v in res:P.setdefault(p,[]).append((g,b))
    nd=sum(r[2]>r[3] for r in res);nw=sum(r[3]>=r[2] and r[3]>0 for r in res);G=sum(r[2] for r in res);B=sum(r[3] for r in res);F=sorted(r[4] for r in res if r[4])
    print(f"{name[:30]:30} doğru {nd}/{len(res)} yanlış {nw} sn-doğru %{100*G/max(1,G+B):.0f} ilk {F[len(F)//2] if F else 0} | "+' '.join(f"{p}:{sum(g>b for g,b in v)}{'!'+str(sum(b>=g and b>0 for g,b in v)) if any(b>=g and b>0 for g,b in v) else ''}" for p,v in P.items()))
