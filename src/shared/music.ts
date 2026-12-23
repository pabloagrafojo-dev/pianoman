import type {
  Clef,
  KeySignature,
  Note,
  Quantize,
  Song,
  SongFx,
  SongTrack,
  TimeSignature,
} from './types';

export const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export const LETTER_NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
export const LETTER_PCS = [0, 2, 4, 5, 7, 9, 11];
export const TRACK_COLORS = ['#0b6f79', '#d0522d', '#4a67b1', '#7a4da0', '#a47712', '#217a59', '#b13d62', '#3e7e99'];
export const TRACK_COLOR_NAMES = ['Marea', 'Coral', 'Índigo', 'Berenjena', 'Ocre', 'Salvia', 'Frambuesa', 'Mar'];

export const TIME_SIGNATURE_OPTIONS: TimeSignature[] = [
  { numerator: 4, denominator: 4 },
  { numerator: 3, denominator: 4 },
  { numerator: 2, denominator: 4 },
  { numerator: 6, denominator: 8 },
  { numerator: 9, denominator: 8 },
  { numerator: 12, denominator: 8 },
  { numerator: 5, denominator: 4 },
  { numerator: 7, denominator: 8 },
];

export const KEY_OPTIONS: KeySignature[] = [
  { fifths: 0, mode: 'major' },
  { fifths: 1, mode: 'major' },
  { fifths: 2, mode: 'major' },
  { fifths: -1, mode: 'major' },
  { fifths: -2, mode: 'major' },
  { fifths: 3, mode: 'major' },
  { fifths: -3, mode: 'major' },
  { fifths: 4, mode: 'major' },
  { fifths: -4, mode: 'major' },
  { fifths: 0, mode: 'minor' },
  { fifths: -1, mode: 'minor' },
  { fifths: 1, mode: 'minor' },
  { fifths: 2, mode: 'minor' },
  { fifths: -2, mode: 'minor' },
  { fifths: 3, mode: 'minor' },
  { fifths: -3, mode: 'minor' },
];

const MAJOR_KEYS: Record<number, string> = {
  [-7]: 'Do♭', [-6]: 'Sol♭', [-5]: 'Re♭', [-4]: 'La♭', [-3]: 'Mi♭', [-2]: 'Si♭', [-1]: 'Fa',
  0: 'Do', 1: 'Sol', 2: 'Re', 3: 'La', 4: 'Mi', 5: 'Si', 6: 'Fa♯', 7: 'Do♯',
};
const MINOR_KEYS: Record<number, string> = {
  [-7]: 'La♭', [-6]: 'Mi♭', [-5]: 'Si♭', [-4]: 'Fa', [-3]: 'Do', [-2]: 'Sol', [-1]: 'Re',
  0: 'La', 1: 'Mi', 2: 'Si', 3: 'Fa♯', 4: 'Do♯', 5: 'Sol♯', 6: 'Re♯', 7: 'La♯',
};

export const DURATION_OPTIONS: Array<{ beats: number; label: string; short: string; name: string }> = [
  { beats: 4, label: 'Redonda', short: '1', name: 'Redonda' },
  { beats: 2, label: 'Blanca', short: '1/2', name: 'Blanca' },
  { beats: 1, label: 'Negra', short: '1/4', name: 'Negra' },
  { beats: 0.5, label: 'Corchea', short: '1/8', name: 'Corchea' },
  { beats: 0.25, label: 'Semicorchea', short: '1/16', name: 'Semicorchea' },
  { beats: 0.125, label: 'Fusa', short: '1/32', name: 'Fusa' },
];

export const QUANTIZE_OPTIONS: Array<{ id: Quantize; label: string; beats: number }> = [
  { id: 'off', label: 'Sin cuantizar', beats: 0 },
  { id: '1/4', label: '1/4 · negra', beats: 1 },
  { id: '1/8', label: '1/8 · corchea', beats: 0.5 },
  { id: '1/16', label: '1/16 · semicorchea', beats: 0.25 },
  { id: '1/32', label: '1/32 · fusa', beats: 0.125 },
];

export const DEFAULT_FX: SongFx = {
  reverbTime: 2.4,
  reverbMix: 0.24,
  delayTime: 0.34,
  delayFeedback: 0.28,
  delayMix: 0.14,
  chorusRate: 0.7,
  chorusDepth: 0.45,
  chorusMix: 0.2,
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function uid(prefix: string): string {
  const raw =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  return `${prefix}_${raw.slice(0, 12)}`;
}

export function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_.:-]{2,96}$/.test(value);
}

