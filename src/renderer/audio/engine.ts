import type { Instrument, Song, SongFx, SongTrack, Workspace } from '../../shared/types';
import { clamp } from '../../shared/music';
import { DEFAULT_SYNTH, getBuiltinInstrument } from '../../shared/builtinInstruments';
import { getFxPreset } from '../../shared/fxLibrary';
import { Sf2Player, SamplePlayer } from './sf2player';
import { createSynthVoice, type VoiceHandle } from './synth';
import { buildFxInsertChain, scheduleSfxHit } from './sfx';

export interface AudioBridge {
  readSoundFont(ref: { fileName: string; origin: 'bundled' | 'user' }): Promise<Uint8Array>;
  readSample(fileName: string): Promise<Uint8Array>;
  readAudio(fileName: string): Promise<Uint8Array>;
}

interface TrackBus {
  trackId: string;
  input: GainNode;
  fxPresetId: string | null;
  fxNodes: AudioNode[];
  fader: GainNode;
  panner: StereoPannerNode;
  reverb: GainNode;
  delay: GainNode;
  chorus: GainNode;
}

interface ClipFxBus {
  input: AudioNode;
  nodes: AudioNode[];
  fxPresetId: string;
  fader: GainNode;
  reverb: GainNode;
  delay: GainNode;
  chorus: GainNode;
}

interface LiveEntry {
  released: boolean;
  handle?: VoiceHandle;
}

function activeSong(workspace: Workspace | null): Song | null {
  if (!workspace) return null;
  const project = workspace.projects.find((p) => p.id === workspace.ui.activeProjectId);
  return project?.songs.find((s) => s.id === workspace.ui.activeSongId) ?? null;
}

