import { DurableObject } from 'cloudflare:workers';
import { handleAsNodeRequest } from 'cloudflare:node';
import http from 'node:http'; import fs from 'node:fs';
import { installTz } from './tzdate.mjs';
export class School extends DurableObject {
  constructor(ctx, env){ super(ctx, env); this.born=Math.random().toString(36).slice(2,7);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS docs(name TEXT PRIMARY KEY, json TEXT)');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS births(id TEXT)'); ctx.storage.sql.exec('INSERT INTO births VALUES(?)',this.born);
    globalThis.__put=(n,j)=>{ ctx.storage.sql.exec('INSERT OR REPLACE INTO docs VALUES(?,?)',n,j); };
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  }
  boot(){ return this.b ||= (async()=>{
    fs.mkdirSync('/tmp/data/uploads',{recursive:true}); let tz='America/New_York';
    for (const r of this.ctx.storage.sql.exec('SELECT * FROM docs')) { fs.writeFileSync('/tmp/data/'+r.name,r.json); if(r.name==='settings.json') tz=JSON.parse(r.json).location?.timezone||tz; }
    this.utcHour=new Date().getHours(); installTz(tz); const RI=globalThis.setInterval, RT=globalThis.setTimeout; this.timers=[]; const who=()=>{ const e=new Error().stack.split('\n')[3]||''; return e.trim().slice(0,70); }; const quiet=this.env.QUIET==='1'; globalThis.setInterval=(f,ms,...a)=>{ this.timers.push('every '+ms); if(quiet) return {unref(){},ref(){},[Symbol.toPrimitive]:()=>0}; return RI(f,ms,...a); }; globalThis.setTimeout=(f,ms,...a)=>{ if(this.booting&&ms>=500){ this.timers.push('once '+ms); if(quiet) return {unref(){},ref(){}}; } return RT(f,ms,...a); }; this.booting=true; this.tzHour=new Date().getHours(); this.tz=tz;
    const { ensureDataDir } = await import('SRC/storage.js'); await ensureDataDir();
    const { createApp } = await import('SRC/app.js'); const app=createApp();
    app.stack; http.createServer((q,s)=>{ if(q.url==='/__peer'){ s.end(JSON.stringify({peer:q.socket?.remoteAddress,localPort:q.socket?.localPort,encrypted:q.socket?.encrypted,host:q.headers.host})); return; } app(q,s); }).listen(8080); this.booting=false;
  })(); }
  webSocketMessage(ws,m){ ws.send('echo '+m); }
  webSocketClose(ws,c){ try{ws.close(c);}catch{} }
  async alarm(){ for(const w of this.ctx.getWebSockets()) w.send(JSON.stringify({type:'alarm',born:this.born})); }
  async fetch(req){
    const u=new URL(req.url); const J=(x)=>Response.json(x);
    if(u.pathname==='/__seed'){ const d=await req.json(); for(const [n,j] of Object.entries(d)) globalThis.__put(n,JSON.stringify(j)); return new Response('ok'); }
    if(u.pathname==='/__births') return J([...this.ctx.storage.sql.exec('SELECT id FROM births')].map(r=>r.id));
    if(u.pathname==='/__ws'){ const p=new WebSocketPair(); this.ctx.acceptWebSocket(p[1],['tv']); return new Response(null,{status:101,webSocket:p[0]}); }
    if(u.pathname==='/__push'){ const ws=this.ctx.getWebSockets('tv'); for(const w of ws) w.send(JSON.stringify({type:'slides-update',born:this.born})); return J({sent:ws.length,born:this.born}); }
    if(u.pathname==='/__alarm'){ await this.ctx.storage.setAlarm(Date.now()+Number(u.searchParams.get('ms')||1000)); return J({ok:1}); }
    if(u.pathname==='/__big'){ const mb=Number(u.searchParams.get('mb')); try{ globalThis.__put('big',JSON.stringify('x'.repeat(mb*1048576))); this.ctx.storage.sql.exec("DELETE FROM docs WHERE name='big'"); return J({mb,ok:true}); }catch(e){ return J({mb,err:e.message}); } }
    try { await this.boot(); } catch(e){ return new Response('BOOT '+(e.stack||e),{status:599}); }
    if(u.pathname==='/__timers') return J(this.timers);
    if(u.pathname==='/__fakelocal'){ const r=await handleAsNodeRequest(8080,new Request('http://127.0.0.1/api/state')); return J({status:r.status,bytes:(await r.text()).length}); }
    if(u.pathname==='/__fetchers'){ const c=await import('/home/user/tachtach-screens/src/fetchers/chabad.js'); const hc=await import('/home/user/tachtach-screens/src/fetchers/hebcal.js'); const out={}; for(const k of ['fetchDailyQuote','fetchParshaTidbits','fetchDailyStudyHebrewRSS','fetchDailyStudyRSS','fetchHayomYom']) if(c[k]) try{ out[k]=(JSON.stringify(await c[k]())||'null').slice(0,70); }catch(e){ out[k]='ERR '+e.message; } for(const k of ['fetchHebrewDate','fetchParsha']) if(hc[k]) try{ out[k]=(JSON.stringify(await hc[k]('33014'))||'null').slice(0,70); }catch(e){ out[k]='ERR '+e.message; } return J(out); }
    if(u.pathname==='/__time') return J({utcHour:this.utcHour,schoolHour:this.tzHour,tz:this.tz});
    if(u.pathname==='/__safe'){ const { safeFetch }=await import('SRC/safeFetch.js'); const out={}; for(const [k,x,o] of [['gzip',u.searchParams.get('t')+'/gz',{isPrivate:()=>false}],['plain',u.searchParams.get('t')+'/plain',{isPrivate:()=>false}],['redirect',u.searchParams.get('t')+'/redir',{isPrivate:()=>false}],['privateBlocked',u.searchParams.get('t')+'/plain',{}],['hebcal','https://www.hebcal.com/converter?cfg=json&date=2026-12-28&g2h=1',{}]]){ const t=Date.now(); try{ const r=await safeFetch(x,{timeoutMs:6000,...o}); out[k]=[r.status,r.text().slice(0,60),Date.now()-t]; }catch(e){ out[k]=['ERR',e.message,Date.now()-t]; } } return J(out); }
    if(u.pathname==='/__push2'){ const wp=(await import('web-push')).default; const k=wp.generateVAPIDKeys(); const ec=(await import('node:crypto')).createECDH('prime256v1'); ec.generateKeys(); try{ const d=wp.generateRequestDetails({endpoint:'https://push.example.com/x',keys:{p256dh:ec.getPublicKey('base64url'),auth:Buffer.alloc(16,1).toString('base64url')}},'hi',{vapidDetails:{subject:'mailto:a@example.com',...k}}); return J({ok:!!d.body,bytes:d.body.length,auth:!!d.headers.Authorization}); }catch(e){ return J({err:e.stack}); } }
    return handleAsNodeRequest(8080,req);
  }
}
export default { fetch:(req,env)=>env.SCHOOL.getByName('test').fetch(req) };
