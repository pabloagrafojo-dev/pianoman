import type { SynthConfig, VocalFormant, Waveform } from '../../shared/types';
import { clamp, midiToFrequency } from '../../shared/music';

export interface VoiceHandle {
  /** Dispara la fase de release; se puede llamar una sola vez. */
  release(at?: number): void;
  /** Corta de inmediato (pánico / parada de transporte). */
  hardStop(): void;
  /** Ajusta la afinación en vivo (p. ej. rueda de Pitch Bend en cents). */
  setDetune?(cents: number): void;
  readonly startedAt: number;
  readonly endsAt?: number;
}

/** Formantes vocales [F1, F2, F3] en Hz y factor Q para síntesis coral realista. */
const FORMANT_TABLE: Record<Exclude<VocalFormant, 'none'>, Array<[number, number, number]>> = {
  aah: [[710, 5.5, 1.0], [1150, 7.5, 0.72], [2650, 9.0, 0.34]],
  ooh: [[340, 5.0, 1.0], [720, 6.5, 0.62], [2350, 8.5, 0.22]],
  eeh: [[310, 5.5, 0.9], [2250, 8.5, 0.68], [2950, 10.0, 0.34]],
  soprano: [[780, 5.5, 1.0], [1320, 7.5, 0.78], [2950, 9.5, 0.45]],
  alto: [[620, 5.2, 1.0], [1080, 7.0, 0.74], [2550, 8.5, 0.34]],
  tenor: [[560, 5.4, 1.0], [1020, 7.2, 0.75], [2480, 9.0, 0.4]],
  bass: [[460, 5.0, 1.0], [880, 6.8, 0.68], [2250, 8.5, 0.32]],
  epic: [[680, 4.4, 1.0], [1220, 6.2, 0.86], [2720, 8.0, 0.5]],
};

const NOISE_CACHE = new WeakMap<BaseAudioContext, AudioBuffer>();

function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = NOISE_CACHE.get(ctx);
  if (cached) return cached;
  const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * 1.2)), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    last = 0.72 * last + 0.28 * white;
    data[i] = last;
  }
  NOISE_CACHE.set(ctx, buffer);
  return buffer;
}

type Startable = OscillatorNode | AudioBufferSourceNode;

interface CleanupBag {
  nodes: AudioNode[];
  sources: Startable[];
}

function cleanupBag(ctx: BaseAudioContext, bag: CleanupBag): { cleanup: () => void; schedule: (atContextTime: number) => void } {
  let cleaned = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (timer) clearTimeout(timer);
    for (const node of bag.sources) {
      try {
        node.stop();
      } catch {
        // la fuente ya terminó
      }
      try {
        node.disconnect();
      } catch {
        // ya desconectada
      }
    }
    for (const node of bag.nodes) {
      try {
        node.disconnect();
      } catch {
        // ya desconectada
      }
    }
  };
  const schedule = (atContextTime: number) => {
    if (!(typeof AudioContext !== 'undefined' && ctx instanceof AudioContext)) return;
    if (timer) clearTimeout(timer);
    // atContextTime es tiempo del AudioContext; el temporizador es tiempo real.
    timer = setTimeout(cleanup, Math.max(40, (atContextTime - ctx.currentTime) * 1000 + 100));
  };
  return { cleanup, schedule };
}

export function velocityToGain(velocity: number): number {
  const v = clamp(velocity / 127, 0.01, 1);
  return v ** 1.35;
}

