/* Verifica que la demo SoundFont (GeneralUser GS) produce audio real al renderizar WAV. */
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const electronPath = require('electron');
const dataDir = path.join(root, 'artifacts', 'sf2-audio-data');
const outDir = path.join(root, 'artifacts', 'sf2-audio-out');
rmSync(dataDir, { recursive: true, force: true });
rmSync(outDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });
mkdirSync(outDir, { recursive: true });
const env = { ...process.env, PIANO_MAN_DATA_DIR: dataDir, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath: electronPath, args: ['.'], cwd: root, env });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (error) => errors.push(error.stack || error.message));
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
await page.waitForSelector('.hub', { timeout: 25000 });
await page.locator('button[aria-label^="Abrir el proyecto"]').first().click();
await page.waitForSelector('.studio-view');
await page.waitForTimeout(500);
assert.match(await page.locator('.studio-hero h2').innerText(), /Piano Steinway D/);
// Silencia las cuerdas para que la señal medida corresponda solo al piano Steinway.
await page.locator('.rail-nav-item', { hasText: 'Mezcla' }).click();
await page.waitForSelector('.mixer-view');
await page.waitForTimeout(450);
await page.locator('.channel-strip').nth(1).getByRole('button', { name: 'M', exact: true }).click();
await page.waitForTimeout(450);
await page.locator('.topbar-actions').getByRole('button', { name: /Exportar/ }).click();
await page.waitForSelector('[data-testid="export-modal"]');
const filePath = path.join(outDir, 'demo-steinway.wav');
await app.evaluate(({ dialog }, target) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
}, filePath);
await page.locator('[data-testid="export-wav"]').click();
await page.waitForFunction(
  () => [...document.querySelectorAll('.toast-message')].some((el) => el.textContent?.includes('Audio WAV exportado')),
  null,
  { timeout: 180000 },
);
assert.ok(existsSync(filePath));
const buf = readFileSync(filePath);
assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
const dataSize = buf.readUInt32LE(40);
const channels = buf.readUInt16LE(22);
let peak = 0;
let sumSq = 0;
let count = 0;
for (let offset = 44; offset + 1 < buf.length; offset += 2) {
  const v = buf.readInt16LE(offset);
  peak = Math.max(peak, Math.abs(v));
  sumSq += v * v;
  count++;
}
const rms = Math.sqrt(sumSq / count);
assert.ok(peak > 1000, `pico inesperadamente bajo: ${peak}`);
assert.ok(rms > 50, `RMS inesperadamente bajo: ${rms}`);
assert.equal(errors.length, 0, errors.join('\n'));
console.log(JSON.stringify({ sf2Audio: true, file: 'demo-steinway.wav', bytes: statSync(filePath).size, channels, peak, rms: Math.round(rms), dataSize }));
await app.close();
