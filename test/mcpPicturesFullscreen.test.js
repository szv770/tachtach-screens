// AI connector: "full screen" in all its meanings (takeover, slide without side column), honest answers about access, and add_picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const { startApp } = await import('./helpers/realApp.js');
const app = await startApp();
const clients = [];
test.after(async () => { for (const c of clients) await c.close().catch(() => {}); await app.close(); });
const { sniffImage, decodeBase64, addPicture } = await import('../src/server/mcp/handlers/pictures.js');
const { MAX_BASE64_CHARS } = await import('../src/shared/pictureLimits.js');

const admin = await app.login('admin');
const full = await app.login('full');
const msgs = await app.login('messages');
const msgSched = await app.login('messagesSchedule');
assert.equal((await admin.call('PATCH', '/api/settings', { aiAccess: { enabled: true, changesPerMinute: 60 } })).status, 200);

const connect = async (who, mode = 'change') => {
  const k = (await who.post('/api/ai/connections', { label: 't', client: 'Claude Code', mode })).body;
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.port}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${k.key}` } } }));
  clients.push(client);
  return client;
};
const call = async (client, name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? '';
  let json = null; try { json = JSON.parse(text); } catch { /* sentence */ }
  return { isError: !!r.isError, text, json };
};
const change = async (client, tool, args) => {
  const p = await call(client, 'preview_change', { tool, args });
  assert.equal(p.isError, false, p.text);
  if (!p.json.ok) return { preview: p.json };
  return { preview: p.json, done: await call(client, tool, { ...args, previewId: p.json.previewId }) };
};
const png = async (w = 64, h = 36) => (await sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 30, b: 30 } } }).png().toBuffer());

const adminKey = (await admin.post('/api/ai/connections', { label: 'a', client: 'Claude Code', mode: 'change' })).body;
const fullClient = await connect(full);
const msgClient = await connect(msgs);
const msgSchedClient = await connect(msgSched);

test('full screen: a takeover works for a person who has the access, and says what it is', async () => {
  const tools = (await fullClient.listTools()).tools;
  const post = tools.find((t) => t.name === 'post_message');
  assert.match(post.description, /Full screen/);
  assert.match(JSON.stringify(post.inputSchema), /Full screen/);
  const r = await change(fullClient, 'post_message', { post: { display: 'takeover', look: { style: 'celebration' }, content: { headlineEn: 'Mazel Tov!' } }, endsInHours: 1 });
  assert.equal(r.done.isError, false, r.done.text);
  const list = (await call(fullClient, 'list_posts', { kind: 'takeover' })).json;
  assert.ok(list.posts.some((p) => p.takeover && /Mazel/.test(p.text)));
});

test('full screen: when the person has no takeover access get_capabilities and describe_options say so plainly, and the post is refused', async () => {
  for (const c of [msgClient, msgSchedClient]) {
    const cap = (await call(c, 'get_capabilities')).json;
    assert.match(cap.fullScreen.takeovers, /Use full-screen takeovers/);
    assert.ok(cap.fullScreen.meanings.length >= 3);
    const ann = cap.areas.find((a) => a.area === 'announcements');
    assert.match(ann.limitedByYourAccess || '', /Use full-screen takeovers/);
    const d = (await call(c, 'describe_options', { area: 'announcements' })).json;
    assert.equal(d.youCanTakeover, false);
    assert.match(d.takeoverNotAllowed, /banner|side column/);
    assert.ok(d.fullScreenWords.length >= 3);
  }
  const refused = await change(msgClient, 'post_message', { post: { display: 'takeover', content: { headlineEn: 'Nope' } }, endsInHours: 1 });
  assert.equal(refused.preview.ok, false);
  assert.match(refused.preview.problems.join(' '), /takeover/i);
  // the same person CAN hide the side column on a plain message slide (no takeover access needed)
  const ok = await change(msgClient, 'post_message', { post: { display: 'slide', look: { fullscreen: true }, content: { headlineEn: 'Whole screen slide' } }, endsInHours: 1 });
  assert.equal(ok.done.isError, false, ok.done.text);
  const admCap = (await call(await connect(admin), 'get_capabilities')).json;
  assert.match(admCap.fullScreen.takeovers, /^allowed/);
  assert.equal(admCap.areas.find((a) => a.area === 'announcements').limitedByYourAccess, undefined);
  void adminKey;
});

test('set_slide_fullscreen turns one slide whole-screen and back, refuses posted messages with the right pointer', async () => {
  await admin.call('PUT', '/api/slides', [{ id: 'w1', type: 'WEB_PAGE', label: 'Web', enabled: true, duration: 20 }, { id: 'a1', type: 'ANNOUNCEMENT', announcementId: 'x', enabled: true }]);
  const on = await change(fullClient, 'set_slide_fullscreen', { id: 'w1', fullscreen: true });
  assert.equal(on.done.isError, false, on.done.text);
  assert.equal((await admin.call('GET', '/api/slides')).body.find((s) => s.id === 'w1').fullscreen, true);
  const off = await change(fullClient, 'set_slide_fullscreen', { id: 'w1', fullscreen: false });
  assert.equal(off.done.isError, false);
  assert.equal((await admin.call('GET', '/api/slides')).body.find((s) => s.id === 'w1').fullscreen, false);
  const post = await change(fullClient, 'set_slide_fullscreen', { id: 'a1', fullscreen: true });
  assert.match(post.preview.problems.join(' '), /edit_post/);
  const names = (await msgClient.listTools()).tools.map((t) => t.name);
  assert.ok(!names.includes('set_slide_fullscreen'), 'Messages only cannot edit slides');
});

test('add_picture: base64 picture becomes a slide, shows up on the TV list, is marked by AI and can be undone', async () => {
  await admin.call('PUT', '/api/slides', [{ id: 'keep', type: 'WEB_PAGE', label: 'Keep', enabled: true }]);
  const data = (await png(640, 360)).toString('base64');
  const r = await change(fullClient, 'add_picture', { imageBase64: data, label: 'Test pic', seconds: 15, fullscreen: true, position: 'first' });
  assert.equal(r.preview.ok, true, JSON.stringify(r.preview));
  assert.match(r.preview.whatWillHappen, /640x360/);
  assert.equal(r.done.isError, false, r.done.text);
  const slides = (await admin.call('GET', '/api/slides')).body;
  assert.equal(slides[0].type, 'IMAGE_SLIDE');
  assert.equal(slides[0].duration, 15);
  assert.equal(slides[0].fullscreen, true);
  assert.equal(slides[0].label, 'Test pic');
  assert.ok(slides[0].imageUrl.startsWith('/uploads/'));
  assert.equal((await app.request({ method: 'GET', url: slides[0].imageUrl, token: admin.token })).status, 200);
  const hist = (await call(fullClient, 'read_history')).json;
  const row = hist.entries?.find((e) => e.undoId && /slide|picture/i.test(`${e.action} ${e.detail || ''}`)) || hist.entries?.[0];
  assert.match(JSON.stringify(hist), /AI/);
  assert.ok(row?.undoId, JSON.stringify(hist).slice(0, 600));
  assert.equal((await call(fullClient, 'list_slides')).json.slides[0].name, 'Test pic');
});

test('add_picture: from a web address (the download is stubbed; the address rules are real)', async () => {
  const buf = await png(32, 32);
  const url = new URL('https://example.com/pic.png');
  const ctxOf = (caps) => ({ caps, now: () => new Date() });
  // plan-level refusals: only https, no logins, nothing private, exactly one source
  const planOf = async (args, caps = ['media.upload', 'slides.edit']) => addPicture.plan(ctxOf(caps), args);
  for (const bad of ['http://example.com/a.png', 'ftp://example.com/a.png', 'https://user:pw@example.com/a.png', 'not a url']) assert.equal((await planOf({ imageUrl: bad })).ok, false, bad);
  for (const priv of ['https://127.0.0.1/a.png', 'https://localhost/a.png', 'https://169.254.169.254/latest', 'https://10.0.0.5/a.png', 'https://[::1]/a.png', 'https://192.168.1.1/a.png']) {
    const p = await planOf({ imageUrl: priv });
    assert.equal(p.ok, false, priv);
    assert.match(p.errors.join(' '), /private network|not allowed/i, priv);
  }
  assert.equal((await planOf({})).ok, false);
  assert.equal((await planOf({ imageUrl: url.href, imageBase64: 'aaaa' })).ok, false);
  assert.match((await planOf({ imageUrl: url.href }, ['slides.edit'])).errors.join(' '), /Add pictures and videos/);
  // apply through the real app with the downloader stubbed
  await admin.call('PUT', '/api/slides', []);
  const client = fullClient;
  void client;
  const key = (await full.post('/api/ai/connections', { label: 'x', client: 'Claude Code', mode: 'change' })).body.key;
  const { createExecutor } = await import('../src/server/mcp/executor.js');
  const api = createExecutor({ port: app.port, key });
  const ctx = { caps: ['media.upload', 'slides.edit'], api, upload: api.upload, now: () => new Date(), fetchImage: async (u) => { assert.equal(u.href, url.href); return buf; } };
  const out = await addPicture.apply(ctx, { imageUrl: url.href, label: 'From web' });
  assert.match(out.content[0].text, /slideId/);
  const slides = (await admin.call('GET', '/api/slides')).body;
  assert.equal(slides.length, 1);
  assert.equal(slides[0].label, 'From web');
});

test('add_picture: refuses things that are not a picture, too big, no access, and cleans up', async () => {
  const notPic = await change(fullClient, 'add_picture', { imageBase64: Buffer.from('<html>hello world, not a picture</html>').toString('base64') });
  assert.equal(notPic.preview.ok, false);
  assert.match(notPic.preview.problems.join(' '), /not a JPEG, PNG, WebP or GIF/);
  const svg = await call(fullClient, 'preview_change', { tool: 'add_picture', args: { imageBase64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64') } });
  assert.equal(svg.json.ok, false);
  const huge = await call(fullClient, 'add_picture', { imageBase64: 'A'.repeat(MAX_BASE64_CHARS + 4), previewId: 'x' });
  assert.equal(huge.isError, true);
  assert.match(huge.text, /too long|too big/);
  assert.equal((await call(fullClient, 'preview_change', { tool: 'add_picture', args: { imageBase64: 'abc', imageUrl: 'https://example.com/a.png' } })).json.ok, false);
  // a picture over the pixel budget is refused by the same limit as the admin upload
  const wide = await sharp({ create: { width: 7000, height: 7000, channels: 3, background: '#fff' } }).png({ compressionLevel: 9 }).toBuffer();
  const tooMany = await call(fullClient, 'preview_change', { tool: 'add_picture', args: { imageBase64: wide.toString('base64') } });
  if (wide.length <= 6 * 1024 * 1024) { assert.equal(tooMany.json.ok, false); assert.match(tooMany.json.problems.join(' '), /too large/); }
  // look-only and Messages-only never see the tool
  assert.ok(!(await msgClient.listTools()).tools.some((t) => t.name === 'add_picture'));
  assert.ok(!(await (await connect(full, 'read')).listTools()).tools.some((t) => t.name === 'add_picture'));
  // a key cannot use the REST upload directly
  const k = (await full.post('/api/ai/connections', { label: 'y', client: 'Claude Code', mode: 'change' })).body.key;
  assert.ok([401, 403, 404].includes((await app.request({ method: 'POST', url: '/api/upload', headers: { authorization: `Bearer ${k}`, 'content-type': 'multipart/form-data; boundary=x' }, body: '--x--' })).status));
});

test('helpers: the real type is read from the bytes, base64 is bounded', async () => {
  assert.equal(sniffImage(await png()).mime, 'image/png');
  assert.equal(sniffImage(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).jpeg().toBuffer()).mime, 'image/jpeg');
  assert.equal(sniffImage(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).webp().toBuffer()).mime, 'image/webp');
  assert.equal(sniffImage(Buffer.from('GIF89a......')).mime, 'image/gif');
  assert.equal(sniffImage(Buffer.from('<svg></svg>....')), null);
  assert.throws(() => decodeBase64('!!!'), /not valid base64/);
  assert.equal(decodeBase64('data:image/png;base64,aGVsbG8=').toString(), 'hello');
});

test('playbook and tool list teach the AI the words', async () => {
  const ins = fullClient.getInstructions() || '';
  assert.match(ins, /Full screen/);
  assert.match(ins, /add_picture/);
  const d = (await call(fullClient, 'describe_options', { area: 'images' })).json;
  assert.equal(d.youCanAddPictures, true);
  assert.ok(d.questionsToAsk.length >= 4);
});
