import type { Note, Song } from './types';
import { beatsPerBar, clamp, midiToName, totalBeats, uid } from './music';

const NOTE_BASE_PC: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const SPANISH_TO_ENGLISH: Array<[RegExp, string]> = [
  [/^DO/i, 'C'],
  [/^RE/i, 'D'],
  [/^MI/i, 'E'],
  [/^FA/i, 'F'],
  [/^SOL/i, 'G'],
  [/^LA/i, 'A'],
  [/^SI/i, 'B'],
];

function normalizeNoteRoot(raw: string): string {
  let s = raw.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  for (const [pattern, letter] of SPANISH_TO_ENGLISH) {
    if (pattern.test(s)) {
      s = s.replace(pattern, letter);
      break;
    }
  }
  return s;
}

/**
 * Convierte un nombre de nota (p. ej. "C4", "F#3", "Bb4", "Re4", "Sib3") a altura MIDI 0–127.
 */
export function parseNoteName(input: string): number {
  const s = normalizeNoteRoot(input);
  const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(s);
  if (!match) {
    throw new Error(`Nombre de nota no reconocido: «${input}». Usa formato como C4, F#3 o Bb4.`);
  }
  const letter = match[1].toUpperCase();
  const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  const octave = Number(match[3]);
  const midi = (octave + 1) * 12 + NOTE_BASE_PC[letter] + accidental;
  if (midi < 0 || midi > 127) {
    throw new Error(`La nota «${input}» queda fuera del rango MIDI 0–127.`);
  }
  return midi;
}

