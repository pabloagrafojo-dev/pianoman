import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  session,
  shell,
} from 'electron';
import {
  existsSync,
  mkdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  BootstrapPayload,
  Command,
  CommandResult,
  ExportFileRequest,
  ExportResult,
  ImportAudioResult,
  ImportedInstrumentResult,
  ImportMidiResult,
  LiveEvent,
  LiveSnapshot,
  McpStatus,
  RenderAudioAck,
  RenderAudioRequest,
  TransportAck,
  TransportRequest,
  Workspace,
} from '../shared/types';
import { buildInitialWorkspace, migrateDefaultPianoToSteinway } from '../shared/factory';
import { buildCuratedGeneralUserBank, buildSteinwayPianoBank } from '../shared/sf2Library';
import { buildSongFromMidi, midiFileNameToTitle, parseMidiFile } from '../shared/midiFile';
import { instrumentForGmProgram } from '../shared/gm';
import { uid } from '../shared/music';
import { buildBundledFullInstruments, cleanupDownload, downloadSf2ToTemp, importBackingAudioCopy, importSampleInstrument, importSf2FromPath, loadBundledSf2, loadBundledSteinway, readBackingAudioBytes, readSampleBytes, readSf2Bytes } from './library';
import { WorkspaceStore } from './store';
import { CATALOG, BUNDLED_BANK_NAME } from './catalog';
import { generateMcpToken, PianoManMcp, type McpHost } from './mcp';

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const packagedAppRoot = path.resolve(__dirname, '..');
const overrideDataDir = process.env.PIANO_MAN_DATA_DIR;
if (overrideDataDir) {
  mkdirSync(overrideDataDir, { recursive: true });
  app.setPath('userData', overrideDataDir);
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.setName('PianoMan');

let mainWindow: BrowserWindow | null = null;
let store: WorkspaceStore;
let mcp: PianoManMcp;
let dataDir = '';
let resourcesDir = '';
let liveState: LiveSnapshot = {
  playing: false,
  recording: false,
  preparing: false,
  currentBeat: 0,
  bpm: 120,
  projectId: null,
  projectName: null,
  songId: null,
  songTitle: null,
  trackId: null,
  trackName: null,
  instrumentId: null,
  instrumentName: null,
  activeNotes: [],
  midiConnected: false,
  midiDeviceName: null,
  midiDeviceId: null,
  midiDevices: [],
  midiError: null,
  audioReady: false,
  sustain: false,
  loopEnabled: false,
  updatedAt: Date.now(),
};

interface EventWaiter {
  since: number;
  types?: string[];
  finish: (timedOut: boolean) => void;
}

const eventLog: LiveEvent[] = [];
const eventWaiters = new Set<EventWaiter>();
let eventSequence = 0;

interface PendingTransport {
  resolve: (ack: TransportAck) => void;
  timer: NodeJS.Timeout;
}
const pendingTransport = new Map<string, PendingTransport>();
let transportCounter = 0;

interface PendingRender {
  resolve: (ack: RenderAudioAck) => void;
  timer: NodeJS.Timeout;
}
const pendingRender = new Map<string, PendingRender>();
let renderCounter = 0;

const activeDownloads = new Map<string, AbortController>();
const MAX_EVENTS = 800;

function isFromMainWindow(sender: Electron.WebContents): boolean {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents === sender);
}

function trustedHandle<Args extends unknown[]>(
  channel: string,
  listener: (event: Electron.IpcMainInvokeEvent, ...args: Args) => unknown,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isFromMainWindow(event.sender)) throw new Error('Remitente IPC no autorizado.');
    return listener(event, ...(args as Args));
  });
}

