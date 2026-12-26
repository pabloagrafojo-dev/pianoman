/*
 * Prueba de extremo a extremo de PianoMan.
 * Requisitos: npm run build, y que exista el binario de Electron (npm install).
 * Uso: npm run test:e2e
 */
import { _electron as electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const electronPath = require('electron');
const dataDir = path.join(root, 'artifacts', 'e2e-data');
const outDir = path.join(root, 'artifacts', 'e2e-output');
const shotsDir = path.join(root, 'docs', 'screenshots');
const keepData = process.env.PIANO_MAN_E2E_KEEP === '1';
if (!keepData) rmSync(dataDir, { recursive: true, force: true });
rmSync(outDir, { recursive: true, force: true });
mkdirSync(dataDir, { recursive: true });
mkdirSync(outDir, { recursive: true });
mkdirSync(shotsDir, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const logs = [];
let app = null;
let page = null;
let mcpConfig = null;
let rpcId = 0;

function step(name, extra = '') {
  results.push({ name, extra, at: new Date().toISOString() });
  console.log(`✓ ${name}${extra ? ` — ${extra}` : ''}`);
}

async function launch() {
  const env = { ...process.env, PIANO_MAN_DATA_DIR: dataDir, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: electronPath, args: ['.'], cwd: root, env });
  app.process().stderr?.on('data', (chunk) => logs.push(`[main] ${chunk.toString().trim()}`));
  page = await app.firstWindow();
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') logs.push(`[console.${msg.type()}] ${msg.text()}`);
  });
  page.on('pageerror', (error) => logs.push(`[pageerror] ${error.stack || error.message}`));
  page.on('dialog', (dialog) => void dialog.dismiss());
  await page.waitForSelector('.app-frame[data-view]', { timeout: 25000 });
  await sleep(650);
  mcpConfig = JSON.parse(readFileSync(path.join(dataDir, 'mcp.json'), 'utf8'));
}

async function mcpRpc(method, params = {}) {
  const response = await fetch(mcpConfig.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${mcpConfig.token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  const text = await response.text();
  assert.equal(response.status, 200, `MCP ${method} status ${response.status}: ${text.slice(0, 200)}`);
  const json = JSON.parse(text);
  if (json.error) throw new Error(`MCP ${method}: ${json.error.message}`);
  return json.result;
}

async function tool(name, args = {}) {
  const result = await mcpRpc('tools/call', { name, arguments: args });
  if (result.isError) throw new Error(`${name}: ${result.content?.[0]?.text ?? 'error'}`);
  return result.structuredContent ?? JSON.parse(result.content[0].text);
}

async function screenshot(name) {
  await page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
}

async function stubSaveDialog(filePath) {
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, filePath);
}

async function stubOpenDialog(filePath) {
  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
  }, filePath);
}

async function waitForToast(text, timeout = 15000) {
  await page.waitForFunction(
    (needle) => [...document.querySelectorAll('.toast-message')].some((el) => el.textContent?.includes(needle)),
    text,
    { timeout },
  );
}

async function closeToasts() {
  for (let i = 0; i < 8; i++) {
    const button = page.locator('.toast-close').first();
    if ((await button.count()) === 0) break;
    // Cierra el toast directamente: un clic con coordenadas podría caer en el modal
    // si el toast se está desvaneciendo en ese instante.
    await button.evaluate((el) => el.click());
    await sleep(70);
  }
}