function activeTrack(workspace: Workspace | null): SongTrack | null {
  const song = activeSong(workspace);
  return song?.tracks.find((t) => t.id === workspace?.ui.activeTrackId) ?? null;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private bootstrapping: Promise<AudioContext> | null = null;
  private workspace: Workspace | null = null;
  private graphSongId: string | null = null;
  private trackBuses = new Map<string, TrackBus>();
  private clipFxBuses = new Map<string, ClipFxBus>();
  private sfxBus!: GainNode;
  private sfxReverbSend!: GainNode;
  private liveExpressionGain = 1;
  private livePitchBendCents = 0;
  private masterInput!: GainNode;
  private masterGain!: GainNode;
  private compressor!: DynamicsCompressorNode;
  private splitter!: ChannelSplitterNode;
  private analyserL!: AnalyserNode;
  private analyserR!: AnalyserNode;
  private previewBus!: GainNode;
  private reverbBus!: GainNode;
  private convolver!: ConvolverNode;
  private reverbReturn!: GainNode;
  private delayBus!: GainNode;
  private delayNode!: DelayNode;
  private delayFeedback!: GainNode;
  private delayReturn!: GainNode;
  private chorusBus!: GainNode;
  private chorusDelay!: DelayNode;
  private chorusLfo!: OscillatorNode;
  private chorusDepthGain!: GainNode;
  private chorusReturn!: GainNode;
  private impulseCache = new Map<number, AudioBuffer>();
  private meterL = new Float32Array(256);
  private meterR = new Float32Array(256);
  private liveVoices = new Map<string, LiveEntry>();
  private previewHandles: VoiceHandle[] = [];
  private previewToken = 0;
  private prepareCache = new Map<string, Promise<void>>();
  private audioCache = new Map<string, Promise<AudioBuffer>>();
  private readonly maxAudioCacheEntries = 6;
  private backingSources: AudioBufferSourceNode[] = [];
  private backingGains: GainNode[] = [];
  private readonly bridge: AudioBridge;
  private readonly sf2: Sf2Player;
  private readonly samples: SamplePlayer;

  constructor(bridge: AudioBridge) {
    this.bridge = bridge;
    this.sf2 = new Sf2Player(bridge.readSoundFont);
    this.samples = new SamplePlayer(bridge.readSample);
  }

  isReady(): boolean {
    return Boolean(this.ctx);
  }

  getContext(): AudioContext | null {
    return this.ctx;
  }

  async ensureContext(): Promise<AudioContext> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
      return this.ctx;
    }
    if (this.bootstrapping) return this.bootstrapping;
    this.bootstrapping = (async () => {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.buildGlobalGraph();
      this.graphSongId = null;
      const song = activeSong(this.workspace);
      this.applyWorkspace(song);
      if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
      return ctx;
    })();
    try {
      return await this.bootstrapping;
    } finally {
      this.bootstrapping = null;
    }
  }

  private buildGlobalGraph(): void {
    const ctx = this.ctx!;
    this.masterInput = ctx.createGain();
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.7;
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 20;
    this.compressor.ratio.value = 3;
    this.compressor.attack.value = 0.008;
    this.compressor.release.value = 0.22;
    this.masterInput.connect(this.compressor);
    this.compressor.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    this.splitter = ctx.createChannelSplitter(2);
    this.analyserL = ctx.createAnalyser();
    this.analyserR = ctx.createAnalyser();
    this.analyserL.fftSize = 512;
    this.analyserR.fftSize = 512;
    this.masterGain.connect(this.splitter);
    this.splitter.connect(this.analyserL, 0);
    this.splitter.connect(this.analyserR, 1);
    const silentL = ctx.createGain();
    const silentR = ctx.createGain();
    silentL.gain.value = 0;
    silentR.gain.value = 0;
    this.analyserL.connect(silentL);
    this.analyserR.connect(silentR);
    silentL.connect(ctx.destination);
    silentR.connect(ctx.destination);

    this.previewBus = ctx.createGain();
    this.previewBus.gain.value = 0.76;
    this.previewBus.connect(this.masterInput);

    // Buses de efectos globales (envíos por pista).
    this.reverbBus = ctx.createGain();
    this.convolver = ctx.createConvolver();
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = 0;
    this.reverbBus.connect(this.convolver);
    this.convolver.connect(this.reverbReturn);
    this.reverbReturn.connect(this.masterInput);

    // Canal dedicado de golpes / efectos SFX.
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.92;
    this.sfxBus.connect(this.masterInput);
    this.sfxReverbSend = ctx.createGain();
    this.sfxReverbSend.gain.value = 0.28;
    this.sfxBus.connect(this.sfxReverbSend);
    this.sfxReverbSend.connect(this.reverbBus);

    this.delayBus = ctx.createGain();
    this.delayNode = ctx.createDelay(2);
    this.delayNode.delayTime.value = 0.34;
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0.25;
    this.delayReturn = ctx.createGain();
    this.delayReturn.gain.value = 0;
    this.delayBus.connect(this.delayNode);
    this.delayNode.connect(this.delayReturn);
    this.delayReturn.connect(this.masterInput);
    this.delayNode.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);

    this.chorusBus = ctx.createGain();
    this.chorusDelay = ctx.createDelay(0.1);
    this.chorusDelay.delayTime.value = 0.018;
    this.chorusLfo = ctx.createOscillator();
    this.chorusLfo.type = 'sine';
    this.chorusLfo.frequency.value = 0.7;
    this.chorusDepthGain = ctx.createGain();
    this.chorusDepthGain.gain.value = 0.003;
    this.chorusLfo.connect(this.chorusDepthGain);
    this.chorusDepthGain.connect(this.chorusDelay.delayTime);
    this.chorusLfo.start();
    this.chorusReturn = ctx.createGain();
    this.chorusReturn.gain.value = 0;
    this.chorusBus.connect(this.chorusDelay);
    this.chorusDelay.connect(this.chorusReturn);
    this.chorusReturn.connect(this.masterInput);
  }

  attachWorkspace(workspace: Workspace): void {
    this.workspace = workspace;
    this.pruneCaches(workspace);
    this.applyWorkspace(activeSong(workspace));
  }

  private pruneCaches(workspace: Workspace): void {
    this.sf2.retainOnly(workspace.instruments.flatMap((instrument) => (instrument.sf2 ? [instrument.sf2] : [])));
    this.samples.retainOnly(workspace.instruments.flatMap((instrument) => (instrument.sample ? [instrument.sample.fileName] : [])));
    const usedAudio = new Set<string>();
    for (const project of workspace.projects) {
      for (const song of project.songs) if (song.audioTrack) usedAudio.add(song.audioTrack.fileName);
    }
    for (const fileName of [...this.audioCache.keys()]) {
      if (!usedAudio.has(fileName)) this.audioCache.delete(fileName);
    }
  }

  private applyWorkspace(song: Song | null): void {
    if (!this.ctx) return;
    this.masterGain.gain.value = clamp(this.workspace?.settings.masterVolume ?? 0.82, 0, 1) * 0.86;
    if ((song?.id ?? null) !== this.graphSongId) {
      this.graphSongId = song?.id ?? null;
      this.destroyTrackBuses();
      if (song) for (const track of song.tracks) this.getOrCreateBus(track.id);
    }
    if (song) this.applyMix(song);
  }

  private destroyTrackBuses(): void {
    for (const bus of this.trackBuses.values()) {
      for (const node of [bus.input, ...bus.fxNodes, bus.fader, bus.panner, bus.reverb, bus.delay, bus.chorus]) {
        try {
          node.disconnect();
        } catch {
          // ya desconectado
        }
      }
    }
    this.trackBuses.clear();
    this.destroyClipFxBuses();
  }

  private destroyClipFxBuses(): void {
    for (const bus of this.clipFxBuses.values()) {
      for (const node of bus.nodes) {
        try {
          node.disconnect();
        } catch {
          // ya desconectado
        }
      }
    }
    this.clipFxBuses.clear();
  }

  private destroyClipFxBusesForTrack(trackId: string): void {
    const prefix = `${trackId}|`;
    for (const [key, bus] of [...this.clipFxBuses.entries()]) {
      if (!key.startsWith(prefix)) continue;
      for (const node of bus.nodes) {
        try {
          node.disconnect();
        } catch {
          // ya desconectado
        }
      }
      this.clipFxBuses.delete(key);
    }
  }

  private getOrCreateBus(trackId: string, fxPresetId: string | null = null): TrackBus {
    const existing = this.trackBuses.get(trackId);
    if (existing) {
      if (existing.fxPresetId !== fxPresetId) {
        this.rebuildTrackFxChain(existing, fxPresetId);
      }
      return existing;
    }
    const ctx = this.ctx!;
    const input = ctx.createGain();
    const fader = ctx.createGain();
    fader.gain.value = 1;
    const panner = ctx.createStereoPanner();
    const reverb = ctx.createGain();
    reverb.gain.value = 0;
    const delay = ctx.createGain();
    delay.gain.value = 0;
    const chorus = ctx.createGain();
    chorus.gain.value = 0;
    const chain = buildFxInsertChain(ctx, getFxPreset(fxPresetId));
    input.connect(chain.input);
    chain.output.connect(fader);
    fader.connect(panner);
    panner.connect(this.masterInput);
    fader.connect(reverb);
    reverb.connect(this.reverbBus);
    fader.connect(delay);
    delay.connect(this.delayBus);
    fader.connect(chorus);
    chorus.connect(this.chorusBus);
    const bus: TrackBus = { trackId, input, fxPresetId, fxNodes: chain.nodes, fader, panner, reverb, delay, chorus };
    this.trackBuses.set(trackId, bus);
    return bus;
  }

  private rebuildTrackFxChain(bus: TrackBus, fxPresetId: string | null): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      bus.input.disconnect();
    } catch {
      // ignore
    }
    for (const node of bus.fxNodes) {
      try {
        node.disconnect();
      } catch {
        // ignore
      }
    }
    const chain = buildFxInsertChain(ctx, getFxPreset(fxPresetId));
    bus.input.connect(chain.input);
    chain.output.connect(bus.fader);
    bus.fxNodes = chain.nodes;
    bus.fxPresetId = fxPresetId;
    this.destroyClipFxBusesForTrack(bus.trackId);
  }

  private applyMix(song: Song): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const anySolo = song.tracks.some((t) => t.solo);
    const ids = new Set(song.tracks.map((t) => t.id));
    for (const id of [...this.trackBuses.keys()]) {
      if (!ids.has(id)) {
        const bus = this.trackBuses.get(id)!;
        for (const node of [bus.input, ...bus.fxNodes, bus.fader, bus.panner, bus.reverb, bus.delay, bus.chorus]) {
          try {
            node.disconnect();
          } catch {
            // ya desconectado
          }
        }
        this.trackBuses.delete(id);
        this.destroyClipFxBusesForTrack(id);
      }
    }
    for (const track of song.tracks) {
      const fxPreset = getFxPreset(track.fxPresetId);
      const bus = this.getOrCreateBus(track.id, track.fxPresetId ?? null);
      const audible = !track.muted && (!anySolo || track.solo);
      const isLiveTarget = track.id === this.workspace?.ui.activeTrackId;
      const expr = isLiveTarget ? this.liveExpressionGain : 1;
      const target = audible ? track.volume * expr : 0;
      bus.fader.gain.setTargetAtTime(target, ctx.currentTime, 0.012);
      bus.panner.pan.setTargetAtTime(clamp(track.pan, -1, 1), ctx.currentTime, 0.012);
      bus.reverb.gain.setTargetAtTime(clamp(track.reverbSend + (fxPreset?.reverbBoost ?? 0), 0, 1), ctx.currentTime, 0.012);
      bus.delay.gain.setTargetAtTime(clamp(track.delaySend + (fxPreset?.delayBoost ?? 0), 0, 1), ctx.currentTime, 0.012);
      bus.chorus.gain.setTargetAtTime(clamp(track.chorusSend + (fxPreset?.chorusBoost ?? 0), 0, 1), ctx.currentTime, 0.012);
      for (const [key, clipBus] of this.clipFxBuses) {
        if (!key.startsWith(`${track.id}|`)) continue;
        const clipPreset = getFxPreset(clipBus.fxPresetId);
        clipBus.fader.gain.setTargetAtTime(target, ctx.currentTime, 0.012);
        clipBus.reverb.gain.setTargetAtTime(clamp(track.reverbSend + (clipPreset?.reverbBoost ?? 0), 0, 1), ctx.currentTime, 0.012);
        clipBus.delay.gain.setTargetAtTime(clamp(track.delaySend + (clipPreset?.delayBoost ?? 0), 0, 1), ctx.currentTime, 0.012);
        clipBus.chorus.gain.setTargetAtTime(clamp(track.chorusSend + (clipPreset?.chorusBoost ?? 0), 0, 1), ctx.currentTime, 0.012);
      }
    }
    this.applyFx(song.fx);
  }

  /** Modula en vivo la expresión dinámica (CC11 / Mod / Fader) de la pista activa. */
  setLiveExpression(level: number): void {
    this.liveExpressionGain = clamp(level, 0.12, 1.25);
    const song = activeSong(this.workspace);
    if (song) this.applyMix(song);
  }

  /** Modula en vivo la rueda de Pitch Bend sobre todas las notas activas. */
  setLivePitchBend(cents: number): void {
    this.livePitchBendCents = clamp(cents, -2400, 2400);
    for (const entry of this.liveVoices.values()) {
      entry.handle?.setDetune?.(this.livePitchBendCents);
    }
  }

  private impulseFor(time: number): AudioBuffer {
    const ctx = this.ctx!;
    const quantized = Math.max(0.2, Math.min(8, Math.round(time * 10) / 10));
    const cached = this.impulseCache.get(quantized);
    if (cached) return cached;
    const length = Math.max(1, Math.floor(ctx.sampleRate * quantized));
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    const predelay = Math.floor(ctx.sampleRate * 0.012);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        if (i < predelay) continue;
        const t = (i - predelay) / (length - predelay);
        const decay = (1 - t) ** 2.6;
        const noise = Math.random() * 2 - 1;
        lp = lp * 0.55 + noise * 0.45;
        // Primeras reflexiones discretas + cola difusa.
        const early = i < predelay + ctx.sampleRate * 0.06 ? 0.4 : 0.15;
        data[i] = (lp + noise * early) * decay * 0.7;
      }
    }
    this.impulseCache.set(quantized, buffer);
    if (this.impulseCache.size > 24) {
      const oldest = this.impulseCache.keys().next().value;
      if (oldest !== undefined) this.impulseCache.delete(oldest);
    }
    return buffer;
  }

  private applyFx(fx: SongFx): void {
    const ctx = this.ctx!;
    const impulse = this.impulseFor(fx.reverbTime);
    if (this.convolver.buffer !== impulse) this.convolver.buffer = impulse;
    this.reverbReturn.gain.setTargetAtTime(clamp(fx.reverbMix, 0, 1), ctx.currentTime, 0.03);
    this.delayNode.delayTime.setTargetAtTime(clamp(fx.delayTime, 0.04, 1.6), ctx.currentTime, 0.02);
    this.delayFeedback.gain.setTargetAtTime(clamp(fx.delayFeedback, 0, 0.85), ctx.currentTime, 0.02);
    this.delayReturn.gain.setTargetAtTime(clamp(fx.delayMix, 0, 1), ctx.currentTime, 0.02);
    this.chorusLfo.frequency.setTargetAtTime(clamp(fx.chorusRate, 0.05, 5), ctx.currentTime, 0.02);
    this.chorusDepthGain.gain.setTargetAtTime(clamp(fx.chorusDepth, 0, 1) * 0.007, ctx.currentTime, 0.02);
    this.chorusReturn.gain.setTargetAtTime(clamp(fx.chorusMix, 0, 1) * 0.8, ctx.currentTime, 0.02);
  }

  private getBus(trackId: string | null, fxPresetOverride?: string | null): AudioNode {
    if (trackId && this.trackBuses.has(trackId)) {
      const baseBus = this.trackBuses.get(trackId)!;
      if (fxPresetOverride && fxPresetOverride !== baseBus.fxPresetId && this.ctx) {
        const key = `${trackId}|${fxPresetOverride}`;
        const existing = this.clipFxBuses.get(key);
        if (existing) return existing.input;
        const preset = getFxPreset(fxPresetOverride);
        if (preset) {
          const chain = buildFxInsertChain(this.ctx, preset);
          // El bloque con preset propio tiene su propio fader y envíos: respeta
          // volumen, mute, solo y expresión de la pista, y no duplica envíos.
          const fader = this.ctx.createGain();
          const rev = this.ctx.createGain();
          const del = this.ctx.createGain();
          const cho = this.ctx.createGain();
          chain.output.connect(fader);
          fader.connect(baseBus.panner);
          fader.connect(rev);
          rev.connect(this.reverbBus);
          fader.connect(del);
          del.connect(this.delayBus);
          fader.connect(cho);
          cho.connect(this.chorusBus);
          this.clipFxBuses.set(key, {
            input: chain.input,
            nodes: [...chain.nodes, fader, rev, del, cho],
            fxPresetId: fxPresetOverride,
            fader,
            reverb: rev,
            delay: del,
            chorus: cho,
          });
          const currentSong = activeSong(this.workspace);
          if (currentSong) this.applyMix(currentSong);
          return chain.input;
        }
      }
      return baseBus.input;
    }
    return this.previewBus;
  }

  private prepareKey(instrument: Instrument): string {
    if (instrument.source === 'sf2' && instrument.sf2) {
      return `${instrument.id}|sf2|${instrument.sf2.origin}:${instrument.sf2.fileName}|${instrument.sf2.presetIndex}`;
    }
    if (instrument.source === 'sample' && instrument.sample) {
      return `${instrument.id}|sample|${instrument.sample.fileName}`;
    }
    return `${instrument.id}|synth`;
  }

  async prepareInstrument(instrument: Instrument): Promise<void> {
    const key = this.prepareKey(instrument);
    const cached = this.prepareCache.get(key);
    if (cached) return cached;
    const task = (async () => {
      if (instrument.source === 'sf2' && instrument.sf2) {
        await this.sf2.prepare(instrument.sf2);
      } else if (instrument.source === 'sample' && instrument.sample) {
        const ctx = await this.ensureContext();
        await this.samples.prepare(ctx, instrument.sample);
      }
    })();
    task.catch(() => {
      if (this.prepareCache.get(key) === task) this.prepareCache.delete(key);
    });
    this.prepareCache.set(key, task);
    return task;
  }

  private async createVoiceOn(
    ctx: AudioContext,
    destination: AudioNode,
    instrument: Instrument,
    pitch: number,
    velocity: number,
    when: number,
    durationSec?: number,
    detuneCents?: number,
  ): Promise<VoiceHandle | null> {
    if (instrument.source === 'sf2' && instrument.sf2) {
      return this.sf2.createVoice(ctx, destination, instrument.sf2, pitch, velocity, { when, duration: durationSec, detuneCents });
    }
    if (instrument.source === 'sample' && instrument.sample) {
      return this.samples.createVoice(ctx, destination, instrument.sample, pitch, velocity, { when, duration: durationSec, detuneCents });
    }
    const synth = instrument.synth ?? getBuiltinInstrument('synth.gran-piano')?.synth;
    if (!synth) return null;
    return createSynthVoice(ctx, destination, synth, pitch, velocity, { when, duration: durationSec, detuneCents });
  }

  async startLiveVoice(
    key: string,
    instrument: Instrument,
    trackId: string | null,
    pitch: number,
    velocity: number,
  ): Promise<void> {
    if (this.liveVoices.has(key)) return;
    const entry: LiveEntry = { released: false };
    this.liveVoices.set(key, entry);
    const ctx = await this.ensureContext();
    try {
      await this.prepareInstrument(instrument);
      if (entry.released) return;
      const destination = this.getBus(trackId);
      const when = ctx.currentTime + 0.006;
      const handle = await this.createVoiceOn(ctx, destination, instrument, pitch, velocity, when, undefined, this.livePitchBendCents);
      if (entry.released) {
        handle?.release();
      } else if (handle) {
        entry.handle = handle;
      }
    } catch (error) {
      if (this.liveVoices.get(key) === entry) this.liveVoices.delete(key);
      throw error;
    }
    if (entry.released && this.liveVoices.get(key) === entry) this.liveVoices.delete(key);
  }

  releaseLiveVoice(key: string): void {
    const entry = this.liveVoices.get(key);
    if (!entry) return;
    entry.released = true;
    entry.handle?.release();
    this.liveVoices.delete(key);
  }

  stopPreview(): void {
    this.previewToken += 1;
    for (const handle of this.previewHandles) handle.hardStop();
    this.previewHandles = [];
  }

  async previewInstrument(instrument: Instrument): Promise<void> {
    const token = ++this.previewToken;
    for (const handle of this.previewHandles) handle.hardStop();
    this.previewHandles = [];
    const ctx = await this.ensureContext();
    if (token !== this.previewToken) return;
    await this.prepareInstrument(instrument);
    if (this.ctx !== ctx || token !== this.previewToken) return;
    const low = instrument.category === 'Bajos' || (instrument.source === 'sf2' && instrument.sf2 && instrument.sf2.program >= 32 && instrument.sf2.program <= 43);
    const base = low ? 43 : 60;
    const notes = [base, base + 7, base + 12, base + 16];
    const now = ctx.currentTime + 0.05;
    for (let i = 0; i < notes.length; i++) {
      const handle = await this.createVoiceOn(
        ctx,
        this.previewBus,
        instrument,
        notes[i],
        i === notes.length - 1 ? 100 : 88,
        now + i * 0.17,
        i === notes.length - 1 ? 1.4 : 0.6,
      );
      if (token !== this.previewToken) {
        handle?.hardStop();
        return;
      }
      if (handle) this.previewHandles.push(handle);
    }
  }

  async previewPitch(instrument: Instrument, pitch: number, velocity = 92): Promise<void> {
    const ctx = await this.ensureContext();
    const token = this.previewToken;
    await this.prepareInstrument(instrument);
    if (this.ctx !== ctx || token !== this.previewToken) return;
    const handle = await this.createVoiceOn(ctx, this.previewBus, instrument, pitch, velocity, ctx.currentTime + 0.01, 0.7);
    if (handle && token === this.previewToken) {
      this.previewHandles.push(handle);
      if (this.previewHandles.length > 8) this.previewHandles.splice(0, this.previewHandles.length - 8);
    }
  }

  async scheduleVoice(
    instrument: Instrument,
    trackId: string | null,
    pitch: number,
    velocity: number,
    when: number,
    durationSec: number,
    fxPresetId?: string | null,
  ): Promise<VoiceHandle | null> {
    const ctx = this.ctx;
    if (!ctx) return null;
    await this.prepareInstrument(instrument);
    if (this.ctx !== ctx) return null;
    return this.createVoiceOn(ctx, this.getBus(trackId, fxPresetId), instrument, pitch, velocity, when, durationSec);
  }

  /** Release máximo (en segundos) de las zonas del instrumento, para calcular la cola offline. */
  async getInstrumentReleaseSeconds(instrument: Instrument): Promise<number> {
    if (instrument.source === 'sf2' && instrument.sf2) return this.sf2.maxReleaseSeconds(instrument.sf2);
    if (instrument.source === 'sample' && instrument.sample) return instrument.sample.release;
    return instrument.synth?.release ?? 0;
  }

  /** Dispara un golpe / impacto del canal de efectos (en directo o programado en la línea temporal). */
  async triggerSfxHit(
    sfxId: string,
    options: { when?: number; durationSec?: number; velocity?: number; pan?: number; fxPresetId?: string | null } = {},
  ): Promise<VoiceHandle | null> {
    const ctx = await this.ensureContext();
    const when = options.when ?? ctx.currentTime + 0.006;
    const durationSec = options.durationSec ?? 1.2;
    const velocity = options.velocity ?? 108;
    const preset = getFxPreset(options.fxPresetId);
    let handle: VoiceHandle;
    if (preset && preset.id !== 'fx.clean') {
      const chain = buildFxInsertChain(ctx, preset);
      chain.output.connect(this.sfxBus);
      handle = scheduleSfxHit(ctx, chain.input, sfxId, { when, durationSec, velocity, pan: options.pan });
      setTimeout(() => {
        for (const node of chain.nodes) {
          try {
            node.disconnect();
          } catch {
            // ya desconectada
          }
        }
      }, Math.max(800, (durationSec + 2.5) * 1000));
    } else {
      handle = scheduleSfxHit(ctx, this.sfxBus, sfxId, { when, durationSec, velocity, pan: options.pan });
    }
    return handle;
  }

  /** Reproduce un SFX de vista previa y lo detiene al pedir otra vista previa. */
  async previewSfxHit(
    sfxId: string,
    options: { when?: number; durationSec?: number; velocity?: number; pan?: number; fxPresetId?: string | null } = {},
  ): Promise<void> {
    this.stopPreview();
    const token = this.previewToken;
    const handle = await this.triggerSfxHit(sfxId, options);
    if (handle && token === this.previewToken) this.previewHandles.push(handle);
    else handle?.hardStop();
  }

  scheduleClick(when: number, accent: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const clickSynth = {
      ...DEFAULT_SYNTH,
      osc1: 'sine' as const,
      osc1Gain: 0.85,
      osc2Gain: 0,
      osc2Octave: 0,
      fmIndex: 0,
      noise: 0,
      attack: 0.001,
      decay: accent ? 0.028 : 0.018,
      sustain: 0.001,
      release: 0.025,
      cutoff: 6000,
      resonance: 0.5,
      filterEnv: 0,
      lfoDepth: 0,
      unison: 1,
      spread: 0,
    };
    try {
      createSynthVoice(ctx, this.previewBus, clickSynth, accent ? 84 : 79, accent ? 95 : 68, {
        when: Math.max(when, ctx.currentTime + 0.005),
        duration: 0.028,
      });
    } catch {
      // Un clic perdido no debe interrumpir la reproducción.
    }
  }

  stopBacking(): void {
    for (const source of this.backingSources) {
      try {
        source.onended = null;
        source.stop();
      } catch {
        // ya terminó
      }
      try {
        source.disconnect();
      } catch {
        // ya desconectada
      }
    }
    for (const gain of this.backingGains) {
      try {
        gain.disconnect();
      } catch {
        // ya desconectada
      }
    }
    this.backingSources = [];
    this.backingGains = [];
  }

  setBackingGain(gain: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const target = clamp(gain, 0, 1.5);
    for (const gainNode of this.backingGains) gainNode.gain.setTargetAtTime(target, ctx.currentTime, 0.02);
  }

  startBackingBuffer(
    buffer: AudioBuffer,
    when: number,
    offsetSec: number,
    gain: number,
    loopRange?: { start: number; end: number },
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.stopBacking();
    if (offsetSec >= buffer.duration - 0.01) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gainNode = ctx.createGain();
    gainNode.gain.value = clamp(gain, 0, 1.5);
    source.connect(gainNode);
    gainNode.connect(this.masterInput);
    if (loopRange && loopRange.end > loopRange.start + 0.05 && loopRange.end <= buffer.duration + 0.005) {
      const s = clamp(loopRange.start, 0, buffer.duration - 0.05);
      const e = loopRange.end;
      if (e > s + 0.05) {
        source.loop = true;
        source.loopStart = s;
        source.loopEnd = e;
      }
    }
    source.onended = () => {
      const i = this.backingSources.indexOf(source);
      if (i >= 0) {
        this.backingSources.splice(i, 1);
        const g = this.backingGains[i];
        if (g) this.backingGains.splice(i, 1);
        try {
          g?.disconnect();
        } catch {
          // ya desconectada
        }
      }
    };
    this.backingSources.push(source);
    this.backingGains.push(gainNode);
    source.start(Math.max(when, ctx.currentTime), clamp(offsetSec, 0, Math.max(0, buffer.duration - 0.01)));
  }

  /** Método auxiliar usado por el render offline: expone los reproductores de muestras. */
  getSamplePlayer(): SamplePlayer {
    return this.samples;
  }

  getSf2Player(): Sf2Player {
    return this.sf2;
  }

  async loadAudioBuffer(fileName: string): Promise<AudioBuffer> {
    const cached = this.audioCache.get(fileName);
    if (cached) {
      this.audioCache.delete(fileName);
      this.audioCache.set(fileName, cached);
      return cached;
    }
    const ctx = await this.ensureContext();
    const task = this.bridge.readAudio(fileName).then((bytes) => {
      const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      return ctx.decodeAudioData(copy as ArrayBuffer);
    });
    task.catch(() => {
      if (this.audioCache.get(fileName) === task) this.audioCache.delete(fileName);
    });
    this.audioCache.set(fileName, task);
    while (this.audioCache.size > this.maxAudioCacheEntries) {
      const oldest = this.audioCache.keys().next().value as string | undefined;
      if (oldest === undefined || oldest === fileName) break;
      this.audioCache.delete(oldest);
    }
    return task;
  }

  getMeters(): [number, number] {
    if (!this.ctx) return [0, 0];
    this.analyserL.getFloatTimeDomainData(this.meterL);
    this.analyserR.getFloatTimeDomainData(this.meterR);
    let sumL = 0;
    let sumR = 0;
    for (let i = 0; i < this.meterL.length; i++) {
      sumL += this.meterL[i] * this.meterL[i];
      sumR += this.meterR[i] * this.meterR[i];
    }
    return [
      clamp(Math.sqrt(sumL / this.meterL.length) * 4.2, 0, 1),
      clamp(Math.sqrt(sumR / this.meterR.length) * 4.2, 0, 1),
    ];
  }
}

export function activeSongOf(workspace: Workspace | null): Song | null {
  return activeSong(workspace);
}

export function activeTrackOf(workspace: Workspace | null): SongTrack | null {
  return activeTrack(workspace);
}
