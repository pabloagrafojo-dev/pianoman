/* Lector SoundFont 2 (.sf2) sin dependencias: RIFF → presets → zonas → PCM. */

export interface Sf2Preset {
  index: number;
  name: string;
  bank: number;
  program: number;
  zoneCount: number;
}

export interface Sf2Zone {
  sampleIndex: number;
  keyLow: number;
  keyHigh: number;
  velLow: number;
  velHigh: number;
  rootKey: number;
  coarseTune: number;
  fineTune: number;
  pitchCorrection: number;
  scaleTuning: number;
  loopMode: 0 | 1 | 3;
  sampleStart: number;
  sampleEnd: number;
  loopStart: number;
  loopEnd: number;
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  attenuation: number;
  pan: number;
  /** Frecuencia de corte paso-bajo inicial SF2.01 en Hz (gen #8). */
  filterFc: number;
  /** Resonancia del filtro en dB (gen #9, 0..12 dB aprox). */
  filterQ: number;
  /** Modulación de la envolvente sobre el filtro en cents (gen #11). */
  modEnvToFilterFc: number;
  modEnvAttack: number;
  modEnvDecay: number;
  modEnvSustain: number;
  /** Vibrato nativo del SoundFont: profundidad en cents (gen #6), retardo en s (#23) y frecuencia Hz (#24). */
  vibLfoToPitch: number;
  vibLfoDelay: number;
  vibLfoFreq: number;
}

export interface Sf2Sample {
  index: number;
  name: string;
  start: number;
  end: number;
  loopStart: number;
  loopEnd: number;
  sampleRate: number;
  originalPitch: number;
  pitchCorrection: number;
  sampleType: number;
}

export interface Sf2File {
  name: string;
  presets: Sf2Preset[];
  zones: Sf2Zone[][];
  samples: Sf2Sample[];
  pcm: Int16Array;
}

interface Chunk {
  id: string;
  dataStart: number;
  dataEnd: number;
  children: Chunk[];
}

interface Bag {
  genNdx: number;
  modNdx: number;
}

interface RawPreset {
  name: string;
  bank: number;
  program: number;
  bagNdx: number;
}

interface RawInst {
  name: string;
  bagNdx: number;
}

interface RawSampleHeader {
  name: string;
  start: number;
  end: number;
  loopStart: number;
  loopEnd: number;
  sampleRate: number;
  originalPitch: number;
  pitchCorrection: number;
  sampleType: number;
}

type GenVal = { amount: number; raw: number };
type GenMap = Map<number, GenVal>;

function fourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function readName(view: DataView, offset: number, length = 20): string {
  let text = '';
  for (let i = 0; i < length; i++) {
    const c = view.getUint8(offset + i);
    if (c === 0) break;
    text += c >= 32 && c < 127 ? String.fromCharCode(c) : ' ';
  }
  return text.trim();
}

function parseChunks(view: DataView, start: number, end: number, depth = 0): Chunk[] {
  const out: Chunk[] = [];
  let pos = start;
  while (pos + 8 <= end && depth < 4) {
    const id = fourCC(view, pos);
    const size = view.getUint32(pos + 4, true);
    const dataStart = pos + 8;
    const dataEnd = Math.min(end, dataStart + size);
    if (dataEnd < dataStart) break;
    let chunkId = id;
    const chunk: Chunk = { id, dataStart, dataEnd, children: [] };
    if (id === 'LIST' && dataStart + 4 <= dataEnd) {
      chunkId = fourCC(view, dataStart);
      chunk.children = parseChunks(view, dataStart + 4, dataEnd, depth + 1);
    }
    out.push({ ...chunk, id: chunkId });
    pos = dataStart + size + (size & 1);
  }
  return out;
}

function findChild(chunks: Chunk[], id: string): Chunk | undefined {
  return chunks.find((c) => c.id === id);
}

function readBags(view: DataView, chunk: Chunk): Bag[] {
  const count = Math.floor((chunk.dataEnd - chunk.dataStart) / 4);
  const bags: Bag[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const p = chunk.dataStart + i * 4;
    bags[i] = { genNdx: view.getUint16(p, true), modNdx: view.getUint16(p + 2, true) };
  }
  return bags;
}

function readGenVals(view: DataView, chunk: Chunk): GenVal[] {
  const count = Math.floor((chunk.dataEnd - chunk.dataStart) / 4);
  const gens: GenVal[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const p = chunk.dataStart + i * 4;
    gens[i] = { amount: view.getInt16(p + 2, true), raw: view.getUint16(p + 2, true) };
  }
  return gens;
}

function readOps(view: DataView, chunk: Chunk): number[] {
  const count = Math.floor((chunk.dataEnd - chunk.dataStart) / 4);
  const ops: number[] = new Array(count);
  for (let i = 0; i < count; i++) {
    ops[i] = view.getUint16(chunk.dataStart + i * 4, true);
  }
  return ops;
}

