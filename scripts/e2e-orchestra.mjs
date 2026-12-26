/* Podio del director: formar la orquesta, tocar por familias, marcar trozos y abrir partituras. */
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const dataDir = path.join(root, 'artifacts', 'orchestra-data');
const shots = path.join(root, 'docs', 'screenshots');
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });
mkdirSync(shots, { recursive: true });
const env = { ...process.env, PIANO_MAN_DATA_DIR: dataDir, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
delete env.ELECTRON_RUN_AS_NODE;

// Con PIANO_MAN_PACKAGED_EXE se prueba la build empaquetada en lugar del código de desarrollo.
const packaged = process.env.PIANO_MAN_PACKAGED_EXE;
const app = packaged
  ? await electron.launch({ executablePath: packaged, args: [], cwd: path.dirname(packaged), env, timeout: 60000 })
  : await electron.launch({ executablePath: require('electron'), args: ['.'], cwd: root, env });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (error) => errors.push('pageerror ' + (error.stack || error.message)));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push('console ' + message.text());
});
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.setBounds({ x: 0, y: 0, width: 1720, height: 1040 });
});
const checks = [];
const check = (name, fn) => fn().then(() => checks.push(name));

await page.waitForSelector('.hub', { timeout: 25000 });
await page.locator('button[aria-label^="Abrir el proyecto"]').first().click();
await page.waitForSelector('.studio-view');

await check('la vista Orquesta abre desde el menú', async () => {
  await page.locator('.rail-nav-item', { hasText: 'Orquesta' }).click();
  await page.waitForSelector('[data-testid="orchestra-view"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, '18-orquesta-inicial.png') });
});

const chairCount = () => page.locator('[data-testid="orch-chair"]').count();
const before = await chairCount();

await check('formar una filarmónica añade atriles con el mejor sonido', async () => {
  await page.locator('[data-testid="orch-form"]').click();
  await page.waitForSelector('[data-testid="ensemble-dialog"]');
  await page.locator('.ens-preset-btn', { hasText: 'Filarmónica' }).click();
  await page.locator('.ens-preset-btn', { hasText: 'Coro SATB' }).click();
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(shots, '19-formar-orquesta.png') });
  await page.locator('[data-testid="ensemble-submit"]').click();
  await page.waitForSelector('[data-testid="ensemble-dialog"]', { state: 'detached', timeout: 20000 });
  const after = await chairCount();
  assert.ok(after >= before + 16, `se esperaban al menos 16 atriles nuevos; hay ${after - before}`);
  for (const id of ['strings', 'woodwinds', 'brass', 'percussion', 'keys']) {
    const n = await page.locator(`[data-section="${id}"] [data-testid="orch-chair"]`).count();
    assert.ok(n > 0, `la familia ${id} no tiene atriles`);
  }
});

await check('elegir un atril lo pone en manos del director', async () => {
  await page.locator('[data-testid="orch-chair"]', { hasText: 'Violonchelos' }).locator('.orch-chair-main').click();
  await page.waitForFunction(() => document.querySelector('.orch-chair-name')?.value === 'Violonchelos');
  const topbar = await page.locator('.topbar').innerText();
  assert.match(await page.locator('[data-testid="orch-inspector"]').innerText(), /CUERDAS/i);
  assert.ok(topbar.length > 0);
});

await check('tocar solo una familia y volver al tutti', async () => {
  await page.locator('[data-section="strings"] .orch-mini-btn.is-play').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="orch-sounding"]')?.textContent?.includes('Cuerdas'), null, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('.transport-state')?.textContent?.includes('REPRODUCIENDO'), null, { timeout: 15000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(shots, '20-orquesta-cuerdas-solas.png') });
  await page.locator('[data-testid="orch-tutti"]').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="orch-sounding"]')?.textContent?.includes('Tutti'), null, { timeout: 15000 });
  await page.locator('button[aria-label="Detener"]').click();
});

await check('marcar el pulso cambia el tempo', async () => {
  const tap = page.locator('[data-testid="orch-tap"]');
  for (let i = 0; i < 4; i += 1) {
    await tap.click();
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(300);
  const bpm = Number(await page.locator('.orch-tap-bpm').innerText());
  assert.ok(bpm >= 95 && bpm <= 125, `tempo inesperado tras marcar a ~120: ${bpm}`);
});

await check('arrastrar en el guion marca un trozo y el bucle se activa', async () => {
  const lanes = page.locator('.dscore-lanes');
  await lanes.scrollIntoViewIfNeeded();
  const box = await lanes.boundingBox();
  const bars = await page.locator('.dscore-ruler span').count();
  const xOf = (bar) => box.x + ((bar - 0.5) / bars) * box.width;
  const y = box.y + 60;
  await page.mouse.move(xOf(3), y);
  await page.mouse.down();
  await page.mouse.move(xOf(4), y, { steps: 4 });
  await page.mouse.move(xOf(6), y, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-testid="dscore-range"]')?.textContent?.includes('3–6'));
  await page.locator('[data-testid="dscore-loop"]').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="dscore-loop"]')?.getAttribute('aria-pressed') === 'true');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(shots, '21-guion-del-director.png'), fullPage: false });
});

await check('abrir la partitura del atril y marcar un trozo arrastrando', async () => {
  await page.locator('.view-scroll').evaluate((el) => el.scrollTo({ top: 0 }));
  await page.locator('[data-testid="orch-chair"]', { hasText: 'Piano' }).first().locator('.orch-chair-main').click();
  await page.locator('[data-testid="orch-open-score"]').click();
  await page.waitForSelector('.score-view');
  await page.waitForTimeout(600);
  const hits = page.locator('.sheet-measure-hit');
  const a = await hits.nth(0).boundingBox();
  const b = await hits.nth(1).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-testid="score-loop-range"]')?.textContent?.includes('1–2'));
  await page.screenshot({ path: path.join(shots, '22-partitura-trozo-bucle.png') });
});

await app.close();
assert.deepEqual(errors, [], `errores de consola:\n${errors.join('\n')}`);
console.log(`OK · ${checks.length} comprobaciones\n- ${checks.join('\n- ')}`);
