/* Regresión de controles del Estudio y organización por familias. */
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const dataDir = path.join(root, 'artifacts', 'controls-e2e-data');
const shots = path.join(root, 'docs', 'screenshots');
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });
mkdirSync(shots, { recursive: true });
const env = { ...process.env, PIANO_MAN_DATA_DIR: dataDir, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath: require('electron'), args: ['.'], cwd: root, env });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror ' + (e.stack || e.message)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console ' + m.text()); });
const ws = () => JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const selectedText = (select) => select.locator('option:checked').innerText();
const setRange = async (locator, value) => locator.evaluate((el, v) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(el, String(v));
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, value);

await page.waitForSelector('.hub', { timeout: 25000 });
await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).first().click();
const projectDialog = page.locator('[data-testid="project-dialog"]');
await projectDialog.waitFor();
await sleep(300);
const projectSelect = projectDialog.locator('select').last();
assert.equal(await projectSelect.inputValue(), 'sf2.steinway.grand', 'proyecto nuevo: Piano Steinway D por defecto');
assert.equal(await selectedText(projectSelect), 'Piano Steinway D · recomendado');
const projectGroups = await projectSelect.locator('optgroup').evaluateAll((els) => els.map((e) => e.label));
assert.ok(projectGroups.includes('Teclados') && projectGroups.includes('Cuerdas frotadas') && projectGroups.includes('Guitarras y pulsadas') && projectGroups.includes('Vientos metal'));
await page.screenshot({ path: path.join(shots, '13-nuevo-proyecto-piano.png') });
console.log('✓ Proyecto nuevo: Piano Steinway D por defecto y selector agrupado por familias', projectGroups.join(', '));
await page.keyboard.press('Escape');

await page.locator('button[aria-label^="Abrir el proyecto"]').first().click();
await page.waitForSelector('.studio-view');
await sleep(800);
assert.equal(await page.locator('.studio-hero h2').innerText(), 'Piano Steinway D');
await page.screenshot({ path: path.join(shots, '02-estudio.png') });
const meter = () => page.locator('.transport-meter .meter-fill').evaluateAll((els) => els.map((el) => Number((el.style.transform.match(/scaleX\(([^)]+)\)/) || [])[1] || 0)));

// 1. Teclas del piano con ratón: nota activa, medidor con señal y liberación.
const c4 = page.locator('[data-testid="piano-key-60"]');
await c4.scrollIntoViewIfNeeded();
await sleep(150);
const box = await c4.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.75);
await page.mouse.down();
await sleep(450);
assert.ok((await page.locator('.active-note-token').allTextContents()).some((t) => t.includes('C4')));
const levelsDown = await meter();
assert.ok(Math.max(...levelsDown) > 0.03, `el teclado debe producir señal: ${levelsDown}`);
assert.match(await c4.getAttribute('class'), /is-active/);
// La voz viva no debe cortarse por el temporizador de limpieza mientras se mantiene la tecla.
await sleep(2300);
assert.ok((await page.locator('.active-note-token').allTextContents()).some((t) => t.includes('C4')), 'la nota mantenida sigue activa');
const levelsHeld = await meter();
assert.ok(Math.max(...levelsHeld) > 0.004, `la nota mantenida no debe cortarse sola: ${levelsHeld}`);
await page.mouse.up();
await sleep(250);
assert.equal(await page.locator('.active-note-token').count(), 0);
assert.doesNotMatch(await c4.getAttribute('class'), /is-active/);
console.log('✓ Tecla C4 con ratón: suena, marca nota activa y se libera', levelsDown.map((v) => v.toFixed(2)).join('/'));

// 2. Teclas del piano con teclado (Enter).
const e4 = page.locator('[data-testid="piano-key-64"]');
await e4.focus();
await page.keyboard.down('Enter');
await sleep(300);
assert.ok((await page.locator('.active-note-token').allTextContents()).some((t) => t.includes('E4')));
assert.equal((await page.locator('.transport-state').innerText()).trim(), 'EN ESPERA');
await page.keyboard.up('Enter');
await sleep(200);
assert.equal(await page.locator('.active-note-token').count(), 0);
console.log('✓ Tecla E4 activada con Enter: suena sin disparar el transporte');

// 2b. Botón del pedal: mantiene la nota de ratón y la libera al desactivarlo.
const pedal = page.locator('.pedal-toggle');
await pedal.scrollIntoViewIfNeeded();
assert.equal(await pedal.getAttribute('aria-pressed'), 'false');
await pedal.click();
await sleep(250);
assert.equal(await pedal.getAttribute('aria-pressed'), 'true');
assert.match(await pedal.innerText(), /sostenido/);
const boxPedal = await c4.boundingBox();
await page.mouse.move(boxPedal.x + boxPedal.width / 2, boxPedal.y + boxPedal.height * 0.75);
await page.mouse.down();
await sleep(180);
await page.mouse.up();
await sleep(250);
assert.ok((await page.locator('.active-note-token').allTextContents()).some((t) => t.includes('C4')), 'la nota debe quedar sostenida');
await pedal.click();
await sleep(300);
assert.equal(await page.locator('.active-note-token').count(), 0, 'al soltar el pedal se libera la nota');
assert.equal(await pedal.getAttribute('aria-pressed'), 'false');
console.log('✓ Botón Pedal: alterna, sostiene la nota C4 y la libera');

