import type {
  Clef,
  Cue,
  FxHitEvent,
  Instrument,
  KeySignature,
  MidiControlMapping,
  Note,
  SampleRef,
  ScorePattern,
  Sf2Ref,
  SongFx,
  SynthConfig,
  TimeSignature,
  TrackClip,
  VocalFormant,
  Waveform,
} from './types';
import { clamp, isId, midiToName } from './music';
import { INSTRUMENT_CATEGORIES, SYNTH_LIMITS } from './builtinInstruments';
import { FX_PRESET_MAP } from './fxLibrary';
import { SFX_MAP } from './sfxLibrary';
import { MIDI_ACTION_IDS } from './midiMap';

export class CommandError extends Error {}

export function fail(message: string): never {
  throw new CommandError(message);
}

export function text(value: unknown, field: string, max: number, required = true): string {
  if (typeof value !== 'string') fail(`${field}: se esperaba texto.`);
  const clean = value.replace(/\u0000/g, '').trim();
  if (required && clean.length === 0) fail(`${field} no puede estar vacío.`);
  if (clean.length > max) fail(`${field} no puede superar ${max} caracteres.`);
  return clean;
}

export function bool(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') fail(`${field}: se esperaba verdadero o falso.`);
  return value;
}

export function finite(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${field}: debe ser un número finito.`);
  if (value < min || value > max) fail(`${field}: debe estar entre ${min} y ${max}.`);
  return value;
}

export function integer(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) fail(`${field}: debe ser un entero.`);
  if (value < min || value > max) fail(`${field}: debe estar entre ${min} y ${max}.`);
  return value;
}

export function oneOf<T extends string>(value: unknown, field: string, values: readonly T[]): T {
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) {
    fail(`${field}: valor no permitido (${values.join(', ')}).`);
  }
  return value as T;
}

export function hexColor(value: unknown, field = 'color'): string {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) fail(`${field}: color hexadecimal no válido.`);
  return value.toLowerCase();
}

export function cleanId(value: unknown, field = 'id'): string {
  if (!isId(value)) fail(`${field}: identificador no válido.`);
  return value;
}

export function validateTimeSignature(value: unknown): TimeSignature {
  if (!value || typeof value !== 'object') fail('Compás no válido.');
  const ts = value as Partial<TimeSignature>;
  const numerator = integer(ts.numerator, 'Compás (numerador)', 1, 16);
  if (typeof ts.denominator !== 'number' || ![1, 2, 4, 8, 16, 32].includes(ts.denominator)) {
    fail('Compás (denominador): valor no permitido (1, 2, 4, 8, 16, 32).');
  }
  const denominator = ts.denominator;
  if ((numerator * 4) / denominator > 16) fail('El compás no puede superar 16 pulsos de negra.');
  return { numerator, denominator };
}

export function validateKeySignature(value: unknown): KeySignature {
  if (!value || typeof value !== 'object') fail('Tonalidad no válida.');
  const key = value as Partial<KeySignature>;
  return {
    fifths: integer(key.fifths, 'Tonalidad (alteraciones)', -7, 7),
    mode: oneOf(key.mode, 'Tonalidad (modo)', ['major', 'minor'] as const),
  };
}

export function validateClef(value: unknown): Clef {
  return oneOf(value, 'Clave', ['treble', 'bass'] as const);
}

export function validateNote(value: unknown, label = 'Nota'): Note {
  if (!value || typeof value !== 'object') fail(`${label}: no válida.`);
  const n = value as Partial<Note>;
  return {
    id: cleanId(n.id, `${label} (id)`),
    pitch: integer(n.pitch, `${label} (altura)`, 0, 127),
    startBeat: Math.round(finite(n.startBeat, `${label} (inicio)`, 0, 16384) * 10000) / 10000,
    durationBeats: Math.round(finite(n.durationBeats, `${label} (duración)`, 0.01, 1024) * 10000) / 10000,
    velocity: integer(n.velocity, `${label} (velocity)`, 1, 127),
  };
}

export function validateNotePatch(patch: unknown): Partial<Omit<Note, 'id'>> {
  if (!patch || typeof patch !== 'object') fail('Cambios de nota no válidos.');
  const p = patch as Partial<Note>;
  const out: Partial<Omit<Note, 'id'>> = {};
  if (p.pitch !== undefined) out.pitch = integer(p.pitch, 'Altura', 0, 127);
  if (p.startBeat !== undefined) out.startBeat = Math.round(finite(p.startBeat, 'Inicio', 0, 16384) * 10000) / 10000;
  if (p.durationBeats !== undefined) {
    out.durationBeats = Math.round(finite(p.durationBeats, 'Duración', 0.01, 1024) * 10000) / 10000;
  }
  if (p.velocity !== undefined) out.velocity = integer(p.velocity, 'Velocity', 1, 127);
  if (Object.keys(out).length === 0) fail('No hay cambios de nota que aplicar.');
  return out;
}

export function validateCue(value: unknown): Cue {
  if (!value || typeof value !== 'object') fail('Indicación no válida.');
  const c = value as Partial<Cue>;
  const cue: Cue = {
    id: cleanId(c.id, 'Indicación (id)'),
    beat: Math.round(finite(c.beat, 'Indicación (pulso)', 0, 16384) * 10000) / 10000,
    label: text(c.label, 'Etiqueta de la indicación', 80),
    note: text(c.note ?? '', 'Nota del director', 600, false),
  };
  if (c.color !== undefined) cue.color = hexColor(c.color, 'Color de la indicación');
  return cue;
}

export function validateCuePatch(patch: unknown): Partial<Omit<Cue, 'id'>> {
  if (!patch || typeof patch !== 'object') fail('Cambios de indicación no válidos.');
  const p = patch as Partial<Cue>;
  const out: Partial<Omit<Cue, 'id'>> = {};
  if (p.beat !== undefined) out.beat = Math.round(finite(p.beat, 'Indicación (pulso)', 0, 16384) * 10000) / 10000;
  if (p.label !== undefined) out.label = text(p.label, 'Etiqueta de la indicación', 80);
  if (p.note !== undefined) out.note = text(p.note, 'Nota del director', 600, false);
  if (p.color !== undefined) out.color = hexColor(p.color, 'Color de la indicación');
  if (Object.keys(out).length === 0) fail('No hay cambios de indicación que aplicar.');
  return out;
}

export const WAVEFORMS: readonly Waveform[] = ['sine', 'triangle', 'sawtooth', 'square'];
export const VOCAL_FORMANTS: readonly VocalFormant[] = ['none', 'aah', 'ooh', 'eeh', 'soprano', 'alto', 'tenor', 'bass', 'epic'];

export function validateFxPresetId(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !FX_PRESET_MAP.has(value)) fail('Preset de efecto no válido.');
  return value;
}

export function validatePattern(value: unknown): ScorePattern {
  if (!value || typeof value !== 'object') fail('Bloque/patrón no válido.');
  const p = value as Partial<ScorePattern>;
  const rawNotes = Array.isArray(p.notes) ? p.notes : [];
  if (rawNotes.length > 5000) fail('Un patrón no puede superar 5.000 notas.');
  return {
    id: cleanId(p.id, 'Patrón (id)'),
    name: text(p.name, 'Nombre del patrón', 90),
    color: p.color ? hexColor(p.color, 'Color del patrón') : '#0b6f79',
    lengthBeats: Math.round(finite(p.lengthBeats, 'Duración del patrón', 0.25, 256) * 10000) / 10000,
    clef: validateClef(p.clef ?? 'treble'),
    instrumentId: typeof p.instrumentId === 'string' && p.instrumentId.length > 0 ? p.instrumentId : undefined,
    notes: rawNotes.map((n, idx) => validateNote(n, `Nota del patrón #${idx + 1}`)),
    fxPresetId: validateFxPresetId(p.fxPresetId),
    createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
  };
}

