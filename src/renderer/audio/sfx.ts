import type { FxPreset } from '../../shared/fxLibrary';
import { clamp } from '../../shared/music';
import type { VoiceHandle } from './synth';

const SFX_NOISE_CACHE = new WeakMap<BaseAudioContext, AudioBuffer>();

function noiseBuffer(ctx: BaseAudioContext, seconds = 2.5): AudioBuffer {
  const cached = SFX_NOISE_CACHE.get(ctx);
  if (cached && cached.duration >= seconds) return cached;
  const length = Math.max(1, Math.floor(ctx.sampleRate * Math.max(seconds, 3.2)));
  const buf = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let seed = ch === 0 ? 0x1234567 : 0x7654321;
    for (let i = 0; i < length; i++) {
      // PRNG determinista para renders offline reproducibles.
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
  }
  SFX_NOISE_CACHE.set(ctx, buf);
  return buf;
}

function makeDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 256;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const k = 1 + clamp(amount, 0, 1) * 28;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return curve;
}

export interface FxChainNodes {
  input: AudioNode;
  output: GainNode;
  nodes: AudioNode[];
}

/**
 * Construye una cadena DSP real para un preset de la Biblioteca de Efectos
 * (Highpass, Lowpass, Low-Shelf, Presence EQ, saturación WaveShaper y ganancia).
 */
export function buildFxInsertChain(ctx: BaseAudioContext, preset: FxPreset | undefined): FxChainNodes {
  const input = ctx.createGain();
  const output = ctx.createGain();
  output.gain.value = preset ? clamp(preset.outputGain, 0.2, 2) : 1;
  const nodes: AudioNode[] = [input, output];
  if (!preset || preset.id === 'fx.clean') {
    input.connect(output);
    return { input, output, nodes };
  }

  let head: AudioNode = input;
  if (preset.highpassHz > 15) {
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = clamp(preset.highpassHz, 20, 4000);
    hp.Q.value = 0.7;
    head.connect(hp);
    head = hp;
    nodes.push(hp);
  }
  if (preset.lowpassHz < 19500) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = clamp(preset.lowpassHz, 250, 19500);
    lp.Q.value = 0.75;
    head.connect(lp);
    head = lp;
    nodes.push(lp);
  }
  if (Math.abs(preset.lowShelfDb) > 0.1) {
    const low = ctx.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 140;
    low.gain.value = clamp(preset.lowShelfDb, -12, 12);
    head.connect(low);
    head = low;
    nodes.push(low);
  }
  if (Math.abs(preset.presenceDb) > 0.1) {
    const eq = ctx.createBiquadFilter();
    eq.type = 'peaking';
    eq.frequency.value = clamp(preset.presenceHz || 3000, 300, 10000);
    eq.Q.value = 1.1;
    eq.gain.value = clamp(preset.presenceDb, -12, 12);
    head.connect(eq);
    head = eq;
    nodes.push(eq);
  }
  if (preset.drive > 0.02) {
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDriveCurve(preset.drive);
    shaper.oversample = '2x';
    head.connect(shaper);
    head = shaper;
    nodes.push(shaper);
  }
  head.connect(output);
  return { input, output, nodes };
}

/**
 * Sintetiza cualquiera de los 16 golpes, impactos y transiciones de SFX_LIBRARY
 * tanto en directo (AudioContext) como en render offline (OfflineAudioContext).
 */