// 3. Slider de volumen de la pista activa (héroe del Estudio).
const heroVolume = page.locator('[data-testid="hero-volume"]');
assert.ok(await heroVolume.isVisible());
const initialVolume = Number(await heroVolume.inputValue());
await heroVolume.focus();
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('ArrowLeft');
await sleep(400);
const afterKeys = Number(await heroVolume.inputValue());
assert.ok(Math.abs(afterKeys - (initialVolume - 0.02)) < 0.001, `volumen con teclado: ${initialVolume}→${afterKeys}`);
assert.equal(ws().projects[0].songs[0].tracks[0].volume, afterKeys);
await page.locator('.studio-hero').screenshot({ path: path.join(root, 'artifacts', 'hero-volume.png') });
const hb = await heroVolume.boundingBox();
await page.mouse.click(hb.x + hb.width * 0.3, hb.y + hb.height / 2);
await sleep(450);
const afterClick = Number(await heroVolume.inputValue());
assert.ok(afterClick < afterKeys - 0.1, `clic en slider: ${afterKeys}→${afterClick}`);
assert.ok(Math.abs(afterClick - ws().projects[0].songs[0].tracks[0].volume) < 0.001);
assert.match(await page.locator('.hero-volume-head strong').innerText(), /%/);
await setRange(heroVolume, initialVolume);
await sleep(350);
assert.equal(ws().projects[0].songs[0].tracks[0].volume, initialVolume);
console.log('✓ Volumen de la pista del piano: teclado, clic de ratón, porcentaje y persistencia', initialVolume, '→', afterKeys, '→', afterClick);

// 4. Nuevas pistas: Piano Steinway D por defecto y opciones por familia.
await page.locator('.rail-nav-item', { hasText: 'Partitura' }).click();
await page.waitForSelector('.score-view');
await sleep(450);
await page.screenshot({ path: path.join(shots, '03d-libro-abierto.png') });
await page.locator('.track-tab-add').click();
const trackDialog = page.locator('[data-testid="track-dialog"]');
await trackDialog.waitFor();
await sleep(300);
const trackSelect = trackDialog.locator('select');
assert.equal(await trackSelect.inputValue(), 'sf2.steinway.grand');
assert.equal(await selectedText(trackSelect), 'Piano Steinway D');
const trackGroups = await trackSelect.locator('optgroup').evaluateAll((els) => els.map((e) => e.label));
assert.ok(trackGroups.includes('Cuerdas frotadas') && trackGroups.includes('Guitarras y pulsadas'));
await page.screenshot({ path: path.join(shots, '14-pista-nueva.png') });
console.log('✓ Pista nueva: Piano Steinway D por defecto; listado en', trackGroups.length, 'familias');
await page.keyboard.press('Escape');

// 5. Biblioteca: filtros/familias nuevos, Orquesta cuerda por cuerda y Coro SATB.
await page.locator('.rail-nav-item', { hasText: 'Instrumentos' }).click();
await page.waitForSelector('.library-view');
await sleep(400);
const chips = await page.locator('.filter-chip').allTextContents();
for (const family of ['Orquesta y Coro', 'Teclados', 'Orquesta · Cuerdas', 'Guitarras y pulsadas', 'Vientos madera', 'Vientos metal', 'Coro y Voces', 'Efectos']) {
  assert.ok(chips.some((c) => c.includes(family)), `falta el filtro ${family}: ${chips.join(' | ')}`);
}
const firstCats = await page.locator('.instrument-cat').allTextContents();
assert.equal(firstCats[0].trim(), 'Teclados');
assert.equal((await page.locator('.instrument-card h3').first().innerText()).trim(), 'Piano Steinway D', 'Piano Steinway D debe abrir la biblioteca');
await page.locator('.instrument-card').first().locator('.play-btn').click();
await sleep(500);
const previewLevels = await meter();
assert.ok(Math.max(...previewLevels) > 0.02, `el botón Escuchar debe producir señal: ${previewLevels}`);
await sleep(1200);
console.log('✓ Botón Escuchar prueba de Piano Steinway D: reproduce audio', previewLevels.map((v) => v.toFixed(2)).join('/'));
await page.locator('.filter-chip', { hasText: 'Orquesta · Cuerdas' }).click();
await sleep(300);
const stringSections = await page.locator('.library-section-head h3').allTextContents();
assert.ok(stringSections.includes('Violines') && stringSections.includes('Violas') && stringSections.includes('Violonchelos') && stringSections.includes('Contrabajos'), stringSections.join(', '));
const stringNames = await page.locator('.instrument-card h3').allTextContents();
assert.ok(stringNames.some((n) => n.includes('Violines I')) && stringNames.some((n) => n.includes('Violonchelos')));
assert.ok(!stringNames.includes('Guitarra de Nylon'));
await page.locator('.filter-chip', { hasText: 'Coro y Voces' }).click();
await sleep(300);
const choirNames = await page.locator('.instrument-card h3').allTextContents();
assert.ok(choirNames.some((n) => n.includes('Sopranos')) && choirNames.some((n) => n.includes('Tenores')) && choirNames.some((n) => n.includes('Bajos')));
await page.locator('.filter-chip', { hasText: 'Guitarras y pulsadas' }).click();
await sleep(300);
const guitarNames = await page.locator('.instrument-card h3').allTextContents();
assert.ok(guitarNames.includes('Guitarra de Nylon') && guitarNames.includes('Arpa Orquestal'));
assert.ok(!guitarNames.some((n) => n.includes('Violín')));
await page.locator('.filter-chip', { hasText: 'Todos' }).click();
await sleep(300);
await page.locator('.view-scroll').evaluate((el) => { el.scrollTop = 0; });
await page.screenshot({ path: path.join(shots, '05-instrumentos.png') });
console.log('✓ Biblioteca: Orquesta cuerda por cuerda, Coro SATB y familias sin mezclar');

assert.equal(errors.length, 0, errors.join('\n'));
await app.close();
console.log('CONTROLS E2E OK');