export function midiToName(midi: number, flats = false): string {
  const safe = clamp(Math.round(midi), 0, 127);
  return `${(flats ? FLAT_NAMES : SHARP_NAMES)[safe % 12]}${Math.floor(safe / 12) - 1}`;
}

export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function noteNameToMidi(text: string): number | null {
  const match = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(text.trim());
  if (!match) return null;
  const letters = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const letter = letters.indexOf(match[1].toUpperCase());
  const pc = LETTER_PCS[letter];
  const accidental = match[2] === '#' || match[2] === '♯' ? 1 : match[2] === 'b' || match[2] === '♭' ? -1 : 0;
  return (Number(match[3]) + 1) * 12 + pc + accidental;
}

export function beatsPerBar(ts: TimeSignature): number {
  return (ts.numerator * 4) / ts.denominator;
}

export function barBeat(beat: number, ts: TimeSignature): { bar: number; beat: number; beatUnitBeats: number } {
  const barLen = beatsPerBar(ts);
  const safe = Math.max(0, beat);
  const barIndex = Math.floor((safe + 1e-7) / barLen);
  const unit = 4 / ts.denominator;
  const within = safe - barIndex * barLen;
  return {
    bar: barIndex + 1,
    beat: Math.min(ts.numerator, Math.floor((within + 1e-7) / unit) + 1),
    beatUnitBeats: unit,
  };
}

export function formatBarBeat(beat: number, ts: TimeSignature): string {
  const pos = barBeat(beat, ts);
  const frac = (Math.max(0, beat) / ts.denominator) * 0 + ((Math.max(0, beat) % (4 / ts.denominator)) / (4 / ts.denominator));
  return `${String(pos.bar).padStart(2, '0')}:${String(pos.beat).padStart(2, '0')}${frac > 0.02 ? '' : ''}`;
}

export function beatFromBar(bar: number, ts: TimeSignature, beatInBar = 1): number {
  return (Math.max(1, Math.round(bar)) - 1) * beatsPerBar(ts) + (Math.max(1, beatInBar) - 1) * (4 / ts.denominator);
}

export function keyName(key: KeySignature): string {
  const label = key.mode === 'minor' ? MINOR_KEYS[key.fifths] : MAJOR_KEYS[key.fifths] ?? 'Do';
  const n = Math.abs(key.fifths);
  const accidental = n === 0 ? 'sin alteraciones' : key.fifths > 0 ? `${n} ♯` : `${n} ♭`;
  return `${label} ${key.mode === 'minor' ? 'menor' : 'mayor'} · ${accidental}`;
}

export function keyShortName(key: KeySignature): string {
  const root = key.mode === 'minor' ? MINOR_KEYS[key.fifths] : MAJOR_KEYS[key.fifths] ?? 'Do';
  return `${root}${key.mode === 'minor' ? 'm' : ''}`;
}

export function timeSignatureName(ts: TimeSignature): string {
  return `${ts.numerator}/${ts.denominator}`;
}

/** Alteración (-1, 0, 1) que la armadura impone a cada letra (C..B). */
export function keyLetterAlterations(key: KeySignature): number[] {
  const alters = [0, 0, 0, 0, 0, 0, 0];
  const sharpOrder = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
  const flatOrder = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F
  if (key.fifths > 0) sharpOrder.slice(0, key.fifths).forEach((l) => (alters[l] = 1));
  if (key.fifths < 0) flatOrder.slice(0, -key.fifths).forEach((l) => (alters[l] = -1));
  return alters;
}

export function keySignaturePitchClasses(key: KeySignature): number[] {
  const alters = keyLetterAlterations(key);
  return LETTER_PCS.map((pc, i) => (pc + alters[i] + 12) % 12);
}

export interface SpelledNote {
  letterIndex: number;
  letter: string;
  accidental: number;
  octave: number;
  stepIndex: number;
}

