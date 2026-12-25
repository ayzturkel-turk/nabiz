// node run.cjs waitMs url... : sayfaları açar, BİTTİ/çıktı bekler, <pre> basar
const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const [,,how,...u]=process.argv;
await Promise.all(u.map(async x=>{const p=await b.newPage();p.on('pageerror',e=>console.log('ERR',x,e.message));p.setDefaultTimeout(3e6);
 if(how==='post'){const w=p.waitForResponse(r=>r.request().method()==='POST'&&!/(rec|tile)[a-z]*_/.test(r.url()),{timeout:3e6});await p.goto(x);await w;}
 else {await p.goto(x,{waitUntil:'load',timeout:3e6});if(how==='sim')await p.waitForFunction(()=>/BİTTİ/.test(document.body.innerText));console.log(await p.evaluate(()=>[...document.querySelectorAll('pre')].map(x=>x.textContent).join('\n')))}}));await b.close()})()