function broadcast(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function matchingEvents(since: number, types?: string[]): LiveEvent[] {
  return eventLog.filter(
    (event) => (event.sequence ?? 0) > since && (!types || types.length === 0 || types.includes(event.type)),
  );
}

interface EventBatch {
  events: LiveEvent[];
  nextSequence: number;
  timedOut: boolean;
  bufferGap: boolean;
}

function buildEventBatch(since: number, types: string[] | undefined, timedOut: boolean): EventBatch {
  const oldestAvailable = eventLog[0]?.sequence ?? eventSequence + 1;
  const matched = matchingEvents(since, types).slice(0, 100);
  const last = matched[matched.length - 1];
  return {
    events: matched,
    // El cursor avanza solo hasta el último evento entregado. Si hay más de 100,
    // el cliente los drena en llamadas sucesivas sin saltarse ninguno.
    nextSequence: last?.sequence ?? eventSequence,
    timedOut,
    bufferGap: since < oldestAvailable - 1,
  };
}

function pushEvent(type: string, data: Record<string, unknown> = {}): void {
  if (typeof type !== 'string' || type.length === 0 || type.length > 80) return;
  eventSequence += 1;
  const event: LiveEvent = { sequence: eventSequence, timestamp: Date.now(), type, ...data };
  eventLog.push(event);
  if (eventLog.length > MAX_EVENTS) eventLog.splice(0, eventLog.length - MAX_EVENTS);
  for (const waiter of [...eventWaiters]) {
    if (matchingEvents(waiter.since, waiter.types).length > 0) {
      eventWaiters.delete(waiter);
      waiter.finish(false);
    }
  }
}

function waitForEvents(
  since: number,
  timeoutMs: number,
  types?: string[],
): Promise<EventBatch> {
  const immediate = buildEventBatch(since, types, false);
  if (immediate.events.length > 0) {
    return Promise.resolve(immediate);
  }
  return new Promise((resolve) => {
    let settled = false;
    const waiter: EventWaiter = {
      since,
      types,
      finish: (timedOut: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(buildEventBatch(since, types, timedOut));
      },
    };
    const timer = setTimeout(() => {
      eventWaiters.delete(waiter);
      waiter.finish(true);
    }, Math.max(0, timeoutMs));
    if (timeoutMs <= 0) {
      waiter.finish(true);
      return;
    }
    eventWaiters.add(waiter);
  });
}

function syncLiveFromWorkspace(ws: Workspace): void {
  const project = ws.projects.find((p) => p.id === ws.ui.activeProjectId);
  const song = project?.songs.find((s) => s.id === ws.ui.activeSongId);
  const track = song?.tracks.find((t) => t.id === ws.ui.activeTrackId);
  const instrument = ws.instruments.find((i) => i.id === track?.instrumentId);
  liveState = {
    ...liveState,
    bpm: song?.bpm ?? liveState.bpm,
    projectId: project?.id ?? null,
    projectName: project?.name ?? null,
    songId: song?.id ?? null,
    songTitle: song?.title ?? null,
    trackId: track?.id ?? null,
    trackName: track?.name ?? null,
    instrumentId: track?.instrumentId ?? null,
    instrumentName: instrument?.name ?? null,
    loopEnabled: ws.ui.loopEnabled,
    updatedAt: Date.now(),
  };
}

function logCommandEvent(command: Command, result: CommandResult): void {
  if (!result.ok || !result.data) return;
  const data = result.data as Record<string, unknown>;
  if (command.type === 'note.add' && data.created) {
    pushEvent('score.noteAdded', { projectId: command.projectId, songId: command.songId, trackId: command.trackId, note: data.note });
  } else if (command.type === 'note.addBatch' && Array.isArray(data.notes)) {
    for (const note of data.notes) {
      pushEvent('score.noteAdded', { projectId: command.projectId, songId: command.songId, trackId: command.trackId, note });
    }
  } else if (command.type === 'note.update') {
    pushEvent('score.noteUpdated', { projectId: command.projectId, songId: command.songId, trackId: command.trackId, note: data.note });
  } else if (command.type === 'note.delete' && data.deleted) {
    pushEvent('score.noteDeleted', { projectId: command.projectId, songId: command.songId, trackId: command.trackId, noteId: command.noteId });
  } else if (command.type === 'note.deleteRange' && Array.isArray(data.removed)) {
    for (const note of data.removed) {
      pushEvent('score.noteDeleted', { projectId: command.projectId, songId: command.songId, trackId: command.trackId, noteId: (note as { id?: unknown }).id });
    }
  } else if (command.type === 'cue.add' && data.created) {
    pushEvent('score.cueAdded', { projectId: command.projectId, songId: command.songId, cue: data.cue });
  } else if (command.type === 'cue.update') {
    pushEvent('score.cueUpdated', { projectId: command.projectId, songId: command.songId, cue: data.cue });
  } else if (command.type === 'cue.delete' && data.deleted) {
    pushEvent('score.cueDeleted', { projectId: command.projectId, songId: command.songId, cueId: command.cueId });
  }
}

function applyLoggedCommand(command: Command): CommandResult {
  const result = store.apply(command);
  logCommandEvent(command, result);
  return result;
}

function requestTransport(action: TransportRequest['action'], beat?: number): Promise<TransportAck> {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return Promise.resolve({ id: '', ok: false, error: 'La ventana de PianoMan no está disponible.' });
  }
  const id = `tr_${++transportCounter}_${Date.now()}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (pendingTransport.delete(id)) resolve({ id, ok: false, error: 'PianoMan no respondió al transporte.' });
    }, 4000);
    pendingTransport.set(id, { resolve, timer });
    mainWindow!.webContents.send('transport:request', { id, action, beat } satisfies TransportRequest);
  });
}

function requestAudioRender(
  projectId: string | undefined,
  songId: string,
  format: 'wav' | 'mp3',
  startBar?: number,
  endBar?: number,
): Promise<RenderAudioAck> {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return Promise.resolve({ id: '', ok: false, error: 'La ventana de PianoMan no está disponible para renderizar.' });
  }
  const id = `rnd_${++renderCounter}_${Date.now()}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (pendingRender.delete(id)) resolve({ id, ok: false, error: 'El renderizado de audio superó el tiempo de espera.' });
    }, 45_000);
    pendingRender.set(id, { resolve, timer });
    mainWindow!.webContents.send('render:request', { id, projectId, songId, format, startBar, endBar } satisfies RenderAudioRequest);
  });
}

