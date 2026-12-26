/*
 * Orquesta vista desde el podio del director.
 *
 * - Familias (cuerdas, maderas, metales, percusión, coro, teclados y arpa).
 * - Atriles: los papeles habituales de cada familia, con su colocación en la sala.
 * - Calidad de audio: cada sonido de la biblioteca recibe una nota y, al formar
 *   la orquesta, cada atril recibe siempre el mejor sonido disponible.
 */
import type { Clef, Instrument, Song, SongTrack, Workspace } from './types';

export type SectionId = 'strings' | 'woodwinds' | 'brass' | 'percussion' | 'choir' | 'keys';

export interface SectionInfo {
  id: SectionId;
  name: string;
  /** Nombre para «tocar por…» (p. ej. «Solo las cuerdas»). */
  plural: string;
  hint: string;
  color: string;
}

export const SECTIONS: SectionInfo[] = [
  { id: 'strings', name: 'Cuerdas', plural: 'las cuerdas', hint: 'Violines, violas, chelos y contrabajos', color: '#0b6f79' },
  { id: 'woodwinds', name: 'Maderas', plural: 'las maderas', hint: 'Flautas, oboes, clarinetes y fagotes', color: '#217a59' },
  { id: 'brass', name: 'Metales', plural: 'los metales', hint: 'Trompas, trompetas, trombones y tuba', color: '#a86a16' },
  { id: 'percussion', name: 'Percusión', plural: 'la percusión', hint: 'Timbales, láminas y percusión sinfónica', color: '#8a5a2b' },
  { id: 'choir', name: 'Coro y voces', plural: 'el coro', hint: 'Sopranos, altos, tenores y bajos', color: '#b04b6c' },
  { id: 'keys', name: 'Teclados, arpa y solistas', plural: 'teclados y solistas', hint: 'Piano, arpa, órgano y otros timbres', color: '#4a67b1' },
];

export function sectionInfo(id: SectionId): SectionInfo {
  return SECTIONS.find((s) => s.id === id) ?? SECTIONS[SECTIONS.length - 1];
}

/** Familia orquestal a la que pertenece un sonido de la biblioteca. */
export function sectionOfInstrument(instrument: Instrument | undefined | null): SectionId {
  if (!instrument) return 'keys';
  switch (instrument.category) {
    case 'Cuerdas frotadas':
      return 'strings';
    case 'Vientos madera':
      return 'woodwinds';
    case 'Vientos metal':
      return 'brass';
    case 'Percusión':
      return 'percussion';
    case 'Voces':
      return 'choir';
    case 'Bajos':
      return instrument.section === 'Contrabajo' || /contrabajo/i.test(instrument.name) ? 'strings' : 'keys';
    case 'Sintetizadores':
      return instrument.section === 'Pads vocales' ? 'choir' : 'keys';
    default:
      return 'keys';
  }
}

export function sectionOfTrack(workspace: Pick<Workspace, 'instruments'>, track: SongTrack): SectionId {
  return sectionOfInstrument(workspace.instruments.find((i) => i.id === track.instrumentId));
}

// ---------------------------------------------------------------------------
// Calidad de audio
// ---------------------------------------------------------------------------

export type QualityTier = 'concert' | 'hq' | 'sampled' | 'single' | 'synth';

export interface AudioQuality {
  /** 0–100; mayor es mejor. */
  score: number;
  tier: QualityTier;
  /** 1–5 para mostrar como nivel. */
  level: number;
  label: string;
  detail: string;
}

const HQ_BANK_HINT = /musescore|fluid|sonatina|vsco|salamander|virtual playing|symphonic|orchestra/i;

/**
 * Nota de calidad de audio de un sonido. Se basa en cómo está hecho:
 * muestras de concierto por capas de dinámica > bancos muestreados grandes >
 * banco muestreado ligero incluido > una sola muestra > síntesis.
 */
