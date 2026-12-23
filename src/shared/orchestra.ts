import type { Clef, Instrument, Workspace } from './types';

export interface OrchestraTrackSeed {
  name: string;
  preferredInstrumentIds: string[];
  clef: Clef;
  color: string;
  pan: number;
  volume: number;
  fxPresetId: string;
}

export interface OrchestraTemplate {
  id: string;
  name: string;
  badge: string;
  description: string;
  tracks: OrchestraTrackSeed[];
}

/**
 * Plantillas orquestales y corales listas con 1 clic, con colocación panorámica
 * sinfónica real (violines a la izquierda, violas al centro, chelos y contrabajos a la derecha).
 */
export const ORCHESTRA_TEMPLATES: OrchestraTemplate[] = [
  {
    id: 'tpl.strings-section',
    name: 'Cuerdas Sinfónicas (Cuerda por cuerda)',
    badge: '5 pistas',
    description: 'Violines I, Violines II, Violas, Violonchelos y Contrabajos con paneo real de sala de concierto.',
    tracks: [
      { name: 'Violines I', preferredInstrumentIds: ['synth.violines-1', 'sf2.generaluser.violin', 'sf2.generaluser.strings-fast'], clef: 'treble', color: '#0b6f79', pan: -0.58, volume: 0.82, fxPresetId: 'fx.concert-hall' },
      { name: 'Violines II', preferredInstrumentIds: ['synth.violines-2', 'sf2.generaluser.violin', 'sf2.generaluser.strings-slow'], clef: 'treble', color: '#2d7a75', pan: -0.28, volume: 0.76, fxPresetId: 'fx.concert-hall' },
      { name: 'Violas', preferredInstrumentIds: ['sf2.generaluser.viola', 'synth.violas-seccion'], clef: 'treble', color: '#4a67b1', pan: 0.08, volume: 0.74, fxPresetId: 'fx.concert-hall' },
      { name: 'Violonchelos', preferredInstrumentIds: ['sf2.generaluser.cello', 'synth.chelos-seccion'], clef: 'bass', color: '#7a4da0', pan: 0.4, volume: 0.8, fxPresetId: 'fx.concert-hall' },
      { name: 'Contrabajos', preferredInstrumentIds: ['sf2.generaluser.double-bass', 'synth.contrabajos-arco', 'synth.contrabajo'], clef: 'bass', color: '#8a5a2b', pan: 0.64, volume: 0.82, fxPresetId: 'fx.sub-weight' },
    ],
  },
  {
    id: 'tpl.choir-satb',
    name: 'Gran Coro SATB de Catedral',
    badge: '4 voces',
    description: 'Sopranos, Mezzos/Altos, Tenores y Bajos con formantes vocales y acústica de catedral.',
    tracks: [
      { name: 'Sopranos', preferredInstrumentIds: ['synth.coro-sopranos', 'sf2.generaluser.choir'], clef: 'treble', color: '#b04b6c', pan: -0.42, volume: 0.78, fxPresetId: 'fx.cathedral' },
      { name: 'Altos', preferredInstrumentIds: ['synth.coro-altos', 'sf2.generaluser.voices'], clef: 'treble', color: '#8b5c8a', pan: -0.15, volume: 0.74, fxPresetId: 'fx.cathedral' },
      { name: 'Tenores', preferredInstrumentIds: ['synth.coro-tenores', 'sf2.generaluser.choir'], clef: 'treble', color: '#6346a6', pan: 0.18, volume: 0.76, fxPresetId: 'fx.cathedral' },
      { name: 'Bajos · Coro', preferredInstrumentIds: ['synth.coro-bajos', 'sf2.generaluser.choir'], clef: 'bass', color: '#4d3b8a', pan: 0.44, volume: 0.8, fxPresetId: 'fx.cathedral' },
    ],
  },
  {
    id: 'tpl.piano-chords',
    name: 'Piano · Melodía + Acordes debajo',
    badge: '2 pentagramas',
    description: 'Añade una capa inferior en clave de Fa sincronizada para acompañar tu melodía con acordes.',
    tracks: [
      { name: 'Acordes · Mano izq.', preferredInstrumentIds: ['sf2.steinway.grand', 'sf2.generaluser.grand', 'synth.gran-piano'], clef: 'bass', color: '#2556a6', pan: -0.1, volume: 0.78, fxPresetId: 'fx.intimate-chamber' },
    ],
  },
  {
    id: 'tpl.full-symphonic',
    name: 'Orquesta Filarmónica + Coro',
    badge: '8 secciones',
    description: 'Cuerdas completas, maderas, trompas, metales, timbales y coro sinfónico listos para dirigir por MCP.',
    tracks: [
      { name: 'Violines I', preferredInstrumentIds: ['synth.violines-1', 'sf2.generaluser.violin'], clef: 'treble', color: '#0b6f79', pan: -0.58, volume: 0.8, fxPresetId: 'fx.concert-hall' },
      { name: 'Violas y Violines II', preferredInstrumentIds: ['sf2.generaluser.viola', 'synth.violas-seccion'], clef: 'treble', color: '#2d7a75', pan: -0.14, volume: 0.72, fxPresetId: 'fx.concert-hall' },
      { name: 'Chelos y Contrabajos', preferredInstrumentIds: ['sf2.generaluser.cello', 'sf2.generaluser.double-bass'], clef: 'bass', color: '#4a67b1', pan: 0.46, volume: 0.82, fxPresetId: 'fx.sub-weight' },
      { name: 'Maderas (Flauta/Oboe)', preferredInstrumentIds: ['sf2.generaluser.woodwind-choir', 'sf2.generaluser.flute'], clef: 'treble', color: '#217a59', pan: -0.18, volume: 0.72, fxPresetId: 'fx.orchestral-air' },
      { name: 'Trompas Francesas', preferredInstrumentIds: ['sf2.generaluser.french-horns', 'sf2.generaluser.solo-horn'], clef: 'treble', color: '#a86a16', pan: -0.32, volume: 0.78, fxPresetId: 'fx.concert-hall' },
      { name: 'Metales Sinfónicos', preferredInstrumentIds: ['sf2.generaluser.brass', 'sf2.generaluser.trumpet'], clef: 'treble', color: '#c05633', pan: 0.36, volume: 0.76, fxPresetId: 'fx.concert-hall' },
      { name: 'Timbales Sinfónicos', preferredInstrumentIds: ['sf2.generaluser.timpani', 'sf2.generaluser.concert-bass-drum'], clef: 'bass', color: '#8a5a2b', pan: 0.05, volume: 0.84, fxPresetId: 'fx.dry-punch' },
      { name: 'Coro Sinfónico SATB', preferredInstrumentIds: ['sf2.generaluser.choir', 'synth.coro-satb'], clef: 'treble', color: '#b04b6c', pan: 0, volume: 0.76, fxPresetId: 'fx.cathedral' },
    ],
  },
];

export function resolveTemplateInstrument(workspace: Pick<Workspace, 'instruments'>, preferredIds: string[]): Instrument {
  for (const id of preferredIds) {
    const found = workspace.instruments.find((i) => i.id === id);
    if (found) return found;
  }
  return workspace.instruments[0];
}
