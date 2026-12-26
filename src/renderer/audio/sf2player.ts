import type { Sf2Ref, SampleRef } from '../../shared/types';
import { parseSf2, type Sf2File, type Sf2Zone } from '../../shared/sf2';
import { clamp } from '../../shared/music';
import { createEnvelopedSampleVoice, velocityToGain, type VoiceHandle } from './synth';

type Sf2ReadRef = Pick<Sf2Ref, 'fileName' | 'origin'>;

interface LoadedBank {
  file: Sf2File;
  buffers: Map<string, AudioBuffer>;
  bytes: number;
}

function aggregateHandles(handles: VoiceHandle[], startedAt: number): VoiceHandle {
  let released = false;
  return {
    startedAt,
    setDetune(cents: number) {
      for (const h of handles) h.setDetune?.(cents);
    },
    release(at?: number) {
      if (released) return;
      released = true;
      for (const h of handles) h.release(at);
    },
    hardStop() {
      released = true;
      for (const h of handles) h.hardStop();
    },
  };
}

export class Sf2Player {
  private banks = new Map<string, Promise<LoadedBank>>();
  private loadedBanks = new Set<LoadedBank>();
  private bufferBytes = 0;
  private readonly maxBufferBytes = 256 * 1024 * 1024;
  private readonly maxBanks = 4;
  private readBytes: (ref: Sf2ReadRef) => Promise<Uint8Array>;

  constructor(readBytes: (ref: Sf2ReadRef) => Promise<Uint8Array>) {
    this.readBytes = readBytes;
  }

  private key(ref: Sf2ReadRef): string {
    return `${ref.origin}:${ref.fileName}`;
  }

  private getBank(ref: Sf2ReadRef): Promise<LoadedBank> {
    const key = this.key(ref);
    const cached = this.banks.get(key);
    if (cached) {
      this.banks.delete(key);
      this.banks.set(key, cached);
      return cached;
    }
    const promise = this.readBytes({ fileName: ref.fileName, origin: ref.origin }).then((bytes) => {
      const file = parseSf2(bytes);
      const loaded: LoadedBank = { file, buffers: new Map<string, AudioBuffer>(), bytes: 0 };
      this.loadedBanks.add(loaded);
      return loaded;
    });
    promise.catch(() => {
      if (this.banks.get(key) === promise) this.banks.delete(key);
    });
    this.banks.set(key, promise);
    this.evictOldBanks();
    return promise;
  }

  private forgetBank(key: string, promise: Promise<LoadedBank>): void {
    this.banks.delete(key);
    void promise
      .then((bank) => {
        this.bufferBytes = Math.max(0, this.bufferBytes - bank.bytes);
        bank.bytes = 0;
        bank.buffers.clear();
        this.loadedBanks.delete(bank);
      })
      .catch(() => undefined);
  }

  private evictOldBanks(): void {
    while (this.banks.size > this.maxBanks) {
      const firstKey = this.banks.keys().next().value as string | undefined;
      if (firstKey === undefined) break;
      const promise = this.banks.get(firstKey);
      if (!promise) break;
      this.forgetBank(firstKey, promise);
    }
  }

  private evictBuffers(keepKey: string): void {
    while (this.bufferBytes > this.maxBufferBytes) {
      let candidateBank: LoadedBank | null = null;
      let candidateKey: string | null = null;
      for (const bank of this.loadedBanks) {
        for (const key of bank.buffers.keys()) {
          if (key === keepKey) continue;
          candidateBank = bank;
          candidateKey = key;
          break;
        }
        if (candidateKey) break;
      }
      if (!candidateBank || !candidateKey) break;
      const buffer = candidateBank.buffers.get(candidateKey);
      if (!buffer) break;
      const bytes = buffer.length * buffer.numberOfChannels * 4;
      candidateBank.buffers.delete(candidateKey);
      candidateBank.bytes = Math.max(0, candidateBank.bytes - bytes);
      this.bufferBytes = Math.max(0, this.bufferBytes - bytes);
    }
  }

  /** Libera bancos que ya no usa ningún instrumento del workspace. */
  retainOnly(refs: Sf2ReadRef[]): void {
    const keep = new Set(refs.map((ref) => this.key(ref)));
    for (const [key, promise] of [...this.banks.entries()]) {
      if (!keep.has(key)) this.forgetBank(key, promise);
    }
  }