export function audioQuality(instrument: Instrument | undefined | null): AudioQuality {
  if (!instrument) return { score: 0, tier: 'synth', level: 1, label: 'Síntesis', detail: 'Sonido no disponible.' };
  if (instrument.source === 'sf2' && instrument.sf2) {
    const file = instrument.sf2.fileName;
    if (/steinway/i.test(file)) {
      return {
        score: 100,
        tier: 'concert',
        level: 5,
        label: 'Concierto',
        detail: 'Instrumento real grabado nota a nota con varias capas de dinámica.',
      };
    }
    if (instrument.sf2.origin === 'user') {
      const known = HQ_BANK_HINT.test(file) || instrument.tags.some((t) => HQ_BANK_HINT.test(t));
      return {
        score: known ? 86 : 78,
        tier: 'hq',
        level: 4,
        label: 'Muestreado HQ',
        detail: 'Banco muestreado grande añadido a tu biblioteca.',
      };
    }
    return {
      score: 64,
      tier: 'sampled',
      level: 3,
      label: 'Muestreado',
      detail: 'Instrumento real muestreado del banco ligero incluido.',
    };
  }
  if (instrument.source === 'sample') {
    return {
      score: 50,
      tier: 'single',
      level: 2,
      label: 'Muestra única',
      detail: 'Una sola grabación afinada a lo largo del teclado.',
    };
  }
  const vocal = Boolean(instrument.synth?.formant && instrument.synth.formant !== 'none');
  return {
    score: vocal ? 42 : 36,
    tier: 'synth',
    level: 1,
    label: 'Síntesis',
    detail: 'Sonido sintetizado: ligero y moldeable, menos realista que una grabación.',
  };
}

/** Ordena de mejor a peor calidad de audio (estable por nombre). */
export function sortByQuality<T extends Instrument>(instruments: T[]): T[] {
  return instruments
    .slice()
    .sort((a, b) => audioQuality(b).score - audioQuality(a).score || a.name.localeCompare(b.name, 'es'));
}

// ---------------------------------------------------------------------------
// Atriles
// ---------------------------------------------------------------------------

export interface ChairRole {
  id: string;
  name: string;
  section: SectionId;
  clef: Clef;
  /** Programas General MIDI (banco 0) que sirven para este atril. */
  programs: number[];
  /** Sonidos concretos de la biblioteca que también sirven, por orden de preferencia. */
  instrumentIds: string[];
  pan: number;
  volume: number;
  fxPresetId: string;
  color: string;
}