const mcpHost: McpHost = {
  getWorkspace: () => store.getState(),
  applyCommand: (command) => applyLoggedCommand(command),
  getLiveState: () => liveState,
  requestTransport: (action, beat) => requestTransport(action, beat),
  requestAudioRender: (projectId, songId, format, startBar, endBar) => requestAudioRender(projectId, songId, format, startBar, endBar),
  getEventSequence: () => eventSequence,
  waitForEvents: (since, timeout, types) => waitForEvents(since, timeout, types),
  getVersion: () => app.getVersion(),
};

function createWindow(): void {
  const iconPath = app.isPackaged ? path.join(resourcesDir, 'icon.png') : path.join(packagedAppRoot, 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1180,
    minHeight: 760,
    show: false,
    frame: false,
    backgroundColor: '#e8f0f2',
    title: 'PianoMan',
    icon: existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
      webSecurity: true,
    },
  });
  Menu.setApplicationMenu(null);

  mainWindow.on('maximize', () => broadcast('window:state', { maximized: true }));
  mainWindow.on('unmaximize', () => broadcast('window:state', { maximized: false }));
  mainWindow.on('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    const pending = [...pendingTransport.values()];
    pendingTransport.clear();
    pending.forEach((p) => {
      clearTimeout(p.timer);
      p.resolve({ id: '', ok: false, error: 'La ventana se cerró.' });
    });
    const pendingRenders = [...pendingRender.values()];
    pendingRender.clear();
    pendingRenders.forEach((p) => {
      clearTimeout(p.timer);
      p.resolve({ id: '', ok: false, error: 'La ventana se cerró durante el renderizado.' });
    });
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowedPrefix = process.env.VITE_DEV_SERVER_URL ?? 'file://';
    if (!url.startsWith(allowedPrefix)) event.preventDefault();
  });
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12' && (isDev || process.env.PIANO_MAN_DEVTOOLS === '1')) {
      mainWindow?.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  }
}

function mergeInstrumentsIntoStore(incoming: import('../shared/types').Instrument[]): number {
  let added = 0;
  store.commit((ws) => {
    const existing = new Set(ws.instruments.map((i) => i.id));
    for (const instrument of incoming) {
      if (!existing.has(instrument.id)) {
        ws.instruments.push(instrument);
        existing.add(instrument.id);
        added += 1;
      }
    }
  }, true);
  if (added > 0) pushEvent('library.imported', { count: added });
  return added;
}

async function importSf2FileAndStore(sourcePath: string, displayName?: string): Promise<{ count: number; name: string }> {
  const result = importSf2FromPath(sourcePath, dataDir, displayName);
  const count = mergeInstrumentsIntoStore(result.instruments);
  return { count, name: result.displayName };
}

