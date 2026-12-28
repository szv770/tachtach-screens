import { spawn } from 'child_process'; import fs from 'fs'; import http from 'http'; import zlib from 'zlib'; import crypto from 'crypto'; import { createRequire } from 'module';
const S='/tmp/claude-0/s/778898372517/scratchpad'; const WS=createRequire(S+'/wr/node_modules/')('ws'); const B='http://127.0.0.1:8792';
fs.rmSync(S+'/spike/.wr-probe2',{recursive:true,force:true});
const sv=http.createServer((q,r)=>{ if(q.url==='/gz'){r.setHeader('content-encoding','gzip');r.end(zlib.gzipSync('hello gzip'));} else if(q.url==='/redir'){r.statusCode=302;r.setHeader('location','/plain');r.end();} else r.end('hello plain'); }).listen(8793,'127.0.0.1');
const env={...process.env,WRANGLER_SEND_METRICS:'false',CLOUDFLARE_API_TOKEN:'',CLOUDFLARE_ACCOUNT_ID:''};
const p=spawn('node',[S+'/wr/node_modules/wrangler/bin/wrangler.js','dev','-c','wrangler.probe2.jsonc','--persist-to','.wr-probe2','--port','8792','--ip','127.0.0.1','--show-interactive-dev-session=false'],{cwd:S+'/spike',detached:true,env});
const log=fs.createWriteStream(S+'/spike/probe2.log'); p.stdout.pipe(log); p.stderr.pipe(log);
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms)); const done=async(c)=>{ try{process.kill(-p.pid,'SIGTERM');}catch{} sv.close(); await sleep(1500); process.exit(c); }; setTimeout(()=>{console.log('TIMEOUT');done(1);},85000);
for(let i=0;i<60;i++){ await sleep(300); try{ await fetch(B+'/__births'); break; }catch{} }
const show=async(l,path,o)=>{ try{ const t=performance.now(); const r=await fetch(B+path,{redirect:'manual',...o}); const b=await r.text(); console.log('*',l,r.status,Math.round(performance.now()-t)+'ms',b.slice(0,900)); return {r,b}; }catch(e){ console.log('*',l,'FAILED',e.message); return {}; } };
const h=(s)=>crypto.createHash('sha256').update(s).digest('hex'), now=new Date().toISOString(), later=new Date(Date.now()+864e5).toISOString(); const key='ttk_'+'a'.repeat(64);
const rpc=(m,params,id=1)=>({method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id,method:m,params})});
await show('seed','/__seed',{method:'POST',body:JSON.stringify({'users.json':{version:1,users:[{id:'u1',username:'admin',name:'Test Admin',role:'admin',passwordHash:'x',totpSecret:null,totpEnabled:false,lastTotpStep:0,sessions:[{hash:h('spiketoken'),createdAt:now,lastSeenAt:now,expiresAt:later}],apiTokens:[{id:'k1',hash:h(key),label:'t',mode:'full',createdAt:now,expiresAt:later}],trustedDevices:[],links:[],createdAt:now}]},'announcements.json':{version:1,items:[]},'slides.json':[{id:'z',type:'ZMANIM',label:'Zmanim',duration:20,enabled:true,order:0}],'settings.json':{location:{timezone:'America/Los_Angeles'},aiAccess:{enabled:true}}})});

const cookie={cookie:'tachtach_session=spiketoken'};
await show('app loads','/api/state',{headers:cookie}); await show('timers the app sets at start','/__timers'); await show('fake "I am the TV" with no Cloudflare marks','/__fakelocal');
await show('outside fetches (fixed)','/__safe?t=http://127.0.0.1:8793'); 
await show('AI tool call (fixed)','/mcp',rpc('tools/call',{name:'get_overview',arguments:{}}));
await show('daily content readers (fixed)','/__fetchers');
const ws=new WS('ws://127.0.0.1:8792/__ws'); const got=[]; ws.on('message',m=>got.push([performance.now(),String(m)])); ws.on('close',c=>console.log('* socket closed',c)); await new Promise((r,j)=>{ws.on('open',r);ws.on('error',j);});
await show('awake','/__push'); console.log('  idle 14 s with a TV connected...'); await sleep(7000); ws.send('ping'); await sleep(7000); console.log('  pong:',got.at(-1)?.[1]);
let t=performance.now(); await show('push after idle','/__push'); await sleep(150); console.log('  TV got',got.at(-1)?.[1],Math.round(got.at(-1)[0]-t)+'ms'); await show('times it woke fresh','/__births');
await show('admin right after sleep','/api/state',{headers:cookie}); await show('admin again','/api/state',{headers:cookie});
ws.close(); await done(0);
