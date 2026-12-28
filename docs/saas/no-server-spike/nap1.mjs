import { spawn } from 'child_process'; import fs from 'fs'; import crypto from 'crypto'; import { createRequire } from 'module';
const S='/tmp/claude-0/s/778898372517/scratchpad'; const WS=createRequire(S+'/wr/node_modules/')('ws'); const B='http://127.0.0.1:8811'; const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
fs.rmSync(S+'/spike/.wr-nap1',{recursive:true,force:true});
const p=spawn('node',[S+'/wr/node_modules/wrangler/bin/wrangler.js','dev','-c','wrangler.nap1.jsonc','--persist-to','.wr-nap1','--port','8811','--ip','127.0.0.1','--inspector-port','9361','--show-interactive-dev-session=false'],{cwd:S+'/spike',detached:true,env:{...process.env,WRANGLER_SEND_METRICS:'false',CLOUDFLARE_API_TOKEN:'',CLOUDFLARE_ACCOUNT_ID:''}});
const log=fs.createWriteStream(S+'/spike/nap1.log'); p.stdout.pipe(log); p.stderr.pipe(log);
const done=async(c)=>{ try{process.kill(-p.pid,'SIGTERM');}catch{} await sleep(1200); process.exit(c); }; setTimeout(()=>{console.log('TIMEOUT');done(1);},65000);
for(let i=0;i<80;i++){ await sleep(300); try{ await fetch(B+'/__seed',{method:'POST',body:'{}',headers:{'x-o':'zz'}}); break; }catch{} }
const heap=(l)=>new Promise(res=>{ const w=new WS('ws://127.0.0.1:9361/ws',{headers:{'user-agent':'Mozilla/5.0',origin:'https://devtools.devprod.cloudflare.dev'}}); const to=setTimeout(()=>{console.log('heap timeout');w.terminate();res();},6000);
 w.on('open',()=>{for(const [i,m] of ['HeapProfiler.enable','HeapProfiler.collectGarbage','Runtime.getHeapUsage'].entries()) w.send(JSON.stringify({id:i+1,method:m}));});
 w.on('message',m=>{const d=JSON.parse(m); if(d.id===3){console.log('MEMORY',l,Math.round((d.result?.usedSize||0)/1048576)+' MB used',Math.round((d.result?.totalSize||0)/1048576)+' MB held');clearTimeout(to);w.close();res();}}); w.on('error',e=>{console.log('heap err',e.message);clearTimeout(to);res();}); });
const h=(s)=>crypto.createHash('sha256').update(s).digest('hex'), now=new Date().toISOString(), later=new Date(Date.now()+864e5).toISOString();
const zones=['America/New_York','America/Los_Angeles','Asia/Jerusalem','Europe/London','Australia/Sydney','America/Chicago']; const schools=zones.map((z,i)=>'school'+i);
const G=async(o,path,opt={})=>{ const t=performance.now(); const r=await fetch(B+path,{...opt,headers:{'x-o':o,...(opt.headers||{})}}); const b=await r.text(); return {s:r.status,b,ms:Math.round(performance.now()-t),r}; };

const ids=Array.from({length:8},(_,i)=>'n'+i); const all=()=>Promise.all(ids.map(o=>G(o,'/__info'))); 
let a=(await all()).map(x=>JSON.parse(x.b)); let born=new Set(a.map(x=>x.born)); console.log('flag',a[0].flag); await heap('CLOSE=1 8 schools started');
for(let k=1;k<=3;k++){ await sleep(12500); a=(await all()).map(x=>JSON.parse(x.b)); let slept=a.filter(x=>!born.has(x.born)).length; a.forEach(x=>born.add(x.born)); console.log('CLOSE=1 nap',k,'slept',slept,'/8 old copy closed',a.filter(x=>x.closedOld).length,'err',a.find(x=>x.closeErr)?.closeErr||'none'); await heap('CLOSE=1 after nap '+k); }
if('1'==='1'){ const mb=60; let t=performance.now(); let r=await fetch(B+'/__video',{method:'PUT',body:new Uint8Array(mb*1048576)}); console.log('video',mb+'MB in',r.status,await r.text(),Math.round(performance.now()-t)+'ms'); r=await fetch(B+'/__video',{headers:{range:'bytes=1000000-1999999'}}); console.log('video seek',r.status,r.headers.get('content-range'),(await r.arrayBuffer()).byteLength); await heap('after 60 MB video'); }
await done(0);
