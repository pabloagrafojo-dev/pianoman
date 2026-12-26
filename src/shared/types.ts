/* Dominio compartido por el proceso principal, el renderer y las pruebas. */

export type ViewId = 'hub' | 'orchestra' | 'studio' | 'score' | 'arranger' | 'conductor' | 'instruments' | 'mix';
export type Waveform = 'sine' | 'triangle' | 'sawtooth' | 'square';
export type ThemeMode = 'light' | 'dark' | 'system';
export type AccentId = 'teal' | 'cobalt' | 'coral' | 'violet' | 'amber';
export type Clef = 'treble' | 'bass';
export type Quantize = 'off' | '1/4' | '1/8' | '1/16' | '1/32';
export type VelocityCurve = 'soft' | 'linear' | 'hard';
export type ClefAndInstrument = { clef: Clef; instrumentId: string };
export type VocalFormant = 'none' | 'aah' | 'ooh' | 'eeh' | 'soprano' | 'alto' | 'tenor' | 'bass' | 'epic';

export interface TimeSignature {
  numerator: number;
  denominator: number;
}

export interface KeySignature {
  /** Número de sostenidos (positivo) o bemoles (negativo), de -7 a 7. */
  fifths: number;
  mode: 'major' | 'minor';
}

export interface SynthConfig {
  osc1: Waveform;
  osc1Gain: number;
  osc1Octave: number;
  osc2: Waveform;
  osc2Gain: number;
  osc2Octave: number;
  osc2Detune: number;
  fmIndex: number;
  fmRatio: number;
  noise: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  cutoff: number;
  resonance: number;
  filterEnv: number;
  lfoRate: number;
  lfoDepth: number;
  unison: number;
  spread: number;
  /** Filtro de formantes vocales opcional para coros realistas. */
  formant?: VocalFormant;
}

export interface Sf2Ref {
  fileName: string;
  presetIndex: number;
  bank: number;
  program: number;
  origin: 'bundled' | 'user';
}

export interface SampleRef {
  fileName: string;
  originalName: string;
  rootKey: number;
  gain: number;
  attack: number;
  release: number;
  loop: boolean;
}

export interface Instrument {
  id: string;
  name: string;
  category: string;
  /** Subsección orquestal o coral (p. ej. "Violines I", "Coro SATB", "Metales"). */
  section?: string;
  description: string;
  source: 'synth' | 'sf2' | 'sample';
  favorite: boolean;
  builtin: boolean;
  tags: string[];
  gmProgram?: number;
  synth?: SynthConfig;
  sf2?: Sf2Ref;
  sample?: SampleRef;
  createdAt: string;
}

export interface Note {
  id: string;
  pitch: number;
  startBeat: number;
  durationBeats: number;
  velocity: number;
}

/** Patrón / trozo reutilizable de partitura para construir loops y bloques. */
export interface ScorePattern {
  id: string;
  name: string;
  color: string;
  /** Duración de una repetición del patrón en pulsos de negra. */
  lengthBeats: number;
  clef: Clef;
  instrumentId?: string;
  notes: Note[];
  fxPresetId?: string | null;
  createdAt: string;
}

/** Bloque / loop colocado en la línea temporal de una pista (estilo Logic / FL Studio). */
export interface TrackClip {
  id: string;
  trackId: string;
  patternId: string;
  name?: string;
  startBeat: number;
  lengthBeats: number;
  loop: boolean;
  transpose: number;
  gain: number;
  muted: boolean;
  fxPresetId: string | null;
  color?: string;
}

/** Golpe, impacto o efecto sonoro colocado en el canal aparte de efectos sobre la partitura. */
export interface FxHitEvent {
  id: string;
  sfxId: string;
  startBeat: number;
  durationBeats: number;
  velocity: number;
  pan: number;
  label?: string;
  fxPresetId?: string | null;
}

export interface Cue {
  id: string;
  beat: number;
  label: string;
  note: string;
  color?: string;
}

