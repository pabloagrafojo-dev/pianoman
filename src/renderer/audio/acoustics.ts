/**
 * Acústica de sala realista y acondicionamiento tonal cálido del bus Master.
 * Compartido entre el motor en directo (AudioEngine) y el render offline (render.ts)
 * para que lo que escuchas tocando sea exactamente lo que se exporta a WAV/MP3.
 */

const EARLY_TAPS_L: Array<[number, number]> = [
  [0.016, 0.56],
  [0.023, -0.44],
  [0.031, 0.39],
  [0.043, -0.32],
  [0.055, 0.26],
  [0.067, -0.21],
];

const EARLY_TAPS_R: Array<[number, number]> = [
  [0.018, -0.54],
  [0.026, 0.45],
  [0.035, -0.37],
  [0.047, 0.31],
  [0.059, -0.25],
  [0.071, 0.2],
];

/**
 * Genera una respuesta al impulso estéreo de sala de madera / auditorio:
 * - Pre-delay natural (16 ms) para conservar la nitidez del ataque.
 * - Reflexiones tempranas estéreo asimétricas (sensación física de sala real).
 * - Cola difusa con amortiguación progresiva de agudos (HF damping) como en una sala real.
 */
export function buildConcertHallImpulse(ctx: BaseAudioContext, reverbTime: number): AudioBuffer {
  const seconds = Math.max(0.25, Math.min(8, reverbTime));
  const sr = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sr * seconds));
  const buffer = ctx.createBuffer(2, length, sr);
  const predelay = Math.floor(sr * 0.016);
  const earlyEnd = Math.floor(sr * 0.075);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    const taps = ch === 0 ? EARLY_TAPS_L : EARLY_TAPS_R;
    let seed = ch === 0 ? 0x243f6a88 : 0x85a308d3;
    let lp1 = 0;
    let lp2 = 0;

    // 1. Cola difusa con caída exponencial y absorción progresiva de agudos.
    for (let i = predelay; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      const t = (i - predelay) / Math.max(1, length - predelay);
      const decay = Math.exp(-5.4 * t) * (1 - t * 0.15);
      // Amortiguación progresiva: al principio aire natural, al final cola cálida de madera.
      const damp = 0.24 + 0.66 * Math.min(1, t * 1.45);
      lp1 = lp1 * damp + white * (1 - damp);
      lp2 = lp2 * (damp * 0.85) + lp1 * (1 - damp * 0.85);
      const diffuseRamp = i < earlyEnd ? (i - predelay) / Math.max(1, earlyEnd - predelay) : 1;
      data[i] = lp2 * decay * (0.35 + 0.65 * diffuseRamp) * 0.68;
    }

    // 2. Reflexiones tempranas discretas (suavizadas con un toque cálido).
    for (const [sec, amp] of taps) {
      const idx = Math.floor(sec * sr);
      if (idx >= length - 4) continue;
      // Pulso suavizado de 4 muestras para evitar resonancias metálicas de 1 muestra.
      data[idx] += amp * 0.18;
      data[idx + 1] += amp * 0.34;
      data[idx + 2] += amp * 0.22;
      data[idx + 3] += amp * 0.08;
    }

    // Normalización suave para consistencia de volumen independientemente de reverbTime.
    let energy = 0;
    for (let i = 0; i < length; i++) energy += data[i] * data[i];
    const rms = Math.sqrt(energy / Math.max(1, sr));
    const norm = rms > 0.0001 ? Math.min(2.2, 0.36 / rms) : 1;
    for (let i = 0; i < length; i++) data[i] *= norm;
  }

  return buffer;
}

export interface MasterToneChain {
  input: GainNode;
  compressor: DynamicsCompressorNode;
}

/**
 * Cadena tonal sutil de masterización que doma la banda nasal ("enlatada") en 3,1 kHz,
 * añade cuerpo cálido en 150 Hz y aire sedoso en 9,8 kHz antes de un compresor transparente.
 */
export function buildMasterToneChain(ctx: BaseAudioContext, destination: AudioNode): MasterToneChain {
  const input = ctx.createGain();

  const subClean = ctx.createBiquadFilter();
  subClean.type = 'highpass';
  subClean.frequency.value = 28;
  subClean.Q.value = 0.7;

  const warmth = ctx.createBiquadFilter();
  warmth.type = 'lowshelf';
  warmth.frequency.value = 150;
  warmth.gain.value = 1.6;

  const deBox = ctx.createBiquadFilter();
  deBox.type = 'peaking';
  deBox.frequency.value = 3100;
  deBox.Q.value = 1.15;
  deBox.gain.value = -1.8;

  const silkAir = ctx.createBiquadFilter();
  silkAir.type = 'highshelf';
  silkAir.frequency.value = 9800;
  silkAir.gain.value = 1.1;

  const smoothTop = ctx.createBiquadFilter();
  smoothTop.type = 'lowpass';
  smoothTop.frequency.value = Math.min(16800, ctx.sampleRate * 0.44);
  smoothTop.Q.value = 0.7;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 24;
  compressor.ratio.value = 2.4;
  compressor.attack.value = 0.014;
  compressor.release.value = 0.24;

  input.connect(subClean);
  subClean.connect(warmth);
  warmth.connect(deBox);
  deBox.connect(silkAir);
  silkAir.connect(smoothTop);
  smoothTop.connect(compressor);
  compressor.connect(destination);

  return { input, compressor };
}