export function validateClip(value: unknown): TrackClip {
  if (!value || typeof value !== 'object') fail('Bloque en línea temporal no válido.');
  const c = value as Partial<TrackClip>;
  return {
    id: cleanId(c.id, 'Bloque (id)'),
    trackId: cleanId(c.trackId, 'Pista del bloque'),
    patternId: cleanId(c.patternId, 'Patrón del bloque'),
    name: c.name !== undefined && c.name !== '' ? text(c.name, 'Nombre del bloque', 90) : undefined,
    startBeat: Math.round(finite(c.startBeat, 'Inicio del bloque', 0, 16384) * 10000) / 10000,
    lengthBeats: Math.round(finite(c.lengthBeats, 'Duración del bloque', 0.25, 1024) * 10000) / 10000,
    loop: c.loop !== undefined ? bool(c.loop, 'Repetir bloque') : true,
    transpose: c.transpose !== undefined ? integer(c.transpose, 'Transposición', -24, 24) : 0,
    gain: c.gain !== undefined ? finite(c.gain, 'Ganancia del bloque', 0, 1.5) : 1,
    muted: c.muted !== undefined ? bool(c.muted, 'Silenciar bloque') : false,
    fxPresetId: validateFxPresetId(c.fxPresetId),
    color: c.color !== undefined && c.color !== '' ? hexColor(c.color, 'Color del bloque') : undefined,
  };
}