export function createSynthVoice(
  ctx: BaseAudioContext,
  destination: AudioNode,
  synth: SynthConfig,
  pitch: number,
  velocity: number,
  options: { when: number; duration?: number; detuneCents?: number },
): VoiceHandle {
  const t0 = options.when;
  const freq = midiToFrequency(pitch);
  const vel = clamp(velocity / 127, 0.01, 1);

  const bag: CleanupBag = { nodes: [], sources: [] };
  const mix = ctx.createGain();
  mix.gain.value = 1;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = clamp(synth.resonance, 0.1, 18);
  const amp = ctx.createGain();
  amp.gain.value = 0;

  const nyquistGuard = Math.min(18000, ctx.sampleRate * 0.46);
  const baseCutoff = clamp(synth.cutoff * (0.72 + vel * 0.45), 140, nyquistGuard);
  const envStartCutoff = clamp(baseCutoff * 2 ** synth.filterEnv, 80, nyquistGuard);
  filter.frequency.setValueAtTime(envStartCutoff, t0);
  filter.frequency.exponentialRampToValueAtTime(baseCutoff, t0 + Math.max(0.025, synth.attack + synth.decay * 0.65));

  const attack = Math.max(0.001, synth.attack);
  const decay = Math.max(0.01, synth.decay);
  const peak = velocityToGain(velocity) * 0.27;
  const sustainLevel = Math.max(0.0001, peak * synth.sustain);
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(peak, t0 + attack);
  amp.gain.setTargetAtTime(sustainLevel, t0 + attack, decay / 3.2);

  mix.connect(filter);
  const formantKey = synth.formant && synth.formant !== 'none' ? synth.formant : null;
  if (formantKey && FORMANT_TABLE[formantKey]) {
    const dryBody = ctx.createGain();
    dryBody.gain.value = 0.24;
    filter.connect(dryBody);
    dryBody.connect(amp);
    bag.nodes.push(dryBody);
    for (const [fHz, q, level] of FORMANT_TABLE[formantKey]) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(nyquistGuard, fHz);
      bp.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = level * 1.35;
      filter.connect(bp);
      bp.connect(g);
      g.connect(amp);
      bag.nodes.push(bp, g);
    }
  } else {
    filter.connect(amp);
  }
  amp.connect(destination);
  bag.nodes.push(mix, filter, amp);

  const unison = Math.max(1, Math.round(synth.unison));
  const carriers: OscillatorNode[] = [];
  const detuneTargets: Array<{ osc: OscillatorNode; base: number }> = [];
  const initialBend = options.detuneCents ?? 0;

  for (let u = 0; u < unison; u++) {
    const spread = unison > 1 ? ((u / (unison - 1)) - 0.5) * synth.spread : 0;
    const carrier = ctx.createOscillator();
    carrier.type = synth.osc1 as Waveform;
    carrier.frequency.value = freq * 2 ** synth.osc1Octave;
    carrier.detune.value = spread + initialBend;
    carrier.connect(scaleGain(ctx, Math.max(0.0001, synth.osc1Gain / Math.sqrt(unison)), mix, bag));
    carrier.start(t0);
    bag.sources.push(carrier);
    carriers.push(carrier);
    detuneTargets.push({ osc: carrier, base: spread });

    if (synth.osc2Gain > 0.001) {
      const second = ctx.createOscillator();
      second.type = synth.osc2 as Waveform;
      second.frequency.value = freq * 2 ** synth.osc2Octave;
      const base2 = spread + synth.osc2Detune;
      second.detune.value = base2 + initialBend;
      second.connect(scaleGain(ctx, Math.max(0.0001, synth.osc2Gain / Math.sqrt(unison)), mix, bag));
      second.start(t0);
      bag.sources.push(second);
      detuneTargets.push({ osc: second, base: base2 });
    }

    if (synth.fmIndex > 0.001) {
      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.value = freq * 2 ** synth.osc1Octave * synth.fmRatio;
      const modDepth = ctx.createGain();
      const startDepth = synth.fmIndex * freq * 0.62 * (0.6 + vel * 0.55);
      modDepth.gain.setValueAtTime(startDepth, t0);
      modDepth.gain.setTargetAtTime(startDepth * 0.16, t0 + attack, Math.max(0.03, decay * 0.38));
      mod.connect(modDepth);
      modDepth.connect(carrier.frequency);
      mod.start(t0);
      bag.sources.push(mod);
      bag.nodes.push(modDepth);
    }
  }

  if (synth.lfoDepth > 0.01) {
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = synth.lfoRate;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = synth.lfoDepth;
    lfo.connect(lfoGain);
    for (const carrier of carriers) lfoGain.connect(carrier.detune);
    lfo.start(t0);
    bag.sources.push(lfo);
    bag.nodes.push(lfoGain);
  }

  if (synth.noise > 0.001) {
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    noise.loop = true;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = synth.noise * 0.4;
    noise.connect(noiseGain);
    noiseGain.connect(mix);
    noise.start(t0);
    bag.sources.push(noise);
    bag.nodes.push(noiseGain);
  }

  let releaseAt: number | undefined = options.duration !== undefined ? t0 + Math.max(0.02, options.duration) : undefined;
  const cleanupBagHandle = cleanupBag(ctx, bag);
  const cleanup = cleanupBagHandle.cleanup;
  let released = false;

  const doRelease = (at?: number) => {
    if (released) return;
    released = true;
    const when = Math.max(at ?? releaseAt ?? ctx.currentTime, t0, ctx.currentTime);
    const tau = Math.max(0.008, synth.release / 4.5);
    try {
      amp.gain.cancelAndHoldAtTime(when);
    } catch {
      amp.gain.cancelScheduledValues(when);
    }
    amp.gain.setTargetAtTime(0, when, tau);
    const stopAt = when + Math.max(0.04, synth.release) + 0.12;
    cleanupBagHandle.schedule(stopAt);
    for (const source of bag.sources) {
      try {
        source.stop(stopAt);
      } catch {
        // ya detenida
      }
    }
  };

  if (releaseAt !== undefined) doRelease(releaseAt);

  return {
    startedAt: t0,
    endsAt: releaseAt,
    setDetune(cents: number) {
      const now = ctx.currentTime;
      for (const item of detuneTargets) {
        try {
          item.osc.detune.setTargetAtTime(item.base + cents, now, 0.01);
        } catch {
          // voz finalizada
        }
      }
    },
    release(at?: number) {
      if (at !== undefined) releaseAt = at;
      doRelease(at ?? releaseAt);
    },
    hardStop() {
      if (released) {
        // Si ya estaba en release programado, forzamos un final cercano.
      }
      released = true;
      const now = Math.max(ctx.currentTime, t0);
      try {
        amp.gain.cancelAndHoldAtTime(now);
      } catch {
        amp.gain.cancelScheduledValues(now);
      }
      amp.gain.setTargetAtTime(0, now, 0.01);
      const stopAt = Math.max(now + 0.045, t0 + 0.01);
      for (const source of bag.sources) {
        try {
          source.stop(stopAt);
        } catch {
          // ya detenida
        }
      }
      if (typeof AudioContext !== 'undefined' && ctx instanceof AudioContext) {
        setTimeout(cleanup, 180);
      }
    },
  };
}

