import json,sys,numpy as np
W=sys.argv[1];gt=json.load(open(W+'/gt.json'))
def ma(a,k):
    k=int(k)|1;return np.convolve(np.pad(a,(k//2,k//2),'edge'),np.ones(k)/k,'valid')
def ghr(a,fps):
    a=a-ma(a,2*fps);n=16384;p=np.abs(np.fft.rfft(a*np.hanning(len(a)),n))**2;q=np.fft.rfftfreq(n,1/fps)*60;p[(q<45)|(q>180)]=0
    s=p+0.6*np.array([p[min(2*i,len(p)-1)] for i in range(len(p))]);return float(q[np.argmax(s)])
o={}
for k,g in gt.items():
    x=np.array(g['ppg']);f=g['fps'];o[k]=[round(ghr(x[max(0,int((t-13)*f)):int(t*f)],f),1) if t>=8 and int(t*f)<=len(x) else 0 for t in range(0,175)]
json.dump(o,open(W+'/truth.json','w'))