export const CHAIR_ROLES: ChairRole[] = [
  // Cuerdas: violines a la izquierda, violas al centro, chelos y contrabajos a la derecha.
  { id: 'violins-1', name: 'Violines I', section: 'strings', clef: 'treble', programs: [40], instrumentIds: ['sf2.generaluser.violin', 'synth.violines-1'], pan: -0.58, volume: 0.82, fxPresetId: 'fx.concert-hall', color: '#0b6f79' },
  { id: 'violins-2', name: 'Violines II', section: 'strings', clef: 'treble', programs: [40], instrumentIds: ['sf2.generaluser.violin', 'synth.violines-2'], pan: -0.28, volume: 0.76, fxPresetId: 'fx.concert-hall', color: '#2d7a75' },
  { id: 'violas', name: 'Violas', section: 'strings', clef: 'treble', programs: [41], instrumentIds: ['sf2.generaluser.viola', 'synth.violas-seccion'], pan: 0.08, volume: 0.74, fxPresetId: 'fx.concert-hall', color: '#4a67b1' },
  { id: 'cellos', name: 'Violonchelos', section: 'strings', clef: 'bass', programs: [42], instrumentIds: ['sf2.generaluser.cello', 'synth.chelos-seccion'], pan: 0.4, volume: 0.8, fxPresetId: 'fx.concert-hall', color: '#7a4da0' },
  { id: 'basses', name: 'Contrabajos', section: 'strings', clef: 'bass', programs: [43], instrumentIds: ['sf2.generaluser.double-bass', 'synth.contrabajos-arco', 'synth.contrabajo'], pan: 0.64, volume: 0.82, fxPresetId: 'fx.sub-weight', color: '#8a5a2b' },
  // Maderas
  { id: 'piccolo', name: 'Flautín', section: 'woodwinds', clef: 'treble', programs: [72], instrumentIds: ['sf2.generaluser.piccolo'], pan: -0.3, volume: 0.66, fxPresetId: 'fx.orchestral-air', color: '#3b9a78' },
  { id: 'flutes', name: 'Flautas', section: 'woodwinds', clef: 'treble', programs: [73], instrumentIds: ['sf2.generaluser.flute'], pan: -0.22, volume: 0.72, fxPresetId: 'fx.orchestral-air', color: '#217a59' },
  { id: 'oboes', name: 'Oboes', section: 'woodwinds', clef: 'treble', programs: [68], instrumentIds: ['sf2.generaluser.oboe'], pan: -0.06, volume: 0.7, fxPresetId: 'fx.orchestral-air', color: '#2f8a4f' },
  { id: 'english-horn', name: 'Corno inglés', section: 'woodwinds', clef: 'treble', programs: [69], instrumentIds: ['sf2.generaluser.english-horn'], pan: 0, volume: 0.7, fxPresetId: 'fx.orchestral-air', color: '#4c8f3c' },
  { id: 'clarinets', name: 'Clarinetes', section: 'woodwinds', clef: 'treble', programs: [71], instrumentIds: ['sf2.generaluser.clarinet'], pan: 0.1, volume: 0.72, fxPresetId: 'fx.orchestral-air', color: '#1f7f6c' },
  { id: 'bassoons', name: 'Fagotes', section: 'woodwinds', clef: 'bass', programs: [70], instrumentIds: ['sf2.generaluser.bassoon'], pan: 0.24, volume: 0.74, fxPresetId: 'fx.orchestral-air', color: '#56753a' },
  // Metales
  { id: 'horns', name: 'Trompas', section: 'brass', clef: 'treble', programs: [60], instrumentIds: ['sf2.generaluser.french-horns', 'sf2.generaluser.solo-horn'], pan: -0.32, volume: 0.78, fxPresetId: 'fx.concert-hall', color: '#a86a16' },
  { id: 'trumpets', name: 'Trompetas', section: 'brass', clef: 'treble', programs: [56], instrumentIds: ['sf2.generaluser.trumpet'], pan: 0.18, volume: 0.74, fxPresetId: 'fx.concert-hall', color: '#c05633' },
  { id: 'trombones', name: 'Trombones', section: 'brass', clef: 'bass', programs: [57], instrumentIds: ['sf2.generaluser.trombone'], pan: 0.36, volume: 0.76, fxPresetId: 'fx.concert-hall', color: '#b3521f' },
  { id: 'tuba', name: 'Tuba', section: 'brass', clef: 'bass', programs: [58], instrumentIds: ['sf2.generaluser.tuba'], pan: 0.5, volume: 0.78, fxPresetId: 'fx.sub-weight', color: '#8f4a1c' },
  // Percusión
  { id: 'timpani', name: 'Timbales', section: 'percussion', clef: 'bass', programs: [47], instrumentIds: ['sf2.generaluser.timpani'], pan: 0.05, volume: 0.84, fxPresetId: 'fx.dry-punch', color: '#8a5a2b' },
  { id: 'bass-drum', name: 'Bombo de concierto', section: 'percussion', clef: 'bass', programs: [], instrumentIds: ['sf2.generaluser.concert-bass-drum'], pan: -0.1, volume: 0.84, fxPresetId: 'fx.dry-punch', color: '#6f4a26' },
  { id: 'orch-kit', name: 'Percusión sinfónica', section: 'percussion', clef: 'treble', programs: [], instrumentIds: ['sf2.generaluser.orchestral-kit'], pan: 0.12, volume: 0.78, fxPresetId: 'fx.dry-punch', color: '#9a6a3a' },
  { id: 'marimba', name: 'Marimba', section: 'percussion', clef: 'treble', programs: [12], instrumentIds: ['sf2.generaluser.marimba'], pan: -0.4, volume: 0.74, fxPresetId: 'fx.intimate-chamber', color: '#a5743c' },
  { id: 'vibraphone', name: 'Vibráfono', section: 'percussion', clef: 'treble', programs: [11], instrumentIds: ['sf2.generaluser.vibraphone'], pan: 0.42, volume: 0.72, fxPresetId: 'fx.intimate-chamber', color: '#7d6a4a' },
  // Coro
  { id: 'sopranos', name: 'Sopranos', section: 'choir', clef: 'treble', programs: [52], instrumentIds: ['sf2.generaluser.choir', 'synth.coro-sopranos'], pan: -0.42, volume: 0.78, fxPresetId: 'fx.cathedral', color: '#b04b6c' },
  { id: 'altos', name: 'Altos', section: 'choir', clef: 'treble', programs: [53], instrumentIds: ['sf2.generaluser.voices', 'synth.coro-altos'], pan: -0.15, volume: 0.74, fxPresetId: 'fx.cathedral', color: '#8b5c8a' },
  { id: 'tenors', name: 'Tenores', section: 'choir', clef: 'treble', programs: [52], instrumentIds: ['sf2.generaluser.choir', 'synth.coro-tenores'], pan: 0.18, volume: 0.76, fxPresetId: 'fx.cathedral', color: '#6346a6' },
  { id: 'choir-basses', name: 'Bajos · Coro', section: 'choir', clef: 'bass', programs: [52], instrumentIds: ['sf2.generaluser.choir', 'synth.coro-bajos'], pan: 0.44, volume: 0.8, fxPresetId: 'fx.cathedral', color: '#4d3b8a' },
  // Teclados, arpa y solistas
  { id: 'piano', name: 'Piano', section: 'keys', clef: 'treble', programs: [0], instrumentIds: ['sf2.steinway.grand', 'sf2.generaluser.grand', 'synth.gran-piano'], pan: 0, volume: 0.8, fxPresetId: 'fx.intimate-chamber', color: '#2556a6' },
  { id: 'harp', name: 'Arpa', section: 'keys', clef: 'treble', programs: [46], instrumentIds: ['sf2.generaluser.harp'], pan: -0.46, volume: 0.74, fxPresetId: 'fx.concert-hall', color: '#3f73b5' },
  { id: 'organ', name: 'Órgano de tubos', section: 'keys', clef: 'treble', programs: [19], instrumentIds: ['sf2.generaluser.pipe-organ'], pan: 0, volume: 0.72, fxPresetId: 'fx.cathedral', color: '#5a5fa8' },
  { id: 'harpsichord', name: 'Clavicémbalo', section: 'keys', clef: 'treble', programs: [6], instrumentIds: ['sf2.generaluser.harpsichord'], pan: 0.1, volume: 0.7, fxPresetId: 'fx.intimate-chamber', color: '#4f6aa0' },
];