export function scheduleSfxHit(
  ctx: BaseAudioContext,
  destination: AudioNode,
  sfxId: string,
  options: { when: number; durationSec: number; velocity: number; pan?: number },
): VoiceHandle {
  const t0 = Math.max(options.when, ctx.currentTime + 0.002);
  const dur = clamp(options.durationSec, 0.12, 12);
  const vel = clamp(options.velocity / 127, 0.05, 1) ** 1.15;

  const out = ctx.createGain();
  out.gain.value = vel * 0.85;
  const sources: Array<OscillatorNode | AudioBufferSourceNode> = [];
  const nodes: AudioNode[] = [out];
  if (options.pan && Math.abs(options.pan) > 0.01 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(options.pan, -1, 1);
    out.connect(panner);
    panner.connect(destination);
    nodes.push(panner);
  } else {
    out.connect(destination);
  }

  const addNoiseBurst = (
    start: number,
    length: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    gainPeak: number,
    attack = 0.004,
  ) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, length + 0.2);
    src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = filterType;
    flt.Q.value = q;
    flt.frequency.setValueAtTime(Math.max(40, freqStart), start);
    if (freqEnd !== freqStart) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + Math.max(0.02, length));
    }
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gainPeak, start + Math.min(attack, length * 0.45));
    env.gain.exponentialRampToValueAtTime(0.0001, start + length);
    src.connect(flt);
    flt.connect(env);
    env.connect(out);
    src.start(start);
    src.stop(start + length + 0.04);
    sources.push(src);
    nodes.push(src, flt, env);
  };

  const addTone = (
    type: OscillatorType,
    start: number,
    length: number,
    fStart: number,
    fEnd: number,
    gainPeak: number,
    attack = 0.004,
  ) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, fStart), start);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), start + Math.max(0.02, length));
    }
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gainPeak, start + Math.min(attack, length * 0.45));
    env.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(env);
    env.connect(out);
    osc.start(start);
    osc.stop(start + length + 0.04);
    sources.push(osc);
    nodes.push(osc, env);
  };

  switch (sfxId) {
    case 'sfx.sub-boom': {
      const len = Math.max(0.8, dur);
      addTone('sine', t0, len, 118, 34, 0.95, 0.005);
      addTone('triangle', t0, len * 0.65, 220, 48, 0.42, 0.003);
      addNoiseBurst(t0, Math.min(0.45, len * 0.4), 'lowpass', 950, 140, 1.2, 0.55, 0.003);
      break;
    }
    case 'sfx.orch-impact': {
      const len = Math.max(0.9, dur);
      addTone('sine', t0, len, 130, 44, 0.85, 0.004);
      // Acorde grave de metal dramático (Re + La + Re)
      for (const f of [73.42, 110, 146.83, 220]) {
        addTone('sawtooth', t0, len * 0.85, f * 1.01, f, 0.16, 0.015);
      }
      addNoiseBurst(t0, Math.min(0.7, len * 0.6), 'bandpass', 1800, 500, 0.9, 0.45, 0.005);
      break;
    }
    case 'sfx.bass-drum': {
      const len = Math.max(0.6, dur);
      addTone('sine', t0, len, 96, 42, 0.95, 0.006);
      addNoiseBurst(t0, 0.18, 'lowpass', 420, 110, 0.8, 0.48, 0.004);
      break;
    }
    case 'sfx.timpani-hit': {
      const len = Math.max(0.55, dur);
      addTone('sine', t0, len, 148, 110, 0.85, 0.004);
      addTone('triangle', t0, len * 0.72, 221, 165, 0.34, 0.003);
      addNoiseBurst(t0, 0.11, 'bandpass', 650, 260, 1.8, 0.36, 0.002);
      break;
    }
    case 'sfx.timpani-roll': {
      const len = Math.max(0.8, dur);
      const hits = Math.max(8, Math.min(40, Math.floor(len * 13)));
      for (let i = 0; i < hits; i++) {
        const frac = i / Math.max(1, hits - 1);
        const at = t0 + frac * (len - 0.12);
        const amp = 0.15 + frac * frac * 0.78;
        addTone('sine', at, 0.19, 132, 110, amp * 0.72, 0.003);
        addNoiseBurst(at, 0.06, 'bandpass', 540, 280, 1.4, amp * 0.28, 0.002);
      }
      break;
    }
    case 'sfx.snare-hit': {
      addTone('triangle', t0, 0.16, 215, 138, 0.52, 0.002);
      addNoiseBurst(t0, Math.min(0.45, Math.max(0.22, dur)), 'highpass', 1500, 1100, 0.7, 0.75, 0.002);
      break;
    }
    case 'sfx.cymbal-crash': {
      const len = Math.max(1.1, dur);
      addNoiseBurst(t0, len, 'highpass', 3600, 2400, 0.6, 0.72, 0.006);
      addNoiseBurst(t0, len * 0.85, 'bandpass', 6800, 4200, 1.4, 0.45, 0.008);
      break;
    }
    case 'sfx.cymbal-swell': {
      const len = Math.max(0.9, dur);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx, len + 0.5);
      src.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1600, t0);
      hp.frequency.exponentialRampToValueAtTime(4200, t0 + len * 0.88);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(0.8, t0 + len * 0.88);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + len + 0.35);
      src.connect(hp);
      hp.connect(env);
      env.connect(out);
      src.start(t0);
      src.stop(t0 + len + 0.42);
      sources.push(src);
      nodes.push(src, hp, env);
      break;
    }
    case 'sfx.gong': {
      const len = Math.max(2.2, dur);
      for (const [f, g] of [
        [98, 0.36],
        [152, 0.28],
        [231, 0.22],
        [347, 0.16],
        [519, 0.12],
      ]) {
        addTone('sine', t0, len, f * 1.01, f * 0.99, g, 0.025);
      }
      addNoiseBurst(t0, len * 0.9, 'bandpass', 1400, 620, 0.9, 0.42, 0.03);
      break;
    }
    case 'sfx.tubular-bell': {
      const len = Math.max(1.4, dur);
      // Parciales clásicos de campana tubular en Mi4
      for (const [ratio, g] of [
        [1, 0.42],
        [2, 0.28],
        [2.76, 0.2],
        [4.07, 0.12],
        [5.4, 0.08],
      ]) {
        addTone('sine', t0, len / Math.sqrt(ratio), 329.63 * ratio, 329.63 * ratio, g, 0.003);
      }
      break;
    }
    case 'sfx.riser-tension': {
      const len = Math.max(0.8, dur);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx, len + 0.3);
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.2;
      bp.frequency.setValueAtTime(180, t0);
      bp.frequency.exponentialRampToValueAtTime(5200, t0 + len * 0.94);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(0.76, t0 + len * 0.92);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + len + 0.12);
      src.connect(bp);
      bp.connect(env);
      env.connect(out);
      src.start(t0);
      src.stop(t0 + len + 0.18);
      sources.push(src);
      nodes.push(src, bp, env);
      addTone('sawtooth', t0, len, 90, 440, 0.22, len * 0.85);
      break;
    }
    case 'sfx.sub-drop': {
      const len = Math.max(0.7, dur);
      addTone('sine', t0, len, 140, 28, 0.95, 0.01);
      break;
    }
    case 'sfx.wood-knock': {
      addTone('sine', t0, 0.08, 760, 520, 0.65, 0.001);
      addTone('triangle', t0, 0.06, 1340, 980, 0.35, 0.001);
      addNoiseBurst(t0, 0.04, 'bandpass', 1800, 1200, 4, 0.3, 0.001);
      break;
    }
    case 'sfx.clap-snap': {
      for (let i = 0; i < 3; i++) {
        addNoiseBurst(t0 + i * 0.012, 0.09, 'bandpass', 2100 + i * 350, 1200, 1.3, 0.52, 0.002);
      }
      addNoiseBurst(t0 + 0.032, 0.22, 'bandpass', 1700, 900, 1, 0.65, 0.002);
      break;
    }
    case 'sfx.heartbeat': {
      addTone('sine', t0, 0.22, 82, 42, 0.88, 0.012);
      addTone('sine', t0 + 0.24, 0.26, 72, 36, 0.68, 0.012);
      break;
    }
    case 'sfx.breath-wind':
    default: {
      const len = Math.max(0.8, dur);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx, len + 0.3);
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.6;
      bp.frequency.setValueAtTime(520, t0);
      bp.frequency.exponentialRampToValueAtTime(1400, t0 + len * 0.5);
      bp.frequency.exponentialRampToValueAtTime(420, t0 + len);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(0.45, t0 + len * 0.45);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
      src.connect(bp);
      bp.connect(env);
      env.connect(out);
      src.start(t0);
      src.stop(t0 + len + 0.08);
      sources.push(src);
      nodes.push(src, bp, env);
      break;
    }
  }
  let disposed = false;
  const disconnectAll = () => {
    if (disposed) return;
    disposed = true;
    for (const node of nodes) {
      try {
        node.disconnect();
      } catch {
        // ya desconectado
      }
    }
  };
  const stopSources = (when: number) => {
    for (const source of sources) {
      try {
        source.stop(when);
      } catch {
        // ya terminada
      }
    }
  };
  return {
    startedAt: t0,
    release(at?: number) {
      const when = Math.max(at ?? ctx.currentTime, ctx.currentTime);
      try {
        out.gain.cancelAndHoldAtTime(when);
      } catch {
        out.gain.cancelScheduledValues(when);
      }
      out.gain.setTargetAtTime(0, when, 0.015);
      stopSources(when + 0.12);
      if (typeof AudioContext !== 'undefined' && ctx instanceof AudioContext) setTimeout(disconnectAll, Math.max(0, (when - ctx.currentTime) * 1000) + 220);
    },
    hardStop() {
      const now = Math.max(ctx.currentTime, t0);
      try {
        out.gain.cancelScheduledValues(now);
        out.gain.setValueAtTime(0, now);
      } catch {
        // nodo ya desconectado
      }
      stopSources(now + 0.01);
      if (typeof AudioContext !== 'undefined' && ctx instanceof AudioContext) setTimeout(disconnectAll, 60);
    },
  };
}
