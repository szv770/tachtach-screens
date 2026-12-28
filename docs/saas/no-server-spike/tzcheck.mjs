// prints the same facts; run once with the real TZ, once as UTC + shim, and compare
import crypto from 'crypto'; import { installTz } from './tzdate.mjs';
const tz=process.argv[2]; if(process.argv[3]==='shim') installTz(tz);
const out=[]; let s=12345; const rnd=()=>(s=(s*1103515245+12345)%2147483648)/2147483648;
const facts=(d)=>[d.getTime(),d.getFullYear(),d.getMonth(),d.getDate(),d.getDay(),d.getHours(),d.getMinutes(),d.getSeconds(),d.getTimezoneOffset(),d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}),d.toLocaleDateString('en-US')].join('|');
for(let i=0;i<20000;i++){ const t=Date.UTC(2020,0,1)+Math.floor(rnd()*20*365*864e5); const d=new Date(t); out.push(facts(d)); const e=new Date(t); e.setHours(Math.floor(rnd()*24),Math.floor(rnd()*60),0,0); out.push(facts(e)); e.setDate(e.getDate()+Math.floor(rnd()*60)-30); out.push(facts(e)); out.push(facts(new Date(d.getFullYear(),d.getMonth(),d.getDate()+1,0,0,10))); }
for(let y=2024;y<2034;y++) for(const m of [2,3,8,9,10]) for(let dd=1;dd<=31;dd++) for(const h of [0,1,2,3]) for(const mi of [0,30]) { out.push(facts(new Date(y,m,dd,h,mi))); const z=n=>String(n).padStart(2,'0'); out.push(facts(new Date(`${y}-${z(m+1)}-${z(Math.min(dd,28))}T${z(h)}:${z(mi)}:00`))); }
for(const x of ['2026-12-28','2026-12-28T10:00:00Z','2026-12-28T10:00:00-05:00','December 28, 2026','Dec 28, 2026 7:15 PM','12/28/2026','Mon, 28 Dec 2026 10:00:00 GMT','2026-07-04T09:00']) out.push(x+' '+facts(new Date(x)));
process.stdout.write(out.join('\n'));