export function validateFxHit(value: unknown): FxHitEvent {
  if (!value || typeof value !== 'object') fail('Golpe o efecto no válido.');
  const h = value as Partial<FxHitEvent>;
  if (typeof h.sfxId !== 'string' || !SFX_MAP.has(h.sfxId)) fail('Sonido de efecto (sfxId) desconocido.');
  return {
    id: cleanId(h.id, 'Efecto (id)'),
    sfxId: h.sfxId,
    startBeat: Math.round(finite(h.startBeat, 'Inicio del efecto', 0, 16384) * 10000) / 10000,
    durationBeats: Math.round(finite(h.durationBeats ?? 1, 'Duración del efecto', 0.125, 64) * 10000) / 10000,
    velocity: integer(h.velocity ?? 104, 'Intensidad del efecto', 1, 127),
    pan: finite(h.pan ?? 0, 'Paneo del efecto', -1, 1),
    label: h.label !== undefined && h.label !== '' ? text(h.label, 'Etiqueta del efecto', 80) : undefined,
    fxPresetId: validateFxPresetId(h.fxPresetId),
  };
}

export function validateMidiMappings(value: unknown): MidiControlMapping[] {
  if (!Array.isArray(value)) fail('Lista de mapeos MIDI no válida.');
  if (value.length > 64) fail('No se pueden definir más de 64 controles MIDI.');
  return value.map((item, index) => {
    if (!item || typeof item !== 'object') fail(`Mapeo MIDI #${index + 1} no válido.`);
    const m = item as Partial<MidiControlMapping>;
    const kind = oneOf(m.kind, 'Tipo de control MIDI', ['cc', 'mmc', 'program', 'pitchbend', 'note'] as const);
    const action = oneOf(m.action, 'Acción MIDI', MIDI_ACTION_IDS);
    return {
      id: cleanId(m.id ?? `map_${index + 1}`, `Mapeo MIDI #${index + 1}`),
      label: text(m.label ?? `Control ${index + 1}`, 'Nombre del control MIDI', 80),
      hardwareSlot: typeof m.hardwareSlot === 'string' ? m.hardwareSlot.slice(0, 32) : undefined,
      kind,
      number: integer(m.number ?? 0, 'Número MIDI', 0, 127),
      action,
      mode: m.mode !== undefined ? oneOf(m.mode, 'Modo MIDI', ['continuous', 'toggle', 'trigger'] as const) : undefined,
      invert: m.invert !== undefined ? bool(m.invert, 'Invertir control MIDI') : undefined,
      sfxId: typeof m.sfxId === 'string' && SFX_MAP.has(m.sfxId) ? m.sfxId : undefined,
    };
  });
}