export function chairRole(id: string): ChairRole | undefined {
  return CHAIR_ROLES.find((r) => r.id === id);
}

/** Sonidos de la biblioteca que sirven para un atril, de mejor a peor calidad de audio. */
export function candidatesForRole(workspace: Pick<Workspace, 'instruments'>, role: ChairRole): Instrument[] {
  const matches = workspace.instruments.filter((instrument) => {
    if (role.instrumentIds.includes(instrument.id)) return true;
    if (instrument.source !== 'sf2' || !instrument.sf2) return false;
    return instrument.sf2.bank === 0 && role.programs.includes(instrument.sf2.program);
  });
  const preference = (instrument: Instrument): number => {
    const index = role.instrumentIds.indexOf(instrument.id);
    return index === -1 ? role.instrumentIds.length : index;
  };
  return matches.sort(
    (a, b) =>
      audioQuality(b).score - audioQuality(a).score ||
      preference(a) - preference(b) ||
      a.name.localeCompare(b.name, 'es'),
  );
}

/** El mejor sonido disponible para un atril, o `null` si la biblioteca no tiene ninguno. */
export function bestInstrumentForRole(workspace: Pick<Workspace, 'instruments'>, role: ChairRole): Instrument | null {
  return candidatesForRole(workspace, role)[0] ?? null;
}

/** Sonidos de la misma familia que un instrumento dado, de mejor a peor calidad. */
export function instrumentsOfSection(workspace: Pick<Workspace, 'instruments'>, section: SectionId): Instrument[] {
  return sortByQuality(workspace.instruments.filter((i) => sectionOfInstrument(i) === section));
}

// ---------------------------------------------------------------------------
// Formaciones
// ---------------------------------------------------------------------------