/** Deletreo legible según la armadura (sostenidos en tonalidades sostenidas). */
export function spellPitch(pitch: number, key: KeySignature): SpelledNote {
  const safe = clamp(Math.round(pitch), 0, 127);
  const pc = safe % 12;
  const letterAlter = keyLetterAlterations(key);
  let letterIndex = 0;
  let accidental = 0;
  let octave = Math.floor(safe / 12) - 1;

  // Para cada letra, la altura escrita con la alteración de la armadura.
  const written = LETTER_PCS.map((base, i) => ({ base: base + letterAlter[i], i }));
  const octaveShifted = written.map((w) => ({ ...w, diff: ((pc - (w.base + 120)) % 12 + 12) % 12 }));
  octaveShifted.sort((a, b) => a.diff - b.diff);
  const nearest = octaveShifted[0];
  if (nearest && nearest.diff === 0) {
    letterIndex = nearest.i;
    accidental = letterAlter[nearest.i];
  } else {
    // Nota fuera de la escala: deletreo cromático habitual (C♯, E♭, F♯, G♯, B♭).
    const names: Array<[string, number]> = [
      ['C', 0], ['C', 1], ['D', 0], ['E', -1], ['E', 0], ['F', 0],
      ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['B', -1], ['B', 0],
    ];
    const entry = names[pc];
    letterIndex = LETTER_NAMES.indexOf(entry[0]);
    accidental = entry[1];
  }
  return {
    letterIndex,
    letter: LETTER_NAMES[letterIndex],
    accidental,
    octave,
    stepIndex: (octave + 1) * 7 + letterIndex,
  };
}

/** Altura MIDI de un grado diatónico (stepIndex: C4 = 28) dentro de la armadura. */
export function diatonicStepToMidi(stepIndex: number, key: KeySignature): number {
  const letterIndex = ((stepIndex % 7) + 7) % 7;
  const octave = Math.floor(stepIndex / 7) - 1;
  return (octave + 1) * 12 + LETTER_PCS[letterIndex] + keyLetterAlterations(key)[letterIndex];
}

export function quantizeGrid(quantize: Quantize): number {
  return QUANTIZE_OPTIONS.find((q) => q.id === quantize)?.beats ?? 0;
}

export function quantize(value: number, grid: number, mode: 'round' | 'floor' | 'ceil' = 'round'): number {
  if (!grid) return Math.max(0, value);
  const scaled = value / grid;
  const q = mode === 'floor' ? Math.floor(scaled + 1e-7) : mode === 'ceil' ? Math.ceil(scaled - 1e-7) : Math.round(scaled);
  return Math.max(0, q * grid);
}

export function durationLabel(beats: number): string {
  const exact = DURATION_OPTIONS.find((d) => Math.abs(d.beats - beats) < 1e-4);
  if (exact) return exact.label;
  const dotted = DURATION_OPTIONS.find((d) => Math.abs(d.beats * 1.5 - beats) < 1e-4);
  if (dotted) return `${dotted.label} con puntillo`;
  if (beats < 0.25) return `${beats.toFixed(3)} pulsos`;
  return `${Number(beats.toFixed(3))} pulsos`;
}

export function formatSeconds(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export function maxNoteEnd(track: Pick<SongTrack, 'notes'>): number {
  let end = 0;
  for (const n of track.notes) end = Math.max(end, n.startBeat + n.durationBeats);
  return end;
}

export function totalBeats(song: Song): number {
  let end = song.measures * beatsPerBar(song.timeSignature);
  for (const track of song.tracks) end = Math.max(end, maxNoteEnd(track));
  for (const clip of song.clips ?? []) end = Math.max(end, clip.startBeat + clip.lengthBeats);
  for (const hit of song.fxHits ?? []) end = Math.max(end, hit.startBeat + hit.durationBeats);
  for (const cue of song.cues) end = Math.max(end, cue.beat + beatsPerBar(song.timeSignature));
  return end;
}

export function songStats(song: Song): {
  totalBeats: number;
  seconds: number;
  noteCount: number;
  barCount: number;
  instrumentCount: number;
  minPitch: number | null;
  maxPitch: number | null;
} {
  let noteCount = 0;
  let minPitch = 127;
  let maxPitch = 0;
  for (const t of song.tracks) {
    noteCount += t.notes.length;
    for (const n of t.notes) {
      minPitch = Math.min(minPitch, n.pitch);
      maxPitch = Math.max(maxPitch, n.pitch);
    }
  }
  const beats = totalBeats(song);
  return {
    totalBeats: beats,
    seconds: (beats / song.bpm) * 60,
    noteCount,
    barCount: Math.ceil(beats / beatsPerBar(song.timeSignature) - 1e-6),
    instrumentCount: new Set(song.tracks.map((t) => t.instrumentId)).size,
    minPitch: noteCount ? minPitch : null,
    maxPitch: noteCount ? maxPitch : null,
  };
}

export function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
}

export function clefBaseStep(clef: Clef): number {
  // Línea inferior: E4 (índice diatónico 37) en clave de Sol; G2 (25) en clave de Fa.
  return clef === 'treble' ? 37 : 25;
}

export function prettyTimeSignature(ts: TimeSignature): string {
  return `${ts.numerator}/${ts.denominator}`;
}