export interface AudioTrack {
  fileName: string;
  originalName: string;
  gain: number;
  muted: boolean;
}

export interface SongFx {
  reverbTime: number;
  reverbMix: number;
  delayTime: number;
  delayFeedback: number;
  delayMix: number;
  chorusRate: number;
  chorusDepth: number;
  chorusMix: number;
}

export interface SongTrack {
  id: string;
  name: string;
  instrumentId: string;
  color: string;
  clef: Clef;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  reverbSend: number;
  delaySend: number;
  chorusSend: number;
  /** Preset de la biblioteca de efectos aplicado al canal. */
  fxPresetId?: string | null;
  notes: Note[];
}

export interface Song {
  id: string;
  title: string;
  composer: string;
  description: string;
  bpm: number;
  timeSignature: TimeSignature;
  keySignature: KeySignature;
  measures: number;
  tracks: SongTrack[];
  /** Biblioteca de trozos/patrones musicales reutilizables dentro de la canción. */
  patterns?: ScorePattern[];
  /** Bloques/loops acomodados en la línea temporal por pista. */
  clips?: TrackClip[];
  /** Canal aparte de golpes, impactos y efectos cinematográficos sincronizados a la partitura. */
  fxHits?: FxHitEvent[];
  cues: Cue[];
  fx: SongFx;
  audioTrack: AudioTrack | null;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  songs: Song[];
  createdAt: string;
  updatedAt: string;
}

export type MidiTriggerKind = 'cc' | 'mmc' | 'program' | 'pitchbend' | 'note';

export type MidiActionId =
  | 'trackVolume'
  | 'masterVolume'
  | 'expression'
  | 'reverbSend'
  | 'delaySend'
  | 'chorusSend'
  | 'synthCutoff'
  | 'trackPan'
  | 'bpm'
  | 'pitchBend'
  | 'sustain'
  | 'playPause'
  | 'stop'
  | 'recordToggle'
  | 'punchInRecord'
  | 'loopToggle'
  | 'metronomeToggle'
  | 'rewindBar'
  | 'forwardBar'
  | 'nextTrack'
  | 'prevTrack'
  | 'nextInstrument'
  | 'prevInstrument'
  | 'triggerFxHit'
  | 'none';

export interface MidiControlMapping {
  id: string;
  label: string;
  hardwareSlot?: string;
  kind: MidiTriggerKind;
  number: number;
  action: MidiActionId;
  mode?: 'continuous' | 'toggle' | 'trigger';
  invert?: boolean;
  sfxId?: string;
}

export interface Settings {
  theme: ThemeMode;
  accent: AccentId;
  glass: boolean;
  reducedMotion: boolean;
  masterVolume: number;
  metronome: boolean;
  recordQuantize: Quantize;
  inputOctave: number;
  velocityCurve: VelocityCurve;
  computerKeyboard: boolean;
  midiInputId: string | null;
  autoConnectMidi: boolean;
  /** Perfil de controlador MIDI (Nektar SE61, LX61+, personalizado). */
  midiProfileId?: string;
  /** Mapeo personalizado de fader, ruedas, botones y pedal del controlador MIDI. */
  midiMappings?: MidiControlMapping[];
  /** Rango de la rueda de Pitch Bend en semitonos (1–12). */
  pitchBendRange?: number;
  mcpEnabled: boolean;
  mcpPort: number;
  mcpToken: string;
  /** Migración única: pistas del antiguo piano por defecto pasan al Piano Steinway D. */
  pianoMigration?: number;
}

export interface UIState {
  view: ViewId;
  activeProjectId: string | null;
  activeSongId: string | null;
  activeTrackId: string | null;
  loopEnabled: boolean;
  loopStartBar: number;
  loopEndBar: number;
  /** Número de líneas de pentagrama visibles (0 = todas). */
  scoreVisibleLines?: number;
  /** Mostrar varias pistas apiladas (acordes/capas debajo) en la partitura. */
  scoreMultiTrack?: boolean;
}