async function setRangeValue(locator, value) {
  await locator.evaluate((el, next) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(next));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function importMidiViaBridge(filePath) {
  await stubOpenDialog(filePath);
}

function parseWavHeader(filePath) {
  const buf = readFileSync(filePath);
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF', 'cabecera RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WAVE', 'cabecera WAVE');
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const bits = buf.readUInt16LE(34);
  const dataSize = buf.readUInt32LE(40);
  let peak = 0;
  for (let offset = 44; offset + 1 < buf.length; offset += 2) {
    peak = Math.max(peak, Math.abs(buf.readInt16LE(offset)));
  }
  return { bytes: buf.length, channels, sampleRate, bits, dataSize, peak };
}

async function main() {
  await launch();

  // 1. Inicio y MCP
  assert.equal(await page.title(), 'PianoMan · Aero Studio');
  const hubText = await page.locator('.hub').innerText();
  assert.match(hubText, /Elige un proyecto/);
  assert.match(hubText, /MCP\s*·/);
  assert.equal(await page.locator('.project-card').count(), 2, 'proyecto demo + tarjeta nuevo proyecto');
  await screenshot('01-inicio');
  step('Inicio y proyecto demo visibles', '97 instrumentos. Piano Steinway D y GeneralUser GS');

  const init = await mcpRpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'pianoman-e2e', version: '1.0.0' },
  });
  assert.equal(init.serverInfo.name, 'piano-man');
  assert.equal(init.protocolVersion, '2025-06-18');
  assert.ok(init.capabilities.tools);
  const rawUnauthorized = await fetch(mcpConfig.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(rawUnauthorized.status, 401);
  const toolList = await mcpRpc('tools/list');
  const names = toolList.tools.map((t) => t.name);
  for (const required of [
    'get_live_state',
    'get_active_context',
    'get_score',
    'add_note',
    'update_note',
    'delete_note',
    'transport_control',
    'wait_for_musical_events',
    'get_orchestra_brief',
    'create_track',
    'update_track',
    'add_notes_batch',
    'manage_clips',
    'add_fx_hit',
    'render_audio_mix',
    'add_chords',
    'delete_notes_range',
    'create_song',
    'apply_orchestra_template',
  ]) {
    assert.ok(names.includes(required), `tool ${required}`);
  }
  assert.equal(toolList.tools.length, 23);
  const resources = await mcpRpc('resources/list');
  assert.equal(resources.resources.length, 5);
  step('MCP: initialize, 23 herramientas, 5 recursos y autenticación 401');

  // 2. Ajustes de apariencia
  await page.locator('.hub-top-actions').getByRole('button', { name: /Ajustes/ }).click();
  await page.waitForSelector('[data-testid="settings-modal"]');
  await screenshot('07-ajustes-apariencia');
  await page.locator('.settings-tab', { hasText: 'MIDI y teclado' }).click();
  await page.waitForTimeout(250);
  const midiTab = await page.locator('.settings-content').innerText();
  assert.match(midiTab, /Nektar SE-61/);
  assert.match(midiTab, /Fader 30 mm/);
  await page.locator('.nektar-section').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await screenshot('07b-ajustes-nektar');
  await page.locator('.settings-tab', { hasText: 'MCP para IA' }).click();
  await page.waitForTimeout(200);
  assert.match(await page.locator('.settings-content').innerText(), /Deja que tu IA vea y toque contigo/);
  assert.equal(await page.locator('.mcp-field-card code').first().innerText(), mcpConfig.url);
  await page.locator('.settings-tab', { hasText: 'Apariencia' }).click();
  await page.locator('.accent-swatch', { hasText: 'Cobalto' }).click();
  await page.locator('.theme-card', { hasText: 'Aero noche' }).click();
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), 'cobalt');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await page.locator('.accent-swatch', { hasText: 'Marea' }).click();
  await page.locator('.theme-card', { hasText: 'Aero claro' }).click();
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal-backdrop', { state: 'detached' });
  step('Ajustes: tema, acento y pestañas MIDI/MCP');

  // 3. Crear proyecto con configuración inicial
  await page.getByRole('button', { name: /Nuevo proyecto/ }).first().click();
  const projectDialog = page.locator('[data-testid="project-dialog"]');
  await projectDialog.waitFor();
  const dialogTexts = projectDialog.locator('input[type="text"]');
  await dialogTexts.nth(0).fill('Concierto de prueba');
  await dialogTexts.nth(1).fill('Sala de cámara · diciembre');
  await dialogTexts.nth(2).fill('Concierto de prueba');
  await dialogTexts.nth(3).fill('PianoMan');
  const projectSelects = projectDialog.locator('select');
  await projectSelects.nth(0).selectOption('3/4');
  await projectSelects.nth(1).selectOption({ label: 'La menor · sin alteraciones' });
  const projectNumbers = projectDialog.locator('input[type="number"]');
  await projectNumbers.nth(0).fill('96');
  await projectNumbers.nth(1).fill('8');
  await page.waitForTimeout(320);
  await screenshot('08-nuevo-proyecto');
  await projectDialog.getByRole('button', { name: /Crear y abrir el estudio/ }).click();
  await page.waitForSelector('.studio-view', { timeout: 15000 });
  await page.waitForTimeout(600);
  assert.match(await page.locator('.topbar').innerText(), /Concierto de prueba/);
  const created = JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8'));
  const project = created.projects.find((p) => p.name === 'Concierto de prueba');
  assert.ok(project, 'proyecto persistido en workspace.json');
  assert.equal(project.songs[0].bpm, 96);
  assert.equal(project.songs[0].timeSignature.numerator, 3);
  assert.equal(project.songs[0].timeSignature.denominator, 4);
  assert.equal(project.songs[0].keySignature.mode, 'minor');
  assert.equal(project.songs[0].measures, 8);
  step('Nuevo proyecto con compás 3/4, La menor, 96 BPM persistido');

  // 4. Notas en directo con teclado del PC y grabación
  await page.keyboard.down('a');
  await page.waitForTimeout(180);
  assert.match(await page.locator('.active-note-list').innerText(), /C4/);
  await page.screenshot({ path: path.join(shotsDir, '02-estudio.png') });
  await page.keyboard.up('a');
  await page.waitForTimeout(200);
  assert.match(await page.locator('.active-note-list').innerText(), /Silencio/);
  step('Teclado del PC: nota C4 activa y liberación correcta');

  await page.locator('.transport-record').click();
  await page.waitForFunction(() => document.querySelector('.transport-state')?.textContent?.includes('GRABANDO'), null, { timeout: 8000 });
  await sleep(280);
  for (const key of ['a', 's', 'd']) {
    await page.keyboard.down(key);
    await sleep(250);
    await page.keyboard.up(key);
    await sleep(110);
  }
  await page.locator('.transport-record').click();
  await page.waitForFunction(() => !document.querySelector('.transport-state')?.textContent?.includes('GRABANDO'), null, { timeout: 5000 });
  await page.locator('button[aria-label="Detener"]').click();
  await sleep(400);
  const scoreAfterRecording = await tool('get_score');
  const recordedNotes = scoreAfterRecording.tracks[0].notes;
  assert.ok(recordedNotes.length >= 3, `notas grabadas: ${recordedNotes.length}`);
  for (const pitch of [60, 62, 64]) assert.ok(recordedNotes.some((n) => n.pitch === pitch), `nota ${pitch}`);
  for (const n of recordedNotes) {
    assert.ok(n.startBeat >= 0 && n.durationBeats >= 0.125);
    assert.ok(Math.abs(n.startBeat / 0.25 - Math.round(n.startBeat / 0.25)) < 0.005, 'inicio cuantizado a 1/16');
  }
  const liveStopped = await tool('get_live_state');
  assert.equal(liveStopped.playing, false);
  assert.equal(liveStopped.recording, false);
  step('Grabación en directo', `${recordedNotes.length} notas nuevas, cuantizadas a 1/16`);

  // 5. Libro de partituras Aero: copiar/mover trozos + piano roll (añadir, modificar, deshacer, rehacer y borrar)
  await page.locator('.rail-nav-item', { hasText: 'Partitura' }).click();
  await page.waitForSelector('.score-view');
  await sleep(500);
  assert.ok(await page.locator('.score-book-frame').isVisible(), 'libro de partituras abierto visible');
  assert.ok(await page.locator('.score-side-dock').isVisible(), 'menú lateral Aero visible');
  await page.screenshot({ path: path.join(shotsDir, '03-partitura.png') });

  // Copiar trozo Comp. 1 y pegarlo en Comp. 3 haciendo clic en el compás destino del libro
  const countBeforeCopy = (await tool('get_score')).tracks[0].notes.length;
  await page.locator('.sheet-measure-number', { hasText: /^1$/ }).first().click();
  await sleep(150);
  await page.locator('.score-side-dock').getByRole('button', { name: 'Copiar', exact: true }).click();
  await sleep(200);
  await page.locator('.score-side-dock').getByRole('button', { name: 'Pegar en…', exact: true }).click();
  await sleep(200);
  assert.ok(await page.locator('.score-drop-banner').isVisible(), 'aviso flotante para pegar en compás');
  await page.locator('.sheet-measure-number', { hasText: /^3\s·/ }).first().click();
  await sleep(350);
  const countAfterPaste = (await tool('get_score')).tracks[0].notes.length;
  assert.ok(countAfterPaste > countBeforeCopy, `pegar trozo debe añadir notas: ${countBeforeCopy} -> ${countAfterPaste}`);
  await page.keyboard.press('Control+z');
  await sleep(250);
  assert.equal((await tool('get_score')).tracks[0].notes.length, countBeforeCopy, 'Ctrl+Z deshace el pegado de trozo');

  // Probar Start con cuenta atrás de 3 (metrónomo) y parada limpia
  await page.locator('[data-testid="score-start-btn"]').click();
  await page.waitForSelector('[data-testid="score-countin-overlay"]', { timeout: 6000 });
  await page.screenshot({ path: path.join(shotsDir, '03e-cuenta-atras.png') });
  await page.locator('[data-testid="score-start-btn"]').click();
  await sleep(250);
  assert.equal(await page.locator('[data-testid="score-countin-overlay"]').count(), 0, 'cuenta atrás cancelada limpiamente');

  // Abrir Piano roll bajo demanda y verificar edición fina de nota
  await page.locator('.score-aero-bar').getByRole('button', { name: /Roll/ }).click();
  await sleep(300);
  const beforeEdit = await tool('get_score');
  const beforeIds = new Set(beforeEdit.tracks[0].notes.map((n) => n.id));
  await page.locator('.score-side-dock').getByRole('button', { name: /Lápiz/ }).click();
  await page.locator('.roll-scroll').scrollIntoViewIfNeeded();
  await sleep(250);
  const grid = page.locator('.roll-grid');
  const gridBox = await grid.boundingBox();
  assert.ok(gridBox && gridBox.width > 300, 'piano roll visible');
  await grid.click({ position: { x: 180, y: 140 } });
  await sleep(350);
  const afterAdd = await tool('get_score');
  const added = afterAdd.tracks[0].notes.filter((n) => !beforeIds.has(n.id));
  assert.equal(added.length, 1, 'una nota nueva desde el piano roll');
  const addedNote = added[0];
  await page.waitForSelector('.inspector-note');
  assert.ok((await page.locator('.inspector-note-name').innerText()).length >= 2);
  await page.getByRole('button', { name: 'Subir un semitono' }).click();
  await sleep(250);
  let current = (await tool('get_score')).tracks[0].notes.find((n) => n.id === addedNote.id);
  assert.equal(current.pitch, addedNote.pitch + 1, 'inspector sube un semitono');
  await page.keyboard.press('Control+z');
  await sleep(250);
  current = (await tool('get_score')).tracks[0].notes.find((n) => n.id === addedNote.id);
  assert.equal(current.pitch, addedNote.pitch, 'Ctrl+Z restaura la altura');
  await page.keyboard.press('Control+y');
  await sleep(250);
  current = (await tool('get_score')).tracks[0].notes.find((n) => n.id === addedNote.id);
  assert.equal(current.pitch, addedNote.pitch + 1, 'Ctrl+Y rehace');
  await page.getByRole('button', { name: /Eliminar nota seleccionada/ }).click();
  await sleep(250);
  assert.equal((await tool('get_score')).tracks[0].notes.some((n) => n.id === addedNote.id), false);
  await page.keyboard.press('Control+z');
  await sleep(250);
  assert.equal((await tool('get_score')).tracks[0].notes.some((n) => n.id === addedNote.id), true);
  await page.locator('.score-aero-bar').getByRole('button', { name: /Roll/ }).click();
  await sleep(200);
  step('Libro de partituras Aero: copiar/pegar trozos, lápiz, inspector, deshacer/rehacer y borrar');

  // 6. Añadir pista de cuerdas en clave de Fa y vista de partitura
  await page.locator('.track-tab-add').click();
  const trackDialog = page.locator('[data-testid="track-dialog"]');
  await trackDialog.waitFor();
  await trackDialog.locator('input[type="text"]').fill('Cuerdas');
  await trackDialog.getByRole('button', { name: 'Clave de Fa', exact: true }).click();
  await trackDialog.locator('select').selectOption({ value: 'sf2.generaluser.strings-slow' });
  await trackDialog.getByRole('button', { name: /Añadir pista/ }).click();
  await sleep(500);
  assert.ok((await tool('get_score')).tracks.some((t) => t.name === 'Cuerdas'), 'pista de cuerdas añadida');
  await page.getByRole('tab', { name: /Cuerdas/ }).click();
  await sleep(450);
  assert.match(await page.locator('.sheet-subtitle').innerText(), /Clave de Fa/);
  await page.locator('.view-scroll').evaluate((el) => { el.scrollTop = 0; });
  await sleep(200);
  await screenshot('03b-partitura-cuerdas');
  await page.getByRole('tab', { name: /Piano/ }).click();
  await sleep(300);
  step('Añadir pista de cuerdas en clave de Fa y cambio de pista');

  // 7. MCP: lectura, edición idempotente, transporte y eventos en vivo
  const activeContext = await tool('get_active_context');
  assert.equal(activeContext.project.name, 'Concierto de prueba');
  assert.equal(activeContext.song.bpm, 96);
  const scoreBeforeMcp = await tool('get_score');
  const beforeMcpIds = new Set(scoreBeforeMcp.tracks[0].notes.map((n) => n.id));
  const addedMcp = await tool('add_note', { pitch: 65, startBeat: 30, durationBeats: 1, velocity: 88, noteId: 'mcp_e2e_note' });
  assert.equal(addedMcp.created, true);
  const duplicateMcp = await tool('add_note', { pitch: 65, startBeat: 30, durationBeats: 1, velocity: 88, noteId: 'mcp_e2e_note' });
  assert.equal(duplicateMcp.created, false);
  assert.ok((await tool('get_score')).tracks[0].notes.some((n) => n.id === 'mcp_e2e_note'));
  await tool('update_note', { noteId: 'mcp_e2e_note', velocity: 111, startBeat: 31 });
  const updatedMcp = (await tool('get_score')).tracks[0].notes.find((n) => n.id === 'mcp_e2e_note');
  assert.equal(updatedMcp.velocity, 111);
  assert.equal(updatedMcp.startBeat, 31);
  const deletedMcp = await tool('delete_note', { noteId: 'mcp_e2e_note' });
  assert.equal(deletedMcp.deleted, true);
  const deletedAgain = await tool('delete_note', { noteId: 'mcp_e2e_note' });
  assert.equal(deletedAgain.deleted, false);

  const playResult = await tool('transport_control', { action: 'play' });
  assert.equal(playResult.ok, true);
  assert.equal(playResult.state.playing, true);
  await sleep(650);
  const midPlay = await tool('get_live_state');
  assert.equal(midPlay.playing, true);
  assert.ok(midPlay.currentBeat > 0.2, 'el cursor avanza');
  const stopResult = await tool('transport_control', { action: 'stop' });
  assert.equal(stopResult.state.playing, false);
  await tool('transport_control', { action: 'seek', beat: 6 });
  assert.equal((await tool('get_live_state')).currentBeat, 6);

  const waitPromise = mcpRpc('tools/call', { name: 'wait_for_musical_events', arguments: { timeoutMs: 3500 } });
  await sleep(180);
  await page.keyboard.down('a');
  await sleep(120);
  await page.keyboard.up('a');
  const waited = await waitPromise;
  assert.equal(waited.isError, false);
  const eventResult = waited.structuredContent;
  assert.ok(eventResult.events.some((e) => e.type === 'noteOn'), 'evento noteOn recibido');
  let eventTail = eventResult;
  if (!eventTail.events.some((e) => e.type === 'noteOff')) {
    const waitedOff = await mcpRpc('tools/call', {
      name: 'wait_for_musical_events',
      arguments: { sinceSequence: eventTail.nextSequence, timeoutMs: 2500 },
    });
    assert.equal(waitedOff.isError, false);
    eventTail = waitedOff.structuredContent;
  }
  assert.ok(eventTail.events.some((e) => e.type === 'noteOff'), 'evento noteOff recibido');
  step('MCP: edición idempotente, transporte y long-poll de eventos');

  // 7b. MCP orquesta: bloques/loops, golpes SFX, dossier y render WAV real
  const patRes = await tool('manage_clips', {
    action: 'save_pattern',
    name: 'Arpegio MCP',
    lengthBeats: 3,
    fxPresetId: 'fx.concert-hall',
    notes: [
      { pitch: 60, startBeat: 0, durationBeats: 1, velocity: 90 },
      { pitch: 64, startBeat: 1, durationBeats: 1, velocity: 94 },
      { pitch: 67, startBeat: 2, durationBeats: 1, velocity: 98 },
    ],
  });
  assert.ok(patRes.pattern?.id, 'patrón creado por MCP');
  const clipRes = await tool('manage_clips', {
    action: 'add_clip',
    patternId: patRes.pattern.id,
    startBeat: 3,
    lengthBeats: 6,
    loop: true,
    fxPresetId: 'fx.cathedral',
  });
  assert.ok(clipRes.clip?.id, 'bloque colocado por MCP');
  const hitRes = await tool('add_fx_hit', { sfxId: 'sfx.sub-boom', startBeat: 3, durationBeats: 2, velocity: 112 });
  assert.ok(hitRes.hit?.id, 'golpe SFX colocado por MCP');

  // Flujo IA compositora: escribir acordes por cifrado + cuerdas por nombre de nota + limpiar rango
  const chordsTrack = await tool('create_track', { name: 'Acordes IA', instrumentId: 'sf2.steinway.grand', clef: 'bass' });
  assert.ok(chordsTrack.track?.id, 'pista de acordes creada por MCP');
  const chordsRes = await tool('add_chords', {
    trackId: chordsTrack.track.id,
    chords: [
      { chord: 'Am', startBeat: 0, durationBeats: 3, octave: 3, voicing: 'open' },
      { chord: 'Fmaj7', startBeat: 3, durationBeats: 3, octave: 3, voicing: 'open' },
    ],
  });
  assert.equal(chordsRes.chordCount, 2, '2 acordes escritos por MCP');
  assert.ok(chordsRes.addedCount >= 7, 'notas de acordes generadas');
  const namedBatch = await tool('add_notes_batch', {
    trackId: chordsTrack.track.id,
    notes: [
      { note: 'E4', startBeat: 6, durationBeats: 1.5, velocity: 88 },
      { note: 'A4', startBeat: 7.5, durationBeats: 1.5, velocity: 92 },
    ],
  });
  assert.equal(namedBatch.addedCount, 2, 'notas por nombre añadidas por MCP');
  const delRange = await tool('delete_notes_range', { trackId: chordsTrack.track.id, startBar: 3, endBar: 3 });
  assert.equal(delRange.removedCount, 2, 'delete_notes_range borra el compás 3');

  const brief = await tool('get_orchestra_brief');
  assert.ok(brief.clips.length >= 1 && brief.fxHitsChannel.length >= 1, 'dossier orquesta completo');
  assert.ok(Array.isArray(brief.harmonicOverview) && brief.harmonicOverview.length >= 1, 'resumen armónico por compás para IA');
  const renderRes = await tool('render_audio_mix', { format: 'wav', startBar: 1, endBar: 4 });
  assert.equal(renderRes.ok, true, 'render_audio_mix ok');
  assert.ok(renderRes.path && renderRes.durationSeconds > 1 && renderRes.peak > 0.001, 'audio WAV real renderizado para IA');
  await page.locator('.rail-nav-item', { hasText: 'Bloques' }).click();
  await page.waitForSelector('.arranger-view');
  await sleep(450);
  assert.equal(await page.locator('.arranger-view .logic-topbar').count(), 1, 'barra de estación DAW');
  assert.equal(await page.locator('.arranger-view .logic-bottom-tab').count(), 2, 'pestañas Editor/SFX');
  assert.ok((await page.locator('.arranger-view .arranger-lane-row').count()) >= 3, 'pistas y canal FX');
  assert.ok((await page.locator('.arranger-view .logic-roll-note').count()) > 0, 'piano roll del patrón con notas');
  await page.locator('.arranger-view .logic-toolbutton', { hasText: 'Inspector' }).click();
  await sleep(180);
  assert.equal(await page.locator('.arranger-view .arranger-palette').isVisible(), false, 'Inspector plegable');
  await page.locator('.arranger-view .logic-toolbutton', { hasText: 'Inspector' }).click();
  await sleep(180);
  await page.locator('.arranger-view .logic-bottom-tab', { hasText: 'Golpes y SFX' }).click();
  await sleep(180);
  assert.ok((await page.locator('.arranger-view .sfx-pad').count()) > 0, 'biblioteca SFX en el editor inferior');
  await page.locator('.arranger-view .logic-bottom-tab', { hasText: 'Editor de bloque' }).click();
  await sleep(180);
  await screenshot('03c-bloques-loops');
  step('Bloques/Loops, canal de golpes SFX y render WAV por MCP', `peak ${renderRes.peak}`);

  // 8. Guion: cue, añadir canción, reordenar y contexto vía MCP
  const contextResult = await tool('select_context', { view: 'conductor' });
  assert.equal(contextResult.view, 'conductor');
  await page.waitForSelector('.conductor-view');
  await sleep(450);
  const cuesBefore = (await tool('get_score')).song.cues.length;
  const cueForm = page.locator('.cue-form');
  await cueForm.locator('input[type="text"]').fill('Prueba E2E');
  await cueForm.locator('input[type="number"]').fill('2');
  await cueForm.locator('textarea').fill('Indicación creada por la prueba automática.');
  await cueForm.getByRole('button', { name: /Añadir indicación/ }).click();
  await sleep(350);
  assert.equal((await tool('get_score')).song.cues.length, cuesBefore + 1);
  assert.match(await page.locator('.cue-list').innerText(), /Prueba E2E/);
  await screenshot('04-guion');
  await page.getByRole('button', { name: 'Eliminar Prueba E2E' }).click();
  await sleep(350);
  assert.equal((await tool('get_score')).song.cues.length, cuesBefore);

  await page.getByRole('button', { name: /Añadir canción/ }).first().click();
  const songDialog = page.locator('[data-testid="song-dialog"]');
  await songDialog.waitFor();
  await songDialog.locator('input[type="text"]').nth(0).fill('Segunda parte');
  await songDialog.locator('select').nth(0).selectOption('4/4');
  await songDialog.getByRole('button', { name: /^Añadir canción$/ }).click();
  await sleep(500);
  const projectAfterSong = JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8')).projects.find((p) => p.name === 'Concierto de prueba');
  assert.equal(projectAfterSong.songs.length, 2);
  assert.ok(projectAfterSong.songs.some((s) => s.title === 'Segunda parte'));
  step('Guion: alta/borrado de indicación y segunda canción');

  // Volver a la primera canción y al estudio
  await page.locator('[data-testid="song-select"]').selectOption({ label: 'Concierto de prueba' });
  await sleep(500);
  await page.locator('.rail-nav-item', { hasText: 'Estudio' }).click();
  await page.waitForSelector('.studio-view');
  await sleep(300);

  // 9. Biblioteca y taller
  await page.locator('.rail-nav-item', { hasText: 'Instrumentos' }).click();
  await page.waitForSelector('.library-view');
  await sleep(400);
  const search = page.locator('[data-testid="instrument-search"]');
  await search.fill('Pad Marea Alta');
  await sleep(250);
  const padCard = page.locator('.instrument-card', { hasText: 'Pad Marea Alta' }).first();
  await padCard.locator('.instrument-main').click();
  await sleep(250);
  assert.match(await page.locator('.synth-lab h2').innerText(), /Pad Marea Alta/);
  const cutoffSlider = page.locator('.synth-lab').getByLabel('Corte de filtro');
  await setRangeValue(cutoffSlider, 3100);
  await sleep(400);
  const padAfter = (await tool('list_instruments', { query: 'Pad Marea Alta' })).instruments.find((i) => i.name === 'Pad Marea Alta');
  assert.equal(padAfter.sf2, undefined);
  const cutoff = (await page.locator('.synth-lab').getByLabel('Corte de filtro').inputValue());
  assert.equal(Number(cutoff), 3100);
  await page.locator('.synth-lab').getByRole('button', { name: 'Duplicar instrumento' }).click();
  await sleep(450);
  assert.match(await page.locator('.synth-lab h2').innerText(), /copia/i);
  await page.locator('.synth-lab').getByRole('button', { name: /Usar en la pista activa/ }).click();
  await sleep(400);
  const snapshotAfterAssign = await tool('get_score');
  const assignedInstrument = await tool('get_active_context');
  assert.match(assignedInstrument.track.instrumentName, /copia/i);
  await search.fill('');
  await sleep(300);
  await page.locator('.view-scroll').evaluate((el) => { el.scrollTop = 0; });
  await page.screenshot({ path: path.join(shotsDir, '05-instrumentos.png') });
  assert.ok(snapshotAfterAssign.tracks[0].noteCount > 0);
  step('Biblioteca: filtro, taller de síntesis, duplicado y asignación a pista');

  // 10. Mezcla
  await page.locator('.rail-nav-item', { hasText: 'Mezcla' }).click();
  await page.waitForSelector('.mixer-view');
  await sleep(400);
  const reverbModule = page.locator('.fx-module', { hasText: 'Reverb de sala' });
  await setRangeValue(reverbModule.getByLabel('Cantidad de sala'), 0.42);
  await sleep(400);
  const savedMix = JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8')).projects.find((p) => p.name === 'Concierto de prueba');
  const currentSongProjectMix = savedMix.songs.find((s) => s.title === 'Concierto de prueba');
  assert.equal(currentSongProjectMix.fx.reverbMix, 0.42);
  const firstChannel = page.locator('.channel-strip').first();
  await firstChannel.getByRole('button', { name: 'M', exact: true }).click();
  await sleep(350);
  assert.equal(JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8')).projects.find((p) => p.name === 'Concierto de prueba').songs.find((s) => s.title === 'Concierto de prueba').tracks[0].muted, true);
  await firstChannel.getByRole('button', { name: 'M', exact: true }).click();
  await sleep(250);
  await screenshot('06-mezcla');
  step('Mezcla: efecto global y mute persistentes');

  // 11. Exportaciones con diálogos nativos simulados
  await page.locator('.topbar-actions').getByRole('button', { name: /Exportar/ }).click();
  const exportModal = page.locator('[data-testid="export-modal"]');
  await exportModal.waitFor();
  await sleep(300);
  const exports = {};

  const exportOne = async (id, fileName, toastText, timeout = 30000) => {
    const filePath = path.join(outDir, fileName);
    await stubSaveDialog(filePath);
    await page.locator(`[data-testid="${id}"]`).click();
    await waitForToast(toastText, timeout);
    assert.ok(existsSync(filePath), `${id} creó ${filePath}`);
    exports[id] = { filePath, bytes: statSync(filePath).size };
    await closeToasts();
    return filePath;
  };

  const midiPath = await exportOne('export-midi', 'concierto.mid', 'MIDI exportado');
  assert.equal(readFileSync(midiPath).toString('ascii', 0, 4), 'MThd');
  const jsonPath = await exportOne('export-project-json', 'proyecto.json', 'Proyecto JSON exportado');
  const json = JSON.parse(readFileSync(jsonPath, 'utf8'));
  assert.equal(json.project.name, 'Concierto de prueba');
  assert.equal(json.project.songs.length, 2);

  const scorePdfPath = path.join(outDir, 'partitura.pdf');
  await stubSaveDialog(scorePdfPath);
  await page.locator('[data-testid="export-score-pdf"]').click();
  await waitForToast('Partitura PDF exportado', 30000);
  assert.equal(readFileSync(scorePdfPath).subarray(0, 4).toString('ascii'), '%PDF');
  exports['score-pdf'] = { filePath: scorePdfPath, bytes: statSync(scorePdfPath).size };
  await closeToasts();

  const scriptPdfPath = path.join(outDir, 'guion.pdf');
  await stubSaveDialog(scriptPdfPath);
  await page.locator('[data-testid="export-script-pdf"]').click();
  await waitForToast('Guion PDF exportado', 30000);
  assert.equal(readFileSync(scriptPdfPath).subarray(0, 4).toString('ascii'), '%PDF');
  exports['script-pdf'] = { filePath: scriptPdfPath, bytes: statSync(scriptPdfPath).size };
  await closeToasts();

  const wavPath = await exportOne('export-wav', 'concierto.wav', 'Audio WAV exportado', 60000);
  const wav = parseWavHeader(wavPath);
  assert.equal(wav.bits, 16);
  assert.equal(wav.channels, 2);
  assert.ok(wav.peak > 10, `el WAV no es silencio (pico ${wav.peak})`);
  exports['export-wav'].meta = wav;

  const mp3Path = await exportOne('export-mp3', 'concierto.mp3', 'Audio MP3 exportado', 90000);
  const mp3Head = readFileSync(mp3Path);
  assert.ok(mp3Head.length > 5000);
  assert.ok(mp3Head.subarray(0, 3).toString('ascii') === 'ID3' || (mp3Head[0] === 0xff && (mp3Head[1] & 0xe0) === 0xe0), 'cabecera MP3');
  exports['export-mp3'].meta = { header: mp3Head.subarray(0, 3).toString('hex') };

  await exportModal.locator('.modal-actions').getByRole('button', { name: 'Cerrar' }).click();
  await page.waitForSelector('[data-testid="export-modal"]', { state: 'detached' });
  step('Exportar MIDI, JSON, PDF de partitura y guion, WAV con señal y MP3');

  // 12. Importar el MIDI recién exportado mediante el diálogo simulado
  await page.locator('.rail-nav-item', { hasText: 'Guion' }).click();
  await page.waitForSelector('.conductor-view');
  await sleep(350);
  await stubOpenDialog(midiPath);
  await page.getByRole('button', { name: /Importar MIDI/ }).click();
  await page.waitForSelector('.score-view', { timeout: 15000 });
  await waitForToast('importada', 15000);
  await sleep(350);
  const afterImport = await tool('get_active_context');
  assert.equal(afterImport.project.name, 'Concierto de prueba');
  assert.match(afterImport.song.title, /concierto/i);
  const importedProject = JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8')).projects.find((p) => p.name === 'Concierto de prueba');
  assert.equal(importedProject.songs.length, 3);
  step('Importar MIDI por el flujo nativo (3 pistas creadas)');

  // 13. Puente stdio → HTTP
  const bridgeOutput = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, 'resources', 'mcp-bridge.cjs'), path.join(dataDir, 'mcp.json')], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env },
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`puente stdio no respondió: ${err.slice(-500)}`));
    }, 12000);
    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
      if (out.includes('"id":41') || (out.match(/"id":\d+/g) || []).length >= 2) {
        clearTimeout(timer);
        child.kill();
        resolve(out);
      }
    });
    child.stderr.on('data', (chunk) => { err += chunk.toString(); });
    child.on('error', reject);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 40, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bridge-e2e', version: '1' } } }) + '\n');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 41, method: 'tools/list', params: {} }) + '\n');
  });
  assert.match(bridgeOutput, /"serverInfo":\{"name":"piano-man"/);
  assert.match(bridgeOutput, /get_live_state/);
  step('Puente MCP stdio responde initialize y tools/list');

  // 14. Cierre y persistencia tras reiniciar
  await app.close();
  app = null;
  page = null;
  await sleep(900);
  await launch();
  if ((await page.locator('.hub').count()) === 0) {
    await page.locator('.rail-project').click();
    await page.waitForSelector('.hub');
    await sleep(350);
  }
  assert.match(await page.locator('.hub').innerText(), /Concierto de prueba/);
  await page.locator('button[aria-label="Abrir el proyecto Concierto de prueba"]').click();
  await page.waitForSelector('.studio-view');
  await sleep(500);
  await page.locator('[data-testid="song-select"]').selectOption({ label: 'Concierto de prueba' });
  await sleep(450);
  const afterRestart = await tool('get_score');
  const persistedNotes = afterRestart.tracks[0].notes;
  for (const pitch of [60, 62, 64]) {
    assert.ok(persistedNotes.some((n) => n.pitch === pitch), `nota grabada ${pitch} persiste tras reiniciar`);
  }
  assert.ok(afterRestart.tracks[0].noteCount >= recordedNotes.length);
  const persistedWorkspace = JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8'));
  const persistedProject = persistedWorkspace.projects.find((p) => p.name === 'Concierto de prueba');
  assert.equal(persistedProject.songs.length, 3);
  assert.equal(persistedProject.songs.find((s) => s.title === 'Concierto de prueba').fx.reverbMix, 0.42);
  await screenshot('09-reinicio-persistencia');
  step('Persistencia tras reiniciar: proyecto, canciones, notas y mezcla');

  const uncaught = logs.filter((line) => /pageerror|console\.error|Uncaught|TypeError/.test(line));
  assert.equal(uncaught.length, 0, `errores no controlados:\n${uncaught.join('\n')}`);
  step('Sin errores no controlados en consola/renderer');

  writeFileSync(
    path.join(root, 'artifacts', 'e2e-report.json'),
    JSON.stringify({ ok: true, at: new Date().toISOString(), results, exports, uncaught: [] }, null, 2),
  );
  console.log(`\nE2E OK · ${results.length} comprobaciones · ${Object.keys(exports).length} exportaciones verificadas`);
}

try {
  await main();
} catch (error) {
  console.error('\nE2E FALLÓ:', error?.stack || error);
  if (page) {
    await page.screenshot({ path: path.join(outDir, 'failure.png') }).catch(() => {});
    console.error('URL:', page.url());
    const text = await page.locator('body').innerText().catch(() => '');
    console.error('BODY:', text.slice(0, 1500).replace(/\n/g, ' | '));
  }
  console.error('LOGS:', logs.slice(-40).join('\n'));
  writeFileSync(
    path.join(root, 'artifacts', 'e2e-report.json'),
    JSON.stringify({ ok: false, at: new Date().toISOString(), results, error: String(error?.stack || error), logs }, null, 2),
  );
  process.exitCode = 1;
} finally {
  if (app) await app.close().catch(() => {});
}