export function validateSynth(value: unknown, label = 'Sintetizador'): SynthConfig {
  if (!value || typeof value !== 'object') fail(`${label}: configuración no válida.`);
  const v = value as Partial<SynthConfig>;
  const out: SynthConfig = {
    osc1: oneOf(v.osc1, `${label} (osc 1)`, WAVEFORMS),
    osc1Gain: finite(v.osc1Gain, `${label} (ganancia osc 1)`, 0, 1),
    osc1Octave: integer(v.osc1Octave, `${label} (octava osc 1)`, -2, 2),
    osc2: oneOf(v.osc2, `${label} (osc 2)`, WAVEFORMS),
    osc2Gain: finite(v.osc2Gain, `${label} (ganancia osc 2)`, 0, 1),
    osc2Octave: integer(v.osc2Octave, `${label} (octava osc 2)`, -2, 2),
    osc2Detune: finite(v.osc2Detune, `${label} (detune osc 2)`, -50, 50),
    fmIndex: finite(v.fmIndex, `${label} (índice FM)`, 0, 8),
    fmRatio: finite(v.fmRatio, `${label} (ratio FM)`, 0.25, 8),
    noise: finite(v.noise, `${label} (ruido)`, 0, 0.5),
    attack: finite(v.attack, `${label} (ataque)`, 0.001, 3),
    decay: finite(v.decay, `${label} (decay)`, 0.01, 4),
    sustain: finite(v.sustain, `${label} (sustain)`, 0, 1),
    release: finite(v.release, `${label} (release)`, 0.02, 5),
    cutoff: finite(v.cutoff, `${label} (filtro)`, 180, 14000),
    resonance: finite(v.resonance, `${label} (resonancia)`, 0.1, 18),
    filterEnv: finite(v.filterEnv, `${label} (envolvente de filtro)`, -2, 5),
    lfoRate: finite(v.lfoRate, `${label} (LFO rate)`, 0.1, 12),
    lfoDepth: finite(v.lfoDepth, `${label} (LFO depth)`, 0, 40),
    unison: integer(v.unison, `${label} (voces)`, 1, 4),
    spread: finite(v.spread, `${label} (dispersión)`, 0, 40),
    formant: v.formant !== undefined ? oneOf(v.formant, `${label} (formante)`, VOCAL_FORMANTS) : undefined,
  };
  return out;
}

export function validateSynthPatch(current: SynthConfig, patch: unknown): SynthConfig {
  if (!patch || typeof patch !== 'object') fail('Cambios de sintetizador no válidos.');
  const out: SynthConfig = { ...current };
  const p = patch as Record<string, unknown>;
  for (const key of Object.keys(p)) {
    if (!(key in SYNTH_LIMITS) && key !== 'osc1' && key !== 'osc2' && key !== 'osc1Octave' && key !== 'osc2Octave' && key !== 'formant') {
      fail(`Parámetro de sintetizador desconocido: ${key}.`);
    }
  }
  if (p.osc1 !== undefined) out.osc1 = oneOf(p.osc1, 'Oscilador 1', WAVEFORMS);
  if (p.osc2 !== undefined) out.osc2 = oneOf(p.osc2, 'Oscilador 2', WAVEFORMS);
  if (p.osc1Octave !== undefined) out.osc1Octave = integer(p.osc1Octave, 'Octava osc 1', -2, 2);
  if (p.osc2Octave !== undefined) out.osc2Octave = integer(p.osc2Octave, 'Octava osc 2', -2, 2);
  if (p.formant !== undefined) out.formant = oneOf(p.formant, 'Formante vocal', VOCAL_FORMANTS);
  for (const [key, limit] of Object.entries(SYNTH_LIMITS)) {
    const value = p[key];
    if (value === undefined) continue;
    if (key === 'unison') {
      out.unison = integer(value, 'Voces', limit.min, limit.max);
    } else if (typeof value === 'number' && Number.isFinite(value) && value >= limit.min && value <= limit.max) {
      out[key as keyof typeof SYNTH_LIMITS] = value;
    } else {
      fail(`${key}: valor fuera de rango.`);
    }
  }
  return out;
}