export interface Workspace {
  schemaVersion: 1;
  settings: Settings;
  ui: UIState;
  instruments: Instrument[];
  projects: Project[];
}

export interface NewSongInput {
  id: string;
  title: string;
  composer: string;
  description: string;
  bpm: number;
  timeSignature: TimeSignature;
  keySignature: KeySignature;
  measures: number;
  clef: Clef;
  instrumentId: string;
  trackId: string;
  trackName?: string;
}

export interface ProjectCreateInput {
  id: string;
  name: string;
  description: string;
  song: NewSongInput;
}

export interface TrackCreateInput {
  id: string;
  name: string;
  instrumentId: string;
  clef: Clef;
  color?: string;
  pan?: number;
  volume?: number;
  fxPresetId?: string | null;
}

export interface SongPatch {
  title?: string;
  composer?: string;
  description?: string;
  bpm?: number;
  timeSignature?: TimeSignature;
  keySignature?: KeySignature;
  measures?: number;
}

export interface TrackPatch {
  name?: string;
  instrumentId?: string;
  clef?: Clef;
  color?: string;
  volume?: number;
  pan?: number;
  muted?: boolean;
  solo?: boolean;
  reverbSend?: number;
  delaySend?: number;
  chorusSend?: number;
  fxPresetId?: string | null;
}

export type Command =
  | { type: 'ui.set'; patch: Partial<UIState> }
  | { type: 'settings.update'; patch: Partial<Settings> }
  | { type: 'project.create'; input: ProjectCreateInput }
  | { type: 'project.update'; id: string; patch: { name?: string; description?: string } }
  | { type: 'project.delete'; id: string }
  | { type: 'song.create'; projectId: string; input: NewSongInput }
  | { type: 'song.update'; projectId: string; songId: string; patch: SongPatch }
  | { type: 'song.delete'; projectId: string; songId: string }
  | { type: 'song.reorder'; projectId: string; ids: string[] }
  | { type: 'track.create'; projectId: string; songId: string; input: TrackCreateInput }
  | { type: 'track.update'; projectId: string; songId: string; trackId: string; patch: TrackPatch }
  | { type: 'track.delete'; projectId: string; songId: string; trackId: string }
  | { type: 'note.add'; projectId: string; songId: string; trackId: string; note: Note }
  | { type: 'note.addBatch'; projectId: string; songId: string; trackId: string; notes: Note[] }
  | {
      type: 'note.update';
      projectId: string;
      songId: string;
      trackId: string;
      noteId: string;
      patch: Partial<Omit<Note, 'id'>>;
    }
  | { type: 'note.delete'; projectId: string; songId: string; trackId: string; noteId: string }
  | {
      type: 'note.deleteRange';
      projectId: string;
      songId: string;
      trackId: string;
      startBeat: number;
      endBeat: number;
    }
  | { type: 'pattern.save'; projectId: string; songId: string; pattern: ScorePattern }
  | { type: 'pattern.delete'; projectId: string; songId: string; patternId: string }
  | { type: 'clip.add'; projectId: string; songId: string; clip: TrackClip }
  | {
      type: 'clip.update';
      projectId: string;
      songId: string;
      clipId: string;
      patch: Partial<Omit<TrackClip, 'id'>>;
    }
  | { type: 'clip.delete'; projectId: string; songId: string; clipId: string }
  | { type: 'fxhit.add'; projectId: string; songId: string; hit: FxHitEvent }
  | {
      type: 'fxhit.update';
      projectId: string;
      songId: string;
      hitId: string;
      patch: Partial<Omit<FxHitEvent, 'id'>>;
    }
  | { type: 'fxhit.delete'; projectId: string; songId: string; hitId: string }
  | { type: 'cue.add'; projectId: string; songId: string; cue: Cue }
  | {
      type: 'cue.update';
      projectId: string;
      songId: string;
      cueId: string;
      patch: Partial<Omit<Cue, 'id'>>;
    }
  | { type: 'cue.delete'; projectId: string; songId: string; cueId: string }
  | { type: 'fx.update'; projectId: string; songId: string; patch: Partial<SongFx> }
  | {
      type: 'instrument.update';
      instrumentId: string;
      patch: {
        name?: string;
        description?: string;
        favorite?: boolean;
        tags?: string[];
        category?: string;
        section?: string;
        synth?: Partial<SynthConfig>;
        sample?: Partial<SampleRef>;
      };
    }
  | { type: 'instrument.add'; instrument: Instrument }
  | { type: 'instrument.delete'; instrumentId: string }
  | { type: 'instrument.duplicate'; instrumentId: string; newId: string; name?: string }
  | { type: 'instrument.reset'; instrumentId: string }
  | { type: 'audio.set'; projectId: string; songId: string; audioTrack: AudioTrack | null };

