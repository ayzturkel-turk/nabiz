# nefes_puan.py WORK etiket [nefessiz]
import sys,json,glob,numpy as np
W,tag=sys.argv[1:3];ref=json.load(open(W+'/nefes.json'));T=Z=S=N=0;F=[]
for f in sorted(glob.glob(f'{W}/out/{tag}_*.json')):
    for r in json.load(open(f)):
        g=b=u=0;first=None
        for j,(t,v,q,seen,_) in enumerate(r['seen']):
            u+=v is not None
            if v is not None and first is None: first=j+1
            y=ref[r['name']][min(int(round(t)),len(ref[r['name']])-1)]
            if v is not None and y: g+=abs(v-y)<=2;b+=abs(v-y)>2
        T+=g;Z+=b;S+=u;N+=len(r['seen']);F.append(first)
        print(r['name'][:4],'ilk',first,'sn | doğru',g,'yanlış',b,'| sayı görünen sn',u,'/',len(r['seen']),'parça',r['seen'][-1][3],'%.1f ms'%r['ms'])
print(tag,f'TOPLAM doğru {T} yanlış {Z} (%{100*T/max(1,T+Z):.0f}) | sayı görünen süre %{100*S/N:.0f} | ilk sayı',sorted(x or 999 for x in F))
