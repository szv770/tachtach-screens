// Dev preview of the Test Averages slide (sample students, nothing from data/). Run: npx vite --config scripts/averages-preview/vite.config.mjs (port 5198)
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
const here = dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  root: here,
  plugins: [react()],
  server: { port: 5198, strictPort: true, host: '127.0.0.1', fs: { allow: [resolve(here, '../..')] } },
});
