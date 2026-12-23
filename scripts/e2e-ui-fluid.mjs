/* Regresión de interfaz: estación de bloques tipo DAW, Partitura a pantalla grande y fluidez. */
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const dataDir = path.join(root, 'artifacts', 'ui-fluid-data');
const shots = path.join(root, 'docs', 'screenshots');
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });
mkdirSync(shots, { recursive: true });
const env = { ...process.env, PIANO_MAN_DATA_DIR: dataDir, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
delete env.ELECTRON_RUN_AS_NODE;

const app = await electron.launch({ executablePath: require('electron'), args: ['.'], cwd: root, env });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (error) => errors.push('pageerror ' + (error.stack || error.message)));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push('console ' + message.text());
});
await page.waitForSelector('.hub', { timeout: 25000 });
await page.locator('button[aria-label^="Abrir el proyecto"]').first().click();
await page.waitForSelector('.studio-view');
await page.waitForTimeout(500);

// Calienta el AudioContext/SoundFont una vez para medir el estado estable.
await page.locator('[data-testid="transport-play"]').click();
await page.waitForFunction(() => document.querySelector('.transport-state')?.textContent?.includes('REPRODUCIENDO'), null, { timeout: 12000 });
await page.waitForTimeout(500);
await page.locator('button[aria-label="Detener"]').click();
await page.waitForTimeout(300);

async function measureView(label, selector, ms = 3200) {
  await page.evaluate(() => {
    window.__uiFrames = [];
    window.__uiLongTasks = [];
    window.__uiRaf = true;
    let previous = performance.now();
    const loop = (time) => {
      if (!window.__uiRaf) return;
      window.__uiFrames.push(time - previous);
      previous = time;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    window.__uiPo = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__uiLongTasks.push(Math.round(entry.duration));
    });
    try {
      window.__uiPo.observe({ entryTypes: ['longtask'] });
    } catch {
      // longtask puede no estar disponible en algunos motores.
    }
  });
  await page.locator(selector).click();
  await page.waitForSelector(label === 'partitura' ? '.score-view' : label === 'bloques' ? '.arranger-view' : '.studio-view');
  await page.waitForTimeout(350);
  await page.locator('[data-testid="transport-play"]').click();
  await page.waitForFunction(() => document.querySelector('.transport-state')?.textContent?.includes('REPRODUCIENDO'), null, { timeout: 12000 });
  await page.waitForTimeout(ms);
  await page.locator('button[aria-label="Detener"]').click();
  await page.waitForTimeout(200);
  const result = await page.evaluate(() => {
    window.__uiRaf = false;
    window.__uiPo?.disconnect();
    const frames = window.__uiFrames.slice(2);
    const sorted = [...frames].sort((a, b) => a - b);
    const average = frames.reduce((sum, value) => sum + value, 0) / Math.max(1, frames.length);
    return {
      frames: frames.length,
      avgMs: Math.round(average * 10) / 10,
      p95Ms: Math.round((sorted[Math.floor(sorted.length * 0.95)] ?? 0) * 10) / 10,
      maxMs: Math.round((sorted[sorted.length - 1] ?? 0) * 10) / 10,
      longTasks: window.__uiLongTasks,
    };
  });
  assert.ok(result.avgMs < 35, `${label}: frame medio demasiado alto (${result.avgMs} ms)`);
  assert.ok(result.p95Ms < 70, `${label}: p95 demasiado alto (${result.p95Ms} ms)`);
  console.log(`✓ ${label}: frame medio ${result.avgMs} ms · p95 ${result.p95Ms} ms · máx ${result.maxMs} ms · longtasks ${result.longTasks.length}`);
  return result;
}

const partituraPerf = await measureView('partitura', '.rail-nav-item:has-text("Partitura")');
const bloquesPerf = await measureView('bloques', '.rail-nav-item:has-text("Bloques")');
const estudioPerf = await measureView('estudio', '.rail-nav-item:has-text("Estudio")');

// Estación de bloques: topología y pestañas del editor.
await page.locator('.rail-nav-item', { hasText: 'Bloques' }).click();
await page.waitForSelector('.arranger-view');
assert.equal(await page.locator('.arranger-view .logic-topbar').count(), 1);
assert.equal(await page.locator('.arranger-view .logic-bottom-tab').count(), 2);
await page.locator('.logic-bottom-tab', { hasText: 'Golpes y SFX' }).click();
assert.ok((await page.locator('.arranger-view .sfx-pad').count()) > 0);
await page.locator('.logic-bottom-tab', { hasText: 'Editor de bloque' }).click();
await page.screenshot({ path: path.join(shots, '17-bloques-logic.png') });

// Partitura: ancho y escala en 1920 y 2560 (sin depender de un máximo fijo).
await page.locator('.rail-nav-item', { hasText: 'Partitura' }).click();
await page.waitForSelector('.score-view');
let score2560 = null;
for (const [width, height] of [[1920, 1080], [2560, 1440]]) {
  await app.evaluate(({ BrowserWindow }, size) => {
    BrowserWindow.getAllWindows()[0].setBounds({ width: size.width, height: size.height });
  }, { width, height });
  await page.waitForTimeout(650);
  const layout = await page.evaluate(() => {
    const box = (selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    };
    const pages = [...document.querySelectorAll('.score-book-page')].map((element) => ({
      width: Math.round(element.getBoundingClientRect().width),
      notes: element.querySelectorAll('.sheet-note-group').length,
    }));
    return { innerWidth, screenWidth: screen.width, score: box('.score-view'), book: box('.score-book-frame'), svg: box('.score-book-page .sheet-svg'), pages };
  });
  console.log(`✓ Partitura ${width}: contenedor ${layout.score.width}px · libro ${layout.book.width}px · SVG ${layout.svg?.height}px alto · páginas ${layout.pages.map((p) => `${p.width}px/${p.notes} notas`).join(', ')}`);
  if (width === 2560 && layout.screenWidth >= 2500) {
    assert.ok(layout.score.width > 2000, `la partitura debe usar el ancho grande: ${layout.score.width}`);
    assert.ok(layout.book.width > 1900, `el libro debe crecer: ${layout.book.width}`);
    assert.ok(layout.pages.length === 2 && layout.pages.every((p) => p.notes > 0), 'las dos páginas del libro deben tener música');
    assert.ok((layout.svg?.height ?? 0) > 600, `la notación debe crecer: ${layout.svg?.height}`);
    score2560 = layout;
    await page.screenshot({ path: path.join(shots, '16-partitura-pantalla-grande.png') });
  }
}

assert.equal(errors.length, 0, errors.join('\n'));
await app.close();
console.log(JSON.stringify({ uiFluid: true, partituraPerf, bloquesPerf, estudioPerf, score2560 }));
console.log('UI / FLUIDEZ E2E OK');
