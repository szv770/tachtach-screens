/**
 * The front door of the cloud copy: Cloudflare -> this worker -> one container per school running today's app.
 * One Durable Object per school owns that school's container, so there can never be two copies saving over each other.
 */
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { handleStore, importKey } from './gateway.mjs';

const PORT = 3000;
const STORE_HOST = 'store.tachtach.internal';
const CHECK_MS = 60_000;

/** What the container reaches at http://store.tachtach.internal. The school comes from props, set by the owner object below. */
export class StoreGateway extends WorkerEntrypoint {
  async fetch(request) {
    try {
      return await handleStore(request, { bucket: this.env.DATA, org: this.ctx.props.org, cryptoKey: await importKey(this.env.DATA_KEY) });
    } catch (e) {
      console.error('store:', e.message); // never the content
      return new Response('store error', { status: 500 });
    }
  }
}

export class SchoolApp extends DurableObject {
  #starting;

  async fetch(request) {
    try { await this.#ready(); } catch (e) {
      console.error('not ready:', e.message);
      return new Response('TachTach is starting. Please try again in a minute.', { status: 503, headers: { 'Retry-After': '20', 'Cache-Control': 'no-store' } });
    }
    return this.ctx.container.getTcpPort(PORT).fetch(request);
  }

  /** Scheduled jobs (zmanim, messages that start or end) need the app awake, so it is checked every minute and restarted if it died. */
  async alarm() {
    await this.ctx.storage.setAlarm(Date.now() + CHECK_MS);
    await this.#ready().catch((e) => console.error('restart failed:', e.message));
  }

  #ready() {
    this.#starting ??= this.#start().finally(() => { this.#starting = undefined; });
    return this.#starting;
  }

  async #start() {
    const c = this.ctx.container;
    if (!c.running) {
      const org = this.ctx.id.name;
      await c.interceptOutboundHttp(STORE_HOST, this.ctx.exports.StoreGateway({ props: { org } }));
      c.start({
        image: c.images.app,
        instance: this.env.INSTANCE || 'basic',
        enableInternet: true, // Chabad.org, weather, feeds
        env: { TACHTACH_CLOUD_STORE: `http://${STORE_HOST}`, PORT: String(PORT), HOST: '0.0.0.0' },
      });
      this.ctx.waitUntil(c.monitor().catch((e) => console.error('app stopped:', e.message)));
    }
    await c.setInactivityTimeout(2 * 3600 * 1000);
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + CHECK_MS);
    for (let i = 0; i < 150; i += 1) {
      try {
        const r = await c.getTcpPort(PORT).fetch('http://app/', { signal: AbortSignal.timeout(2000) });
        await r.body?.cancel();
        if (r.status < 500) return;
      } catch { /* still starting */ }
      await scheduler.wait(300);
    }
    throw new Error('the app did not answer in time');
  }
}

/** Only headers Cloudflare itself vouches for reach the app: a visitor can not choose the address the lockouts count. */
export function cleanHeaders(incoming, host) {
  const h = new Headers(incoming);
  for (const k of [...h.keys()]) if (/^(x-forwarded-|x-real-ip$|forwarded$|true-client-ip$|x-tt-)/i.test(k)) h.delete(k);
  h.set('X-Forwarded-For', incoming.get('CF-Connecting-IP') || '0.0.0.0');
  h.set('X-Forwarded-Proto', 'https');
  h.set('X-Forwarded-Host', host);
  return h;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== 'https:' && !env.LOCAL) { url.protocol = 'https:'; return Response.redirect(url, 301); }
    const headers = cleanHeaders(request.headers, url.host);
    url.protocol = 'http:';
    return env.SCHOOL.getByName(env.ORG).fetch(new Request(url, new Request(request, { headers, redirect: 'manual' })));
  },
};