/** Reconstruye el oper de cada generador emparejándolo con el array de operaciones. */
function makeBagGens(bags: Bag[], bagIndex: number, nextBagIndex: number, ops: number[], amounts: GenVal[]): GenMap {
  const start = bags[bagIndex]?.genNdx ?? 0;
  const end = Math.min(ops.length, bags[nextBagIndex]?.genNdx ?? ops.length);
  const map: GenMap = new Map();
  for (let i = start; i < end; i++) {
    const val = amounts[i];
    if (val) map.set(ops[i], val);
  }
  return map;
}

function mergeMaps(...maps: Array<GenMap | null | undefined>): GenMap {
  const out: GenMap = new Map();
  for (const map of maps) {
    if (!map) continue;
    for (const [k, v] of map) out.set(k, v);
  }
  return out;
}

/**
 * Combina la zona de instrumento con la del preset según SF2:
 * keyRange y velRange se intersectan; el resto de generadores del preset son
 * offsets que se suman a los del instrumento. Ciertos generadores solo tienen
 * sentido en el instrumento y no se suman.
 */
function mergeSf2Maps(instGens: GenMap, presetGens: GenMap): GenMap | null {
  const out = new Map(instGens);
  const instrumentOnly = new Set([0, 1, 2, 3, 4, 12, 45, 50, 53, 54, 57, 58]);
  for (const [oper, preset] of presetGens) {
    if (oper === 41) continue;
    if (oper === 43 || oper === 44) {
      const inst = instGens.get(oper);
      if (!inst) {
        out.set(oper, preset);
        continue;
      }
      const low = Math.max(inst.raw & 0xff, preset.raw & 0xff);
      const high = Math.min((inst.raw >> 8) & 0xff, (preset.raw >> 8) & 0xff);
      if (low > high) return null;
      out.set(oper, { amount: 0, raw: (low & 0xff) | ((high & 0xff) << 8) });
    } else if (instrumentOnly.has(oper)) {
      // Los generadores propios del instrumento no se suman a nivel de preset.
    } else if (instGens.has(oper)) {
      const inst = instGens.get(oper)!;
      const amount = Math.max(-32768, Math.min(32767, inst.amount + preset.amount));
      out.set(oper, { amount, raw: amount & 0xffff });
    } else {
      out.set(oper, preset);
    }
  }
  return out;
}

function raw(map: GenMap, oper: number, fallback: number): number {
  return map.get(oper)?.raw ?? fallback;
}

function signed(map: GenMap, oper: number, fallback: number): number {
  return map.get(oper)?.amount ?? fallback;
}

function timecentsToSeconds(tc: number): number {
  return Math.min(20, Math.max(0.001, 2 ** (tc / 1200)));
}

