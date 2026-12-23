import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  BootstrapPayload,
  Command,
  CommandResult,
  ExportFileRequest,
  ExportResult,
  ImportAudioResult,
  ImportedInstrumentResult,
  ImportMidiResult,
  LiveSnapshot,
  McpStatus,
  PianoManBridge,
  RenderAudioAck,
  RenderAudioRequest,
  TransportAck,
  TransportRequest,
  Unsubscribe,
  Workspace,
} from '../shared/types';

function subscribe<T>(channel: string, callback: (payload: T) => void): Unsubscribe {
  const listener = (_event: IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const bridge: PianoManBridge = {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap') as Promise<BootstrapPayload>,
  command: (command: Command) => ipcRenderer.invoke('workspace:command', command) as Promise<CommandResult>,
  importSoundFont: () => ipcRenderer.invoke('library:import-soundfont') as Promise<ImportedInstrumentResult>,
  importSample: () => ipcRenderer.invoke('library:import-sample') as Promise<ImportedInstrumentResult>,
  importMidiFile: (projectId) => ipcRenderer.invoke('library:import-midi', projectId) as Promise<ImportMidiResult>,
  importAudioFile: (projectId, songId) => ipcRenderer.invoke('library:import-audio', projectId, songId) as Promise<ImportAudioResult>,
  catalogDownload: (id) => ipcRenderer.invoke('catalog:download', id) as Promise<CommandResult<{ count: number; name: string }>>,
  catalogDownloadUrl: (url, progressId) =>
    ipcRenderer.invoke('catalog:download-url', url, progressId) as Promise<CommandResult<{ count: number; name: string }>>,
  catalogCancel: (id) => ipcRenderer.invoke('catalog:cancel', id) as Promise<void>,
  catalogImportFullBank: () => ipcRenderer.invoke('catalog:import-full-bank') as Promise<CommandResult<{ count: number }>>,
  readSoundFont: (ref) => ipcRenderer.invoke('library:read-soundfont', ref) as Promise<Uint8Array>,
  readSample: (fileName) => ipcRenderer.invoke('library:read-sample', fileName) as Promise<Uint8Array>,
  readAudio: (fileName) => ipcRenderer.invoke('library:read-audio', fileName) as Promise<Uint8Array>,
  saveFile: (request: ExportFileRequest) => ipcRenderer.invoke('file:save', request) as Promise<ExportResult>,
  saveRenderFile: (fileName, data) => ipcRenderer.invoke('file:save-render', fileName, data) as Promise<{ path: string }>,
  exportPdf: (defaultName, html) => ipcRenderer.invoke('file:export-pdf', defaultName, html) as Promise<ExportResult>,
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder') as Promise<void>,
  restartMcp: (options) => ipcRenderer.invoke('mcp:restart', options) as Promise<McpStatus>,
  getMcpStatus: () => ipcRenderer.invoke('mcp:status') as Promise<McpStatus>,
  getLiveState: () => ipcRenderer.invoke('live:get') as Promise<LiveSnapshot>,
  liveUpdate: (snapshot) => ipcRenderer.send('live:update', snapshot),
  liveEvent: (event) => ipcRenderer.send('live:event', event),
  transportAck: (ack: TransportAck) => ipcRenderer.send('transport:ack', ack),
  renderAck: (ack: RenderAudioAck) => ipcRenderer.send('render:ack', ack),
  windowMinimize: () => ipcRenderer.send('window:minimize'),
  windowToggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  windowClose: () => ipcRenderer.send('window:close'),
  onWorkspaceChanged: (callback) => subscribe<Workspace>('workspace:changed', callback),
  onMcpStatus: (callback) => subscribe<McpStatus>('mcp:status', callback),
  onMcpChanged: (callback) => subscribe<Workspace>('workspace:changed', callback),
  onTransportRequest: (callback) => subscribe<TransportRequest>('transport:request', callback),
  onRenderRequest: (callback) => subscribe<RenderAudioRequest>('render:request', callback),
  onCatalogProgress: (callback) => subscribe('catalog:progress', callback),
  onPersistenceError: (callback) => subscribe<string | null>('persistence:error', callback),
  onWindowState: (callback) => subscribe<{ maximized: boolean }>('window:state', callback),
};

contextBridge.exposeInMainWorld('pianoMan', bridge);
