/**
 * Builds the cloud version into out/ (nothing is uploaded anywhere):
 *   out/app.mjs     src/server as ONE function, makeApp(outside): every call gives a completely fresh copy of the app and of every package in it
 *   out/meta.mjs    version (hash of app.mjs), which node: modules the app may use, the two page shells, the list of public files
 *   out/assets/     the public files of dist/ (NOT dist/src: those pages sit behind the login)
 *   out/assets/tv-sw.js   the worker that keeps a TV's own copy (tv-sw/sw.js), with the program files of this version
 *   out/worker.js, out/vault.js   what would be deployed
 * Needs dist/ (npx vite build) and the root node_modules. Usage: node build.mjs
 */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { builtinModules, createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const OUT = path.join(HERE, 'out');
const DIST = path.join(ROOT, 'dist');
const at = (...p) => path.join(HERE, ...p);
const requireHere = createRequire(import.meta.url);

/** node: modules the app may load. child_process is replaced, `cloudflare:*` is out of reach. A new one here is a decision, so the build stops. */
const NODE_ALLOWED = ['assert', 'async_hooks', 'buffer', 'crypto', 'dns', 'dns/promises', 'events', 'fs', 'fs/promises', 'http', 'https', 'net', 'os', 'path', 'process', 'punycode', 'querystring', 'stream', 'stream/promises', 'string_decoder', 'tls', 'tty', 'url', 'util', 'util/types', 'zlib'];

const NODE_SWAPS = { child_process: 'childProcess.mjs', perf_hooks: 'perfHooks.mjs', http2: 'http2.mjs' };
const PACKAGE_SWAPS = {
  'node-fetch': at('app/swaps/nodeFetch.mjs'), sharp: at('app/swaps/sharp.mjs'), 'puppeteer-core': at('app/swaps/puppeteer.mjs'),
  bcrypt: requireHere.resolve('bcryptjs'), depd: path.join(ROOT, 'node_modules/depd/lib/browser/index.js'), 'dotenv/config': at('app/swaps/nothing.mjs'),
  undici: at('app/swaps/nothing.mjs'), // only cheerio.fromURL would use it, and we never call that
};
const SOURCE_SWAPS = {
  'src/server/safeFetch.js': 'safeFetch.mjs', 'src/server/cloudStore.js': 'cloudStore.mjs', 'src/server/selfFetch.js': 'selfFetch.mjs',
  'src/server/sse.js': 'sse.mjs', 'src/server/lobby.js': 'lobby.mjs', 'src/server/cloudSchool.js': 'cloudSchool.mjs', 'src/server/videoFiles.js': 'videoFiles.mjs', 'src/server/fileStore.js': 'fileStore.mjs', 'src/server/cloudUploads.js': 'cloudUploads.mjs', 'src/server/speakerPhoto.js': 'speakerPhoto.mjs', 'src/server/google-photos.js': 'googlePhotos.mjs',
  'src/server/mcp/executor.js': 'executor.mjs', 'src/server/mcp/previewToken.js': 'previewToken.mjs',
};

const appPlugin = (seen) => ({
  name: 'tachtach-cloud',
  setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => {
      if (a.kind === 'entry-point') return null;
      if (Object.hasOwn(PACKAGE_SWAPS, a.path)) return { path: PACKAGE_SWAPS[a.path] };
      const bare = a.path.replace(/^node:/, '');
      if (Object.hasOwn(NODE_SWAPS, bare)) return { path: at('app/swaps', NODE_SWAPS[bare]) };
      if (a.path.startsWith('node:') || builtinModules.includes(bare)) {
        if (!NODE_ALLOWED.includes(bare) && bare !== 'module') return { errors: [{ text: `node:${bare} is not on the list of modules the cloud version may use (${path.relative(ROOT, a.importer)})` }] };
        return { path: `node:${bare}`, external: true };
      }
      if (!a.path.startsWith('.')) return null;
      const [file, how] = path.resolve(a.resolveDir, a.path).split('?');
      if (how === 'real') return { path: file };
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      if (Object.hasOwn(SOURCE_SWAPS, rel)) { seen.add(rel); return { path: at('app/swaps', SOURCE_SWAPS[rel]) }; }
      return null;
    });
    // Three things in our own files that a function can not have: createRequire, `await` at the top level, import.meta.
    b.onLoad({ filter: /[\\/]src[\\/](server|fetchers|shared)[\\/].*\.js$/ }, async (a) => {
      const rel = path.relative(ROOT, a.path).split(path.sep).join('/');
      if (rel.startsWith('..')) return null;
      const contents = (await fs.promises.readFile(a.path, 'utf8'))
        .replace(/^import \{ createRequire \} from '(node:)?module';$/m, '')
        .replace(/^const require = createRequire\(import\.meta\.url\);$/m, '')
        .replace(/^await mkdir\((.*)\);/gm, '__host.mkdirSync($1);')
        .replaceAll('import.meta.url', `__fileUrl(${JSON.stringify(rel)})`);
      return { contents, loader: 'js', resolveDir: path.dirname(a.path) };
    });
  },
});