async function handleCatalogDownload(
  id: string,
  url: string,
  expectedName: string,
  declaredFormat?: 'sf2' | 'zip',
): Promise<CommandResult<{ count: number; name: string }>> {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return { ok: false, error: 'Identificador de descarga no válido.' };
  if (activeDownloads.has(id)) return { ok: false, error: 'Ya hay una descarga en curso para este elemento.' };
  const controller = new AbortController();
  activeDownloads.set(id, controller);
  const publish = (progress: { id: string; received: number; total: number; phase: 'download' | 'extract' | 'import' | 'done' | 'error' }) => {
    broadcast('catalog:progress', progress);
  };
  let cleanupPaths: string[] = [];
  try {
    const downloaded = await downloadSf2ToTemp({
      id,
      url,
      declaredFormat,
      expectedName,
      dataDir,
      publish,
      signal: controller.signal,
    });
    cleanupPaths = downloaded.cleanupPaths;
    publish({ id, received: 1, total: 1, phase: 'import' });
    const imported = await importSf2FileAndStore(downloaded.sf2Path, downloaded.displayName);
    publish({ id, received: 1, total: 1, phase: 'done' });
    return { ok: true, data: imported };
  } catch (error) {
    publish({ id, received: 0, total: 0, phase: 'error' });
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    activeDownloads.delete(id);
    cleanupDownload(cleanupPaths);
  }
}

