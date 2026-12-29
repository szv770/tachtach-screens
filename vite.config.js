import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Files the PDF reader of the cloud version's admin asks for by name (src/admin/pdfReader.js): two decoders for scanned pages and the standard fonts. */
const pdfHelpers = () => ({
  name: 'pdf-helpers',
  generateBundle() {
    const dir = resolve(__dirname, 'node_modules/pdfjs-dist');
    const copy = (from, to) => this.emitFile({ type: 'asset', fileName: `assets/pdfjs/${to}`, source: fs.readFileSync(resolve(dir, from)) });
    for (const f of ['jbig2_nowasm_fallback.js', 'openjpeg_nowasm_fallback.js']) copy(`wasm/${f}`, f);
    for (const f of fs.readdirSync(resolve(dir, 'standard_fonts'))) if (/\.(pfb|ttf)$/.test(f)) copy(`standard_fonts/${f}`, `fonts/${f}`);
  },
});

export default defineConfig({
  plugins: [react(), pdfHelpers()],
  build: {
    rollupOptions: {
      input: {
        screen: resolve(__dirname, 'src/screen/index.html'),
        admin: resolve(__dirname, 'src/admin/index.html'),
      },
    },
    outDir: 'dist',
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/stream': {
        target: 'http://127.0.0.1:3000',
        // SSE needs these to prevent proxy from buffering/timing out
        ws: false,
        headers: { 'Connection': 'keep-alive' },
      },
      '/login': 'http://127.0.0.1:3000',
      '/logout': 'http://127.0.0.1:3000',
      '/uploads': 'http://127.0.0.1:3000',
    },
  },
});