/** Things of the real Worker the app has no business with: inside it these names are undefined. `self` is its own global object. */
export const HIDDEN = ['caches', 'WebSocketPair', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'Cloudflare', 'scheduler', 'WebAssembly'];
const PARAMS = ['Date', 'Intl', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'process', 'console', 'require', 'globalThis', 'self', 'window', ...HIDDEN, '__host', '__fileUrl'];

async function buildApp(entry) {
  const seen = new Set();
  const r = await build({
    entryPoints: [entry], bundle: true, write: false, format: 'cjs', platform: 'node', target: 'es2022', minifyWhitespace: true, minifySyntax: true, legalComments: 'none',
    outfile: path.join(OUT, 'app.cjs'), nodePaths: [path.join(ROOT, 'node_modules')], conditions: ['workerd', 'worker', 'node', 'import'], mainFields: ['module', 'main'],
    supported: { 'dynamic-import': false }, metafile: true, logLevel: 'error', plugins: [appPlugin(seen)],
  });
  const missed = Object.keys(SOURCE_SWAPS).filter((f) => !seen.has(f));
  if (missed.length) throw new Error(`these files were not swapped (renamed?): ${missed.join(', ')}`);
  const code = r.outputFiles[0].text;
  const used = [...new Set(Object.values(r.metafile.outputs).flatMap((o) => o.imports).filter((i) => i.external).map((i) => i.path.replace(/^node:/, '')))].sort();
  if (used.includes('module')) throw new Error('a file still uses node:module');
  return {
    used,
    code: `export function makeApp({ ${PARAMS.join(', ')} }) {\nconst module = { exports: {} }; const exports = module.exports; const global = globalThis;\n(function () {\n${code}\n}).call(exports);\nreturn module.exports;\n}\n`,
  };
}

/** Tells the page that it comes from the cloud version: it then uses the live line, not SSE and polling (src/shared/liveLine.js). */
function asCloudPage(html, build, clock) {
  const out = html.replace(/<html /, `<html data-live="line" data-build="${build}" data-zone="" `).replace('<meta charset="UTF-8">', `$&\n  <script src="${clock}"></script>`); // data-zone: copy.mjs. The clock runs before every other script.
  if (!out.includes('data-zone=""') || out.indexOf(clock) !== out.indexOf('<script src="') + 13) throw new Error('a page shell without <html ...> or <meta charset>');
  return out;
}
/** page/clock.js, a public file with a hash in its name. */
async function buildClock(files) {
  const js = (await build({ entryPoints: [at('page/clock.js')], bundle: true, write: false, format: 'iife', target: 'es2019', minify: true, logLevel: 'error' })).outputFiles[0].text;
  const f = `assets/clock-${createHash('sha256').update(js).digest('hex').slice(0, 10)}.js`;
  fs.writeFileSync(path.join(OUT, f.replace('assets/', 'assets/assets/')), js); files.push(f);
  return `/${f}`;
}

function listFiles(dir, base = '') {
  return fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(dir, `${base}${e.name}/`) : [`${base}${e.name}`]));
}

/** The welcome page of a TV (tv-page/): its script, look and font get names with a hash and are public files; the page itself is handed out by the front door. */
async function buildTvPage(files) {
  const put = (name, text) => { const [base, ext] = name.split('.'); const f = `assets/${base}-${createHash('sha256').update(text).digest('hex').slice(0, 10)}.${ext}`; fs.writeFileSync(path.join(OUT, 'assets', f), text); files.push(f); return `/${f}`; };
  const read = (f) => fs.readFileSync(at('tv-page', f), 'utf8');
  const font = files.find((f) => /^assets\/manrope-latin-wght-normal-.*\.woff2$/.test(f));
  if (!font) throw new Error('the font of the TV page is not in dist/');
  const js = await build({ entryPoints: [at('tv-page/welcome.js')], bundle: true, write: false, format: 'esm', target: 'es2019', minify: true, nodePaths: [path.join(ROOT, 'node_modules')], logLevel: 'error' });
  return read('index.html').replace('%CSS%', put('tv.css', read('welcome.css').replace('%FONT%', `/${font}`))).replace('%JS%', put('tv.js', js.outputFiles[0].text));
}