function absCentsToHz(cents: number, minHz: number, maxHz: number): number {
  return clamp(8.176 * 2 ** (cents / 1200), minHz, maxHz);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function parseSf2(data: Uint8Array): Sf2File {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.byteLength < 12 || fourCC(view, 0) !== 'RIFF' || fourCC(view, 8) !== 'sfbk') {
    throw new Error('El archivo no es un SoundFont SF2 válido (falta la cabecera RIFF/sfbk).');
  }
  const riffEnd = Math.min(data.byteLength, view.getUint32(4, true) + 8);
  const root = parseChunks(view, 12, riffEnd);
  const pdta = findChild(root, 'pdta');
  const sdta = findChild(root, 'sdta');
  if (!pdta || !sdta) throw new Error('El SoundFont está incompleto: faltan las secciones pdta o sdta.');

  const phdrChunk = findChild(pdta.children, 'phdr');
  const pbagChunk = findChild(pdta.children, 'pbag');
  const pgenChunk = findChild(pdta.children, 'pgen');
  const instChunk = findChild(pdta.children, 'inst');
  const ibagChunk = findChild(pdta.children, 'ibag');
  const igenChunk = findChild(pdta.children, 'igen');
  const shdrChunk = findChild(pdta.children, 'shdr');
  const smplChunk = findChild(sdta.children, 'smpl');
  if (!phdrChunk || !pbagChunk || !pgenChunk || !instChunk || !ibagChunk || !igenChunk || !shdrChunk) {
    throw new Error('El SoundFont no contiene todos los bloques de parámetros necesarios.');
  }

  // Presets
  const rawPresets: RawPreset[] = [];
  const phdrCount = Math.floor((phdrChunk.dataEnd - phdrChunk.dataStart) / 38);
  for (let i = 0; i < phdrCount; i++) {
    const p = phdrChunk.dataStart + i * 38;
    rawPresets.push({
      name: readName(view, p, 20),
      program: view.getUint16(p + 20, true),
      bank: view.getUint16(p + 22, true),
      bagNdx: view.getUint16(p + 24, true),
    });
  }
  // El último registro es el terminador EOP.
  if (rawPresets.length > 0) rawPresets.pop();

  // Instruments
  const rawInsts: RawInst[] = [];
  const instCount = Math.floor((instChunk.dataEnd - instChunk.dataStart) / 22);
  for (let i = 0; i < instCount; i++) {
    const p = instChunk.dataStart + i * 22;
    rawInsts.push({ name: readName(view, p, 20), bagNdx: view.getUint16(p + 20, true) });
  }
  if (rawInsts.length > 0) rawInsts.pop();

  // Samples
  const samples: Sf2Sample[] = [];
  const shdrCount = Math.floor((shdrChunk.dataEnd - shdrChunk.dataStart) / 46);
  for (let i = 0; i < shdrCount; i++) {
    const p = shdrChunk.dataStart + i * 46;
    const header: RawSampleHeader = {
      name: readName(view, p, 20),
      start: view.getUint32(p + 20, true),
      end: view.getUint32(p + 24, true),
      loopStart: view.getUint32(p + 28, true),
      loopEnd: view.getUint32(p + 32, true),
      sampleRate: view.getUint32(p + 36, true),
      originalPitch: view.getUint8(p + 40),
      pitchCorrection: view.getInt8(p + 41),
      sampleType: view.getUint16(p + 44, true),
    };
    samples.push({ index: i, ...header });
  }
  if (samples.length > 0) samples.pop();

  // PCM
  if (!smplChunk) throw new Error('El SoundFont no contiene datos de audio (smpl).');
  const pcmBytes = smplChunk.dataEnd - smplChunk.dataStart;
  const pcmLength = Math.floor(pcmBytes / 2);
  let pcm: Int16Array;
  const absOffset = data.byteOffset + smplChunk.dataStart;
  if (absOffset % 2 === 0) {
    // Copia independiente: no retener todo el ArrayBuffer del SF2 por un subvista.
    pcm = new Int16Array(data.buffer, absOffset, pcmLength).slice();
  } else {
    pcm = new Int16Array(pcmLength);
    for (let i = 0; i < pcmLength; i++) pcm[i] = view.getInt16(smplChunk.dataStart + i * 2, true);
  }

  const pbag = readBags(view, pbagChunk);
  const ibag = readBags(view, ibagChunk);
  const pOpsAll = { ops: readOps(view, pgenChunk), amounts: readGenVals(view, pgenChunk) };
  const iOpsAll = { ops: readOps(view, igenChunk), amounts: readGenVals(view, igenChunk) };

  const instZoneCache = new Map<number, { global: GenMap; zones: GenMap[] }>();
  function instrumentZones(instIndex: number): { global: GenMap; zones: GenMap[] } {
    const cached = instZoneCache.get(instIndex);
    if (cached) return cached;
    const inst = rawInsts[instIndex];
    if (!inst) return { global: new Map(), zones: [] };
    const startBag = inst.bagNdx;
    const endBag = rawInsts[instIndex + 1]?.bagNdx ?? ibag.length - 1;
    let global: GenMap = new Map();
    const zones: GenMap[] = [];
    for (let b = startBag; b < endBag; b++) {
      const map = makeBagGens(ibag, b, b + 1, iOpsAll.ops, iOpsAll.amounts);
      const isGlobal = !map.has(53) && !map.has(41);
      if (b === startBag && isGlobal) {
        global = map;
      } else if (map.has(53)) {
        zones.push(mergeMaps(global, map));
      }
    }
    const result = { global, zones };
    instZoneCache.set(instIndex, result);
    return result;
  }

  const presets: Sf2Preset[] = [];
  const zones: Sf2Zone[][] = [];

  for (let pi = 0; pi < rawPresets.length; pi++) {
    const preset = rawPresets[pi];
    const startBag = preset.bagNdx;
    const endBag = rawPresets[pi + 1]?.bagNdx ?? pbag.length - 1;
    let global: GenMap = new Map();
    const presetZones: Array<{ gens: GenMap; instIndex: number }> = [];
    for (let b = startBag; b < endBag; b++) {
      const map = makeBagGens(pbag, b, b + 1, pOpsAll.ops, pOpsAll.amounts);
      if (b === startBag && !map.has(41)) {
        global = map;
        continue;
      }
      if (map.has(41)) {
        presetZones.push({ gens: mergeMaps(global, map), instIndex: raw(map, 41, -1) });
      }
    }

    const presetOut: Sf2Zone[] = [];
    for (const pz of presetZones) {
      const instIndex = pz.instIndex;
      if (instIndex < 0 || instIndex >= rawInsts.length) continue;
      const iz = instrumentZones(instIndex);
      for (const sampleZone of iz.zones) {
        const sampleIndex = raw(sampleZone, 53, -1);
        const sample = samples[sampleIndex];
        if (!sample) continue;
        const merged = mergeSf2Maps(sampleZone, pz.gens);
        if (!merged) continue;
        const keyRange = raw(merged, 43, 0x7f00);
        const keyLow = keyRange & 0xff;
        const keyHigh = (keyRange >> 8) & 0xff;
        const velRange = raw(merged, 44, 0x7f00);
        const velLow = velRange & 0xff;
        const velHigh = (velRange >> 8) & 0xff;
        const startOffset = signed(merged, 0, 0) + signed(merged, 4, 0) * 32768;
        const endOffset = signed(merged, 1, 0) + signed(merged, 12, 0) * 32768;
        const loopStartOffset = signed(merged, 2, 0) + signed(merged, 45, 0) * 32768;
        const loopEndOffset = signed(merged, 3, 0) + signed(merged, 50, 0) * 32768;
        const sampleStart = clamp(sample.start + startOffset, 0, pcm.length);
        const sampleEnd = clamp(sample.end + endOffset, 0, pcm.length);
        if (sampleEnd <= sampleStart + 8) continue;
        const loopStart = clamp(sample.loopStart + loopStartOffset, sampleStart, sampleEnd);
        const loopEnd = clamp(sample.loopEnd + loopEndOffset, loopStart + 1, sampleEnd);
        const overrideRoot = merged.has(58) ? raw(merged, 58, 60) : sample.originalPitch;
        const rootKey = overrideRoot > 127 ? 60 : overrideRoot;
        const attackTc = signed(merged, 34, -12000);
        const decayTc = signed(merged, 36, -12000);
        const sustainCb = signed(merged, 37, 0);
        const releaseTc = signed(merged, 38, -12000);
        const attenuationCb = signed(merged, 48, 0);
        const pan = clamp(signed(merged, 17, 0) / 500, -1, 1);
        const loopModeRaw = raw(merged, 54, 0) & 3;
        const filterFcCents = signed(merged, 8, 13500);
        const filterQCb = clamp(signed(merged, 9, 0), 0, 960);
        const modEnvToFilterFc = clamp(signed(merged, 11, 0), -12000, 12000);
        const modEnvAttack = timecentsToSeconds(signed(merged, 26, -12000));
        const modEnvDecay = timecentsToSeconds(signed(merged, 28, -12000));
        const modEnvSustain = clamp(1 - clamp(signed(merged, 29, 0), 0, 1000) / 1000, 0, 1);
        const vibLfoToPitch = clamp(signed(merged, 6, 0), -1200, 1200);
        const vibLfoDelay = timecentsToSeconds(signed(merged, 23, -12000));
        const vibLfoFreq = absCentsToHz(signed(merged, 24, 0), 0.1, 20);
        presetOut.push({
          sampleIndex,
          keyLow,
          keyHigh,
          velLow,
          velHigh,
          rootKey,
          coarseTune: signed(merged, 51, 0),
          fineTune: signed(merged, 52, 0),
          pitchCorrection: sample.pitchCorrection,
          scaleTuning: signed(merged, 56, 100),
          loopMode: loopModeRaw === 1 ? 1 : loopModeRaw === 3 ? 3 : 0,
          sampleStart,
          sampleEnd,
          loopStart,
          loopEnd,
          attack: timecentsToSeconds(attackTc),
          decay: timecentsToSeconds(decayTc),
          sustain: clamp(10 ** (-Math.abs(sustainCb) / 200), 0, 1),
          release: timecentsToSeconds(releaseTc),
          attenuation: clamp(10 ** (-Math.abs(attenuationCb) / 200), 0, 1),
          pan,
          filterFc: absCentsToHz(filterFcCents, 20, 20000),
          filterQ: clamp(0.707 * 10 ** (filterQCb / 200), 0.5, 5.5),
          modEnvToFilterFc,
          modEnvAttack,
          modEnvDecay,
          modEnvSustain,
          vibLfoToPitch,
          vibLfoDelay,
          vibLfoFreq,
        });
      }
    }
    if (presetOut.length === 0) continue;
    presets.push({
      index: presets.length,
      name: preset.name || `Preset ${pi + 1}`,
      bank: preset.bank,
      program: preset.program,
      zoneCount: presetOut.length,
    });
    zones.push(presetOut);
  }

  return { name: '', presets, zones, samples, pcm };
}

export function headerSummary(data: Uint8Array): { format: string; bytes: number; chunks: string[] } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const head = fourCC(view, 0);
  return {
    format: head,
    bytes: data.byteLength,
    chunks: head === 'RIFF' ? [fourCC(view, 8)] : [],
  };
}