function registerIpc(): void {
  trustedHandle('app:bootstrap', (): BootstrapPayload => {
    const ws = store.getState();
    const bundled = loadBundledSf2(resourcesDir);
    return {
      workspace: ws,
      version: app.getVersion(),
      dataDir,
      resourcesDir,
      platform: process.platform,
      mcp: mcp.getStatus(),
      catalog: CATALOG,
      bundledBank: {
        available: Boolean(bundled),
        fileName: bundled?.fileName ?? 'GeneralUserGSv1.471.sf2',
        presetCount: bundled?.bank.presets.length ?? 0,
        name: BUNDLED_BANK_NAME,
      },
      notice: store.loadNotice,
      persistenceError: store.getLastWriteError(),
    };
  });

  trustedHandle('workspace:command', (_event, raw: unknown): CommandResult => {
    if (!raw || typeof raw !== 'object' || typeof (raw as Command).type !== 'string') {
      return { ok: false, error: 'Comando no válido.' };
    }
    return applyLoggedCommand(raw as Command);
  });

  trustedHandle('library:import-soundfont', async (): Promise<ImportedInstrumentResult> => {
    if (!mainWindow) return { canceled: true };
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Importar SoundFont (.sf2)',
      buttonLabel: 'Importar a PianoMan',
      filters: [{ name: 'SoundFont SF2', extensions: ['sf2'] }],
      properties: ['openFile'],
    });
    if (picked.canceled || picked.filePaths.length === 0) return { canceled: true };
    try {
      const { count } = await importSf2FileAndStore(picked.filePaths[0]);
      return { canceled: false, count, instruments: [] };
    } catch (error) {
      return { canceled: false, count: 0, error: error instanceof Error ? error.message : String(error) };
    }
  });

  trustedHandle('library:import-sample', async (): Promise<ImportedInstrumentResult> => {
    if (!mainWindow) return { canceled: true };
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Importar audio como instrumento de muestra',
      buttonLabel: 'Importar muestra',
      filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'ogg', 'flac', 'm4a', 'aac', 'opus'] }],
      properties: ['openFile'],
    });
    if (picked.canceled || picked.filePaths.length === 0) return { canceled: true };
    try {
      const instrument = importSampleInstrument(picked.filePaths[0], dataDir);
      const result = applyLoggedCommand({ type: 'instrument.add', instrument });
      if (!result.ok) return { canceled: false, error: result.error };
      return { canceled: false, count: 1, instruments: [instrument] };
    } catch (error) {
      return { canceled: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  trustedHandle('library:import-midi', async (_event, rawProjectId: unknown): Promise<ImportMidiResult> => {
    if (!mainWindow) return { canceled: true };
    if (typeof rawProjectId !== 'string') return { canceled: false, error: 'Proyecto no válido para importar el MIDI.' };
    const workspace = store.getState();
    const project = workspace.projects.find((p) => p.id === rawProjectId);
    if (!project) return { canceled: false, error: 'El proyecto indicado no existe.' };
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Importar archivo MIDI',
      buttonLabel: 'Leer MIDI',
      filters: [{ name: 'MIDI estándar', extensions: ['mid', 'midi'] }],
      properties: ['openFile'],
    });
    if (picked.canceled || picked.filePaths.length === 0) return { canceled: true };
    try {
      const filePath = picked.filePaths[0];
      const stat = statSync(filePath);
      if (stat.size > 24_000_000) return { canceled: false, error: 'El MIDI supera el límite de 24 MB.' };
      const buf = await readFile(filePath);
      const parsed = parseMidiFile(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
      const latest = store.getState();
      const latestProject = latest.projects.find((p) => p.id === project.id);
      if (!latestProject) return { canceled: false, error: 'El proyecto se eliminó durante la importación.' };
      const resolveInstrument = (program: number): string => {
        const sf2 = latest.instruments.find(
          (i) => i.source === 'sf2' && i.builtin && i.sf2?.origin === 'bundled' && i.sf2.bank === 0 && i.sf2.program === program,
        );
        return sf2?.id ?? instrumentForGmProgram(program);
      };
      const song = buildSongFromMidi(parsed, {
        title: midiFileNameToTitle(path.basename(filePath)),
        resolveInstrument,
      });
      const usedSongIds = new Set(latestProject.songs.map((s) => s.id));
      if (usedSongIds.has(song.id)) song.id = uid('song');
      const usedTrackIds = new Set(latestProject.songs.flatMap((s) => s.tracks.map((t) => t.id)));
      for (const track of song.tracks) {
        if (usedTrackIds.has(track.id)) track.id = uid('track');
        usedTrackIds.add(track.id);
      }
      const now = new Date().toISOString();
      song.updatedAt = now;
      store.commit((draft) => {
        const target = draft.projects.find((p) => p.id === project.id);
        if (!target) throw new Error('El proyecto se eliminó durante la importación.');
        target.songs.push(song);
        target.updatedAt = now;
        draft.ui.activeProjectId = target.id;
        draft.ui.activeSongId = song.id;
        draft.ui.activeTrackId = song.tracks[0].id;
        draft.ui.view = 'score';
        draft.ui.loopEnabled = false;
        draft.ui.loopStartBar = 1;
        draft.ui.loopEndBar = Math.max(1, Math.min(song.measures, 512));
      }, true);
      const noteCount = song.tracks.reduce((sum, t) => sum + t.notes.length, 0);
      pushEvent('library.midiImported', {
        projectId: project.id,
        songId: song.id,
        title: song.title,
        trackCount: song.tracks.length,
        noteCount,
      });
      return {
        canceled: false,
        songId: song.id,
        title: song.title,
        trackCount: song.tracks.length,
        noteCount,
        warnings: parsed.warnings,
      };
    } catch (error) {
      return { canceled: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  trustedHandle('library:import-audio', async (_event, projectId: unknown, songId: unknown): Promise<ImportAudioResult> => {
    if (!mainWindow) return { canceled: true };
    void projectId;
    void songId;
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Importar audio de acompañamiento',
      buttonLabel: 'Añadir pista de audio',
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus'] }],
      properties: ['openFile'],
    });
    if (picked.canceled || picked.filePaths.length === 0) return { canceled: true };
    try {
      const imported = importBackingAudioCopy(picked.filePaths[0], dataDir);
      return {
        canceled: false,
        fileName: imported.fileName,
        originalName: imported.originalName,
        sizeBytes: imported.sizeBytes,
      };
    } catch (error) {
      return { canceled: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  trustedHandle('library:read-soundfont', (_event, raw: unknown): Uint8Array => {
    const ref = raw as { fileName?: unknown; origin?: unknown };
    if (!ref || typeof ref.fileName !== 'string' || (ref.origin !== 'bundled' && ref.origin !== 'user')) {
      throw new Error('Referencia de SoundFont no válida.');
    }
    const buf = readSf2Bytes({ fileName: ref.fileName, origin: ref.origin }, dataDir, resourcesDir);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  });

  trustedHandle('library:read-sample', (_event, fileName: unknown): Uint8Array => {
    if (typeof fileName !== 'string') throw new Error('Nombre de muestra no válido.');
    const buf = readSampleBytes(fileName, dataDir);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  });

  trustedHandle('library:read-audio', (_event, fileName: unknown): Uint8Array => {
    if (typeof fileName !== 'string') throw new Error('Nombre de audio no válido.');
    const buf = readBackingAudioBytes(fileName, dataDir);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  });

  trustedHandle('catalog:download', async (_event, id: unknown) => {
    if (typeof id !== 'string') return { ok: false, error: 'Elemento de catálogo no válido.' };
    const item = CATALOG.find((c) => c.id === id);
    if (!item) return { ok: false, error: 'El elemento no está en el catálogo.' };
    if (item.bundled) {
      const full = buildBundledFullInstruments(resourcesDir);
      if (!full) return { ok: false, error: 'El banco incluido no está disponible en esta instalación.' };
      const count = mergeInstrumentsIntoStore(full);
      return { ok: true, data: { count, name: item.name } };
    }
    return handleCatalogDownload(item.id, item.url, item.name, item.format);
  });

  trustedHandle('catalog:download-url', async (_event, rawUrl: unknown, rawId: unknown) => {
    if (typeof rawUrl !== 'string' || typeof rawId !== 'string') return { ok: false, error: 'Datos de descarga no válidos.' };
    let name = 'SoundFont descargado';
    try {
      const parsed = new URL(rawUrl);
      name = decodeURIComponent(path.basename(parsed.pathname)).replace(/\.(zip|sf2)$/i, '') || name;
    } catch {
      return { ok: false, error: 'URL no válida.' };
    }
    return handleCatalogDownload(rawId.slice(0, 64), rawUrl, name);
  });

  trustedHandle('catalog:import-full-bank', () => {
    const full = buildBundledFullInstruments(resourcesDir);
    if (!full) return { ok: false, error: 'El banco incluido no está disponible en esta instalación.' };
    const count = mergeInstrumentsIntoStore(full);
    return { ok: true, data: { count } };
  });

  trustedHandle('catalog:cancel', (_event, id: unknown) => {
    if (typeof id !== 'string') return;
    activeDownloads.get(id)?.abort();
  });

  trustedHandle('file:save-render', async (_event, fileName: unknown, data: unknown): Promise<{ path: string }> => {
    if (typeof fileName !== 'string' || !/^[a-zA-Z0-9_.-]{1,140}\.(wav|mp3|json)$/i.test(fileName) || fileName.includes('..')) {
      throw new Error('Nombre de archivo de render no válido.');
    }
    const rendersDir = path.join(dataDir, 'renders');
    mkdirSync(rendersDir, { recursive: true });
    const full = path.join(rendersDir, fileName);
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer);
    await writeFile(full, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    return { path: full };
  });

  trustedHandle('file:save', async (_event, request: ExportFileRequest): Promise<ExportResult> => {
    if (!mainWindow) return { canceled: true };
    if (!request || typeof request.defaultName !== 'string' || request.defaultName.includes('/') || request.defaultName.includes('\\')) {
      throw new Error('Nombre de archivo no válido.');
    }
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar archivo',
      defaultPath: path.join(app.getPath('documents'), request.defaultName),
      buttonLabel: 'Guardar',
      filters: Array.isArray(request.filters) ? request.filters : [],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    if (typeof request.data === 'string') {
      await writeFile(result.filePath, request.data, 'utf8');
    } else {
      const bytes = request.data instanceof Uint8Array ? request.data : new Uint8Array(request.data as ArrayBuffer);
      await writeFile(result.filePath, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    }
    return { canceled: false, path: result.filePath };
  });

  trustedHandle('file:export-pdf', async (_event, defaultName: unknown, html: unknown): Promise<ExportResult> => {
    if (!mainWindow) return { canceled: true };
    if (typeof defaultName !== 'string' || defaultName.includes('/') || defaultName.includes('\\')) throw new Error('Nombre de archivo no válido.');
    if (typeof html !== 'string' || html.length > 25_000_000) throw new Error('Contenido PDF no válido.');
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Exportar partitura o guion en PDF',
      defaultPath: path.join(app.getPath('documents'), defaultName),
      buttonLabel: 'Exportar PDF',
      filters: [{ name: 'Documento PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const tempDir = path.join(dataDir, '.tmp');
    mkdirSync(tempDir, { recursive: true });
    const tempHtml = path.join(tempDir, `print-${Date.now()}.html`);
    writeFileSync(tempHtml, html, 'utf8');
    const printWin = new BrowserWindow({
      width: 900,
      height: 1200,
      show: false,
      backgroundColor: '#ffffff',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
    });
    try {
      await printWin.loadFile(tempHtml);
      const pdf = await printWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        preferCSSPageSize: true,
        margins: { top: 0.35, bottom: 0.35, left: 0.35, right: 0.35 },
      });
      await writeFile(result.filePath, pdf);
      return { canceled: false, path: result.filePath };
    } finally {
      if (!printWin.isDestroyed()) printWin.destroy();
      try {
        unlinkSync(tempHtml);
      } catch {
        // limpieza best-effort del HTML temporal
      }
    }
  });

  trustedHandle('app:open-data-folder', async () => {
    await shell.openPath(dataDir);
  });

  trustedHandle('mcp:status', (): McpStatus => mcp.getStatus());

  trustedHandle('mcp:restart', async (_event, rawOptions: unknown): Promise<McpStatus> => {
    const options = rawOptions as { enabled?: unknown; port?: unknown };
    const enabled = typeof options?.enabled === 'boolean' ? options.enabled : true;
    const requestedPort = typeof options?.port === 'number' && Number.isInteger(options.port) ? options.port : store.getState().settings.mcpPort;
    const port = Math.max(1024, Math.min(65535, requestedPort));
    const status = await mcp.configure(enabled, port);
    store.commit((ws) => {
      ws.settings.mcpEnabled = enabled;
      ws.settings.mcpPort = status.port;
    }, true);
    broadcast('mcp:status', status);
    return status;
  });

  trustedHandle('live:get', (): LiveSnapshot => liveState);

  ipcMain.on('live:update', (event, payload: unknown) => {
    if (!isFromMainWindow(event.sender) || !payload || typeof payload !== 'object') return;
    const p = payload as Partial<LiveSnapshot>;
    const notes = Array.isArray(p.activeNotes)
      ? p.activeNotes
          .filter((n) => n && typeof n === 'object' && Number.isFinite(n.pitch))
          .slice(0, 128)
          .map((n) => ({
            pitch: Math.max(0, Math.min(127, Math.round(n.pitch))),
            name: typeof n.name === 'string' ? n.name.slice(0, 12) : '',
            velocity: Math.max(0, Math.min(127, Number(n.velocity) || 0)),
            source: n.source === 'midi' || n.source === 'pc' || n.source === 'mouse' || n.source === 'preview' ? n.source : 'midi',
            heldByPedal: Boolean(n.heldByPedal),
          }))
      : liveState.activeNotes;
    const devices = Array.isArray(p.midiDevices)
      ? p.midiDevices
          .filter((d) => d && typeof d.id === 'string')
          .slice(0, 64)
          .map((d) => ({
            id: d.id.slice(0, 200),
            name: String(d.name ?? 'MIDI').slice(0, 120),
            manufacturer: String(d.manufacturer ?? '').slice(0, 120),
            connected: Boolean(d.connected),
          }))
      : liveState.midiDevices;
    liveState = {
      ...liveState,
      ...p,
      activeNotes: notes,
      midiDevices: devices,
      currentBeat: Number.isFinite(p.currentBeat) ? Math.max(0, Number(p.currentBeat)) : liveState.currentBeat,
      updatedAt: Date.now(),
    };
  });

  ipcMain.on('live:event', (event, payload: unknown) => {
    if (!isFromMainWindow(event.sender) || !payload || typeof payload !== 'object') return;
    const raw = payload as LiveEvent;
    if (typeof raw.type !== 'string') return;
    const { type, timestamp: _ts, sequence: _seq, ...rest } = raw;
    pushEvent(type, rest);
  });

  ipcMain.on('transport:ack', (event, ack: TransportAck) => {
    if (!isFromMainWindow(event.sender) || !ack || typeof ack.id !== 'string') return;
    const pending = pendingTransport.get(ack.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingTransport.delete(ack.id);
    pending.resolve(ack);
  });

  ipcMain.on('render:ack', (event, ack: RenderAudioAck) => {
    if (!isFromMainWindow(event.sender) || !ack || typeof ack.id !== 'string') return;
    const pending = pendingRender.get(ack.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    pendingRender.delete(ack.id);
    pending.resolve(ack);
  });

  ipcMain.on('window:minimize', (event) => {
    if (isFromMainWindow(event.sender)) mainWindow?.minimize();
  });
  ipcMain.on('window:toggle-maximize', (event) => {
    if (!isFromMainWindow(event.sender)) return;
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', (event) => {
    if (isFromMainWindow(event.sender)) mainWindow?.close();
  });
}

function installPermissionHandlers(): void {
  const allowed = new Set(['midi', 'midiSysex', 'media', 'clipboard-read', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    return Boolean(webContents && mainWindow && webContents === mainWindow.webContents && allowed.has(permission));
  });
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(Boolean(mainWindow && webContents === mainWindow.webContents && allowed.has(permission)));
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  void app.whenReady().then(async () => {
  dataDir = path.resolve(overrideDataDir || app.getPath('userData'));
    resourcesDir = app.isPackaged ? process.resourcesPath : path.resolve(packagedAppRoot, 'resources');
    mkdirSync(dataDir, { recursive: true });
    const bundled = loadBundledSf2(resourcesDir);
    const steinway = loadBundledSteinway(resourcesDir);
    store = new WorkspaceStore(dataDir, () =>
      buildInitialWorkspace(
        bundled ? { fileName: bundled.fileName, bank: bundled.bank } : null,
        steinway ? { fileName: steinway.fileName, bank: steinway.bank } : null,
      ),
    );
    if (bundled) {
      const curated = buildCuratedGeneralUserBank(bundled.bank, bundled.fileName, 'bundled');
      const current = store.getState();
      const missing = curated.filter((inst) => !current.instruments.some((existing) => existing.id === inst.id));
      if (missing.length > 0) {
        store.commit((ws) => {
          const known = new Set(ws.instruments.map((i) => i.id));
          for (const inst of missing) {
            if (!known.has(inst.id)) {
              ws.instruments.push(inst);
              known.add(inst.id);
            }
          }
        }, true);
      }
    }
    if (steinway) {
      const pianoBank = buildSteinwayPianoBank(steinway.bank, steinway.fileName, 'bundled');
      const initial = store.getState();
      const needsMigration =
        (initial.settings.pianoMigration ?? 0) < 1 ||
        pianoBank.some((instrument) => !initial.instruments.some((current) => current.id === instrument.id));
      if (pianoBank.length > 0 && needsMigration) {
        store.commit((ws) => {
          migrateDefaultPianoToSteinway(ws, pianoBank);
        }, true);
      }
    }
    if (!/^[a-f0-9]{32,}$/.test(store.getState().settings.mcpToken)) {
      const token = generateMcpToken();
      store.commit((ws) => {
        ws.settings.mcpToken = token;
      }, true);
    }
    syncLiveFromWorkspace(store.getState());
    store.onChange((ws) => {
      syncLiveFromWorkspace(ws);
      broadcast('workspace:changed', ws);
    });
    store.onWriteError((message) => {
      broadcast('persistence:error', message);
    });

    const bridgePath = path.join(resourcesDir, 'mcp-bridge.cjs');
    mcp = new PianoManMcp({
      host: mcpHost,
      getToken: () => store.getState().settings.mcpToken,
      dataDir,
      getBridgePath: () => bridgePath,
      initialPort: store.getState().settings.mcpPort,
    });
    installPermissionHandlers();
    registerIpc();
    createWindow();
    const status = await mcp.configure(store.getState().settings.mcpEnabled, store.getState().settings.mcpPort);
    if (status.port !== store.getState().settings.mcpPort) {
      store.commit((ws) => {
        ws.settings.mcpPort = status.port;
      }, false);
    }
    broadcast('mcp:status', status);
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => {
    if (store) {
      const clean = store.flush();
      if (!clean) {
        try {
          dialog.showErrorBox(
            'No se pudieron guardar los últimos cambios',
            `PianoMan no pudo escribir en ${store.getPaths().workspace}.\n\n${store.getLastWriteError() ?? 'Error de escritura desconocido.'}\n\nNo cierres otros programas que puedan estar bloqueando el archivo y vuelve a intentarlo.`,
          );
        } catch {
          // Si el diálogo no está disponible, el error ya quedó registrado en el log.
        }
      }
    }
    if (mcp) void mcp.stop();
    for (const waiter of eventWaiters) waiter.finish(true);
    eventWaiters.clear();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