/** What a page needs to run: its shell, and every public file that is named in it, in those, and so on. Old .woff files stay out, a TV's browser takes .woff2. */
function filesOf(html, files) {
  const need = new Set(); const names = files.filter((f) => !f.endsWith('.woff'));
  const look = (text) => { for (const f of names) if (!need.has(f) && text.includes(f)) { need.add(f); if (/\.(js|css|svg)$/.test(f)) look(fs.readFileSync(path.join(OUT, 'assets', f), 'utf8')); } };
  look(html);
  return [...need].sort();
}
/** The worker that keeps a TV's own copy (tv-sw/sw.js), with the list of the screen's program files of this version. */
async function buildTvWorker(files, build, need) {
  const r = await esbuildText({ entryPoints: [at('tv-sw/sw.js')], bundle: true, write: false, format: 'iife', target: 'es2019', minify: true, logLevel: 'error', define: { __BUILD__: JSON.stringify(build), __FILES__: JSON.stringify(need.map((f) => `/${f}`)) } });
  fs.writeFileSync(path.join(OUT, 'assets/tv-sw.js'), r); files.push('tv-sw.js');
}
const esbuildText = async (o) => (await build(o)).outputFiles[0].text;

const bundleWorker = (entry, outfile, app = 'app.mjs') => build({
  entryPoints: [entry], bundle: true, format: 'esm', target: 'es2022', outfile, external: ['cloudflare:*', 'node:*'], logLevel: 'error', legalComments: 'none',
  plugins: [{ name: 'which-app', setup(b) { b.onResolve({ filter: /\/out\/app\.mjs$/ }, () => ({ path: path.join(OUT, app) })); } }],
});

export async function buildAll({ test = false } = {}) {
  if (!fs.existsSync(path.join(DIST, 'src/admin/index.html'))) throw new Error('dist/ is missing: run "npx vite build" in the project folder first');
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });

  const files = listFiles(DIST).filter((f) => !f.startsWith('src/'));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(OUT, 'assets', f)), { recursive: true }); fs.copyFileSync(path.join(DIST, f), path.join(OUT, 'assets', f)); }
  const sw = path.join(OUT, 'assets/sw.js'); const words = fs.readFileSync(sw, 'utf8');
  if (!words.includes('const CLOUD = false;')) throw new Error('public/sw.js has no CLOUD switch');
  fs.writeFileSync(sw, words.replace('const CLOUD = false;', 'const CLOUD = true;'));
  const pages = Object.fromEntries(['src/admin/index.html', 'src/screen/index.html'].map((f) => [f, fs.readFileSync(path.join(DIST, f), 'utf8')]));

  const tvPage = await buildTvPage(files); const clock = await buildClock(files);
  const app = await buildApp(at('app/entry.mjs'));
  fs.writeFileSync(path.join(OUT, 'app.mjs'), app.code);
  const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
  const version = hash(app.code);
  const need = filesOf(pages['src/screen/index.html'], files.filter((f) => f !== 'sw.js'));
  const plain = need.filter((f) => !f.startsWith('assets/')).map((f) => hash(fs.readFileSync(path.join(OUT, 'assets', f)))); // those have no hash in their name
  const buildId = hash(app.code + JSON.stringify([pages, plain]) + clock); // a page that is older than the school's build loads itself again (useSSE.js)
  const shells = Object.fromEntries(Object.entries(pages).map(([f, html]) => [f, asCloudPage(html, buildId, clock)]));
  await buildTvWorker(files, buildId, need);
  const constants = { VERSION: version, NODE_MODULES: app.used, SHELLS: shells, BUILD: buildId, TV_PAGE: tvPage, FILES: files.map((f) => `/${f}`), HIDDEN };
  fs.writeFileSync(path.join(OUT, 'meta.mjs'), Object.entries(constants).map(([k, v]) => `export const ${k} = ${JSON.stringify(v)};\n`).join(''));

  await bundleWorker(at('src/worker.mjs'), path.join(OUT, 'worker.js'));
  await bundleWorker(at('src/vault.mjs'), path.join(OUT, 'vault.js'));
  if (test) { // the same app with a window into it (test/app-entry.mjs) and a door for the tests (test/harness-worker.mjs)
    fs.mkdirSync(path.join(OUT, 'test'), { recursive: true });
    fs.writeFileSync(path.join(OUT, 'test/app.mjs'), (await buildApp(at('test/app-entry.mjs'))).code);
    await bundleWorker(at('test/harness-worker.mjs'), path.join(OUT, 'test/harness.js'), 'test/app.mjs');
  }
  return { version, kb: Math.round(fs.statSync(path.join(OUT, 'worker.js')).size / 1024), nodeModules: app.used, files: files.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await buildAll({ test: process.argv.includes('--test') }));
