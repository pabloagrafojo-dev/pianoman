import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

await import('./build-main.mjs');
const server = await createServer({ configFile: path.join(root, 'vite.config.ts') });
await server.listen();
const devUrl = server.resolvedUrls?.local?.[0] ?? 'http://localhost:5183/';
console.log(`Vite dev server: ${devUrl}`);

const env = { ...process.env, VITE_DEV_SERVER_URL: devUrl };
// El entorno del agente puede traer ELECTRON_RUN_AS_NODE=1; al abrir la GUI debe desactivarse.
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(require('electron'), ['.'], { cwd: root, env, stdio: 'inherit' });
const shutdown = async (code = 0) => {
  await server.close().catch(() => {});
  process.exit(code);
};
child.on('exit', (code) => void shutdown(code ?? 0));
process.on('SIGINT', () => {
  child.kill();
  void shutdown(0);
});
process.on('SIGTERM', () => {
  child.kill();
  void shutdown(0);
});
