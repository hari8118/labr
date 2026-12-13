import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  base: './',
  define: {
    __VERSION__: JSON.stringify(pkg.version),
    __BUILD__: JSON.stringify(process.env.GITHUB_RUN_NUMBER ?? 'dev'),
    // 'json' for hosts that can't serve .glb (see tools/glb-to-json.mjs); the app uses the smaller .glb
    __MODEL_EXT__: JSON.stringify(process.env.MODEL_EXT ?? 'glb'),
  },
  build: { target: 'es2020', outDir: 'dist', chunkSizeWarningLimit: 2000 },
  server: { host: true },
});
