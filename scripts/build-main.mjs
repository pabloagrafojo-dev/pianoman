import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
mkdirSync(out, { recursive: true });

const shared = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: false,
  minify: false,
  logLevel: 'info',
  external: ['electron'],
};

await Promise.all([
  build({
    ...shared,
    entryPoints: [path.join(root, 'src/main/main.ts')],
    outfile: path.join(out, 'main.cjs'),
  }),
  build({
    ...shared,
    entryPoints: [path.join(root, 'src/main/preload.ts')],
    outfile: path.join(out, 'preload.cjs'),
  }),
]);

console.log('Main and preload bundles built.');
