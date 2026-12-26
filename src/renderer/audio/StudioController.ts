import type {
  ActiveLiveNote,
  Command,
  Instrument,
  LastMidiEventInfo,
  LiveSnapshot,
  MidiActionId,
  MidiControlMapping,
  MidiDeviceInfo,
  MidiTriggerKind,
  PianoManBridge,
  PunchInState,
  RenderAudioRequest,
  TransportAck,
  TransportRequest,
  Workspace,
} from '../../shared/types';
import {
  beatsPerBar,
  clamp,
  midiToName,
  quantize,
  quantizeGrid,
  totalBeats,
  uid,
} from '../../shared/music';
import { getBuiltinInstrument } from '../../shared/builtinInstruments';
import { effectiveTrackNotes } from '../../shared/clips';
import { defaultMidiMappings, describeMidiTrigger } from '../../shared/midiMap';
import { getSfxDefinition } from '../../shared/sfxLibrary';
import { AudioEngine, activeSongOf, activeTrackOf } from './engine';
import { audioBufferToMp3, audioBufferToWav, renderSongOffline, type OfflineRenderOptions } from './render';
import type { VoiceHandle } from './synth';

type InputSource = 'midi' | 'pc' | 'mouse';
type StopKind = 'pause' | 'stop' | 'finish' | 'context';

interface ActiveEntry {
  pitch: number;
  name: string;
  velocity: number;
  source: InputSource;
  heldByPedal: boolean;
  voiceKey: string;
}

interface RecordContext {
  projectId: string;
  songId: string;
  trackId: string;
}

interface PendingNote {
  id: string;
  startBeat: number;
  rawStart: number;
  pitch: number;
  velocity: number;
  context: RecordContext;
}

interface LoopState {
  enabled: boolean;
  start: number;
  end: number;
}

interface ScheduledEntry {
  handle: VoiceHandle;
  endsAt: number;
}

const PC_KEY_MAP: Record<string, number> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
  Quote: 17,
};

const LOOKAHEAD_SECONDS = 0.13;
const TICK_MS = 24;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function initialSnapshot(): LiveSnapshot {
  return {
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
    expression: 1,
    pitchBend: 0,
    lastMidiEvent: null,
    midiLearnActive: false,
    punchIn: null,
    countInBeat: null,
    countInTotal: 3,
    updatedAt: Date.now(),
  };
}

function loopSignature(loop: LoopState): string {
  return `${loop.enabled}:${loop.start.toFixed(3)}:${loop.end.toFixed(3)}`;
}

export class StudioController {
  private readonly bridge: PianoManBridge;
  private readonly engine: AudioEngine;
  private workspace: Workspace | null = null;
  private snapshot: LiveSnapshot = initialSnapshot();
  private snapshotListeners = new Set<(snapshot: LiveSnapshot) => void>();
  private errorListeners = new Set<(message: string) => void>();

  private playing = false;
  private recording = false;
  private preparing = false;
  private prepareToken = 0;
  private countInBeat: number | null = null;
  private countInTotal = 3;
  private countInTimers: number[] = [];
  private autoExpandPending = false;
  private renderFileCounter = 0;
  private playheadBeat = 0;
  private anchorBeat = 0;
  private anchorCtxTime = 0;
  private scheduledUntilBeat = 0;
  private metronomeUntilBeat = 0;
  private loopState: LoopState = { enabled: false, start: 0, end: 0 };
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private rafHandle: number | null = null;
  private scheduledVoices: ScheduledEntry[] = [];
  private playGeneration = 0;
  private backingToken = 0;
  private lastRafTime = 0;
  private livePublishAt = 0;
  private lastReportedError = { message: '', at: 0 };

  private activeNotes = new Map<string, ActiveEntry>();
  private pendingNotes = new Map<string, PendingNote>();
  private recordContext: RecordContext | null = null;
  private recordQueue: Promise<void> = Promise.resolve();
  private sustain = false;

  private shortcutsEnabled = false;
  private pcPressed = new Map<string, { pitch: number }>();
  private keyboardInstalled = false;

  private midiAccess: MIDIAccess | null = null;
  private midiInput: MIDIInput | null = null;
  private midiDevices: MidiDeviceInfo[] = [];
  private midiConnected = false;
  private midiError: string | null = null;
  private midiInitPromise: Promise<void> | null = null;
  private midiAutoConnect = true;
  private preferredMidiId: string | null = null;
  private expressionLevel = 1;
  private pitchBendNorm = 0;
  private lastMidiEvent: LastMidiEventInfo | null = null;
  private midiLearnCallback: ((captured: { kind: MidiTriggerKind; number: number; summary: string }) => void) | null = null;
  private midiCcThrottle = new Map<string, number>();
  private midiCcTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private recordedLiveNotes = new Set<string>();
  private midiSelectToken = 0;
  private midiTriggerDebounce = new Map<string, number>();
  private punchIn: PunchInState | null = null;

  constructor(bridge: PianoManBridge) {
    this.bridge = bridge;
    this.engine = new AudioEngine({
      readSoundFont: (ref) => bridge.readSoundFont(ref),
      readSample: (fileName) => bridge.readSample(fileName),
      readAudio: (fileName) => bridge.readAudio(fileName),
    });
    bridge.onTransportRequest((request) => {
      void this.answerRemoteTransport(request);
    });
    if (typeof bridge.onRenderRequest === 'function') {
      bridge.onRenderRequest((request) => {
        void this.answerRemoteRender(request);
      });
    }
    if (typeof window !== 'undefined') this.installKeyboard();
  }

  subscribe = (listener: (snapshot: LiveSnapshot) => void): (() => void) => {
    this.snapshotListeners.add(listener);
    return () => this.snapshotListeners.delete(listener);
  };

  getSnapshot = (): LiveSnapshot => this.snapshot;

