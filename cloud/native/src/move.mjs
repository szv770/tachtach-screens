/**
 * The door for a school that moves here from its own computer: POST /move/<step>, called by src/server/move.js and by nobody else.
 * Everything needs the one-time code of THIS school; without it the answer is the same 404 as for any address that does not exist,
 * also when no move is going on. A browser never gets in: a request with an Origin or a cookie is refused. What the school does with
 * it: moving.mjs. Pictures go from here straight to the bucket, past the school's memory.
 */
import { FINISHED } from './moving.mjs';
import { MAX_DOC, MAX_FILE, PART, bytesFit, fileNameOk, fileType } from '../../../src/shared/moveSchool.js';

const headers = { 'cache-control': 'no-store' };
const nothing = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers } });
const answer = (status, body) => Response.json(body, { status, headers });
const no = (error, status = 400) => answer(status, { error });
const hex = async (data) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join('');
const SHA = /^[0-9a-f]{64}$/;
export const MOVE_PATH = /^\/move(\/|$)/i;

/**
 * THE one place where a file of the school arrives: <school>/<area>/<name> in the bucket. `big` = { n, of, ref, tags } for a part of a
 * file that comes in several. Returns { done, ref, tags }. The app's lists of files are written when the move is applied (moving.mjs).
 */
export async function receiveFile(bucket, school, area, name, bytes, big = null) {
  const key = `${school}/${area}/${name}`; const options = { httpMetadata: { contentType: fileType(name) } };
  if (!big) { await bucket.put(key, bytes, options); return { done: true, ref: null, tags: [] }; }
  const up = big.n === 1 ? await bucket.createMultipartUpload(key, options) : bucket.resumeMultipartUpload(key, big.ref);
  const tags = [...(big.n === 1 ? [] : big.tags), (await up.uploadPart(big.n, bytes)).etag];
  if (big.n === big.of) await up.complete(tags.map((etag, i) => ({ partNumber: i + 1, etag })));
  return { done: big.n === big.of, ref: up.uploadId, tags };
}
/** Files that are not in the school any more. */
export const forgetFiles = (bucket, school, paths) => (paths.length ? bucket.delete(paths.map((p) => `${school}/${p}`)) : undefined);

export async function moveDoor(request, url, id, env) {
  const step = /^\/move\/(hello|doc|file|apply|finish)$/.exec(url.pathname)?.[1];
  const code = /^Bearer (mv_[A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!step || !code || request.method !== 'POST' || request.headers.has('origin') || request.headers.has('cookie')) return nothing();
  const hash = await hex(new TextEncoder().encode(code));
  const school = env.SCHOOL.getByName(id);
  const may = await school.move('may', hash);
  if (!may) return nothing();
  if (may === 'done') return answer(FINISHED.status, FINISHED.body);

  const length = Number(request.headers.get('content-length') ?? NaN);
  const most = step === 'doc' ? MAX_DOC : step === 'file' ? PART : 5_000_000;
  if (!Number.isInteger(length) || length < 0) return no('The size is missing.', 411);
  if (length > most) return no('That is too big.', 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length !== length) return no('It did not arrive whole.');
  try {
    if (step === 'doc') return await reply(school.move('doc', hash, { name: named(request), sha: request.headers.get('x-move-sha'), bytes }));
    if (step === 'file') return await file(request, school, id, env.FILES, hash, bytes);
    let body = {}; if (step !== 'hello') { try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return no('That is not JSON.'); } }
    return await reply(school.move(step, hash, body));
  } catch (e) { console.error(`[move] ${id} ${step}: ${e.name}`); return no('The cloud could not keep that. Please try again.', 500); }
}
const named = (request) => { try { return decodeURIComponent(request.headers.get('x-move-name') ?? ''); } catch { return ''; } };
const reply = async (promise) => { const r = await promise; return r ? answer(r.status ?? 200, r.body) : nothing(); };

async function file(request, school, id, bucket, hash, bytes) {
  if (!bucket) return no('The cloud has no place for files yet.', 409);
  const path = named(request); const cut = path.indexOf('/'); const [area, name] = [path.slice(0, cut), path.slice(cut + 1)];
  const size = Number(request.headers.get('x-move-size')); const sha = request.headers.get('x-move-sha') ?? '';
  const [n, of] = (/^(\d{1,2})\/(\d{1,2})$/.exec(request.headers.get('x-move-part') ?? '')?.slice(1) ?? []).map(Number);
  if (!fileNameOk(area, name) || !SHA.test(sha)) return no('That is not a file of a school.');
  if (!Number.isInteger(size) || size < 1 || size > MAX_FILE || of !== Math.max(1, Math.ceil(size / PART)) || !(n >= 1 && n <= of) || bytes.length !== (n < of ? PART : size - (of - 1) * PART)) return no('The size is not right.');
  if (await hex(bytes) !== (of === 1 ? sha : request.headers.get('x-move-part-sha'))) return no('It did not arrive whole.', 500); // sent again
  if (n === 1 && (!bytesFit(name, bytes) || (of > 1 && name.toLowerCase().endsWith('.svg')))) return no('It is not a real picture, video or font');
  const was = of > 1 ? await school.move('part', hash, { path, n, sha }) : null;
  if (of > 1 && !was) return no('Start this file again.', 409);
  const got = await receiveFile(bucket, id, area, name, bytes, of > 1 ? { n, of, ref: was.ref, tags: was.tags } : null);
  return reply(school.move('filed', hash, { path, size, sha, n, ...got }));
}