export interface EnsemblePreset {
  id: string;
  name: string;
  description: string;
  /** Atriles y cuántos de cada uno. */
  chairs: Record<string, number>;
}

export const ENSEMBLE_PRESETS: EnsemblePreset[] = [
  {
    id: 'ens.quartet',
    name: 'Cuarteto de cuerda',
    description: 'Dos violines, viola y violonchelo.',
    chairs: { 'violins-1': 1, 'violins-2': 1, violas: 1, cellos: 1 },
  },
  {
    id: 'ens.strings',
    name: 'Orquesta de cuerda',
    description: 'Las cinco cuerdas, de violines I a contrabajos.',
    chairs: { 'violins-1': 1, 'violins-2': 1, violas: 1, cellos: 1, basses: 1 },
  },
  {
    id: 'ens.chamber',
    name: 'Orquesta de cámara',
    description: 'Cuerdas, maderas a uno, trompas y timbales.',
    chairs: { 'violins-1': 1, 'violins-2': 1, violas: 1, cellos: 1, basses: 1, flutes: 1, oboes: 1, clarinets: 1, bassoons: 1, horns: 1, timpani: 1 },
  },
  {
    id: 'ens.philharmonic',
    name: 'Filarmónica',
    description: 'Cuerdas, maderas, metales completos, percusión y arpa.',
    chairs: {
      'violins-1': 1, 'violins-2': 1, violas: 1, cellos: 1, basses: 1,
      flutes: 1, oboes: 1, clarinets: 1, bassoons: 1,
      horns: 1, trumpets: 1, trombones: 1, tuba: 1,
      timpani: 1, 'orch-kit': 1, harp: 1,
    },
  },
  {
    id: 'ens.choir',
    name: 'Coro SATB',
    description: 'Sopranos, altos, tenores y bajos.',
    chairs: { sopranos: 1, altos: 1, tenors: 1, 'choir-basses': 1 },
  },
];

/** Nombre de pista para la copia n-ésima de un atril («Flautas», «Flautas 2»…). */
export function chairTrackName(role: ChairRole, index: number): string {
  return index === 0 ? role.name : `${role.name} ${index + 1}`;
}

/** Cuántas pistas de la canción ocupan ya un atril (por nombre). */
export function existingChairCount(song: Pick<Song, 'tracks'>, role: ChairRole): number {
  const base = role.name.toLowerCase();
  return song.tracks.filter((t) => {
    const name = t.name.trim().toLowerCase();
    return name === base || (name.startsWith(`${base} `) && /^\d+$/.test(name.slice(base.length + 1)));
  }).length;
}

/** Pistas de la canción agrupadas por familia, en el orden de la partitura de director. */
export function groupTracksBySection(
  workspace: Pick<Workspace, 'instruments'>,
  song: Pick<Song, 'tracks'>,
): Array<{ section: SectionInfo; tracks: SongTrack[] }> {
  return SECTIONS.map((section) => ({
    section,
    tracks: song.tracks.filter((t) => sectionOfTrack(workspace, t) === section.id),
  }));
}

/** Qué está sonando según los solos y silencios de la canción. */
export function soundingSummary(workspace: Pick<Workspace, 'instruments'>, song: Pick<Song, 'tracks'>): string {
  if (song.tracks.length === 0) return 'Sin instrumentos';
  const anySolo = song.tracks.some((t) => t.solo);
  const audible = song.tracks.filter((t) => !t.muted && (!anySolo || t.solo));
  if (audible.length === 0) return 'Silencio';
  if (audible.length === song.tracks.length) return 'Tutti';
  const groups = groupTracksBySection(workspace, song).filter((g) => g.tracks.length > 0);
  const whole = groups.filter((g) => g.tracks.every((t) => audible.includes(t)));
  const covered = new Set(whole.flatMap((g) => g.tracks));
  const rest = audible.filter((t) => !covered.has(t));
  const parts = [...whole.map((g) => g.section.name), ...rest.map((t) => t.name)];
  if (parts.length > 3) return `${parts.slice(0, 3).join(' · ')} +${parts.length - 3}`;
  return parts.join(' · ');
}