export interface CommandResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface CatalogItem {
  id: string;
  name: string;
  description: string;
  sizeBytes: number;
  license: string;
  url: string;
  format: 'sf2' | 'zip';
  badge: string;
  bundled?: boolean;
}

export interface McpStatus {
  running: boolean;
  enabled: boolean;
  port: number;
  url: string;
  token: string;
  configPath: string;
  bridgePath: string;
  lastError?: string;
}

export interface BundledBankInfo {
  available: boolean;
  fileName: string;
  presetCount: number;
  name: string;
}

export interface BootstrapPayload {
  workspace: Workspace;
  version: string;
  dataDir: string;
  resourcesDir: string;
  platform: string;
  mcp: McpStatus;
  catalog: CatalogItem[];
  bundledBank: BundledBankInfo;
  notice?: string | null;
  persistenceError?: string | null;
}

export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
  connected: boolean;
}

export interface ActiveLiveNote {
  pitch: number;
  name: string;
  velocity: number;
  source: 'midi' | 'pc' | 'mouse' | 'preview';
  heldByPedal?: boolean;
}

export interface LastMidiEventInfo {
  summary: string;
  kind: MidiTriggerKind;
  number: number;
  value: number;
  matchedAction?: MidiActionId;
  hardwareSlot?: string;
  at: number;
}

export interface PunchInState {
  startBar: number;
  endBar: number;
  replace: boolean;
}

export interface LiveSnapshot {
  playing: boolean;
  recording: boolean;
  preparing: boolean;
  currentBeat: number;
  bpm: number;
  projectId: string | null;
  projectName: string | null;
  songId: string | null;
  songTitle: string | null;
  trackId: string | null;
  trackName: string | null;
  instrumentId: string | null;
  instrumentName: string | null;
  activeNotes: ActiveLiveNote[];
  midiConnected: boolean;
  midiDeviceName: string | null;
  midiDeviceId: string | null;
  midiDevices: MidiDeviceInfo[];
  midiError: string | null;
  audioReady: boolean;
  sustain: boolean;
  loopEnabled: boolean;
  expression?: number;
  pitchBend?: number;
  lastMidiEvent?: LastMidiEventInfo | null;
  midiLearnActive?: boolean;
  punchIn?: PunchInState | null;
  /** Cuenta atrás activa antes de empezar a grabar (p. ej. 3, 2, 1; null si no hay cuenta atrás). */
  countInBeat?: number | null;
  countInTotal?: number;
  updatedAt: number;
}

export interface LiveEvent {
  sequence?: number;
  timestamp: number;
  type: string;
  [key: string]: unknown;
}

export interface TransportRequest {
  id: string;
  action: 'play' | 'pause' | 'stop' | 'record' | 'stop_record' | 'seek' | 'toggle_loop';
  beat?: number;
}

export interface TransportAck {
  id: string;
  ok: boolean;
  error?: string;
  state?: LiveSnapshot;
}

