/* Verifica la build empaquetada (release/win-unpacked/PianoMan.exe) con Playwright. */
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = process.env.PIANO_MAN_PACKAGED_EXE || path.join(root, 'release', 'win-unpacked', 'PianoMan.exe');
assert.ok(existsSync(exe), `No existe ${exe}`);
const dataDir = path.join(root, 'artifacts', 'packaged-data');
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });
const env = { ...process.env, PIANO_MAN_DATA_DIR: dataDir, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
delete env.ELECTRON_RUN_AS_NODE;

const logs = [];
const app = await electron.launch({ executablePath: exe, args: [], cwd: path.dirname(exe), env, timeout: 60000 });
const page = await app.firstWindow();
page.on('console', (msg) => { if (msg.type() === 'error') logs.push(msg.text()); });
page.on('pageerror', (error) => logs.push(error.stack || error.message));
await page.waitForSelector('.hub', { timeout: 30000 });
await page.waitForTimeout(900);
const hubText = await page.locator('.hub').innerText();
const mcp = JSON.parse(readFileSync(path.join(dataDir, 'mcp.json'), 'utf8'));
const mcpPort = new URL(mcp.url).port;
assert.match(hubText, /Elige un proyecto/);
assert.match(hubText, /97/);
assert.match(hubText, new RegExp(`MCP.*${mcpPort}`));
console.log('✓ App empaquetada abre el inicio con recursos y banco incluidos');

await page.locator('button[aria-label^="Abrir el proyecto"]').first().click();
await page.waitForSelector('.studio-view', { timeout: 15000 });
await page.waitForTimeout(700);
assert.match(await page.locator('.studio-hero h2').innerText(), /Piano Steinway D/);
console.log('✓ Proyecto demo abierto; banco y SoundFont cargados desde resources');

await page.locator('[data-testid="transport-play"]').click();
await page.waitForFunction(() => document.querySelector('.transport-state')?.textContent?.includes('REPRODUCIENDO'), null, { timeout: 12000 });
await page.waitForTimeout(1600);
const pos = await page.locator('[data-testid="transport-position"]').innerText();
assert.notEqual(pos.replace(/\s+/g, ' ').trim(), '001 / 01');
await page.locator('button[aria-label="Detener"]').click();
await page.waitForTimeout(350);
console.log('✓ Transporte y motor de audio funcionando en la app empaquetada', pos.replace(/\s+/g, ' '));

const response = await fetch(mcp.url, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${mcp.token}` },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_live_state', arguments: {} } }),
});
assert.equal(response.status, 200);
const payload = await response.json();
assert.equal(payload.result.isError, false);
assert.equal(payload.result.structuredContent.songTitle, 'Marea baja');
console.log('✓ MCP activo dentro de la app empaquetada (get_live_state → Marea baja)');

await page.screenshot({ path: path.join(root, 'docs', 'screenshots', '10-empaquetada.png') });
assert.equal(logs.length, 0, `errores de consola: ${logs.join(' | ')}`);
await app.close();
console.log('PACKAGED E2E OK');
