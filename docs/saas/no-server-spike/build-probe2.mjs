import { createRequire } from 'module'; import path from 'path';
const S='/tmp/claude-0/s/778898372517/scratchpad', R='/home/user/tachtach-screens';
const esbuild=createRequire(S+'/wr/node_modules/')('esbuild');
const map={depd:R+'/node_modules/depd/lib/browser/index.js',bcrypt:S+'/spike/node_modules/bcryptjs/index.js',sharp:S+'/spike/sharp.cjs','puppeteer-core':S+'/spike/puppeteer.cjs'};
const r=await esbuild.build({entryPoints:[S+'/spike/probe2-worker.mjs'],bundle:true,format:'esm',platform:'node',target:'es2022',outfile:S+'/spike/out/probe2.js',nodePaths:[R+'/node_modules'],minify:true,metafile:true,logLevel:'error',conditions:['workerd','worker','node','import'],mainFields:['module','main'],
 external:['cloudflare:*','node:*'], define:{'import.meta.url':'"file:///bundle/src/server/app.js"'},
 banner:{js:"import { createRequire as __cr } from 'node:module'; const require=__cr('/');"},
 plugins:[{name:'a',setup(b){
  b.onResolve({filter:/^node-fetch$/},()=>({path:S+'/spike/nodefetch.mjs'})); b.onResolve({filter:/safeFetch\.js$/},()=>({path:S+'/spike/safeFetch.mjs'})); b.onResolve({filter:/\/executor\.js$/},()=>({path:S+'/spike/executor.mjs'}));
  b.onResolve({filter:/^SRC\//},a=>({path:R+'/src/server/'+a.path.slice(4)}));
  b.onResolve({filter:/^(bcrypt|sharp|puppeteer-core|depd)$/},a=>({path:map[a.path]}));
  b.onLoad({filter:/src\/server\/.*\.js$/},async a=>{ let c=await (await import('fs/promises')).readFile(a.path,'utf8'); c=c.replace(/^import \{ createRequire \} from 'module';$/m,'').replace(/^const require = createRequire\(import\.meta\.url\);$/m,''); return {contents:c,loader:'js',resolveDir:path.dirname(a.path)}; });
  b.onResolve({filter:/cloudStore\.js$/},()=>({path:S+'/spike/cloudStore.mjs'}));
  b.onResolve({filter:/^[a-z_0-9]+(\/[a-z]+)?$/},a=>{ const {builtinModules}=createRequire(import.meta.url)('module'); if(builtinModules.includes(a.path)) return {path:'node:'+a.path,external:true}; });
 }}]});
const o=Object.values(r.metafile.outputs)[0]; console.log('bundle KB',Math.round(o.bytes/1024));
