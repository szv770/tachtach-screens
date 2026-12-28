/** The made-up school that goes online: made with the setup tool, then used the way the owner will. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startCloud, browser, tick } from './lib.mjs';
import { madeUpSchool } from '../setup/made-up-school.mjs';

test('a new school: nobody can sign in before the invite, the invite works once, the live link shows the screen', async (t) => {
  const cloud = await startCloud(); t.after(async () => { await cloud.stop(); cloud.remove(); });
  const s = await madeUpSchool();
  assert.deepEqual(await cloud.post({ school: s.id, provision: s.docs }), { ok: true });
  const host = 'made-up.test'; await (await cloud.registry()).put(`host:${host}`, JSON.stringify({ id: s.id }));
  assert.ok(!JSON.stringify(s.docs).includes(s.invite), 'only the hash of the invite is in the documents');

  const stranger = browser(cloud.mf, host);
  for (const password of ['', 'admin', null]) assert.notEqual((await stranger.post('/login', { username: 'admin', password })).body?.status, 'authenticated');
  assert.equal((await stranger.get('/api/state')).status, 404);

  const owner = browser(cloud.mf, host);
  assert.equal((await owner.get(`/invite/${s.invite}`)).status, 200);
  const r = await owner.post(`/invite/${s.invite}`, { password: 'Made-Up-Password-12' });
  assert.equal(r.status, 200); t.diagnostic(`after the invite: ${JSON.stringify(r.body).slice(0, 80)}`);
  assert.equal((await browser(cloud.mf, host).post(`/invite/${s.invite}`, { password: 'Other-Password-1234' })).status, 410);

  const viewer = browser(cloud.mf, host);
  assert.equal((await viewer.get(`/live/${s.word}`)).status, 200);
  const state = await viewer.get('/api/state');
  assert.equal(state.status, 200); for (const id of ['zmanim', 'limudim', 'schedule']) assert.ok(state.body.slides.some((x) => x.id === id && x.enabled), id); t.diagnostic(`pages switched on: ${state.body.slides.filter((x) => x.enabled).map((x) => x.id)}`);
  assert.doesNotMatch(state.text, /Test Admin|passwordHash/);
  await tick(1);
});