  async prepare(ref: Sf2Ref): Promise<void> {
    const bank = await this.getBank(ref);
    if (!bank.file.zones[ref.presetIndex]) {
      throw new Error(`El preset ${ref.bank}:${ref.program} ya no está en el SoundFont. Vuelve a importarlo.`);
    }
  }

  async maxReleaseSeconds(ref: Sf2Ref): Promise<number> {
    const bank = await this.getBank(ref);
    const zones = bank.file.zones[ref.presetIndex] ?? [];
    return zones.reduce((max, zone) => Math.max(max, zone.release), 0);
  }

  private getSampleBuffer(
    ctx: BaseAudioContext,
    bank: LoadedBank,
    zone: Sf2Zone,
  ): { buffer: AudioBuffer; playbackRateFactor: number } | null {
    const sample = bank.file.samples[zone.sampleIndex];
    if (!sample) return null;
    const frames = zone.sampleEnd - zone.sampleStart;
    if (frames <= 4) return null;
    const key = `${zone.sampleIndex}:${zone.sampleStart}:${zone.sampleEnd}`;
    let buffer = bank.buffers.get(key);
    const usedRate = clamp(Math.round(sample.sampleRate) || 44100, 8000, 96000);
    if (!buffer) {
      try {
        buffer = ctx.createBuffer(1, frames, usedRate);
      } catch {
        return null;
      }
      const target = buffer.getChannelData(0);
      const pcm = bank.file.pcm;
      const end = Math.min(pcm.length, zone.sampleEnd);
      for (let i = 0; i < frames; i++) {
        const src = zone.sampleStart + i;
        target[i] = src < end ? pcm[src] / 32768 : 0;
      }
      bank.buffers.set(key, buffer);
      const bytes = buffer.length * buffer.numberOfChannels * 4;
      bank.bytes += bytes;
      this.bufferBytes += bytes;
      this.evictBuffers(key);
    } else {
      // LRU: un buffer usado recientemente se conserva más tiempo.
      bank.buffers.delete(key);
      bank.buffers.set(key, buffer);
    }
    // Si el rate original era extremo, se compensa la afinación con playbackRate.
    const originalRate = sample.sampleRate > 0 ? sample.sampleRate : usedRate;
    return { buffer, playbackRateFactor: originalRate / usedRate };
  }

  createVoice(
    ctx: BaseAudioContext,
    destination: AudioNode,
    ref: Sf2Ref,
    pitch: number,
    velocity: number,
    options: { when: number; duration?: number; gain?: number; detuneCents?: number },
  ): Promise<VoiceHandle | null> {
    return this.getBank(ref).then((bank) => {
      const zones = bank.file.zones[ref.presetIndex];
      if (!zones || zones.length === 0) return null;
      const key = clamp(Math.round(pitch), 0, 127);
      const vel = clamp(Math.round(velocity), 1, 127);
      let matches = zones.filter((z) => key >= z.keyLow && key <= z.keyHigh && vel >= z.velLow && vel <= z.velHigh);
      if (matches.length === 0) {
        // Red de seguridad para presets con rangos incompletos: la zona más cercana en altura.
        let best: Sf2Zone | null = null;
        let bestDist = Infinity;
        for (const z of zones) {
          const dist = key < z.keyLow ? z.keyLow - key : key > z.keyHigh ? key - z.keyHigh : 0;
          if (dist < bestDist) {
            bestDist = dist;
            best = z;
          }
        }
        if (best && bestDist <= 12) matches = [best];
      }
      if (matches.length === 0) return null;
      // Evita cargar decenas de capas casi idénticas; las capas realmente solapadas se suman con norma.
      matches = matches.slice(0, 12);
      const norm = Math.min(1.12, 1.12 / Math.sqrt(matches.length));
      const handles: VoiceHandle[] = [];
      for (const zone of matches) {
        const got = this.getSampleBuffer(ctx, bank, zone);
        if (!got) continue;
        const semis = (key - zone.rootKey) * (zone.scaleTuning / 100) + zone.coarseTune;
        const cents = semis * 100 + zone.fineTune + zone.pitchCorrection;
        const rate = 2 ** (cents / 1200) * got.playbackRateFactor;
        const peak = velocityToGain(velocity) * zone.attenuation * norm * 0.82 * (options.gain ?? 1);
        if (peak < 0.0004) continue;
        const durFrames = zone.loopEnd - zone.loopStart;
        const loop = zone.loopMode !== 0 && durFrames > 2;
        const loopStart = loop ? (zone.loopStart - zone.sampleStart) / got.buffer.sampleRate : undefined;
        const loopEnd = loop ? (zone.loopEnd - zone.sampleStart) / got.buffer.sampleRate : undefined;
        // Modulador estándar SF2.01 (sección 8.4.2): velocidad baja cierra el filtro (-2400 cents)
        // para lograr dinámicas cálidas en piano, trompeta y guitarras en lugar de brillo plano.
        const velNorm = clamp(velocity / 127, 0.01, 1);
        const velFilterCents = -2400 * (1 - velNorm);
        const dynamicFilterFc = clamp(zone.filterFc * 2 ** (velFilterCents / 1200), 360, 20000);
        const handle = createEnvelopedSampleVoice(ctx, destination, {
          when: options.when,
          duration: options.duration,
          buffer: got.buffer,
          playbackRate: rate,
          peak,
          attack: zone.attack,
          decay: zone.decay,
          sustain: zone.sustain,
          release: zone.release,
          loop,
          loopStart,
          loopEnd,
          pan: zone.pan,
          detuneCents: options.detuneCents,
          filterFc: dynamicFilterFc,
          filterQ: zone.filterQ,
          modEnvToFilterFc: zone.modEnvToFilterFc,
          modEnvAttack: zone.modEnvAttack,
          modEnvDecay: zone.modEnvDecay,
          modEnvSustain: zone.modEnvSustain,
          vibLfoToPitch: zone.vibLfoToPitch,
          vibLfoDelay: zone.vibLfoDelay,
          vibLfoFreq: zone.vibLfoFreq,
        });
        handles.push(handle);
      }
      if (handles.length === 0) return null;
      return aggregateHandles(handles, options.when);
    });
  }
}

