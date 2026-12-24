# Kare başına bir PPG değeri: 15 sn'lik pencerelerde nabız (spektrum tepesi) ve vuru sayımıyla karşılaştırma
import sys,glob,os,json,numpy as np
d,out=sys.argv[1:3];res={}
for f in sorted(glob.glob(d+'/*.txt')):
    x=np.array([float(l.split()[0]) for l in open(f) if l.strip()])
    usb='USBVideo' in f; fps=30.0 if usb else len(x)/179.5
    def hr(a):
        a=a-np.convolve(np.pad(a,(int(fps),)*2,'edge'),np.ones(2*int(fps)+1)/(2*int(fps)+1),'valid')
        n=16384;p=np.abs(np.fft.rfft(a*np.hanning(len(a)),n))**2;q=np.fft.rfftfreq(n,1/fps)*60
        m=(q>42)&(q<180);k=np.argmax(np.where(m,p,0));h=np.argmin(abs(q-q[k]/2))
        w=p[max(0,h-20):h+20].max()
        return q[k] if not(q[k]/2>42 and w>0.35*p[k]) else q[max(0,h-20)+np.argmax(p[max(0,h-20):h+20])]
    def beats(a):
        k=max(1,int(fps*.12));b=np.convolve(a,np.ones(k)/k,'same');b=b-b.mean()
        t=[i for i in range(1,len(b)-1) if b[i]>b[i-1] and b[i]>=b[i+1] and b[i]>b.std()*.4]
        g=[]
        for i in t:
            if g and i-g[-1]<fps*.33:
                if b[i]>b[g[-1]]: g[-1]=i
            else: g.append(i)
        return 60*fps/np.median(np.diff(g)) if len(g)>3 else 0
    n=len(x);W=int(15*fps);v=[(round(hr(x[s:s+W]),1),round(beats(x[s:s+W]),1)) for s in range(0,n-W,W)]
    res[os.path.basename(f)[:-4]]={'fps':fps,'ppg':x.tolist()}
    print(os.path.basename(f)[:-4],round(fps,2),v[:9])
json.dump(res,open(out,'w'))
