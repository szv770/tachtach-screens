// cloud version of src/server/safeFetch.js: same rules, but Cloudflare's own fetch (it cannot be pinned to an address, and has no private network to reach)
import { isPrivateAddress } from '/home/user/tachtach-screens/src/shared/embedCheck.js';
const bad=(m)=>Object.assign(new Error(m),{status:400,expose:true});
export async function resolvePublic(host,{isPrivate=isPrivateAddress}={}){ if(isPrivate(host)) throw bad('That address is on a private network.'); return []; }
export async function safeFetch(start,opts={}){ const o={method:'GET',headers:{},timeoutMs:15000,maxBytes:5*1048576,maxRedirects:5,...opts}; const signal=AbortSignal.timeout(o.timeoutMs); let url=new URL(start);
 for(let hop=0;;hop++){ if(!/^https?:$/.test(url.protocol)||(o.httpsOnly&&url.protocol!=='https:')) throw bad('Only web addresses.'); if(o.allowHost&&!o.allowHost(url.hostname)) throw bad('That site is not allowed.'); await resolvePublic(url.hostname.replace(/^\[|\]$/g,''),o);
  const r=await fetch(url,{method:o.method,headers:o.headers,body:o.body,redirect:'manual',signal}); const headers=Object.fromEntries(r.headers);
  if(r.status>=300&&r.status<400&&headers.location){ await r.body?.cancel(); if(hop>=o.maxRedirects) throw bad('Too many redirects.'); url=new URL(headers.location,url); continue; }
  const chunks=[]; let n=0; if(o.headersOnly) await r.body?.cancel(); else for await(const c of r.body||[]){ n+=c.length; if(n>o.maxBytes){ throw bad('The response is too large.'); } chunks.push(c); }
  const body=Buffer.concat(chunks); return {status:r.status,ok:r.ok,url:url.href,headers,body,text:()=>body.toString('utf8')}; } }
