/* Verifica importación de una muestra WAV, decodificación Web Audio, asignación y acompañamiento. */
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const electronPath = require('electron');
const dataDir = path.join(root, 'artifacts', 'sample-e2e-data');
const outDir = path.join(root, 'artifacts', 'sample-e2e-out');
const fixtureDir = path.join(root, 'artifacts', 'fixtures');
rmSync(dataDir, { recursive: true, force: true });
rmSync(outDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });
mkdirSync(outDir, { recursive: true });
mkdirSync(fixtureDir, { recursive: true });

function makeWav(filePath, seconds, freq, amplitude = 0.35) {
  const sampleRate = 44100;
  const frames = Math.floor(seconds * sampleRate);
  const buf = Buffer.alloc(44 + frames * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + frames * 2, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) {
    const env = Math.min(1, i / (sampleRate * 0.02), (frames - i) / (sampleRate * 0.05));
    buf.writeInt16LE(Math.round(Math.sin((i / sampleRate) * 2 * Math.PI * freq) * amplitude * env * 32767), 44 + i * 2);
  }
  writeFileSync(filePath, buf);
}
const sampleFile = path.join(fixtureDir, 'sample-e2e.wav');
makeWav(sampleFile, 1.2, 440, 0.35);

async function setRange(locator, value) {
  await locator.evaluate((el, next) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(next));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

const env = { ...process.env, PIANO_MAN_DATA_DIR: dataDir, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath: electronPath, args: ['.'], cwd: root, env });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (error) => errors.push(error.stack || error.message));
page.on('console', (msg) => { if (msg.type() === 'error' || msg.type() === 'warning') errors.push(`[${msg.type()}] ${msg.text()}`); });
await page.waitForSelector('.hub', { timeout: 25000 });
await page.locator('button[aria-label^="Abrir el proyecto"]').first().click();
await page.waitForSelector('.studio-view');
await page.locator('.rail-nav-item', { hasText: 'Instrumentos' }).click();
await page.waitForSelector('.library-view');
await page.waitForTimeout(350);

await app.evaluate(({ dialog }, target) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
}, sampleFile);
await page.locator('.library-view .view-heading-actions').getByRole('button', { name: /Muestra/ }).click();
await page.waitForFunction(
  () => [...document.querySelectorAll('.toast-message')].some((el) => el.textContent?.includes('Muestra importada')),
  null,
  { timeout: 15000 },
);
await page.waitForTimeout(400);
assert.match(await page.locator('.synth-lab h2').innerText(), /sample-e2e/);
const rootSlider = page.locator('.synth-lab').getByLabel('Nota raíz de la muestra');
await setRange(rootSlider, 69);
await page.waitForTimeout(500);
let ws = JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8'));
let sampleInst = ws.instruments.find((i) => i.source === 'sample');
assert.ok(sampleInst, 'instrumento de muestra creado');
assert.equal(sampleInst.sample.rootKey, 69);
assert.ok(existsSync(path.join(dataDir, 'samples', sampleInst.sample.fileName)));
console.log('✓ Muestra WAV importada, copiada a datos y afinada a A4 (rootKey 69)');

await page.locator('.synth-lab').getByRole('button', { name: /Escuchar prueba/ }).click();
await page.waitForTimeout(1600);
assert.equal(await page.locator('.toast-error').count(), 0, 'la reproducción de la muestra no debe fallar');
console.log('✓ Muestra decodificada y reproducida con Web Audio sin errores');

await page.locator('.synth-lab').getByRole('button', { name: /Usar en la pista activa/ }).click();
await page.waitForTimeout(450);
ws = JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8'));
const demo = ws.projects[0].songs[0];
assert.equal(demo.tracks[0].instrumentId, sampleInst.id, 'muestra asignada a la pista de piano');
console.log('✓ Muestra asignada a la pista activa');

await page.locator('.rail-nav-item', { hasText: 'Mezcla' }).click();
await page.waitForSelector('.mixer-view');
await page.waitForTimeout(400);
await page.getByRole('button', { name: /Añadir audio/ }).click();
await page.waitForFunction(
  () => [...document.querySelectorAll('.toast-message')].some((el) => el.textContent?.includes('Audio de acompañamiento añadido')),
  null,
  { timeout: 15000 },
);
await page.waitForTimeout(350);
ws = JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8'));
const withAudio = ws.projects[0].songs[0];
assert.equal(withAudio.audioTrack.originalName, 'sample-e2e.wav');
assert.ok(existsSync(path.join(dataDir, 'audio', withAudio.audioTrack.fileName)));
assert.ok(readdirSync(path.join(dataDir, 'audio')).length === 1);
console.log('✓ Audio de acompañamiento importado y asociado a la canción');

const mixPath = path.join(outDir, 'sample-demo.wav');
await app.evaluate(({ dialog }, target) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
}, mixPath);
await page.locator('.topbar-actions').getByRole('button', { name: /Exportar/ }).click();
await page.waitForSelector('[data-testid="export-modal"]');
await page.locator('[data-testid="export-wav"]').click();
await page.waitForFunction(
  () => [...document.querySelectorAll('.toast-message')].some((el) => el.textContent?.includes('Audio WAV exportado')),
  null,
  { timeout: 180000 },
);
const buf = readFileSync(mixPath);
assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
let peak = 0;
let sumSq = 0;
let count = 0;
for (let i = 44; i + 1 < buf.length; i += 2) {
  const v = buf.readInt16LE(i);
  peak = Math.max(peak, Math.abs(v));
  sumSq += v * v;
  count++;
}
assert.ok(peak > 1000, `pico: ${peak}`);
assert.ok(Math.sqrt(sumSq / count) > 80, 'RMS audible');
assert.equal(errors.length, 0, errors.join('\n'));
console.log(JSON.stringify({ sampleAudio: true, bytes: statSync(mixPath).size, peak, rms: Math.round(Math.sqrt(sumSq / count)), errors }));
await app.close();
