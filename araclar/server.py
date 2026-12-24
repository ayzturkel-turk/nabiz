# Yalnız 127.0.0.1: uygulama dosyaları, videodan ham kareler (RGBA), sonuçların kaydı
import av,sys,os,json,http.server,urllib.parse as U
APPS={'new':sys.argv[1],'old':sys.argv[2]};RAW,WORK=sys.argv[3:5]
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a):pass
    def do_GET(s):
        u=U.urlparse(s.path);q=dict(U.parse_qsl(u.query))
        if u.path=='/frames':
            name=os.path.basename(q['name']);a=int(q['start']);n=int(q['n'])
            c=av.open(os.path.join(RAW,name+'.avi'));c.streams.video[0].thread_type='AUTO'
            s.send_response(200);s.send_header('Content-Length',str(n*640*480*4));s.end_headers()
            try:
                for i,f in enumerate(c.decode(video=0)):
                    if i<a:continue
                    if i>=a+n:break
                    s.wfile.write(f.to_ndarray(format='rgba').tobytes())
            except (ConnectionError,OSError):pass
            c.close();return
        p=u.path.lstrip('/').split('/',1)
        root=APPS.get(p[0],WORK);rel=p[1] if p[0] in APPS else u.path.lstrip('/')
        f=os.path.normpath(os.path.join(root,rel))
        if not f.startswith(os.path.normpath(root)) or not os.path.isfile(f):s.send_error(404);return
        t={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.json':'application/json','.css':'text/css'}.get(os.path.splitext(f)[1],'application/octet-stream')
        b=open(f,'rb').read();s.send_response(200);s.send_header('Content-Type',t);s.send_header('Cache-Control','no-store');s.send_header('Content-Length',str(len(b)));s.end_headers();s.wfile.write(b)
    def do_POST(s):
        name=os.path.basename(U.urlparse(s.path).path);b=s.rfile.read(int(s.headers['Content-Length']))
        os.makedirs(WORK+'/out',exist_ok=True);open(WORK+'/out/'+name,'wb').write(b);s.send_response(204);s.end_headers()
http.server.ThreadingHTTPServer(('127.0.0.1',8199),H).serve_forever()
