/* Verifica la descarga real de un SoundFont desde el catálogo (URL directa y progreso). */
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const electronPath = require('electron');
const dataDir = path.join(root, 'artifacts', 'catalog-e2e-data');
const shots = path.join(root, 'docs', 'screenshots');
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });
mkdirSync(shots, { recursive: true });
const env = { ...process.env, PIANO_MAN_DATA_DIR: dataDir, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
delete env.ELECTRON_RUN_AS_NODE;

const url = 'https://raw.githubusercontent.com/JustEnoughLinuxOS/generaluser-gs/main/GeneralUser%20GS%20v1.471.sf2';
const app = await electron.launch({ executablePath: electronPath, args: ['.'], cwd: root, env });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (error) => errors.push(error.stack || error.message));
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
await page.waitForSelector('.hub', { timeout: 25000 });
await page.getByRole('button', { name: /Explorar instrumentos/ }).click();
await page.waitForSelector('[data-testid="catalog-modal"]');
await page.waitForTimeout(400);
const catalogText = await page.locator('[data-testid="catalog-modal"]').innerText();
assert.match(catalogText, /GeneralUser GS/);
assert.match(catalogText, /MuseScore General/);
assert.match(catalogText, /FluidR3/);
assert.match(catalogText, /MIT/);
await page.screenshot({ path: path.join(shots, '11-catalogo.png') });

const card = page.locator('.catalog-card-url');
await card.locator('input[type="url"]').fill(url);
await card.getByRole('button', { name: /Importar URL/ }).click();
await page.waitForSelector('.catalog-progress', { timeout: 15000 });
console.log('✓ Progreso de descarga visible');
await page.waitForFunction(
  () => [...document.querySelectorAll('.toast-message')].some((el) => el.textContent?.includes('instrumentos añadidos desde la URL')),
  null,
  { timeout: 120000 },
);
const toast = await page.locator('.toast-message').last().innerText();
const workspace = JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8'));
assert.equal(workspace.instruments.length, 97 + 269, `instrumentos totales: ${workspace.instruments.length}`);
const sf2Files = readdirSync(path.join(dataDir, 'soundfonts')).filter((f) => f.endsWith('.sf2'));
assert.equal(sf2Files.length, 1);
assert.ok(statSync(path.join(dataDir, 'soundfonts', sf2Files[0])).size > 30_000_000);
const leftovers = readdirSync(path.join(dataDir, 'downloads'));
assert.equal(leftovers.length, 0, `temporales: ${leftovers.join(', ')}`);
assert.equal(errors.length, 0, errors.join('\n'));
await page.screenshot({ path: path.join(root, 'docs', 'screenshots', '12-catalogo-importado.png') });
console.log(`✓ ${toast}`);
console.log(`✓ SoundFont guardado (${sf2Files[0]}), 269 presets nuevos, temporales limpios y sin errores`);
await app.close();
console.log('CATALOG E2E OK');
