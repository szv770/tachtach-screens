// The header readers of the cloud version (src/shared/pictureFile.js): sizes like sharp's, nothing private left, and broken files are just "no".
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { readPicture, fileKind, notForTv, gifSize } from '../src/shared/pictureFile.js';

const made = (w, h, alpha) => sharp({ create: { width: w, height: h, channels: alpha ? 4 : 3, background: { r: 200, g: 40, b: 90, ...(alpha ? { alpha: 0.5 } : {}) } } });
const SECRET = 'Made-Up Phone 9';
const withExif = (img, extra = {}) => img.withExif({ IFD0: { Make: SECRET, Copyright: SECRET }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '40/1 40/1 0/1' } }).withMetadata(extra);
const pixels = (b) => sharp(b, { failOn: 'error' }).rotate().raw().toBuffer();

test('size, kind and a clean copy with the same pixels', async () => {
  for (const [kind, make] of [['jpeg', (i) => i.jpeg()], ['jpeg', (i) => i.jpeg({ progressive: true })], ['png', (i) => i.png()], ['webp', (i) => i.webp()], ['webp', (i) => i.webp({ lossless: true })]]) {
    const b = await make(withExif(made(301, 77, kind !== 'jpeg'))).toBuffer();
    assert.ok(b.includes(SECRET), `${kind}: the test file has something to hide`);
    const r = readPicture(b);
    assert.deepEqual([r.type, r.width, r.height, r.animated], [kind, 301, 77, false]);
    assert.ok(!Buffer.from(r.clean).includes(SECRET) && !Buffer.from(r.clean).includes('Exif'), `${kind}: gone`);
    assert.equal((await sharp(r.clean).metadata()).exif, undefined);
    assert.deepEqual(await pixels(r.clean), await pixels(b), `${kind}: the picture itself is the same`);
    assert.deepEqual(Buffer.from(readPicture(r.clean).clean), Buffer.from(r.clean), 'cleaning twice changes nothing');
  }
});

test('a picture the phone took on its side stays the right way up, and says nothing else', async () => {
  for (const orientation of [3, 6, 8]) {
    const half = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#fff' } }).composite([{ input: { create: { width: 20, height: 10, channels: 3, background: '#f00' } }, left: 0, top: 0 }]).png().toBuffer();
    const b = await withExif(sharp(half), { orientation }).jpeg().toBuffer();
    const r = readPicture(b);
    assert.deepEqual([r.width, r.height], orientation === 3 ? [60, 40] : [40, 60]);
    assert.equal((await sharp(r.clean).metadata()).orientation, orientation);
    assert.ok(!Buffer.from(r.clean).includes(SECRET));
    assert.deepEqual(await pixels(r.clean), await pixels(b));
  }
});

test('what hangs behind the end of a picture is dropped, and hidden frames too', async () => {
  const jpg = await made(20, 20).jpeg().toBuffer(); const png = await made(20, 20).png().toBuffer();
  for (const b of [jpg, png]) assert.equal(Buffer.from(readPicture(Buffer.concat([b, Buffer.from('ftyp a film with a place')])).clean).includes('a film'), false);
  const moving = await sharp(Buffer.concat([await made(20, 20).raw().toBuffer(), Buffer.alloc(1200, 9)]), { raw: { width: 20, height: 40, channels: 3, pageHeight: 20 } }).webp().toBuffer();
  assert.equal(readPicture(moving).animated, true);
});

test('kinds from the first bytes only', async () => {
  const gif = await made(33, 21).gif().toBuffer();
  assert.equal(fileKind(gif), 'gif'); assert.deepEqual(gifSize(gif), { width: 33, height: 21 }); assert.equal(readPicture(gif), null);
  assert.equal(fileKind(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom0000')])), 'mp4');
  const box = (brand) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}0000`)]);
  for (const brand of ['isom', 'mp42', 'avc1', 'M4V ', 'iso5']) { assert.equal(fileKind(box(brand)), 'mp4', brand); assert.equal(notForTv(box(brand)), null); }
  for (const [brand, words] of [['heic', /HEIC/], ['heix', /HEIC/], ['mif1', /HEIC/], ['msf1', /HEIC/], ['avif', /AVIF/], ['avis', /AVIF/], ['qt  ', /MOV.*MP4/]]) { assert.equal(fileKind(box(brand)), null, brand); assert.match(notForTv(box(brand)), words); }
  assert.equal(notForTv(null), null); assert.equal(notForTv(Buffer.from('short')), null);
  assert.equal(fileKind(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(20), Buffer.from('webm')])), 'webm');
  assert.equal(fileKind(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(20), Buffer.from('matroska')])), null);
  for (const no of [null, Buffer.alloc(0), Buffer.from('<svg xmlns="x"></svg>'), Buffer.from('%PDF-1.7 aaaaaaaaaa'), Buffer.from('<html><script>'), Buffer.alloc(64)]) { assert.equal(fileKind(no), null); assert.equal(readPicture(no), null); }
  const empty = Buffer.from(gif); empty.writeUInt16LE(0, 6); assert.equal(gifSize(empty), null);
});

test('cut, twisted and lying files: an answer, quickly, and never a crash', async () => {
  const files = [await withExif(made(64, 48), { orientation: 6 }).jpeg({ progressive: true }).toBuffer(), await withExif(made(64, 48, true)).png().toBuffer(), await withExif(made(64, 48, true)).webp().toBuffer()];
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const start = Date.now();
  for (const b of files) {
    for (let n = 0; n < b.length; n++) { const r = readPicture(b.subarray(0, n)); if (r && fileKind(b) !== 'webp') assert.fail(`${r.type} cut at ${n} of ${b.length} was taken`); }
    for (let k = 0; k < 4000; k++) {
      const c = Buffer.from(b); for (let j = 0; j <= rnd(4); j++) c[rnd(Math.min(c.length, 200))] = rnd(256);
      const r = readPicture(c); if (r) { assert.ok(r.width > 0 && r.height > 0 && r.clean.length <= c.length + 40); }
    }
  }
  assert.equal(readPicture(Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(4_000_000, 0xff)])), null, 'nothing but filling');
  assert.equal(readPicture(Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(4_000_000).fill(Buffer.from([0xff, 0xe1, 0, 2]))])), null, 'a million empty blocks');
  const jpg = files[0]; const zero = Buffer.from(jpg); const sof = zero.indexOf(Buffer.from([0xff, 0xc2])); zero.writeUInt16BE(0, sof + 5); assert.equal(readPicture(zero), null, 'no height');
  const huge = Buffer.from(files[1]); huge.writeUInt32BE(65_535, 16); assert.equal(readPicture(huge).width, 65_535, 'the claimed size is told, the limits are for the caller');
  assert.ok(Date.now() - start < 8000);
});