export function scaleGain(ctx: BaseAudioContext, value: number, destination: AudioNode, bag: CleanupBag): GainNode {
  const gain = ctx.createGain();
  gain.gain.value = value;
  gain.connect(destination);
  bag.nodes.push(gain);
  return gain;
}

export function createEnvelopedSampleVoice(
  ctx: BaseAudioContext,
  destination: AudioNode,
  options: {
    when: number;
    duration?: number;
    buffer: AudioBuffer;
    playbackRate: number;
    peak: number;
    attack: number;
    decay?: number;
    sustain?: number;
    release: number;
    loop?: boolean;
    loopStart?: number;
    loopEnd?: number;
    pan?: number;
    detuneCents?: number;
    /** Filtro paso-bajo dinámico SF2.01 (frecuencia inicial en Hz, Q y envolvente de brillo). */
    filterFc?: number;
    filterQ?: number;
    modEnvToFilterFc?: number;
    modEnvAttack?: number;
    modEnvDecay?: number;
    modEnvSustain?: number;
    /** Vibrato retardado SF2.01 (profundidad en cents, retardo en s y frecuencia Hz). */
    vibLfoToPitch?: number;
    vibLfoDelay?: number;
    vibLfoFreq?: number;
  },
): VoiceHandle {
  const t0 = options.when;
  const bag: CleanupBag = { nodes: [], sources: [] };
  const amp = ctx.createGain();
  amp.gain.value = 0;
  // Ataque mínimo de 2.5 ms para evitar clics digitales en muestras cortas.
  const attack = Math.max(0.0025, options.attack);
  const decay = Math.max(0.01, options.decay ?? 0.05);
  const sustain = options.sustain ?? 1;
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(options.peak, t0 + attack);
  amp.gain.setTargetAtTime(Math.max(0.00005, options.peak * sustain), t0 + attack, decay / 3.2);
  bag.nodes.push(amp);
  if (options.pan && Math.abs(options.pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(options.pan, -1, 1);
    amp.connect(panner);
    panner.connect(destination);
    bag.nodes.push(panner);
  } else {
    amp.connect(destination);
  }

  const source = ctx.createBufferSource();
  source.buffer = options.buffer;
  const baseRate = clamp(options.playbackRate, 0.01, 32);
  source.playbackRate.value = clamp(baseRate * 2 ** ((options.detuneCents ?? 0) / 1200), 0.01, 32);
  if (options.loop && options.loopStart !== undefined && options.loopEnd !== undefined && options.loopEnd > options.loopStart + 0.001) {
    source.loop = true;
    source.loopStart = clamp(options.loopStart, 0, Math.max(0, options.buffer.duration - 0.001));
    source.loopEnd = clamp(options.loopEnd, source.loopStart + 0.001, options.buffer.duration);
  }

  // Filtro paso-bajo dinámico SF2.01 (suaviza el sonido "enlatado" en dinámicas medias/suaves).
  const nyquistGuard = Math.min(18500, ctx.sampleRate * 0.45);
  const needsFilter =
    (options.filterFc !== undefined && options.filterFc < nyquistGuard - 200) ||
    (options.modEnvToFilterFc !== undefined && Math.abs(options.modEnvToFilterFc) > 20) ||
    (options.filterQ !== undefined && options.filterQ > 0.85);

  if (needsFilter) {
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.Q.value = clamp(options.filterQ ?? 0.72, 0.5, 5.5);
    const baseFc = clamp(options.filterFc ?? nyquistGuard, 220, nyquistGuard);
    const modCents = options.modEnvToFilterFc ?? 0;
    if (Math.abs(modCents) > 20) {
      const mAtk = Math.max(0.003, options.modEnvAttack ?? 0.01);
      const mDec = Math.max(0.02, options.modEnvDecay ?? 0.25);
      const mSus = clamp(options.modEnvSustain ?? 0, 0, 1);
      const peakFc = clamp(baseFc * 2 ** (modCents / 1200), 220, nyquistGuard);
      const susFc = clamp(baseFc * 2 ** ((modCents * mSus) / 1200), 220, nyquistGuard);
      flt.frequency.setValueAtTime(baseFc, t0);
      flt.frequency.exponentialRampToValueAtTime(peakFc, t0 + mAtk);
      flt.frequency.setTargetAtTime(susFc, t0 + mAtk, mDec / 3.2);
    } else {
      flt.frequency.setValueAtTime(baseFc, t0);
    }
    source.connect(flt);
    flt.connect(amp);
    bag.nodes.push(flt);
  } else {
    source.connect(amp);
  }

  // Vibrato retardado nativo del SoundFont (trompetas, violines, flautas, coros con vida orgánica).
  const vibDepth = options.vibLfoToPitch ?? 0;
  if (Math.abs(vibDepth) >= 1.5 && source.detune) {
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = clamp(options.vibLfoFreq ?? 5.2, 0.2, 16);
    const vibGain = ctx.createGain();
    const delay = clamp(options.vibLfoDelay ?? 0.25, 0.01, 4);
    vibGain.gain.setValueAtTime(0, t0);
    vibGain.gain.setValueAtTime(0, t0 + delay);
    vibGain.gain.linearRampToValueAtTime(clamp(vibDepth, -120, 120), t0 + delay + 0.32);
    lfo.connect(vibGain);
    vibGain.connect(source.detune);
    lfo.start(t0);
    bag.sources.push(lfo);
    bag.nodes.push(vibGain);
  }

  bag.sources.push(source);
  source.start(t0);

  let releaseAt: number | undefined = options.duration !== undefined ? t0 + Math.max(0.015, options.duration) : undefined;
  let released = false;
  const cleanupBagHandle = cleanupBag(ctx, bag);
  const cleanup = cleanupBagHandle.cleanup;
  source.onended = () => {
    cleanup();
  };

  const doRelease = (at?: number) => {
    if (released) return;
    released = true;
    const when = Math.max(at ?? releaseAt ?? ctx.currentTime, t0, ctx.currentTime);
    const tau = Math.max(0.008, options.release / 4.5);
    try {
      amp.gain.cancelAndHoldAtTime(when);
    } catch {
      amp.gain.cancelScheduledValues(when);
    }
    amp.gain.setTargetAtTime(0, when, tau);
    const stopAt = when + Math.max(0.035, options.release) + 0.1;
    cleanupBagHandle.schedule(stopAt);
    for (const s of bag.sources) {
      try {
        s.stop(stopAt);
      } catch {
        // ya detenida
      }
    }
  };
  if (releaseAt !== undefined) doRelease(releaseAt);

  return {
    startedAt: t0,
    endsAt: releaseAt,
    setDetune(cents: number) {
      try {
        source.playbackRate.setTargetAtTime(clamp(baseRate * 2 ** (cents / 1200), 0.01, 32), ctx.currentTime, 0.01);
      } catch {
        // voz finalizada
      }
    },
    release(at?: number) {
      if (at !== undefined) releaseAt = at;
      doRelease(at ?? releaseAt);
    },
    hardStop() {
      released = true;
      const now = Math.max(ctx.currentTime, t0);
      try {
        amp.gain.cancelAndHoldAtTime(now);
      } catch {
        amp.gain.cancelScheduledValues(now);
      }
      amp.gain.setTargetAtTime(0, now, 0.01);
      const stopAt = Math.max(now + 0.04, t0 + 0.01);
      for (const s of bag.sources) {
        try {
          s.stop(stopAt);
        } catch {
          // ya detenida
        }
      }
      if (typeof AudioContext !== 'undefined' && ctx instanceof AudioContext) setTimeout(cleanup, 160);
    },
  };
}