export class SamplePlayer {
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private readonly maxEntries = 16;
  private readBytes: (fileName: string) => Promise<Uint8Array>;

  constructor(readBytes: (fileName: string) => Promise<Uint8Array>) {
    this.readBytes = readBytes;
  }

  private getBuffer(ctx: AudioContext, fileName: string): Promise<AudioBuffer> {
    const cached = this.buffers.get(fileName);
    if (cached) {
      this.buffers.delete(fileName);
      this.buffers.set(fileName, cached);
      return cached;
    }
    const promise = this.readBytes(fileName).then(async (bytes) => {
      const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      return ctx.decodeAudioData(copy as ArrayBuffer);
    });
    promise.catch(() => {
      if (this.buffers.get(fileName) === promise) this.buffers.delete(fileName);
    });
    this.buffers.set(fileName, promise);
    while (this.buffers.size > this.maxEntries) {
      const oldest = this.buffers.keys().next().value as string | undefined;
      if (oldest === undefined || oldest === fileName) break;
      this.buffers.delete(oldest);
    }
    return promise;
  }

  retainOnly(fileNames: string[]): void {
    const keep = new Set(fileNames);
    for (const key of [...this.buffers.keys()]) {
      if (!keep.has(key)) this.buffers.delete(key);
    }
  }

  async prepare(ctx: AudioContext, ref: SampleRef): Promise<void> {
    await this.getBuffer(ctx, ref.fileName);
  }

  async createVoice(
    ctx: BaseAudioContext,
    destination: AudioNode,
    ref: SampleRef,
    pitch: number,
    velocity: number,
    options: { when: number; duration?: number; detuneCents?: number },
    decodeCtx?: AudioContext,
  ): Promise<VoiceHandle | null> {
    const decoder = typeof AudioContext !== 'undefined' && ctx instanceof AudioContext ? ctx : decodeCtx;
    if (!decoder) return null;
    let buffer: AudioBuffer;
    try {
      buffer = await this.getBuffer(decoder, ref.fileName);
    } catch {
      throw new Error(`No se pudo decodificar la muestra «${ref.originalName}».`);
    }
    const rate = 2 ** ((pitch - ref.rootKey) / 12);
    const peak = velocityToGain(velocity) * clamp(ref.gain, 0, 2) * 0.8;
    return createEnvelopedSampleVoice(ctx, destination, {
      when: options.when,
      duration: options.duration,
      buffer,
      playbackRate: rate,
      peak,
      attack: ref.attack,
      decay: 0.05,
      sustain: 1,
      release: ref.release,
      loop: ref.loop,
      loopStart: 0,
      loopEnd: buffer.duration,
      detuneCents: options.detuneCents,
    });
  }
}