function parsePitchClass(rootText: string): number {
  const s = normalizeNoteRoot(rootText);
  const match = /^([A-Ga-g])([#b]?)$/.exec(s);
  if (!match) throw new Error(`Fundamental no reconocida: «${rootText}».`);
  const letter = match[1].toUpperCase();
  const acc = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  return (NOTE_BASE_PC[letter] + acc + 12) % 12;
}

const QUALITY_INTERVALS: Record<string, number[]> = {
  '': [0, 4, 7],
  maj: [0, 4, 7],
  M: [0, 4, 7],
  m: [0, 3, 7],
  min: [0, 3, 7],
  '-': [0, 3, 7],
  dim: [0, 3, 6],
  o: [0, 3, 6],
  aug: [0, 4, 8],
  '+': [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  sus: [0, 5, 7],
  '5': [0, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  M7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  min7: [0, 3, 7, 10],
  mMaj7: [0, 3, 7, 11],
  dim7: [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  'ø': [0, 3, 6, 10],
  'ø7': [0, 3, 6, 10],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  '9': [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
  '7sus4': [0, 5, 7, 10],
  '11': [0, 4, 7, 10, 14, 17],
  m11: [0, 3, 7, 10, 14, 17],
  '13': [0, 4, 7, 10, 14, 21],
};

export type ChordVoicing = 'close' | 'open' | 'pad' | 'arpeggio';

/**
 * Convierte un cifrado de acorde (p. ej. "Dm7", "G7", "Fmaj7", "D/F#", "Am9")
 * en un conjunto de alturas MIDI ordenadas con el voicing deseado.
 */
export function parseChordSymbol(symbol: string, octave = 3, voicing: ChordVoicing = 'close'): number[] {
  const clean = symbol.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  if (!clean) throw new Error('El símbolo de acorde no puede estar vacío.');
  const [chordPart, bassPart] = clean.split('/');
  const normalized = normalizeNoteRoot(chordPart);
  const match = /^([A-Ga-g])([#b]?)(.*)$/.exec(normalized);
  if (!match) {
    throw new Error(`Acorde no reconocido: «${symbol}». Ejemplos válidos: C, Am, Dm7, Fmaj7, G7, D/F#.`);
  }
  const rootPc = parsePitchClass(match[1] + match[2]);
  const rawQuality = match[3].trim();
  const intervals = QUALITY_INTERVALS[rawQuality];
  if (!intervals) {
    throw new Error(`Cualidad de acorde no soportada en «${symbol}» («${rawQuality}»). Usa p. ej. m, 7, maj7, m7, sus4, dim, aug, add9, m7b5, 9.`);
  }
  const baseMidi = clamp((Math.round(octave) + 1) * 12 + rootPc, 24, 96);
  let pitches = intervals.map((semi) => clamp(baseMidi + semi, 12, 115));

  if (voicing === 'open' && pitches.length >= 3) {
    // Voicing abierto orquestal: fundamental y 5ª abajo, 3ª (y 7ª) una octava arriba.
    const next = [...pitches];
    next[1] = clamp(next[1] + 12, 12, 115);
    pitches = next.sort((a, b) => a - b);
  } else if (voicing === 'pad') {
    const lowRoot = clamp(baseMidi - 12, 24, 96);
    if (!pitches.includes(lowRoot)) pitches = [lowRoot, ...pitches];
  }

  if (bassPart && bassPart.trim()) {
    const bassPc = parsePitchClass(bassPart.trim());
    let bassMidi = Math.floor(baseMidi / 12) * 12 + bassPc;
    if (bassMidi >= pitches[0]) bassMidi -= 12;
    bassMidi = clamp(bassMidi, 24, 96);
    pitches = [bassMidi, ...pitches.filter((p) => p !== bassMidi)];
  }

  return [...new Set(pitches)].sort((a, b) => a - b);
}

/**
 * Construye notas MIDI para un acorde (simultáneas o arpegiadas) listas para `note.addBatch`.
 */
export function buildChordNotes(options: {
  chord?: string;
  pitches?: number[];
  startBeat: number;
  durationBeats: number;
  octave?: number;
  velocity?: number;
  voicing?: ChordVoicing;
  arpeggioStepBeats?: number;
}): Note[] {
  const voicing = options.voicing ?? 'close';
  const velocity = clamp(Math.round(options.velocity ?? 84), 1, 127);
  const startBeat = Math.max(0, options.startBeat);
  const durationBeats = Math.max(0.125, options.durationBeats);

  const rawPitches =
    options.pitches && options.pitches.length > 0
      ? options.pitches.map((p) => clamp(Math.round(p), 0, 127))
      : options.chord
        ? parseChordSymbol(options.chord, options.octave ?? 3, voicing)
        : [];

  if (rawPitches.length === 0) {
    throw new Error('Cada acorde necesita «chord» (p. ej. "Dm7") o «pitches» (lista de alturas MIDI).');
  }

  if (voicing === 'arpeggio') {
    const step = clamp(options.arpeggioStepBeats ?? Math.min(0.5, durationBeats / rawPitches.length), 0.125, 2);
    const out: Note[] = [];
    let cursor = 0;
    let idx = 0;
    while (cursor < durationBeats - 1e-4 && out.length < 64) {
      const pitch = rawPitches[idx % rawPitches.length];
      const remaining = durationBeats - cursor;
      out.push({
        id: uid('n'),
        pitch,
        startBeat: Math.round((startBeat + cursor) * 10000) / 10000,
        durationBeats: Math.round(Math.min(remaining, Math.max(step, durationBeats - cursor) * 0.95) * 10000) / 10000,
        velocity: clamp(velocity + (idx % rawPitches.length === 0 ? 6 : -4), 1, 127),
      });
      cursor += step;
      idx += 1;
    }
    return out;
  }

  return rawPitches.map((pitch) => ({
    id: uid('n'),
    pitch,
    startBeat: Math.round(startBeat * 10000) / 10000,
    durationBeats: Math.round(durationBeats * 10000) / 10000,
    velocity,
  }));
}

/**
 * Resume compás a compás las notas y registros activos de la canción para que un agente de IA
 * entienda rápidamente la armonía y pueda escribir acordes, cuerdas o voces complementarias.
 */
export function summarizeSongByBar(song: Song): Array<{
  bar: number;
  startBeat: number;
  endBeat: number;
  tracks: Array<{ trackId: string; trackName: string; notes: string[]; lowest: string; highest: string }>;
}> {
  const barLen = beatsPerBar(song.timeSignature);
  const bars = Math.max(1, Math.min(128, Math.ceil(totalBeats(song) / barLen - 1e-6)));
  const preferFlats = song.keySignature.fifths < 0;
  const out: Array<{
    bar: number;
    startBeat: number;
    endBeat: number;
    tracks: Array<{ trackId: string; trackName: string; notes: string[]; lowest: string; highest: string }>;
  }> = [];

  for (let b = 0; b < bars; b++) {
    const startBeat = b * barLen;
    const endBeat = (b + 1) * barLen;
    const tracksInBar: Array<{ trackId: string; trackName: string; notes: string[]; lowest: string; highest: string }> = [];
    for (const track of song.tracks) {
      const inBar = track.notes.filter((n) => n.startBeat >= startBeat - 1e-5 && n.startBeat < endBeat - 1e-5);
      if (inBar.length === 0) continue;
      const pitches = inBar.map((n) => n.pitch);
      const uniqueNames = [...new Set(pitches.sort((a, z) => a - z).map((p) => midiToName(p, preferFlats)))];
      tracksInBar.push({
        trackId: track.id,
        trackName: track.name,
        notes: uniqueNames.slice(0, 12),
        lowest: midiToName(Math.min(...pitches), preferFlats),
        highest: midiToName(Math.max(...pitches), preferFlats),
      });
    }
    if (tracksInBar.length > 0) {
      out.push({ bar: b + 1, startBeat, endBeat, tracks: tracksInBar });
    }
  }
  return out;
}