export function validateSf2Ref(value: unknown): Sf2Ref {
  if (!value || typeof value !== 'object') fail('Referencia SoundFont no válida.');
  const s = value as Partial<Sf2Ref>;
  if (typeof s.fileName !== 'string' || !/^[a-zA-Z0-9_.-]{1,160}$/.test(s.fileName) || s.fileName.includes('..')) {
    fail('Referencia SoundFont: nombre de archivo no válido.');
  }
  return {
    fileName: s.fileName,
    presetIndex: integer(s.presetIndex, 'Preset SoundFont', 0, 100000),
    bank: integer(s.bank, 'Banco SoundFont', 0, 128),
    program: integer(s.program, 'Programa SoundFont', 0, 127),
    origin: oneOf(s.origin, 'Origen SoundFont', ['bundled', 'user'] as const),
  };
}

export function validateSampleRef(value: unknown): SampleRef {
  if (!value || typeof value !== 'object') fail('Referencia de muestra no válida.');
  const s = value as Partial<SampleRef>;
  if (typeof s.fileName !== 'string' || !/^[a-zA-Z0-9_.-]{1,160}$/.test(s.fileName) || s.fileName.includes('..')) {
    fail('Muestra: nombre de archivo no válido.');
  }
  return {
    fileName: s.fileName,
    originalName: text(s.originalName ?? 'muestra', 'Nombre original', 255),
    rootKey: integer(s.rootKey, 'Nota raíz', 0, 127),
    gain: finite(s.gain, 'Ganancia de muestra', 0, 2),
    attack: finite(s.attack, 'Ataque de muestra', 0, 3),
    release: finite(s.release, 'Release de muestra', 0.02, 5),
    loop: bool(s.loop, 'Bucle de muestra'),
  };
}

export function validateInstrument(value: unknown): Instrument {
  if (!value || typeof value !== 'object') fail('Instrumento no válido.');
  const i = value as Partial<Instrument>;
  const source = oneOf(i.source, 'Fuente del instrumento', ['synth', 'sf2', 'sample'] as const);
  const category = text(i.category, 'Categoría', 40);
  const out: Instrument = {
    id: cleanId(i.id, 'Instrumento (id)'),
    name: text(i.name, 'Nombre del instrumento', 90),
    category,
    description: text(i.description ?? '', 'Descripción del instrumento', 400, false),
    source,
    favorite: i.favorite === true,
    builtin: false,
    tags: Array.isArray(i.tags)
      ? i.tags.filter((t): t is string => typeof t === 'string').slice(0, 16).map((t) => t.slice(0, 48))
      : [],
    createdAt: typeof i.createdAt === 'string' ? i.createdAt : new Date().toISOString(),
  };
  if (typeof i.gmProgram === 'number') out.gmProgram = integer(i.gmProgram, 'Programa GM', 0, 127);
  if (typeof i.section === 'string' && i.section.trim()) out.section = text(i.section, 'Sección', 40);
  if (source === 'synth') out.synth = validateSynth(i.synth);
  if (source === 'sf2') out.sf2 = validateSf2Ref(i.sf2);
  if (source === 'sample') out.sample = validateSampleRef(i.sample);
  return out;
}

export function validateFxPatch(current: SongFx, patch: unknown): SongFx {
  if (!patch || typeof patch !== 'object') fail('Cambios de efectos no válidos.');
  const p = patch as Record<string, unknown>;
  const ranges: Record<keyof SongFx, [number, number]> = {
    reverbTime: [0.2, 8],
    reverbMix: [0, 1],
    delayTime: [0.04, 1.6],
    delayFeedback: [0, 0.85],
    delayMix: [0, 1],
    chorusRate: [0.05, 5],
    chorusDepth: [0, 1],
    chorusMix: [0, 1],
  };
  const out: SongFx = { ...current };
  for (const key of Object.keys(p)) {
    if (!(key in ranges)) fail(`Efecto desconocido: ${key}.`);
    const [min, max] = ranges[key as keyof SongFx];
    const value = finite(p[key], `Efecto ${key}`, min, max);
    out[key as keyof SongFx] = value;
  }
  return out;
}

export const ALLOWED_CATEGORIES = new Set(INSTRUMENT_CATEGORIES);

export function noteLabel(pitch: number): string {
  return midiToName(pitch);
}

export function clampRange(value: number, min: number, max: number): number {
  return clamp(value, min, max);
}
