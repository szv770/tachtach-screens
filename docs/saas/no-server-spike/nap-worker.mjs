import { DurableObject } from 'cloudflare:workers'; import { handleAsNodeRequest } from 'cloudflare:node'; import fs from 'node:fs'; import nodeProcess from 'node:process';
import { makeTzDate } from './tzdate.mjs'; import { makeSchool } from './out/school.mjs';
let nextPort=10000; const LIVE=new Map();
export class School extends DurableObject {
  constructor(ctx, env){ super(ctx, env); this.born=Math.random().toString(36).slice(2,7);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS docs(name TEXT PRIMARY KEY, json TEXT)'); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong')); }
  put=(n,j)=>this.ctx.storage.sql.exec('INSERT OR REPLACE INTO docs VALUES(?,?)',n,j);
  boot(){ return this.b ||= (async()=>{ const t=performance.now(); const dir='/tmp/s-'+this.born; fs.mkdirSync(dir+'/uploads',{recursive:true}); let tz='America/New_York';
    for (const r of this.ctx.storage.sql.exec('SELECT * FROM docs')) { fs.writeFileSync(dir+'/'+r.name,r.json); if(r.name==='settings.json') tz=JSON.parse(r.json).location?.timezone||tz; }
    const D=makeTzDate(tz, Date); const never=()=>({unref(){},ref(){},hasRef:()=>false}); this.timers=0; let booting=true;
    const proc=Object.create(nodeProcess,{env:{value:{...nodeProcess.env,TACHTACH_DATA_DIR:dir}}});
    const st=(f,ms,...a)=>{ if(booting&&ms>=500){ this.timers++; return never(); } return setTimeout(f,ms,...a); };
    const mod=makeSchool({ Date:D, setInterval:()=>{ this.timers++; return never(); }, setTimeout:st, process:proc, __put:this.put });
    this.port=nextPort++; const id=String(this.ctx.id); if(this.env.CLOSE==='1'){ const old=LIVE.get(id); if(old){ try{ old.app.stop(); this.closedOld=true; }catch(e){ this.closeErr=String(e.message); } try{ fs.rmSync(old.dir,{recursive:true,force:true}); }catch{} } } this.app=await mod.start(this.port); LIVE.set(id,{app:this.app,dir}); booting=false; this.ms=Math.round(performance.now()-t); })(); }
  webSocketMessage(){} webSocketClose(ws,c){ try{ws.close(c);}catch{} }
  async fetch(req){ const u=new URL(req.url);
    if(u.pathname==='/__seed'){ for(const [n,j] of Object.entries(await req.json())) this.put(n,JSON.stringify(j)); return new Response('ok'); }
    if(u.pathname==='/__ws'){ const p=new WebSocketPair(); this.ctx.acceptWebSocket(p[1],['tv']); return new Response(null,{status:101,webSocket:p[0]}); }
    try{ await this.boot(); }catch(e){ return new Response('BOOT '+(e.stack||e),{status:599}); }
    if(u.pathname==='/__info') return Response.json({born:this.born,bootMs:this.ms,port:this.port,hour:this.app.hour(),timersHeldBack:this.timers,closedOld:!!this.closedOld,closeErr:this.closeErr||null,flag:this.env.CLOSE,live:LIVE.size});
    const r=await handleAsNodeRequest(this.port,req); if(req.method!=='GET'&&r.ok) for(const w of this.ctx.getWebSockets('tv')) w.send('changed'); return r; }
}
export default { fetch:async(req,env)=>{ const u=new URL(req.url); if(u.pathname==='/__video'){ if(req.method==='PUT'){ const o=await env.MEDIA.put('v',req.body); return Response.json({size:o.size}); } const o=await env.MEDIA.get('v',{range:req.headers}); const h=new Headers(); o.writeHttpMetadata(h); if(o.range) h.set('content-range','bytes '+o.range.offset+'-'+(o.range.offset+o.range.length-1)+'/'+o.size); return new Response(o.body,{status:req.headers.has('range')?206:200,headers:h}); } return env.SCHOOL.getByName(req.headers.get('x-o')||'test').fetch(req); } };