  onError(listener: (message: string) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  private reportError(message: string): void {
    const now = Date.now();
    if (this.lastReportedError.message === message && now - this.lastReportedError.at < 1500) return;
    this.lastReportedError = { message, at: now };
    for (const listener of this.errorListeners) listener(message);
  }

  private updateSnapshot(): void {
    const ws = this.workspace;
    const song = activeSongOf(ws);
    const track = activeTrackOf(ws);
    const instrument = ws?.instruments.find((i) => i.id === track?.instrumentId);
    const nextActiveNotes: ActiveLiveNote[] = [...this.activeNotes.values()].map((n) => ({
      pitch: n.pitch,
      name: n.name,
      velocity: n.velocity,
      source: n.source === 'mouse' ? 'mouse' : n.source === 'pc' ? 'pc' : 'midi',
      heldByPedal: n.heldByPedal || this.sustain,
    }));
    const previousActive = this.snapshot.activeNotes;
    const sameActive =
      previousActive.length === nextActiveNotes.length &&
      nextActiveNotes.every((note, index) => {
        const before = previousActive[index];
        return (
          before.pitch === note.pitch &&
          before.velocity === note.velocity &&
          before.source === note.source &&
          before.heldByPedal === note.heldByPedal
        );
      });
    const activeNotes = sameActive ? previousActive : nextActiveNotes;
    this.snapshot = {
      playing: this.playing,
      recording: this.recording,
      preparing: this.preparing,
      currentBeat: Math.round(this.currentBeat() * 1000) / 1000,
      bpm: song?.bpm ?? 120,
      projectId: ws?.ui.activeProjectId ?? null,
      projectName: ws?.projects.find((p) => p.id === ws.ui.activeProjectId)?.name ?? null,
      songId: song?.id ?? null,
      songTitle: song?.title ?? null,
      trackId: track?.id ?? null,
      trackName: track?.name ?? null,
      instrumentId: instrument?.id ?? null,
      instrumentName: instrument?.name ?? null,
      activeNotes,
      midiConnected: this.midiConnected && Boolean(this.midiInput),
      midiDeviceName: this.midiConnected ? this.midiInput?.name ?? null : null,
      midiDeviceId: this.midiConnected ? this.midiInput?.id ?? null : null,
      midiDevices: this.midiDevices,
      midiError: this.midiError,
      audioReady: this.engine.isReady(),
      sustain: this.sustain,
      loopEnabled: ws?.ui.loopEnabled ?? false,
      expression: Math.round(this.expressionLevel * 100) / 100,
      pitchBend: Math.round(this.pitchBendNorm * 1000) / 1000,
      lastMidiEvent: this.lastMidiEvent,
      midiLearnActive: Boolean(this.midiLearnCallback),
      punchIn: this.punchIn,
      countInBeat: this.countInBeat,
      countInTotal: this.countInTotal,
      updatedAt: Date.now(),
    };
  }

  private emit(forcePublish = false): void {
    this.updateSnapshot();
    for (const listener of this.snapshotListeners) {
      try {
        listener(this.snapshot);
      } catch (error) {
        console.error('[studio] listener', error);
      }
    }
    const now = performance.now();
    if (forcePublish || now - this.livePublishAt > 180) {
      this.livePublishAt = now;
      this.bridge.liveUpdate(this.snapshot);
    }
  }

  private logEvent(type: string, data: Record<string, unknown> = {}): void {
    this.bridge.liveEvent({ type, timestamp: Date.now(), ...data });
  }

  private songEnd(): number {
    const song = activeSongOf(this.workspace);
    return song ? totalBeats(song) : 0;
  }

  private rawBeat(): number {
    const ctx = this.engine.getContext();
    const song = activeSongOf(this.workspace);
    if (!this.playing || !ctx || !song) return this.playheadBeat;
    const elapsed = ctx.currentTime - this.anchorCtxTime;
    return this.anchorBeat + Math.max(0, elapsed) * (song.bpm / 60);
  }

  private currentBeat(): number {
    if (!this.playing) return this.playheadBeat;
    const raw = this.rawBeat();
    const loop = this.loopState;
    const total = this.songEnd();
    if (loop.enabled && loop.end > loop.start && raw >= loop.end) {
      return loop.start + ((raw - loop.start) % (loop.end - loop.start));
    }
    if (this.recording && !loop.enabled && !this.punchIn) {
      return Math.max(0, raw);
    }
    return clamp(raw, 0, Math.max(0, total));
  }

  private computeLoop(ws: Workspace | null = this.workspace): LoopState {
    const song = activeSongOf(ws);
    if (!song) return { enabled: false, start: 0, end: 0 };
    const total = totalBeats(song);
    if (!ws?.ui.loopEnabled) return { enabled: false, start: 0, end: total };
    const barLen = beatsPerBar(song.timeSignature);
    const start = clamp((ws.ui.loopStartBar - 1) * barLen, 0, total);
    const end = clamp(ws.ui.loopEndBar * barLen, 0, total);
    if (end - start < 0.25) return { enabled: true, start: 0, end: total };
    return { enabled: true, start, end };
  }

  private resolveInstrument(ws: Workspace, instrumentId: string): Instrument {
    return ws.instruments.find((i) => i.id === instrumentId) ?? getBuiltinInstrument('synth.gran-piano')!;
  }

  // ---------------------------------------------------------------------------
  // Ciclo de vida / contexto
  // ---------------------------------------------------------------------------

  attachWorkspace(ws: Workspace, initial = false): void {
    const previous = this.workspace;
    const previousSongId = previous?.ui.activeSongId ?? null;
    const previousProjectId = previous?.ui.activeProjectId ?? null;
    const previousBpm = activeSongOf(previous)?.bpm ?? null;
    const previousAudio = activeSongOf(previous)?.audioTrack ?? null;
    const previousLoopSig = loopSignature(this.loopState);
    const rawOld = this.playing ? this.rawBeat() : this.currentBeat();
    const activeContextChanged = Boolean(
      previous &&
        (previousSongId !== ws.ui.activeSongId ||
          previousProjectId !== ws.ui.activeProjectId ||
          previous.ui.activeTrackId !== ws.ui.activeTrackId),
    );

    // Si se cambia de proyecto/canción/pista mientras se preparan los instrumentos,
    // el intento de reproducción en curso deja de ser válido y no debe arrancar después.
    if (this.preparing && activeContextChanged) {
      this.prepareToken += 1;
      this.preparing = false;
    }

    if (previous && (previousSongId !== ws.ui.activeSongId || previousProjectId !== ws.ui.activeProjectId)) {
      if (this.playing || this.recording) this.finishTransport('context', rawOld);
      this.activeNotes.forEach((entry) => this.engine.releaseLiveVoice(entry.voiceKey));
      this.activeNotes.clear();
      this.pendingNotes.clear();
      this.sustain = false;
      this.pitchBendNorm = 0;
      this.expressionLevel = 1;
      this.engine.setLivePitchBend(0);
      this.engine.setLiveExpression(1);
    }

    this.workspace = ws;
    this.engine.attachWorkspace(ws);
    if (this.playing) {
      const audio = activeSongOf(ws)?.audioTrack ?? null;
      const sameActiveFile = Boolean(audio && previousAudio && !previousAudio.muted && audio.fileName === previousAudio.fileName);
      if (!audio || audio.muted) {
        this.backingToken += 1;
        this.engine.stopBacking();
      }
      else if (sameActiveFile) this.engine.setBackingGain(audio.gain);
      else void this.startBackingAt(this.currentBeat(), this.loopState);
    }

    if (this.recording && this.recordContext) {
      const changed =
        this.recordContext.songId !== ws.ui.activeSongId ||
        this.recordContext.trackId !== ws.ui.activeTrackId ||
        this.recordContext.projectId !== ws.ui.activeProjectId;
      if (changed) this.stopRecordingInternal('contextChanged', this.currentBeat());
    }

    if (this.playing && previousSongId === ws.ui.activeSongId && previousProjectId === ws.ui.activeProjectId) {
      const newLoop = this.computeLoop(ws);
      const newBpm = activeSongOf(ws)?.bpm ?? previousBpm ?? 120;
      const tempoChanged = previousBpm !== null && newBpm !== previousBpm;
      if (tempoChanged || loopSignature(newLoop) !== previousLoopSig) {
        this.reanchorAfterWorkspace(rawOld, newLoop);
      } else {
        this.loopState = newLoop;
      }
    } else if (!this.playing) {
      this.loopState = this.computeLoop(ws);
    }

    this.emit(initial);
  }

  private reanchorAfterWorkspace(rawBeat: number, newLoop: LoopState): void {
    const ctx = this.engine.getContext();
    if (!ctx || !this.playing) return;
    this.playGeneration += 1;
    this.backingToken += 1;
    this.stopScheduledVoices();
    this.recordedLiveNotes.clear();
    this.engine.stopBacking();
    const song = activeSongOf(this.workspace);
    if (!song) {
      this.finishTransport('stop', 0);
      return;
    }
    const total = totalBeats(song);
    let target = rawBeat;
    if (newLoop.enabled && (target < newLoop.start || target >= newLoop.end)) target = newLoop.start;
    if (target >= total - 0.005) target = 0;
    target = clamp(target, 0, Math.max(0, total - 0.001));
    this.anchorBeat = target;
    this.anchorCtxTime = ctx.currentTime + 0.02;
    this.scheduledUntilBeat = target;
    this.metronomeUntilBeat = target;
    this.loopState = newLoop;
    this.playheadBeat = target;
    void this.startBackingAt(target, newLoop);
    this.scheduleTick();
  }

  async warmup(): Promise<void> {
    try {
      await this.engine.ensureContext();
      if (this.workspace) this.engine.attachWorkspace(this.workspace);
      this.emit(true);
    } catch (error) {
      this.reportError(`No se pudo iniciar el motor de audio: ${errorText(error)}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Notas en directo
  // ---------------------------------------------------------------------------

  private velocityForPc(): number {
    const curve = this.workspace?.settings.velocityCurve ?? 'linear';
    const x = 0.78;
    const shaped = curve === 'soft' ? x ** 1.45 : curve === 'hard' ? x ** 0.62 : x;
    return clamp(Math.round(shaped * 127), 1, 127);
  }

  private recordCommand(command: Command): void {
    this.recordQueue = this.recordQueue
      .then(async () => {
        const result = await this.bridge.command(command);
        if (!result.ok) this.reportError(result.error ?? 'No se pudo guardar la nota grabada.');
      })
      .catch((error) => this.reportError(`No se pudo guardar la nota grabada: ${errorText(error)}`));
  }

  private queueNoteAdd(note: { id: string; pitch: number; startBeat: number; durationBeats: number; velocity: number }, ctxIds: RecordContext): void {
    this.recordCommand({
      type: 'note.add',
      projectId: ctxIds.projectId,
      songId: ctxIds.songId,
      trackId: ctxIds.trackId,
      note,
    });
  }

  private queueNoteDuration(pending: PendingNote, durationBeats: number): void {
    this.recordCommand({
      type: 'note.update',
      projectId: pending.context.projectId,
      songId: pending.context.songId,
      trackId: pending.context.trackId,
      noteId: pending.id,
      patch: { durationBeats },
    });
  }

  noteOn(pitch: number, velocity: number, source: InputSource): void {
    const ws = this.workspace;
    const song = activeSongOf(ws);
    const track = activeTrackOf(ws);
    if (!ws || !song || !track) return;
    const safePitch = clamp(Math.round(pitch), 0, 127);
    const safeVelocity = clamp(Math.round(velocity), 1, 127);
    const key = `${source}:${safePitch}`;
    const previous = this.activeNotes.get(key);
    if (previous) {
      this.finalizePendingKey(key);
      this.engine.releaseLiveVoice(previous.voiceKey);
      this.activeNotes.delete(key);
    }
    const voiceKey = uid('voice');
    const entry: ActiveEntry = {
      pitch: safePitch,
      name: midiToName(safePitch),
      velocity: safeVelocity,
      source,
      heldByPedal: false,
      voiceKey,
    };
    this.activeNotes.set(key, entry);

    if (this.recording && this.recordContext && !this.pendingNotes.has(key)) {
      const raw = this.currentBeat();
      const grid = quantizeGrid(ws.settings.recordQuantize);
      const startBeat = grid ? quantize(raw, grid, 'round') : Math.max(0, Math.round(raw * 10000) / 10000);
      const punchEndBeat = this.punchIn ? this.punchIn.endBar * beatsPerBar(song.timeSignature) : Infinity;
      const loopEndBeat = this.loopState.enabled ? this.loopState.end : Infinity;
      // La cuantización no debe sacar una nota del rango de punch-in ni del bucle activo.
      if (startBeat < Math.min(punchEndBeat, loopEndBeat) - 1e-5) {
        const initialDuration = grid || 0.25;
        const pending: PendingNote = {
          id: uid('n'),
          startBeat,
          rawStart: raw,
          pitch: safePitch,
          velocity: safeVelocity,
          context: { ...this.recordContext },
        };
        this.pendingNotes.set(key, pending);
        this.queueNoteAdd(
          { id: pending.id, pitch: safePitch, startBeat, durationBeats: initialDuration, velocity: safeVelocity },
          pending.context,
        );
        // Si el inicio cuantizado cae por delante del horizonte ya programado,
        // el tick no debe volver a disparar la nota que acaba de sonar en vivo.
        if (startBeat >= this.scheduledUntilBeat - 1e-5) this.recordedLiveNotes.add(pending.id);
      }
    }

    this.logEvent('noteOn', {
      pitch: safePitch,
      name: entry.name,
      velocity: safeVelocity,
      source,
      beat: Math.round(this.currentBeat() * 1000) / 1000,
    });
    this.emit(true);
    const instrument = this.resolveInstrument(ws, track.instrumentId);
    void this.engine
      .startLiveVoice(voiceKey, instrument, track.id, safePitch, safeVelocity)
      .catch((error) => this.reportError(`No se pudo reproducir «${instrument.name}»: ${errorText(error)}`));
  }

  private finalizePendingKey(key: string, atBeat?: number): void {
    const pending = this.pendingNotes.get(key);
    if (!pending) return;
    this.pendingNotes.delete(key);
    const rawEnd = Math.max(atBeat ?? this.currentBeat(), pending.rawStart + 0.01);
    const grid = quantizeGrid(this.workspace?.settings.recordQuantize ?? 'off');
    let duration: number;
    if (grid > 0) {
      const endAbs = Math.max(pending.startBeat + grid, quantize(rawEnd, grid, 'round'));
      duration = Math.max(grid, endAbs - pending.startBeat);
    } else {
      duration = Math.max(0.04, rawEnd - pending.rawStart);
    }
    duration = Math.max(0.02, Math.round(duration * 10000) / 10000);
    this.queueNoteDuration(pending, duration);
  }

  private finalizePending(atBeat?: number): void {
    for (const key of [...this.pendingNotes.keys()]) this.finalizePendingKey(key, atBeat);
  }

  noteOff(pitch: number, source: InputSource): void {
    const key = `${source}:${pitch}`;
    const entry = this.activeNotes.get(key);
    if (!entry) return;
    this.finalizePendingKey(key);
    if (this.sustain) {
      entry.heldByPedal = true;
    } else {
      this.engine.releaseLiveVoice(entry.voiceKey);
      this.activeNotes.delete(key);
    }
    this.logEvent('noteOff', {
      pitch: entry.pitch,
      name: entry.name,
      source,
      beat: Math.round(this.currentBeat() * 1000) / 1000,
      heldByPedal: entry.heldByPedal,
    });
    this.emit(true);
  }

  setSustain(on: boolean): void {
    if (this.sustain === on) return;
    this.sustain = on;
    if (!on) {
      for (const [key, entry] of [...this.activeNotes.entries()]) {
        if (entry.heldByPedal) {
          this.engine.releaseLiveVoice(entry.voiceKey);
          this.activeNotes.delete(key);
        }
      }
    }
    this.logEvent('control.sustain', { value: on });
    this.emit(true);
  }

  /** Libera las notas mantenidas con el ratón (p. ej. al salir del Estudio con el pedal activo). */
  releaseMouseNotes(): void {
    let changed = false;
    for (const [key, entry] of [...this.activeNotes.entries()]) {
      if (entry.source !== 'mouse') continue;
      this.finalizePendingKey(key);
      this.engine.releaseLiveVoice(entry.voiceKey);
      this.activeNotes.delete(key);
      changed = true;
    }
    if (changed) this.emit(true);
  }

  private releaseSourceNotes(source: 'midi' | 'pc', force = false): void {
    for (const [key, entry] of [...this.activeNotes.entries()]) {
      if (entry.source !== source) continue;
      if (force) {
        this.finalizePendingKey(key);
        this.engine.releaseLiveVoice(entry.voiceKey);
        this.activeNotes.delete(key);
      } else {
        this.noteOff(entry.pitch, source);
      }
    }
    if (source === 'midi' && force) {
      this.sustain = false;
      for (const [key, entry] of [...this.activeNotes.entries()]) {
        if (entry.heldByPedal) {
          this.finalizePendingKey(key);
          this.engine.releaseLiveVoice(entry.voiceKey);
          this.activeNotes.delete(key);
        }
      }
      this.pitchBendNorm = 0;
      this.expressionLevel = 1;
      this.engine.setLivePitchBend(0);
      this.engine.setLiveExpression(1);
    }
    this.emit(true);
  }

  // ---------------------------------------------------------------------------
  // Transporte y grabación
  // ---------------------------------------------------------------------------

  private clearSchedulerTimers(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.rafHandle !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafHandle);
    }
    this.rafHandle = null;
  }

  private stopScheduledVoices(): void {
    for (const entry of this.scheduledVoices) entry.handle.hardStop();
    this.scheduledVoices = [];
  }

  private pruneScheduled(now: number): void {
    if (this.scheduledVoices.length === 0) return;
    this.scheduledVoices = this.scheduledVoices.filter((entry) => {
      if (entry.endsAt < now) {
        entry.handle.hardStop();
        return false;
      }
      return true;
    });
  }

  private scheduleTick(): void {
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    this.schedulerTimer = setInterval(() => this.tick(), TICK_MS);
  }

  private startAnimation(): void {
    if (typeof requestAnimationFrame !== 'function') return;
    if (this.rafHandle !== null) cancelAnimationFrame(this.rafHandle);
    this.lastRafTime = 0;
    const frame = (time: number) => {
      this.rafHandle = null;
      if (!this.playing) return;
      if (time - this.lastRafTime >= 28) {
        this.lastRafTime = time;
        this.emit(false);
      }
      this.rafHandle = requestAnimationFrame(frame);
    };
    this.rafHandle = requestAnimationFrame(frame);
  }

  private armRecordingInternal(): boolean {
    const ws = this.workspace;
    const song = activeSongOf(ws);
    const track = activeTrackOf(ws);
    if (!ws || !song || !track || !ws.ui.activeProjectId) return false;
    this.recording = true;
    this.recordContext = { projectId: ws.ui.activeProjectId, songId: song.id, trackId: track.id };
    this.logEvent('recording.start', {
      projectId: ws.ui.activeProjectId,
      songId: song.id,
      trackId: track.id,
      trackName: track.name,
      beat: Math.round(this.currentBeat() * 1000) / 1000,
      quantize: ws.settings.recordQuantize,
    });
    return true;
  }

  private stopRecordingInternal(reason: string, atBeat?: number): void {
    if (!this.recording) return;
    this.finalizePending(atBeat ?? this.currentBeat());
    const context = this.recordContext;
    this.recording = false;
    this.recordContext = null;
    this.punchIn = null;
    this.logEvent('recording.stop', {
      reason,
      beat: Math.round((atBeat ?? this.currentBeat()) * 1000) / 1000,
      projectId: context?.projectId,
      songId: context?.songId,
      trackId: context?.trackId,
    });
  }

  private clearCountInTimers(): void {
    for (const id of this.countInTimers) window.clearTimeout(id);
    this.countInTimers = [];
    this.countInBeat = null;
  }

  private finishTransport(kind: StopKind, atBeat: number): void {
    // Invalida cualquier play() o cuenta atrás que siga esperando.
    this.prepareToken += 1;
    this.preparing = false;
    this.clearCountInTimers();
    this.autoExpandPending = false;
    if (this.recording) {
      this.stopRecordingInternal(kind === 'finish' ? 'end' : kind, atBeat);
    }
    this.punchIn = null;
    const wasPlaying = this.playing;
    this.playing = false;
    this.playGeneration += 1;
    this.backingToken += 1;
    this.clearSchedulerTimers();
    this.stopScheduledVoices();
    this.recordedLiveNotes.clear();
    this.engine.stopBacking();
    this.anchorBeat = 0;
    this.anchorCtxTime = 0;
    this.scheduledUntilBeat = 0;
    this.metronomeUntilBeat = 0;
    if (kind === 'pause') {
      this.playheadBeat = clamp(atBeat, 0, Math.max(0, this.songEnd()));
      if (wasPlaying) this.logEvent('transport.pause', { beat: Math.round(this.playheadBeat * 1000) / 1000 });
    } else {
      this.playheadBeat = 0;
      if (kind === 'finish') this.logEvent('transport.stop', { beat: 0, reason: 'end' });
      else if (wasPlaying || kind === 'context') this.logEvent('transport.stop', { beat: 0, reason: kind });
    }
    this.emit(true);
  }

  async pause(): Promise<void> {
    if (this.preparing && !this.playing) {
      this.finishTransport('stop', this.playheadBeat);
      return;
    }
    if (!this.playing) return;
    this.finishTransport('pause', this.currentBeat());
    await Promise.resolve();
  }

  async stop(): Promise<void> {
    const atBeat = this.playing ? this.currentBeat() : this.playheadBeat;
    const wasIdle = !this.playing && !this.recording;
    this.finishTransport('stop', atBeat);
    if (wasIdle) {
      this.playheadBeat = 0;
      this.emit(true);
    }
  }

  async togglePlay(): Promise<void> {
    if (this.preparing) {
      this.finishTransport('stop', this.playheadBeat);
      return;
    }
    if (this.playing) await this.pause();
    else await this.play(false);
  }

  async play(record = false): Promise<void> {
    if (this.preparing) return;
    if (this.playing) {
      if (record) this.beginRecording();
      return;
    }
    const ws = this.workspace;
    const song = activeSongOf(ws);
    const track = activeTrackOf(ws);
    if (!ws || !song || !track) {
      this.reportError('Elige un proyecto, una canción y una pista antes de reproducir.');
      return;
    }
    const attempt = ++this.prepareToken;
    const isCurrent = () => this.prepareToken === attempt;
    this.preparing = true;
    this.emit(true);
    try {
      const ctx = await this.engine.ensureContext();
      if (!isCurrent()) return;
      this.engine.attachWorkspace(ws);
      const instrumentMap = new Map<string, Instrument>();
      for (const tr of song.tracks) instrumentMap.set(tr.instrumentId, this.resolveInstrument(ws, tr.instrumentId));
      await Promise.all([...instrumentMap.values()].map((instrument) => this.engine.prepareInstrument(instrument)));
      if (!isCurrent()) return;
      if (song.audioTrack && !song.audioTrack.muted) {
        await this.engine.loadAudioBuffer(song.audioTrack.fileName).catch((error) => {
          this.reportError(`No se pudo cargar el audio de acompañamiento: ${errorText(error)}`);
        });
      }
      if (!isCurrent() || this.engine.getContext() !== ctx) return;
      const total = totalBeats(song);
      const loop = this.computeLoop(ws);
      this.loopState = loop;
      let start = this.playheadBeat;
      if (start >= total - 0.01) start = 0;
      if (loop.enabled && (start < loop.start || start >= loop.end - 0.001)) start = loop.start;
      const now = ctx.currentTime;
      this.anchorBeat = start;
      this.anchorCtxTime = now + 0.06;
      this.scheduledUntilBeat = start;
      this.metronomeUntilBeat = start;
      this.scheduledVoices = [];
      this.playGeneration += 1;
      this.playing = true;
      this.preparing = false;
      this.recordContext = null;
      if (record) this.armRecordingInternal();
      void this.startBackingAt(start, loop);
      this.logEvent('transport.play', { songId: song.id, beat: start, bpm: song.bpm, recording: record });
      this.scheduleTick();
      this.startAnimation();
      this.emit(true);
      this.tick();
    } catch (error) {
      if (!isCurrent()) return;
      this.preparing = false;
      this.playing = false;
      this.punchIn = null;
      this.stopScheduledVoices();
      this.clearSchedulerTimers();
      this.engine.stopBacking();
      this.reportError(`No se pudo iniciar la reproducción: ${errorText(error)}`);
      this.emit(true);
    } finally {
      if (isCurrent() && this.preparing) {
        this.preparing = false;
        this.emit(true);
      }
    }
  }

  private async startBackingAt(startBeat: number, loop: LoopState): Promise<void> {
    const token = ++this.backingToken;
    const ws = this.workspace;
    const song = activeSongOf(ws);
    const audio = song?.audioTrack;
    if (!song || !audio || audio.muted) {
      this.engine.stopBacking();
      return;
    }
    try {
      const buffer = await this.engine.loadAudioBuffer(audio.fileName);
      if (token !== this.backingToken || !this.playing) return;
      const spb = 60 / song.bpm;
      const offset = Math.max(0, startBeat * spb);
      const loopRange = loop.enabled ? { start: loop.start * spb, end: loop.end * spb } : undefined;
      this.engine.startBackingBuffer(buffer, this.anchorCtxTime, offset, audio.gain, loopRange);
    } catch (error) {
      this.reportError(`No se pudo reproducir el audio de acompañamiento: ${errorText(error)}`);
    }
  }

  private tick(): void {
    if (!this.playing) return;
    const ctx = this.engine.getContext();
    const ws = this.workspace;
    const song = activeSongOf(ws);
    if (!ctx || !ws || !song) return;
    const spb = 60 / song.bpm;
    const total = totalBeats(song);
    const barLen = beatsPerBar(song.timeSignature);
    const loop = this.loopState;
    let raw = this.anchorBeat + Math.max(0, ctx.currentTime - this.anchorCtxTime) / spb;

    if (this.punchIn && this.recording) {
      const punchEndBeat = this.punchIn.endBar * barLen;
      if (raw >= punchEndBeat - 0.004) {
        const restartBeat = (this.punchIn.startBar - 1) * barLen;
        this.stopRecordingInternal('punchInEnd', punchEndBeat);
        this.punchIn = null;
        this.finishTransport('pause', restartBeat);
        return;
      }
    }

    if (loop.enabled && raw >= loop.end && loop.end > loop.start) {
      this.finalizePending(loop.end);
      const length = loop.end - loop.start;
      const over = raw - loop.end;
      const cycles = Math.floor(over / length);
      const newBeat = loop.start + (over - cycles * length);
      const wrapTime = ctx.currentTime - (newBeat - loop.start) * spb;
      this.playGeneration += 1;
      this.backingToken += 1;
      this.stopScheduledVoices();
      this.recordedLiveNotes.clear();
      this.engine.stopBacking();
      this.anchorBeat = loop.start;
      this.anchorCtxTime = wrapTime;
      // Reprogramar desde el inicio del bucle para no perder las notas, SFX y
      // clics del downbeat; el lookahead los recoloca en ahora + margen.
      this.scheduledUntilBeat = loop.start;
      this.metronomeUntilBeat = loop.start;
      raw = newBeat;
      this.playheadBeat = loop.start;
      this.logEvent('transport.loop', { beat: Math.round(newBeat * 1000) / 1000 });
      void this.startBackingAt(newBeat, loop);
    }

    if (!loop.enabled && this.recording && !this.punchIn) {
      // Grabación continua en libro: amplía el libro automáticamente antes de llegar al final
      // para que nunca corte la interpretación hasta que el músico pulse Parar.
      if (raw >= total - barLen && !this.autoExpandPending && song.measures < 512 && ws.ui.activeProjectId) {
        this.autoExpandPending = true;
        const nextMeasures = Math.min(512, song.measures + 4);
        void this.bridge
          .command({
            type: 'song.update',
            projectId: ws.ui.activeProjectId,
            songId: song.id,
            patch: { measures: nextMeasures },
          })
          .finally(() => {
            this.autoExpandPending = false;
          });
      }
    } else if (!loop.enabled && raw >= total) {
      this.finishTransport('finish', total);
      return;
    }

    const now = ctx.currentTime;
    const horizon =
      this.recording && !loop.enabled && !this.punchIn
        ? raw + LOOKAHEAD_SECONDS / spb
        : Math.min(raw + LOOKAHEAD_SECONDS / spb, loop.enabled ? loop.end : total);
    if (horizon > this.scheduledUntilBeat + 1e-4) {
      const from = this.scheduledUntilBeat;
      const to = horizon;
      const gen = this.playGeneration;
      for (const track of song.tracks) {
        const instrument = this.resolveInstrument(ws, track.instrumentId);
        for (const note of effectiveTrackNotes(song, track.id)) {
          if (note.startBeat < from - 1e-5 || note.startBeat >= to - 1e-5) continue;
          if (this.recordedLiveNotes.delete(note.id)) continue;
          const when = this.anchorCtxTime + (note.startBeat - this.anchorBeat) * spb;
          const endTime = when + Math.max(0.02, note.durationBeats * spb);
          if (endTime <= now + 0.015) continue;
          const startAt = Math.max(when, now + 0.004);
          const duration = Math.max(0.02, endTime - startAt);
          void this.engine
            .scheduleVoice(instrument, track.id, note.pitch, note.velocity, startAt, duration, note.fxPresetId)
            .then((handle) => {
              if (!handle) return;
              if (this.playing && this.playGeneration === gen) {
                this.scheduledVoices.push({ handle, endsAt: startAt + duration + 6 });
              } else {
                handle.hardStop();
              }
            })
            .catch((error) => this.reportError(`No se pudo programar una nota: ${errorText(error)}`));
        }
      }
      // Canal aparte de golpes, impactos y efectos SFX.
      const sfxGen = this.playGeneration;
      for (const hit of song.fxHits ?? []) {
        if (hit.startBeat < from - 1e-5 || hit.startBeat >= to - 1e-5) continue;
        const when = this.anchorCtxTime + (hit.startBeat - this.anchorBeat) * spb;
        if (when < now - 0.12) continue;
        const durationSec = Math.max(0.15, hit.durationBeats * spb);
        const startAt = Math.max(when, now + 0.004);
        void this.engine
          .triggerSfxHit(hit.sfxId, {
            when: startAt,
            durationSec,
            velocity: hit.velocity,
            pan: hit.pan,
            fxPresetId: hit.fxPresetId,
          })
          .then((handle) => {
            if (!handle) return;
            if (this.playing && this.playGeneration === sfxGen) {
              this.scheduledVoices.push({ handle, endsAt: startAt + durationSec + 1.5 });
            } else {
              handle.hardStop();
            }
          })
          .catch(() => undefined);
      }
      this.scheduledUntilBeat = to;
    }

    if (ws.settings.metronome) {
      const unit = 4 / song.timeSignature.denominator;
      const startIndex = Math.ceil((this.metronomeUntilBeat - 1e-6) / unit);
      const endIndex = Math.ceil((horizon - 1e-6) / unit);
      for (let index = startIndex; index < endIndex; index++) {
        const beat = index * unit;
        const when = this.anchorCtxTime + (beat - this.anchorBeat) * spb;
        if (when < now - 0.08) continue;
        const accent = ((index % song.timeSignature.numerator) + song.timeSignature.numerator) % song.timeSignature.numerator === 0;
        this.engine.scheduleClick(when, accent);
      }
      this.metronomeUntilBeat = Math.max(this.metronomeUntilBeat, horizon);
    } else {
      this.metronomeUntilBeat = horizon;
    }

    this.pruneScheduled(now);
    // La UI se refresca una vez por frame con el rAF de startAnimation.
    // Emitir también aquí duplicaba notificaciones cada 24 ms.
  }

  beginRecording(): void {
    if (this.recording) return;
    if (!this.armRecordingInternal()) {
      this.reportError('No hay una pista activa donde grabar.');
      return;
    }
    this.emit(true);
  }

  stopRecordingOnly(): void {
    if (!this.recording) return;
    this.stopRecordingInternal('manual', this.currentBeat());
    this.emit(true);
  }

  async toggleRecord(): Promise<void> {
    if (this.recording) {
      this.punchIn = null;
      this.stopRecordingOnly();
      return;
    }
    if (!this.playing) {
      await this.play(true);
    } else {
      this.beginRecording();
    }
  }

  /** Reproduce únicamente un trozo de compases (activando el bucle en ese tramo). */
  async playRange(startBar: number, endBar: number): Promise<void> {
    const ws = this.workspace;
    const song = activeSongOf(ws);
    if (!ws || !song) return;
    const maxBars = Math.max(1, song.measures);
    const s = clamp(Math.round(startBar), 1, maxBars);
    const e = clamp(Math.round(endBar), s, maxBars);
    const barLen = beatsPerBar(song.timeSignature);
    await this.stop();
    const range = await this.bridge.command({ type: 'ui.set', patch: { loopEnabled: true, loopStartBar: s, loopEndBar: e } });
    if (!range.ok) {
      this.reportError(range.error ?? 'No se pudo activar el rango de reproducción.');
      return;
    }
    this.playheadBeat = (s - 1) * barLen;
    await this.play(false);
  }

  /**
   * Inicia una grabación con cuenta atrás de metrónomo (por defecto 3 pulsos: 3, 2, 1)
   * y sigue escribiendo en la partitura hasta que el usuario pulse Parar (o termine el trozo si es retoma).
   */
  async startRecordingWithCountIn(options?: {
    countInBeats?: number;
    startBeat?: number;
    enableMetronome?: boolean;
    punchIn?: { startBar: number; endBar: number; replace: boolean };
  }): Promise<void> {
    const countBeats = clamp(Math.round(options?.countInBeats ?? 3), 0, 8);
    if (this.playing || this.recording || this.preparing || this.countInBeat !== null) {
      await this.stop();
    }
    const ws = this.workspace;
    const song = activeSongOf(ws);
    const track = activeTrackOf(ws);
    if (!ws || !song || !track || !ws.ui.activeProjectId) {
      this.reportError('Elige un proyecto, una canción y una pista antes de grabar.');
      return;
    }

    if (options?.enableMetronome && !ws.settings.metronome) {
      await this.bridge.command({ type: 'settings.update', patch: { metronome: true } });
    }
    if (options?.punchIn && ws.ui.loopEnabled) {
      await this.bridge.command({ type: 'ui.set', patch: { loopEnabled: false } });
    }

    const barLen = beatsPerBar(song.timeSignature);
    const maxBars = Math.max(1, song.measures);
    let targetStartBeat = options?.startBeat ?? this.playheadBeat;
    let activePunch: { startBar: number; endBar: number; replace: boolean } | null = null;
    if (options?.punchIn) {
      const s = clamp(Math.round(options.punchIn.startBar), 1, maxBars);
      const e = clamp(Math.round(options.punchIn.endBar), s, maxBars);
      targetStartBeat = (s - 1) * barLen;
      activePunch = { startBar: s, endBar: e, replace: options.punchIn.replace };
    }

    const attempt = ++this.prepareToken;
    const isCurrent = () => this.prepareToken === attempt;
    this.preparing = true;
    this.playheadBeat = Math.max(0, targetStartBeat);
    this.emit(true);

    try {
      const ctx = await this.engine.ensureContext();
      if (!isCurrent()) return;
      const latestWs = this.workspace ?? ws;
      const latestSong = activeSongOf(latestWs) ?? song;
      this.engine.attachWorkspace(latestWs);
      const instrumentMap = new Map<string, Instrument>();
      for (const tr of latestSong.tracks) instrumentMap.set(tr.instrumentId, this.resolveInstrument(latestWs, tr.instrumentId));
      await Promise.all([...instrumentMap.values()].map((instrument) => this.engine.prepareInstrument(instrument)));
      if (!isCurrent()) return;

      if (countBeats <= 0) {
        this.preparing = false;
        if (activePunch?.replace && ws.ui.activeProjectId) {
          await this.bridge.command({
            type: 'note.deleteRange',
            projectId: ws.ui.activeProjectId,
            songId: song.id,
            trackId: track.id,
            startBeat: (activePunch.startBar - 1) * barLen,
            endBeat: activePunch.endBar * barLen,
          });
        }
        this.punchIn = activePunch;
        await this.play(true);
        return;
      }

      const spb = 60 / clamp(latestSong.bpm, 30, 300);
      const t0 = ctx.currentTime + 0.06;
      const startCtxTime = t0 + countBeats * spb;
      this.countInTotal = countBeats;
      this.countInBeat = countBeats;
      this.emit(true);
      this.logEvent('recording.countIn', { beats: countBeats, bpm: latestSong.bpm, startBeat: targetStartBeat });

      // Programar clics de metrónomo precisos en Web Audio: 3 (acento), 2, 1.
      for (let i = 0; i < countBeats; i++) {
        this.engine.scheduleClick(t0 + i * spb, i === 0);
        const remaining = countBeats - i;
        const delayMs = Math.max(0, Math.round((t0 + i * spb - ctx.currentTime) * 1000));
        if (i > 0) {
          const timer = window.setTimeout(() => {
            if (!isCurrent()) return;
            this.countInBeat = remaining;
            this.emit(true);
          }, delayMs);
          this.countInTimers.push(timer);
        }
      }

      const launchMs = Math.max(0, Math.round((startCtxTime - ctx.currentTime - 0.02) * 1000));
      const launchTimer = window.setTimeout(() => {
        if (!isCurrent()) return;
        this.clearCountInTimers();
        const curWs = this.workspace;
        const curSong = activeSongOf(curWs);
        const curTrack = activeTrackOf(curWs);
        if (!curWs || !curSong || !curTrack || this.engine.getContext() !== ctx) {
          this.preparing = false;
          this.emit(true);
          return;
        }
        if (activePunch?.replace && curWs.ui.activeProjectId) {
          const curBarLen = beatsPerBar(curSong.timeSignature);
          void this.bridge.command({
            type: 'note.deleteRange',
            projectId: curWs.ui.activeProjectId,
            songId: curSong.id,
            trackId: curTrack.id,
            startBeat: (activePunch.startBar - 1) * curBarLen,
            endBeat: activePunch.endBar * curBarLen,
          });
        }
        const loop = this.computeLoop(curWs);
        this.loopState = loop;
        const start = Math.max(0, targetStartBeat);
        this.anchorBeat = start;
        this.anchorCtxTime = Math.max(startCtxTime, ctx.currentTime + 0.01);
        this.scheduledUntilBeat = start;
        this.metronomeUntilBeat = start;
        this.scheduledVoices = [];
        this.playGeneration += 1;
        this.playing = true;
        this.preparing = false;
        this.punchIn = activePunch;
        this.recordContext = null;
        this.armRecordingInternal();
        void this.startBackingAt(start, loop);
        this.logEvent('transport.play', { songId: curSong.id, beat: start, bpm: curSong.bpm, recording: true, countIn: countBeats });
        this.scheduleTick();
        this.startAnimation();
        this.emit(true);
        this.tick();
      }, launchMs);
      this.countInTimers.push(launchTimer);
    } catch (error) {
      if (!isCurrent()) return;
      this.clearCountInTimers();
      this.preparing = false;
      this.playing = false;
      this.punchIn = null;
      this.reportError(`No se pudo iniciar la cuenta atrás de grabación: ${errorText(error)}`);
      this.emit(true);
    }
  }

  /**
   * Retoma / Punch-in: vuelve a tocar y grabar únicamente el trozo [startBar..endBar].
   * Si `replace` es true, borra las notas previas de ese trozo antes de grabar.
   */
  async punchInRecord(startBar: number, endBar: number, replace = true, countInBeats = 0): Promise<void> {
    if (countInBeats > 0) {
      await this.startRecordingWithCountIn({
        countInBeats,
        enableMetronome: true,
        punchIn: { startBar, endBar, replace },
      });
      return;
    }
    const ws = this.workspace;
    const song = activeSongOf(ws);
    const track = activeTrackOf(ws);
    if (!ws || !song || !track || !ws.ui.activeProjectId) return;
    const maxBars = Math.max(1, song.measures);
    const s = clamp(Math.round(startBar), 1, maxBars);
    const e = clamp(Math.round(endBar), s, maxBars);
    const barLen = beatsPerBar(song.timeSignature);
    const startBeat = (s - 1) * barLen;
    const endBeat = e * barLen;
    await this.stop();
    if (replace) {
      const cleared = await this.bridge.command({
        type: 'note.deleteRange',
        projectId: ws.ui.activeProjectId,
        songId: song.id,
        trackId: track.id,
        startBeat,
        endBeat,
      });
      if (!cleared.ok) {
        this.reportError(cleared.error ?? 'No se pudo limpiar el rango para punch-in.');
        return;
      }
    }
    if (ws.ui.loopEnabled) {
      const loopOff = await this.bridge.command({ type: 'ui.set', patch: { loopEnabled: false } });
      if (!loopOff.ok) {
        this.reportError(loopOff.error ?? 'No se pudo desactivar el bucle para punch-in.');
        return;
      }
    }
    this.playheadBeat = startBeat;
    this.punchIn = { startBar: s, endBar: e, replace };
    await this.play(true);
  }

  /** Dispara un golpe/efecto de SFX en vivo (y lo graba en el canal FX si REC está activo). */
  async previewSfxHit(sfxId: string, fxPresetId?: string | null): Promise<void> {
    const def = getSfxDefinition(sfxId);
    const song = activeSongOf(this.workspace);
    const spb = song ? 60 / song.bpm : 0.5;
    const durationBeats = def?.defaultDurationBeats ?? 1;
    await this.engine.previewSfxHit(sfxId, {
      durationSec: Math.max(0.2, durationBeats * spb),
      velocity: 112,
      fxPresetId,
    });
    if (this.recording && this.recordContext && song) {
      const grid = quantizeGrid(this.workspace?.settings.recordQuantize ?? '1/16');
      const raw = this.currentBeat();
      const startBeat = grid ? quantize(raw, grid, 'round') : Math.max(0, Math.round(raw * 1000) / 1000);
      this.recordCommand({
        type: 'fxhit.add',
        projectId: this.recordContext.projectId,
        songId: this.recordContext.songId,
        hit: {
          id: uid('fxh'),
          sfxId,
          startBeat,
          durationBeats,
          velocity: 112,
          pan: 0,
          fxPresetId: fxPresetId ?? null,
        },
      });
    }
  }

  seek(beat: number): void {
    const ws = this.workspace;
    const song = activeSongOf(ws);
    if (!song) return;
    const total = totalBeats(song);
    let target = clamp(Number.isFinite(beat) ? beat : 0, 0, Math.max(0, total));
    if (this.recording) this.stopRecordingInternal('seek', this.currentBeat());
    if (!this.playing) {
      this.playheadBeat = target;
      this.logEvent('transport.seek', { beat: Math.round(target * 1000) / 1000, songId: song.id });
      this.emit(true);
      return;
    }
    const ctx = this.engine.getContext();
    if (!ctx) return;
    const loop = this.loopState;
    if (loop.enabled && (target < loop.start || target >= loop.end)) target = loop.start;
    this.playGeneration += 1;
    this.backingToken += 1;
    this.stopScheduledVoices();
    this.engine.stopBacking();
    this.anchorBeat = target;
    this.anchorCtxTime = ctx.currentTime + 0.02;
    this.scheduledUntilBeat = target;
    this.metronomeUntilBeat = target;
    this.playheadBeat = target;
    void this.startBackingAt(target, loop);
    this.logEvent('transport.seek', { beat: Math.round(target * 1000) / 1000, songId: song.id });
    this.emit(true);
    this.tick();
  }

  async toggleLoop(): Promise<boolean> {
    const ws = this.workspace;
    if (!ws) return false;
    const enabled = !ws.ui.loopEnabled;
    try {
      const result = await this.bridge.command({ type: 'ui.set', patch: { loopEnabled: enabled } });
      if (!result.ok) {
        this.reportError(result.error ?? 'No se pudo cambiar el bucle.');
        return false;
      }
      this.logEvent('loop.toggle', { enabled });
      return true;
    } catch (error) {
      this.reportError(`No se pudo cambiar el bucle: ${errorText(error)}`);
      return false;
    }
  }

  private async answerRemoteTransport(request: TransportRequest): Promise<void> {
    let error: string | undefined;
    let ack: TransportAck;
    try {
      switch (request.action) {
        case 'play':
          if (!this.playing) await this.play(false);
          break;
        case 'pause':
          await this.pause();
          break;
        case 'stop':
          await this.stop();
          break;
        case 'record':
          if (!this.recording) {
            if (!this.playing) await this.play(true);
            else this.beginRecording();
          }
          break;
        case 'stop_record':
          this.stopRecordingOnly();
          break;
        case 'seek':
          this.seek(request.beat ?? 0);
          break;
        case 'toggle_loop':
          if (!(await this.toggleLoop())) {
            // toggleLoop ya avisa del error concreto; evita un ack ok:true falso.
            error = 'No se pudo cambiar el bucle.';
          }
          break;
        default:
          error = 'Acción de transporte desconocida.';
      }
      if (!error && request.action === 'play' && !this.playing) error = 'No se pudo iniciar la reproducción.';
      if (!error && request.action === 'record' && (!this.recording || !this.playing)) {
        error = 'No se pudo iniciar la grabación.';
      }
    } catch (err) {
      error = errorText(err);
    }
    this.updateSnapshot();
    ack = { id: request.id, ok: !error, error, state: this.snapshot };
    this.bridge.transportAck(ack);
  }

  // ---------------------------------------------------------------------------
  // MIDI / teclado del ordenador
  // ---------------------------------------------------------------------------

  async initMidi(preferredId: string | null, autoConnect: boolean): Promise<void> {
    this.midiAutoConnect = autoConnect;
    if (preferredId !== null) this.preferredMidiId = preferredId;
    if (this.midiAccess) {
      await this.refreshMidiDevices();
      if (preferredId && this.midiAccess.inputs.has(preferredId)) await this.selectMidiInput(preferredId);
      this.emit(true);
      return;
    }
    if (this.midiInitPromise) {
      await this.midiInitPromise;
      return;
    }
    if (typeof navigator === 'undefined' || typeof navigator.requestMIDIAccess !== 'function') {
      this.midiError = 'Web MIDI no está disponible en este entorno. Puedes tocar con el teclado del ordenador o el ratón.';
      this.emit(true);
      return;
    }
    this.midiError = null;
    const task = (async () => {
      try {
        const access = await navigator.requestMIDIAccess({ sysex: true }).catch(() => navigator.requestMIDIAccess({ sysex: false }));
        this.midiAccess = access;
        access.onstatechange = () => {
          void this.refreshMidiDevices();
        };
        await this.refreshMidiDevices();
        if (preferredId && access.inputs.has(preferredId)) {
          await this.selectMidiInput(preferredId);
        }
      } catch (error) {
        this.midiAccess = null;
        this.midiInitPromise = null;
        this.midiError = `No se pudo acceder al MIDI: ${errorText(error)}. Comprueba el cable USB y vuelve a intentarlo.`;
        this.reportError(this.midiError);
      }
    })();
    this.midiInitPromise = task;
    await task;
    if (!this.midiError) this.midiInitPromise = null;
    this.emit(true);
  }

  private buildMidiDeviceList(): MidiDeviceInfo[] {
    if (!this.midiAccess) return [];
    const devices: MidiDeviceInfo[] = [];
    this.midiAccess.inputs.forEach((input) => {
      devices.push({
        id: input.id,
        name: input.name || 'Controlador MIDI',
        manufacturer: input.manufacturer || '',
        connected: input.state === 'connected',
      });
    });
    return devices;
  }

  async refreshMidiDevices(): Promise<void> {
    if (!this.midiAccess) return;
    this.midiDevices = this.buildMidiDeviceList();
    if (this.midiInput && !this.midiAccess.inputs.has(this.midiInput.id)) {
      const old = this.midiInput;
      try {
        old.onmidimessage = null;
      } catch {
        // El puerto ya no existe.
      }
      this.midiInput = null;
      this.midiConnected = false;
      this.releaseSourceNotes('midi', true);
      this.reportError(`Se desconectó «${old.name || 'el teclado MIDI'}».`);
    }
    if (!this.midiInput) {
      if (this.midiAutoConnect) {
        const preferred = this.preferredMidiId ? this.midiDevices.find((d) => d.id === this.preferredMidiId) : undefined;
        const nektar = this.midiDevices.find((d) => /nektar|se[\s_-]?(49|61)|impact|gx[\s_-]?49/i.test(d.name));
        const target = preferred ?? nektar ?? this.midiDevices.find((d) => d.connected) ?? this.midiDevices[0];
        if (target) await this.selectMidiInput(target.id, false);
      }
    }
    this.emit(true);
  }

  async selectMidiInput(id: string | null, announce = true): Promise<void> {
    const token = ++this.midiSelectToken;
    if (this.midiInput) {
      const switching = this.midiInput.id !== id;
      try {
        this.midiInput.onmidimessage = null;
      } catch {
        // El puerto ya no existe.
      }
      if (switching) this.releaseSourceNotes('midi', true);
    }
    this.midiInput = null;
    this.midiConnected = false;
    if (!id) {
      if (announce) this.emit(true);
      return;
    }
    if (!this.midiAccess) {
      this.midiError = 'El acceso MIDI aún no está listo. Pulsa «Reintentar».';
      this.emit(true);
      return;
    }
    const input = this.midiAccess.inputs.get(id);
    if (!input) {
      this.midiError = 'El dispositivo MIDI seleccionado ya no está conectado.';
      this.emit(true);
      return;
    }
    let openError: string | null = null;
    try {
      if (input.connection !== 'open') await input.open();
    } catch (error) {
      openError = `No se pudo abrir el puerto MIDI: ${errorText(error)}`;
    }
    if (token !== this.midiSelectToken) return;
    input.onmidimessage = (event) => {
      this.handleMidiMessage(event.data);
    };
    this.midiInput = input;
    this.midiConnected = input.state === 'connected';
    this.midiError = openError;
    this.midiDevices = this.buildMidiDeviceList();
    if (openError) this.reportError(openError);
    else this.logEvent('midi.connected', { id: input.id, name: input.name || 'MIDI' });
    this.emit(true);
  }

  async chooseMidiInput(id: string | null): Promise<void> {
    this.preferredMidiId = id;
    await this.selectMidiInput(id);
    try {
      await this.bridge.command({
        type: 'settings.update',
        patch: { midiInputId: id, autoConnectMidi: Boolean(id) },
      });
    } catch {
      // La selección sigue activa aunque no se haya podido persistir.
    }
  }

  async retryMidi(): Promise<void> {
    if (this.midiInput) {
      try {
        this.midiInput.onmidimessage = null;
      } catch {
        // El puerto ya no existe.
      }
    }
    if (this.midiAccess) {
      this.midiAccess.onstatechange = null;
    }
    this.releaseSourceNotes('midi', true);
    this.midiAccess = null;
    this.midiInput = null;
    this.midiConnected = false;
    this.midiError = null;
    this.midiInitPromise = null;
    await this.initMidi(this.workspace?.settings.midiInputId ?? null, this.workspace?.settings.autoConnectMidi ?? true);
  }

  startMidiLearn(callback: (captured: { kind: MidiTriggerKind; number: number; summary: string }) => void): void {
    this.midiLearnCallback = callback;
    this.emit(false);
  }

  cancelMidiLearn(): void {
    if (!this.midiLearnCallback) return;
    this.midiLearnCallback = null;
    this.emit(false);
  }

  private currentMidiMappings(): MidiControlMapping[] {
    const list = this.workspace?.settings.midiMappings;
    return Array.isArray(list) ? list : defaultMidiMappings();
  }

  private recordLastMidi(
    kind: MidiTriggerKind,
    number: number,
    value: number,
    matched?: MidiControlMapping,
  ): void {
    this.lastMidiEvent = {
      summary: `${describeMidiTrigger(kind, number)}${kind === 'cc' ? ` · ${value}` : ''}`,
      kind,
      number,
      value,
      matchedAction: matched?.action,
      hardwareSlot: matched?.hardwareSlot,
      at: Date.now(),
    };
    this.emit(false);
  }

  private dispatchMidiAction(mapping: MidiControlMapping, rawValue: number, isBipolar = false): void {
    const action: MidiActionId = mapping.action;
    if (action === 'none') return;
    const ws = this.workspace;
    const song = activeSongOf(ws);
    const track = activeTrackOf(ws);
    const normRaw = isBipolar ? (rawValue + 1) / 2 : clamp(rawValue / 127, 0, 1);
    const norm = mapping.invert ? 1 - normRaw : normRaw;
    const now = performance.now();

    const throttledCommand = (key: string, cmd: Command, minGapMs = 45) => {
      const prev = this.midiCcThrottle.get(key) ?? 0;
      const wait = minGapMs - (now - prev);
      const send = () => {
        this.midiCcThrottle.set(key, performance.now());
        void this.bridge.command(cmd);
      };
      if (wait <= 0) {
        const pending = this.midiCcTimers.get(key);
        if (pending) clearTimeout(pending);
        this.midiCcTimers.delete(key);
        send();
      } else {
        const pending = this.midiCcTimers.get(key);
        if (pending) clearTimeout(pending);
        this.midiCcTimers.set(
          key,
          setTimeout(() => {
            this.midiCcTimers.delete(key);
            send();
          }, wait),
        );
      }
    };

    const triggerAllowed = (key: string, minGapMs = 170): boolean => {
      if (!isBipolar && mapping.kind === 'cc' && (mapping.invert ? 127 - rawValue : rawValue) < 64) return false;
      const prev = this.midiTriggerDebounce.get(key) ?? 0;
      if (now - prev < minGapMs) return false;
      this.midiTriggerDebounce.set(key, now);
      return true;
    };

    switch (action) {
      case 'pitchBend': {
        const range = clamp(ws?.settings.pitchBendRange ?? 2, 1, 12);
        this.pitchBendNorm = clamp(norm * 2 - 1, -1, 1);
        this.engine.setLivePitchBend(this.pitchBendNorm * range * 100);
        this.logEvent('control.pitchBend', { value: Math.round(this.pitchBendNorm * 1000) / 1000 });
        return;
      }
      case 'expression': {
        this.expressionLevel = 0.15 + norm * 1.05;
        this.engine.setLiveExpression(this.expressionLevel);
        this.logEvent('control.expression', { value: Math.round(norm * 100) / 100 });
        return;
      }
      case 'sustain': {
        this.setSustain(mapping.invert ? rawValue < 64 : rawValue >= 64);
        return;
      }
      case 'trackVolume': {
        if (!ws?.ui.activeProjectId || !song || !track) return;
        const volume = Math.round(norm * 1.2 * 100) / 100;
        throttledCommand('trackVolume', {
          type: 'track.update',
          projectId: ws.ui.activeProjectId,
          songId: song.id,
          trackId: track.id,
          patch: { volume },
        });
        return;
      }
      case 'masterVolume': {
        const masterVolume = Math.round(norm * 100) / 100;
        throttledCommand('masterVolume', { type: 'settings.update', patch: { masterVolume } });
        return;
      }
      case 'reverbSend': {
        if (!ws?.ui.activeProjectId || !song || !track) return;
        throttledCommand('reverbSend', {
          type: 'track.update',
          projectId: ws.ui.activeProjectId,
          songId: song.id,
          trackId: track.id,
          patch: { reverbSend: Math.round(norm * 100) / 100 },
        });
        return;
      }
      case 'delaySend': {
        if (!ws?.ui.activeProjectId || !song || !track) return;
        throttledCommand('delaySend', {
          type: 'track.update',
          projectId: ws.ui.activeProjectId,
          songId: song.id,
          trackId: track.id,
          patch: { delaySend: Math.round(norm * 100) / 100 },
        });
        return;
      }
      case 'chorusSend': {
        if (!ws?.ui.activeProjectId || !song || !track) return;
        throttledCommand('chorusSend', {
          type: 'track.update',
          projectId: ws.ui.activeProjectId,
          songId: song.id,
          trackId: track.id,
          patch: { chorusSend: Math.round(norm * 100) / 100 },
        });
        return;
      }
      case 'trackPan': {
        if (!ws?.ui.activeProjectId || !song || !track) return;
        const pan = Math.round((norm * 2 - 1) * 100) / 100;
        throttledCommand('trackPan', {
          type: 'track.update',
          projectId: ws.ui.activeProjectId,
          songId: song.id,
          trackId: track.id,
          patch: { pan },
        });
        return;
      }
      case 'synthCutoff': {
        if (!ws || !track) return;
        const inst = ws.instruments.find((i) => i.id === track.instrumentId);
        if (!inst || inst.source !== 'synth') return;
        const cutoff = Math.round(220 * (12000 / 220) ** norm);
        throttledCommand('synthCutoff', {
          type: 'instrument.update',
          instrumentId: inst.id,
          patch: { synth: { cutoff: clamp(cutoff, 180, 14000) } },
        }, 70);
        return;
      }
      case 'bpm': {
        if (!ws?.ui.activeProjectId || !song) return;
        const bpm = clamp(Math.round(40 + norm * 180), 30, 260);
        throttledCommand('bpm', {
          type: 'song.update',
          projectId: ws.ui.activeProjectId,
          songId: song.id,
          patch: { bpm },
        }, 80);
        return;
      }
      case 'playPause':
        if (triggerAllowed(mapping.id)) void this.togglePlay();
        return;
      case 'stop':
        if (triggerAllowed(mapping.id)) void this.stop();
        return;
      case 'recordToggle':
        if (triggerAllowed(mapping.id)) void this.toggleRecord();
        return;
      case 'punchInRecord':
        if (triggerAllowed(mapping.id) && ws) {
          void this.punchInRecord(ws.ui.loopStartBar, ws.ui.loopEndBar, true);
        }
        return;
      case 'loopToggle':
        if (triggerAllowed(mapping.id)) void this.toggleLoop();
        return;
      case 'metronomeToggle':
        if (triggerAllowed(mapping.id) && ws) {
          void this.bridge.command({ type: 'settings.update', patch: { metronome: !ws.settings.metronome } });
        }
        return;
      case 'rewindBar':
        if (triggerAllowed(mapping.id, 130) && song) {
          const barLen = beatsPerBar(song.timeSignature);
          this.seek(Math.max(0, this.currentBeat() - barLen));
        }
        return;
      case 'forwardBar':
        if (triggerAllowed(mapping.id, 130) && song) {
          const barLen = beatsPerBar(song.timeSignature);
          this.seek(this.currentBeat() + barLen);
        }
        return;
      case 'nextTrack':
      case 'prevTrack': {
        if (!triggerAllowed(mapping.id, 160) || !song || !track || song.tracks.length < 2) return;
        const idx = song.tracks.findIndex((t) => t.id === track.id);
        const step = action === 'nextTrack' ? 1 : -1;
        const next = song.tracks[(idx + step + song.tracks.length) % song.tracks.length];
        if (next) void this.bridge.command({ type: 'ui.set', patch: { activeTrackId: next.id } });
        return;
      }
      case 'nextInstrument':
      case 'prevInstrument': {
        if (!triggerAllowed(mapping.id, 180) || !ws?.ui.activeProjectId || !song || !track) return;
        const current = ws.instruments.find((i) => i.id === track.instrumentId);
        const pool = current ? ws.instruments.filter((i) => i.category === current.category) : ws.instruments;
        const list = pool.length > 1 ? pool : ws.instruments;
        const idx = list.findIndex((i) => i.id === track.instrumentId);
        const step = action === 'nextInstrument' ? 1 : -1;
        const next = list[(idx + step + list.length) % list.length];
        if (next) {
          void this.bridge.command({
            type: 'track.update',
            projectId: ws.ui.activeProjectId,
            songId: song.id,
            trackId: track.id,
            patch: { instrumentId: next.id },
          });
        }
        return;
      }
      case 'triggerFxHit': {
        if (triggerAllowed(mapping.id, 100)) {
          void this.previewSfxHit(mapping.sfxId ?? 'sfx.sub-boom');
        }
        return;
      }
    }
  }

  private handleMidiMessage(data: Uint8Array | null): void {
    if (!data || data.length === 0) return;
    const status = data[0];

    // Mensajes MMC SysEx (Nektar SE61 en modo transporte/MMC: F0 7F xx 06 cmd F7)
    if (status === 0xf0 && data.length >= 6 && data[1] === 0x7f && data[3] === 0x06) {
      const cmd = data[4];
      if (this.midiLearnCallback) {
        const cb = this.midiLearnCallback;
        this.midiLearnCallback = null;
        cb({ kind: 'mmc', number: cmd, summary: describeMidiTrigger('mmc', cmd) });
        this.recordLastMidi('mmc', cmd, 127);
        return;
      }
      const match = this.currentMidiMappings().find((m) => m.kind === 'mmc' && m.number === cmd);
      this.recordLastMidi('mmc', cmd, 127, match);
      if (match) this.dispatchMidiAction(match, 127);
      return;
    }

    const kind = status & 0xf0;
    if (kind === 0x90 && data.length >= 3) {
      if (this.midiLearnCallback && data[2] > 0) {
        const cb = this.midiLearnCallback;
        this.midiLearnCallback = null;
        cb({ kind: 'note', number: data[1], summary: describeMidiTrigger('note', data[1]) });
        this.recordLastMidi('note', data[1], data[2]);
        return;
      }
      const noteMatch = this.currentMidiMappings().find((m) => m.kind === 'note' && m.number === data[1]);
      if (noteMatch && data[2] > 0) {
        this.recordLastMidi('note', data[1], data[2], noteMatch);
        this.dispatchMidiAction(noteMatch, data[2]);
        return;
      }
      if (data[2] > 0) this.noteOn(data[1], data[2], 'midi');
      else this.noteOff(data[1], 'midi');
    } else if (kind === 0x80 && data.length >= 3) {
      this.noteOff(data[1], 'midi');
    } else if (kind === 0xb0 && data.length >= 3) {
      const cc = data[1];
      const val = data[2];
      if (cc === 123 || cc === 120) {
        this.releaseSourceNotes('midi', true);
        return;
      }
      if (this.midiLearnCallback) {
        const cb = this.midiLearnCallback;
        this.midiLearnCallback = null;
        cb({ kind: 'cc', number: cc, summary: describeMidiTrigger('cc', cc) });
        this.recordLastMidi('cc', cc, val);
        return;
      }
      const matches = this.currentMidiMappings().filter((m) => m.kind === 'cc' && m.number === cc);
      this.recordLastMidi('cc', cc, val, matches[0]);
      if (matches.length > 0) {
        for (const m of matches) this.dispatchMidiAction(m, val);
      } else if (cc === 64) {
        this.setSustain(val >= 64);
      }
    } else if (kind === 0xe0 && data.length >= 3) {
      const raw14 = (data[2] << 7) | data[1];
      const norm = clamp((raw14 - 8192) / 8192, -1, 1);
      if (this.midiLearnCallback && Math.abs(norm) > 0.25) {
        const cb = this.midiLearnCallback;
        this.midiLearnCallback = null;
        cb({ kind: 'pitchbend', number: 0, summary: 'Pitch Bend' });
        this.recordLastMidi('pitchbend', 0, Math.round((norm + 1) * 63.5));
        return;
      }
      const match = this.currentMidiMappings().find((m) => m.kind === 'pitchbend');
      this.recordLastMidi('pitchbend', 0, Math.round((norm + 1) * 63.5), match);
      if (match) this.dispatchMidiAction(match, norm, true);
      else {
        const range = clamp(this.workspace?.settings.pitchBendRange ?? 2, 1, 12);
        this.pitchBendNorm = norm;
        this.engine.setLivePitchBend(norm * range * 100);
      }
    } else if (kind === 0xc0 && data.length >= 2) {
      const prog = data[1];
      if (this.midiLearnCallback) {
        const cb = this.midiLearnCallback;
        this.midiLearnCallback = null;
        cb({ kind: 'program', number: prog, summary: `Program Change #${prog}` });
        this.recordLastMidi('program', prog, 127);
        return;
      }
      const match = this.currentMidiMappings().find((m) => m.kind === 'program' && m.number === prog);
      this.recordLastMidi('program', prog, 127, match);
      if (match) this.dispatchMidiAction(match, 127);
    }
  }

  setShortcutsEnabled(enabled: boolean): void {
    this.shortcutsEnabled = enabled;
    if (!enabled) this.releasePcNotes();
  }

  private releasePcNotes(): void {
    for (const [code, entry] of [...this.pcPressed.entries()]) {
      this.pcPressed.delete(code);
      this.noteOff(entry.pitch, 'pc');
    }
  }

  private installKeyboard(): void {
    if (this.keyboardInstalled || typeof window === 'undefined') return;
    this.keyboardInstalled = true;
    window.addEventListener('keydown', (event) => {
      if (!this.shortcutsEnabled) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      if (event.repeat) return;
      if (event.code === 'Space') {
        if (event.target instanceof HTMLElement && event.target.closest('button, a, [role="button"]')) return;
        event.preventDefault();
        void this.togglePlay();
        return;
      }
      if (event.code === 'KeyR') {
        event.preventDefault();
        void this.toggleRecord();
        return;
      }
      const offset = PC_KEY_MAP[event.code];
      if (offset === undefined) return;
      if (this.workspace && !this.workspace.settings.computerKeyboard) return;
      const octave = clamp(this.workspace?.settings.inputOctave ?? 4, 1, 7);
      const pitch = (octave + 1) * 12 + offset;
      if (pitch > 127 || this.pcPressed.has(event.code)) return;
      event.preventDefault();
      this.pcPressed.set(event.code, { pitch });
      this.noteOn(pitch, this.velocityForPc(), 'pc');
    });
    window.addEventListener('keyup', (event) => {
      const entry = this.pcPressed.get(event.code);
      if (!entry) return;
      this.pcPressed.delete(event.code);
      this.noteOff(entry.pitch, 'pc');
    });
    window.addEventListener('blur', () => this.releasePcNotes());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.releasePcNotes();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Previews de instrumentos
  // ---------------------------------------------------------------------------

  async previewInstrument(instrumentId: string): Promise<void> {
    const ws = this.workspace;
    if (!ws) return;
    const instrument = ws.instruments.find((i) => i.id === instrumentId);
    if (!instrument) {
      this.reportError('El instrumento indicado no existe.');
      return;
    }
    try {
      await this.engine.previewInstrument(instrument);
      this.emit(true);
    } catch (error) {
      this.reportError(`No se pudo escuchar «${instrument.name}»: ${errorText(error)}`);
    }
  }

  async previewPitch(instrumentId: string, pitch: number): Promise<void> {
    const ws = this.workspace;
    if (!ws) return;
    const instrument = ws.instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    try {
      await this.engine.previewPitch(instrument, pitch);
      this.emit(false);
    } catch (error) {
      this.reportError(`No se pudo reproducir la nota: ${errorText(error)}`);
    }
  }

  stopPreview(): void {
    this.engine.stopPreview();
  }

  getMeters(): [number, number] {
    return this.engine.getMeters();
  }

  async renderSongForExport(songId: string, options: OfflineRenderOptions = {}): Promise<AudioBuffer> {
    const ws = this.workspace;
    const projects = ws?.projects ?? [];
    const candidates = options.projectId
      ? projects.filter((p) => p.id === options.projectId)
      : [
          ...projects.filter((p) => p.id === ws?.ui.activeProjectId),
          ...projects.filter((p) => p.id !== ws?.ui.activeProjectId),
        ];
    const song = candidates.flatMap((p) => p.songs).find((s) => s.id === songId);
    if (!ws || !song) throw new Error('La canción ya no está disponible para exportar.');
    return renderSongOffline(this.engine, ws, song, options);
  }

  private async answerRemoteRender(request: RenderAudioRequest): Promise<void> {
    try {
      const buffer = await this.renderSongForExport(request.songId, {
        projectId: request.projectId,
        startBar: request.startBar,
        endBar: request.endBar,
      });
      const left = buffer.getChannelData(0);
      const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
      let peak = 0;
      let sumSq = 0;
      for (let i = 0; i < left.length; i++) {
        const a = Math.abs(left[i]);
        const b = Math.abs(right[i]);
        if (a > peak) peak = a;
        if (b > peak) peak = b;
        sumSq += (left[i] * left[i] + right[i] * right[i]) * 0.5;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, left.length));
      const bytes = request.format === 'mp3' ? await audioBufferToMp3(buffer) : audioBufferToWav(buffer);
      const stamp = `${Date.now()}-${++this.renderFileCounter}`;
      const safeSong = request.songId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'mix';
      const rangeTag =
        request.startBar !== undefined || request.endBar !== undefined
          ? `-c${request.startBar ?? 1}-${request.endBar ?? 'fin'}`
          : '';
      const fileName = `${safeSong}${rangeTag}-${stamp}.${request.format}`;
      const saved = await this.bridge.saveRenderFile(fileName, bytes);
      this.bridge.renderAck({
        id: request.id,
        ok: true,
        path: saved.path,
        durationSeconds: Math.round(buffer.duration * 100) / 100,
        peak: Math.round(peak * 10000) / 10000,
        rms: Math.round(rms * 10000) / 10000,
        sampleRate: buffer.sampleRate,
        format: request.format,
      });
    } catch (error) {
      this.bridge.renderAck({
        id: request.id,
        ok: false,
        error: errorText(error),
      });
    }
  }
}