export interface RenderAudioRequest {
  id: string;
  projectId?: string;
  songId: string;
  format: 'wav' | 'mp3';
  startBar?: number;
  endBar?: number;
}

export interface RenderAudioAck {
  id: string;
  ok: boolean;
  error?: string;
  path?: string;
  durationSeconds?: number;
  peak?: number;
  rms?: number;
  sampleRate?: number;
  format?: 'wav' | 'mp3';
}

export interface ExportFileRequest {
  defaultName: string;
  filters: Array<{ name: string; extensions: string[] }>;
  data: Uint8Array | string;
  encoding: 'utf8' | 'binary';
}

export interface ExportResult {
  canceled: boolean;
  path?: string;
}

export interface ImportMidiResult {
  canceled: boolean;
  songId?: string;
  title?: string;
  trackCount?: number;
  noteCount?: number;
  warnings?: string[];
  error?: string;
}

export interface ImportedInstrumentResult {
  canceled: boolean;
  count?: number;
  instruments?: Instrument[];
  error?: string;
}

export interface ImportAudioResult {
  canceled: boolean;
  fileName?: string;
  originalName?: string;
  sizeBytes?: number;
  error?: string;
}

export type Unsubscribe = () => void;

/** Contrato estrecho expuesto por el preload (contextIsolation, sin Node en la página). */
export interface PianoManBridge {
  bootstrap(): Promise<BootstrapPayload>;
  command(command: Command): Promise<CommandResult>;
  importSoundFont(): Promise<ImportedInstrumentResult>;
  importSample(): Promise<ImportedInstrumentResult>;
  importMidiFile(projectId: string): Promise<ImportMidiResult>;
  importAudioFile(projectId: string, songId: string): Promise<ImportAudioResult>;
  catalogDownload(id: string): Promise<CommandResult<{ count: number; name: string }>>;
  catalogDownloadUrl(url: string, progressId: string): Promise<CommandResult<{ count: number; name: string }>>;
  catalogCancel(id: string): Promise<void>;
  catalogImportFullBank(): Promise<CommandResult<{ count: number }>>;
  readSoundFont(ref: SoundFontFileRef): Promise<Uint8Array>;
  readSample(fileName: string): Promise<Uint8Array>;
  readAudio(fileName: string): Promise<Uint8Array>;
  saveFile(request: ExportFileRequest): Promise<ExportResult>;
  saveRenderFile(fileName: string, data: Uint8Array): Promise<{ path: string }>;
  exportPdf(defaultName: string, html: string): Promise<ExportResult>;
  openDataFolder(): Promise<void>;
  restartMcp(options: { enabled: boolean; port: number }): Promise<McpStatus>;
  getMcpStatus(): Promise<McpStatus>;
  getLiveState(): Promise<LiveSnapshot>;
  liveUpdate(snapshot: LiveSnapshot): void;
  liveEvent(event: LiveEvent): void;
  transportAck(ack: TransportAck): void;
  renderAck(ack: RenderAudioAck): void;
  windowMinimize(): void;
  windowToggleMaximize(): void;
  windowClose(): void;
  onWorkspaceChanged(callback: (workspace: Workspace) => void): Unsubscribe;
  onMcpStatus(callback: (status: McpStatus) => void): Unsubscribe;
  onMcpChanged(callback: (workspace: Workspace) => void): Unsubscribe;
  onTransportRequest(callback: (request: TransportRequest) => void): Unsubscribe;
  onRenderRequest(callback: (request: RenderAudioRequest) => void): Unsubscribe;
  onCatalogProgress(
    callback: (progress: {
      id: string;
      received: number;
      total: number;
      phase: 'download' | 'extract' | 'import' | 'done' | 'error';
    }) => void,
  ): Unsubscribe;
  onPersistenceError(callback: (message: string | null) => void): Unsubscribe;
  onWindowState(callback: (state: { maximized: boolean }) => void): Unsubscribe;
}

export type SoundFontFileRef = { fileName: string; origin: 'bundled' | 'user' };
