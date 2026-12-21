// Bundle the renderer into dist/. --watch rebuilds on change.
import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('dist', { recursive: true }); copyFileSync('src/index.html', 'dist/index.html');
// MapLibre 6 loads its worker (and the code it shares) from files next to the bundle
for (const f of ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs']) copyFileSync(`node_modules/maplibre-gl/dist/${f}`, `dist/${f}`);
const opts = { entryPoints: { app: 'src/main.js' }, bundle: true, splitting: true, format: 'esm', outdir: 'dist', target: 'chrome120',
  minify: !process.argv.includes('--watch'), sourcemap: true, loader: { '.png': 'dataurl', '.woff2': 'file', '.woff': 'file' }, logLevel: 'info', legalComments: 'linked' };
if (process.argv.includes('--watch')) (await esbuild.context(opts)).watch(); else await esbuild.build(opts);
