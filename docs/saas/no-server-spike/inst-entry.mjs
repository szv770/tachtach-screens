import http from 'node:http';
import { ensureDataDir } from 'SRC/storage.js'; import { createApp } from 'SRC/app.js'; import { broadcast } from 'SRC/sse.js';
export async function start(port){ await ensureDataDir(); const app=createApp(); const s=http.createServer(app); s.listen(port); return { stop:()=>s.close(), hour:()=>new Date().getHours(), broadcast }; }
