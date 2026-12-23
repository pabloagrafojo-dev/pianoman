import type { Instrument, SynthConfig } from './types';
import { gmProgramForSynthId } from './gm';

export const DEFAULT_SYNTH: SynthConfig = {
  osc1: 'triangle',
  osc1Gain: 0.76,
  osc1Octave: 0,
  osc2: 'sine',
  osc2Gain: 0.32,
  osc2Octave: 1,
  osc2Detune: 4,
  fmIndex: 0,
  fmRatio: 1,
  noise: 0,
  attack: 0.012,
  decay: 0.45,
  sustain: 0.56,
  release: 0.42,
  cutoff: 5200,
  resonance: 0.7,
  filterEnv: 1,
  lfoRate: 5,
  lfoDepth: 0,
  unison: 1,
  spread: 8,
};

export const SYNTH_LIMITS: Record<
  | 'osc1Gain'
  | 'osc2Gain'
  | 'osc2Detune'
  | 'fmIndex'
  | 'fmRatio'
  | 'noise'
  | 'attack'
  | 'decay'
  | 'sustain'
  | 'release'
  | 'cutoff'
  | 'resonance'
  | 'filterEnv'
  | 'lfoRate'
  | 'lfoDepth'
  | 'unison'
  | 'spread',
  { min: number; max: number; step: number }
> = {
  osc1Gain: { min: 0, max: 1, step: 0.01 },
  osc2Gain: { min: 0, max: 1, step: 0.01 },
  osc2Detune: { min: -50, max: 50, step: 1 },
  fmIndex: { min: 0, max: 8, step: 0.05 },
  fmRatio: { min: 0.25, max: 8, step: 0.25 },
  noise: { min: 0, max: 0.5, step: 0.01 },
  attack: { min: 0.001, max: 3, step: 0.005 },
  decay: { min: 0.01, max: 4, step: 0.01 },
  sustain: { min: 0, max: 1, step: 0.01 },
  release: { min: 0.02, max: 5, step: 0.01 },
  cutoff: { min: 180, max: 14000, step: 10 },
  resonance: { min: 0.1, max: 18, step: 0.1 },
  filterEnv: { min: -2, max: 5, step: 0.05 },
  lfoRate: { min: 0.1, max: 12, step: 0.1 },
  lfoDepth: { min: 0, max: 40, step: 0.5 },
  unison: { min: 1, max: 4, step: 1 },
  spread: { min: 0, max: 40, step: 0.5 },
};

export const INSTRUMENT_CATEGORIES = [
  'Teclados',
  'Cuerdas frotadas',
  'Guitarras y pulsadas',
  'Bajos',
  'Vientos madera',
  'Vientos metal',
  'Percusión',
  'Voces',
  'Sintetizadores',
  'Efectos',
  'Muestras propias',
];

type BuiltinSeed = {
  id: string;
  name: string;
  category: string;
  section?: string;
  description: string;
  tags: string[];
  favorite?: boolean;
  patch: Partial<SynthConfig>;
};

const seeds: BuiltinSeed[] = [
  {
    id: 'synth.gran-piano',
    name: 'Gran Piano Aero',
    category: 'Teclados',
    description: 'Piano cálido y luminoso, con ataque de martillo y una cola larga que respira.',
    tags: ['piano', 'acústico', 'protagonista'],
    patch: {
      osc1: 'triangle', osc1Gain: 0.86, osc2: 'sine', osc2Gain: 0.42, osc2Octave: 1, osc2Detune: 3,
      fmIndex: 0.85, fmRatio: 1, noise: 0.05, attack: 0.003, decay: 1.55, sustain: 0.16, release: 0.38,
      cutoff: 6200, resonance: 1.1, filterEnv: 1.7, lfoRate: 4.7, lfoDepth: 2, unison: 2, spread: 4.5,
    },
  },
  {
    id: 'synth.piano-salon',
    name: 'Piano de Salón',
    category: 'Teclados',
    description: 'Más íntimo y redondo, ideal para baladas y pasajes delicados.',
    tags: ['piano', 'suave', 'balada'],
    patch: {
      osc1: 'sine', osc1Gain: 0.9, osc2: 'triangle', osc2Gain: 0.3, osc2Octave: 1, osc2Detune: 2,
      fmIndex: 0.38, fmRatio: 1, noise: 0.025, attack: 0.004, decay: 1.9, sustain: 0.13, release: 0.42,
      cutoff: 4600, resonance: 0.9, filterEnv: 1.3, lfoDepth: 1.5, unison: 2, spread: 3.5,
    },
  },
  {
    id: 'synth.piano-electrico',
    name: 'Piano Eléctrico Marea',
    category: 'Teclados',
    description: 'Campanas FM suaves con un ligero temblor estéreo. Sinéctico y nostálgico.',
    tags: ['rhodes', 'fm', 'eléctrico'],
    patch: {
      osc1: 'sine', osc1Gain: 0.9, osc2: 'sine', osc2Gain: 0.16, osc2Octave: 0, osc2Detune: 4,
      fmIndex: 2.4, fmRatio: 2, noise: 0.008, attack: 0.006, decay: 1.25, sustain: 0.22, release: 0.32,
      cutoff: 5200, resonance: 0.8, filterEnv: 1.2, lfoRate: 4.6, lfoDepth: 3, unison: 2, spread: 3,
    },
  },
  {
    id: 'synth.organo-aero',
    name: 'Órgano Aero',
    category: 'Teclados',
    description: 'Un órgano de iglesia contemporáneo con registro dulce y aire arriba.',
    tags: ['órgano', 'iglesia', 'sostén'],
    patch: {
      osc1: 'sine', osc1Gain: 0.8, osc2: 'square', osc2Gain: 0.2, osc2Octave: 1, osc2Detune: 0,
      fmIndex: 0.25, fmRatio: 2, noise: 0.01, attack: 0.012, decay: 0.12, sustain: 0.94, release: 0.16,
      cutoff: 7600, resonance: 0.6, filterEnv: 0.25, lfoRate: 6, lfoDepth: 1.2, unison: 1, spread: 0,
    },
  },
  {
    id: 'synth.clavicordio',
    name: 'Clavicordio de Luz',
    category: 'Teclados',
    description: 'Cuerda pulsada brillante y precisa, con un toque barroco muy definido.',
    tags: ['clavicordio', 'barroco', 'brillante'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.68, osc2: 'square', osc2Gain: 0.32, osc2Octave: 1, osc2Detune: 5,
      fmIndex: 0.2, fmRatio: 2, noise: 0.08, attack: 0.002, decay: 0.72, sustain: 0.06, release: 0.18,
      cutoff: 5400, resonance: 1.4, filterEnv: 2.2, lfoDepth: 1, unison: 2, spread: 6,
    },
  },
  {
    id: 'synth.celesta',
    name: 'Campanas de Cristal',
    category: 'Percusión',
    description: 'Celesta FM de timbre cristalino, con parciales inarmónicos y una cola plateada.',
    tags: ['campanas', 'celesta', 'fm'],
    patch: {
      osc1: 'sine', osc1Gain: 0.82, osc2: 'sine', osc2Gain: 0.16, osc2Octave: 1, osc2Detune: 0,
      fmIndex: 1.6, fmRatio: 3.5, noise: 0.02, attack: 0.003, decay: 2.4, sustain: 0.02, release: 1.2,
      cutoff: 8000, resonance: 0.6, filterEnv: 1.8, lfoDepth: 0, unison: 1, spread: 0,
    },
  },
  {
    id: 'synth.marimba',
    name: 'Marimba de Madera',
    category: 'Percusión',
    description: 'Ataque seco y madera cálida. Perfecta para arpegios y patrones rítmicos.',
    tags: ['marimba', 'madera', 'percusión'],
    patch: {
      osc1: 'triangle', osc1Gain: 0.8, osc2: 'sine', osc2Gain: 0.24, osc2Octave: 1, osc2Detune: 0,
      fmIndex: 0.7, fmRatio: 4, noise: 0.06, attack: 0.002, decay: 0.42, sustain: 0.02, release: 0.28,
      cutoff: 3400, resonance: 1.1, filterEnv: 1.2, lfoDepth: 0, unison: 1, spread: 0,
    },
  },
  {
    id: 'synth.cuerdas',
    name: 'Cuerdas de Marea',
    category: 'Cuerdas frotadas',
    section: 'Conjunto de cuerdas',
    description: 'Sección amplia de cuerdas con ataque pausado y movimiento sutil en las voces.',
    tags: ['cuerdas', 'orquesta', 'pad'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.56, osc2: 'sawtooth', osc2Gain: 0.46, osc2Octave: 0, osc2Detune: 8,
      fmIndex: 0, noise: 0.02, attack: 0.28, decay: 0.5, sustain: 0.76, release: 1.2,
      cutoff: 3800, resonance: 0.9, filterEnv: 0.8, lfoRate: 5.1, lfoDepth: 7, unison: 3, spread: 11,
    },
  },
  {
    id: 'synth.violines-1',
    name: 'Violines I · Sección Filarmónica',
    category: 'Cuerdas frotadas',
    section: 'Violines',
    favorite: true,
    description: 'Primeros violines sinfónicos: luminosos, cantables y expresivos para liderar la melodía de la orquesta.',
    tags: ['violines', 'violines 1', 'cuerdas', 'orquesta', 'filarmónica', 'melodía'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.62, osc2: 'triangle', osc2Gain: 0.36, osc2Octave: 0, osc2Detune: 7,
      fmIndex: 0.12, fmRatio: 2, noise: 0.028, attack: 0.18, decay: 0.35, sustain: 0.86, release: 0.72,
      cutoff: 5400, resonance: 1.05, filterEnv: 0.9, lfoRate: 5.4, lfoDepth: 9, unison: 4, spread: 13,
    },
  },
  {
    id: 'synth.violines-2',
    name: 'Violines II · Armonía Cálida',
    category: 'Cuerdas frotadas',
    section: 'Violines',
    favorite: true,
    description: 'Segundos violines con cuerpo más redondo y timbre aterciopelado para doblar y tejer armonías interiores.',
    tags: ['violines', 'violines 2', 'cuerdas', 'orquesta', 'armonía'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.54, osc2: 'triangle', osc2Gain: 0.44, osc2Octave: 0, osc2Detune: 9,
      fmIndex: 0.05, fmRatio: 2, noise: 0.022, attack: 0.22, decay: 0.4, sustain: 0.84, release: 0.8,
      cutoff: 4100, resonance: 0.95, filterEnv: 0.6, lfoRate: 5.0, lfoDepth: 7.5, unison: 4, spread: 15,
    },
  },
  {
    id: 'synth.violas-seccion',
    name: 'Violas · Sección de Concierto',
    category: 'Cuerdas frotadas',
    section: 'Violas',
    favorite: true,
    description: 'Sección de violas de madera profunda y color ámbar; el puente expresivo entre violines y chelos.',
    tags: ['violas', 'cuerdas', 'orquesta', 'sección', 'cálido'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.58, osc2: 'triangle', osc2Gain: 0.48, osc2Octave: 0, osc2Detune: 8,
      fmIndex: 0.08, fmRatio: 1, noise: 0.032, attack: 0.21, decay: 0.42, sustain: 0.82, release: 0.85,
      cutoff: 3100, resonance: 1.2, filterEnv: 0.7, lfoRate: 4.9, lfoDepth: 7, unison: 3, spread: 12,
    },
  },
  {
    id: 'synth.chelos-seccion',
    name: 'Violonchelos · Sección Filarmónica',
    category: 'Cuerdas frotadas',
    section: 'Violonchelos',
    favorite: true,
    description: 'Doce violonchelos al unísono con arco denso, resonancia noble y cantabilidad cinematográfica.',
    tags: ['violonchelos', 'chelos', 'cuerdas', 'orquesta', 'filarmónica'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.66, osc1Octave: 0, osc2: 'triangle', osc2Gain: 0.46, osc2Octave: -1, osc2Detune: 6,
      fmIndex: 0.06, fmRatio: 1, noise: 0.03, attack: 0.19, decay: 0.4, sustain: 0.84, release: 0.9,
      cutoff: 2600, resonance: 1.15, filterEnv: 0.85, lfoRate: 4.7, lfoDepth: 8, unison: 4, spread: 11,
    },
  },
  {
    id: 'synth.contrabajos-arco',
    name: 'Contrabajos · Sección Arco',
    category: 'Cuerdas frotadas',
    section: 'Contrabajos',
    favorite: true,
    description: 'Sección de contrabajos frotados con fundamento profundo y peso sinfónico para sostener toda la orquesta.',
    tags: ['contrabajos', 'cuerdas', 'arco', 'orquesta', 'grave'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.62, osc1Octave: -1, osc2: 'triangle', osc2Gain: 0.54, osc2Octave: -1, osc2Detune: 5,
      fmIndex: 0, noise: 0.04, attack: 0.24, decay: 0.48, sustain: 0.8, release: 0.95,
      cutoff: 1450, resonance: 1.1, filterEnv: 0.7, lfoRate: 4.2, lfoDepth: 4.5, unison: 3, spread: 9,
    },
  },
  {
    id: 'synth.cuerdas-spiccato',
    name: 'Cuerdas · Spiccato Ostinato',
    category: 'Cuerdas frotadas',
    section: 'Articulaciones',
    description: 'Arco corto, ágil y percusivo para ostinatos rítmicos, persecuciones y acentos de cine.',
    tags: ['spiccato', 'staccato', 'ostinato', 'cuerdas', 'orquesta', 'cine'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.72, osc2: 'sawtooth', osc2Gain: 0.38, osc2Octave: 0, osc2Detune: 11,
      fmIndex: 0.18, fmRatio: 2, noise: 0.08, attack: 0.012, decay: 0.16, sustain: 0.08, release: 0.14,
      cutoff: 4600, resonance: 1.3, filterEnv: 1.9, lfoRate: 5.2, lfoDepth: 2, unison: 3, spread: 14,
    },
  },
  {
    id: 'synth.camara',
    name: 'Cuerdas de Cámara',
    category: 'Cuerdas frotadas',
    section: 'Conjunto de cuerdas',
    description: 'Un conjunto más pequeño, cercano y articulado. Lee bien líneas rápidas.',
    tags: ['cuerdas', 'cámara', 'clásico'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.42, osc2: 'triangle', osc2Gain: 0.55, osc2Octave: 0, osc2Detune: 6,
      fmIndex: 0, noise: 0.025, attack: 0.16, decay: 0.45, sustain: 0.78, release: 0.8,
      cutoff: 5000, resonance: 0.8, filterEnv: 0.5, lfoRate: 5, lfoDepth: 5, unison: 2, spread: 7,
    },
  },
  {
    id: 'synth.cello',
    name: 'Chelo Profundo',
    category: 'Cuerdas frotadas',
    section: 'Violonchelos',
    description: 'Voz grave y expresiva, ligeramente una octava por debajo de lo escrito.',
    tags: ['chelo', 'grave', 'expresivo'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.68, osc1Octave: -1, osc2: 'triangle', osc2Gain: 0.46, osc2Octave: -1, osc2Detune: 5,
      fmIndex: 0, noise: 0.03, attack: 0.12, decay: 0.35, sustain: 0.72, release: 0.45,
      cutoff: 2300, resonance: 1.1, filterEnv: 0.8, lfoRate: 4.8, lfoDepth: 6, unison: 2, spread: 6,
    },
  },
  {
    id: 'synth.contrabajo',
    name: 'Contrabajo de Concierto',
    category: 'Bajos',
    description: 'Fundamental sólida y orgánica, con un leve roce de cuerda.',
    tags: ['contrabajo', 'acústico', 'orquesta'],
    patch: {
      osc1: 'triangle', osc1Gain: 0.75, osc1Octave: -1, osc2: 'sawtooth', osc2Gain: 0.25, osc2Octave: -1, osc2Detune: 3,
      fmIndex: 0, noise: 0.05, attack: 0.06, decay: 0.35, sustain: 0.55, release: 0.35,
      cutoff: 1300, resonance: 1, filterEnv: 1.1, lfoRate: 4, lfoDepth: 3, unison: 1, spread: 0,
    },
  },
  {
    id: 'synth.bajo-electrico',
    name: 'Bajo Eléctrico Nocturno',
    category: 'Bajos',
    description: 'Bajo limpio y redondo, con dedos y un filtro que abre con el ataque.',
    tags: ['bajo', 'eléctrico', 'groove'],
    patch: {
      osc1: 'sine', osc1Gain: 0.8, osc1Octave: -1, osc2: 'sawtooth', osc2Gain: 0.4, osc2Octave: -1, osc2Detune: 2,
      fmIndex: 0.35, fmRatio: 1, noise: 0.012, attack: 0.004, decay: 0.8, sustain: 0.32, release: 0.18,
      cutoff: 1300, resonance: 1.6, filterEnv: 1.6, lfoRate: 4, lfoDepth: 1, unison: 2, spread: 3,
    },
  },
  {
    id: 'synth.bajo-sintetico',
    name: 'Bajo Submarino',
    category: 'Bajos',
    description: 'Bajo sintético con filtro resonante y pegada analógica.',
    tags: ['bajo', 'synth', 'resonante'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.65, osc1Octave: -1, osc2: 'square', osc2Gain: 0.35, osc2Octave: -1, osc2Detune: 5,
      fmIndex: 0, noise: 0.01, attack: 0.006, decay: 0.38, sustain: 0.46, release: 0.25,
      cutoff: 920, resonance: 4.2, filterEnv: 2.3, lfoRate: 4, lfoDepth: 2, unison: 2, spread: 5,
    },
  },
  {
    id: 'synth.guitarra-nylon',
    name: 'Guitarra de Arena',
    category: 'Guitarras y pulsadas',
    description: 'Nylon cálido y cercano, con uña suave y decaimiento natural.',
    tags: ['guitarra', 'nylon', 'acústica'],
    patch: {
      osc1: 'triangle', osc1Gain: 0.7, osc2: 'sawtooth', osc2Gain: 0.2, osc2Octave: 1, osc2Detune: 3,
      fmIndex: 0.25, fmRatio: 1, noise: 0.1, attack: 0.003, decay: 1, sustain: 0.12, release: 0.55,
      cutoff: 3200, resonance: 1.2, filterEnv: 1.8, lfoRate: 4.6, lfoDepth: 1, unison: 2, spread: 5,
    },
  },
  {
    id: 'synth.guitarra-electrica',
    name: 'Guitarra Eléctrica Azul',
    category: 'Guitarras y pulsadas',
    description: 'Cuerda pulsada con más armónicos, saturación de filtro y brillo contenido.',
    tags: ['guitarra', 'eléctrica', 'rock'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.58, osc2: 'square', osc2Gain: 0.3, osc2Octave: 0, osc2Detune: 7,
      fmIndex: 0.8, fmRatio: 1, noise: 0.04, attack: 0.008, decay: 0.9, sustain: 0.28, release: 0.4,
      cutoff: 3600, resonance: 2.1, filterEnv: 1.5, lfoRate: 5.2, lfoDepth: 2, unison: 2, spread: 8,
    },
  },
  {
    id: 'synth.arpa',
    name: 'Arpa de Rocío',
    category: 'Guitarras y pulsadas',
    description: 'Arpa etérea con ataque limpio y armónicos que se abren como un abanico.',
    tags: ['arpa', 'órfico', 'brillante'],
    patch: {
      osc1: 'triangle', osc1Gain: 0.8, osc2: 'sine', osc2Gain: 0.3, osc2Octave: 1, osc2Detune: 2,
      fmIndex: 0.35, fmRatio: 2, noise: 0.06, attack: 0.002, decay: 1.2, sustain: 0.05, release: 1.0,
      cutoff: 5600, resonance: 1.1, filterEnv: 1.4, lfoRate: 4, lfoDepth: 1, unison: 2, spread: 6,
    },
  },
  {
    id: 'synth.flauta',
    name: 'Flauta de Brisa',
    category: 'Vientos madera',
    description: 'Flauta dulce con aire y un vibrato muy leve. Mantén las notas largas.',
    tags: ['flauta', 'madera', 'aire'],
    patch: {
      osc1: 'sine', osc1Gain: 0.84, osc2: 'triangle', osc2Gain: 0.15, osc2Octave: 1, osc2Detune: 1,
      fmIndex: 0, noise: 0.13, attack: 0.07, decay: 0.2, sustain: 0.82, release: 0.24,
      cutoff: 4200, resonance: 0.7, filterEnv: 0.4, lfoRate: 5.2, lfoDepth: 8, unison: 1, spread: 0,
    },
  },
  {
    id: 'synth.saxo',
    name: 'Saxo de Medianoche',
    category: 'Vientos madera',
    description: 'Saxo tenor cálido con cuerpo de sierra y una pequeña dosis de FM.',
    tags: ['saxo', 'jazz', 'cálido'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.62, osc2: 'square', osc2Gain: 0.18, osc2Octave: 1, osc2Detune: 2,
      fmIndex: 0.35, fmRatio: 1, noise: 0.06, attack: 0.035, decay: 0.25, sustain: 0.78, release: 0.3,
      cutoff: 3200, resonance: 1.4, filterEnv: 1.1, lfoRate: 5.4, lfoDepth: 6, unison: 2, spread: 4,
    },
  },
  {
    id: 'synth.trompeta',
    name: 'Trompeta de Cobre',
    category: 'Vientos metal',
    description: 'Metales brillantes con centro claro y ataque inmediato para fanfarrias y clímax.',
    tags: ['trompeta', 'metal', 'cobre'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.64, osc2: 'square', osc2Gain: 0.25, osc2Octave: 1, osc2Detune: 2,
      fmIndex: 0.45, fmRatio: 1, noise: 0.03, attack: 0.03, decay: 0.25, sustain: 0.8, release: 0.26,
      cutoff: 4000, resonance: 1.1, filterEnv: 1.2, lfoRate: 5.3, lfoDepth: 4, unison: 2, spread: 4,
    },
  },
  {
    id: 'synth.clarinete',
    name: 'Clarinete de Junco',
    category: 'Vientos madera',
    description: 'Madera oscura y redonda con armónicos impares; une el registro grave con el agudo.',
    tags: ['clarinete', 'madera', 'clásico'],
    patch: {
      osc1: 'square', osc1Gain: 0.7, osc2: 'triangle', osc2Gain: 0.22, osc2Octave: 1, osc2Detune: 0,
      fmIndex: 0.25, fmRatio: 1, noise: 0.04, attack: 0.04, decay: 0.2, sustain: 0.84, release: 0.22,
      cutoff: 3000, resonance: 1, filterEnv: 0.8, lfoRate: 5.1, lfoDepth: 4, unison: 1, spread: 0,
    },
  },
  {
    id: 'synth.coro-satb',
    name: 'Coro Sinfónico SATB · Catedral',
    category: 'Voces',
    section: 'Coro completo',
    favorite: true,
    description: 'Gran coro mixto con resonador de formantes vocales Aah, cuatro capas humanas y halo amplio de catedral.',
    tags: ['coro', 'satb', 'catedral', 'voces', 'orquesta', 'aah'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.62, osc2: 'triangle', osc2Gain: 0.42, osc2Octave: 0, osc2Detune: 9,
      fmIndex: 0.12, fmRatio: 1, noise: 0.065, attack: 0.34, decay: 0.45, sustain: 0.88, release: 1.35,
      cutoff: 4200, resonance: 1.1, filterEnv: 0.5, lfoRate: 5.2, lfoDepth: 11, unison: 4, spread: 17,
      formant: 'aah',
    },
  },
  {
    id: 'synth.coro-sopranos',
    name: 'Coro · Sopranos',
    category: 'Voces',
    section: 'Coro SATB · Voz por voz',
    favorite: true,
    description: 'Sección de sopranos luminosas y cristalinas con formante vocal agudo y vibrato lírico.',
    tags: ['sopranos', 'coro', 'satb', 'voces', 'agudo'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.58, osc2: 'sine', osc2Gain: 0.46, osc2Octave: 1, osc2Detune: 6,
      fmIndex: 0.1, fmRatio: 2, noise: 0.055, attack: 0.28, decay: 0.4, sustain: 0.88, release: 1.2,
      cutoff: 5400, resonance: 1.2, filterEnv: 0.6, lfoRate: 5.6, lfoDepth: 12, unison: 4, spread: 14,
      formant: 'soprano',
    },
  },
  {
    id: 'synth.coro-altos',
    name: 'Coro · Mezzos y Altos',
    category: 'Voces',
    section: 'Coro SATB · Voz por voz',
    favorite: true,
    description: 'Voces femeninas graves y cálidas con formante aterciopelado Ooh/Aah para rellenar el corazón coral.',
    tags: ['altos', 'mezzosopranos', 'coro', 'satb', 'voces'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.56, osc2: 'triangle', osc2Gain: 0.48, osc2Octave: 0, osc2Detune: 8,
      fmIndex: 0.08, fmRatio: 1, noise: 0.06, attack: 0.32, decay: 0.45, sustain: 0.86, release: 1.25,
      cutoff: 3600, resonance: 1.15, filterEnv: 0.45, lfoRate: 5.1, lfoDepth: 10, unison: 4, spread: 15,
      formant: 'alto',
    },
  },
  {
    id: 'synth.coro-tenores',
    name: 'Coro · Tenores',
    category: 'Voces',
    section: 'Coro SATB · Voz por voz',
    favorite: true,
    description: 'Sección masculina de tenores líricos con proyección clara en los medios y ataque noble.',
    tags: ['tenores', 'coro', 'satb', 'voces', 'masculino'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.64, osc2: 'triangle', osc2Gain: 0.38, osc2Octave: 0, osc2Detune: 7,
      fmIndex: 0.12, fmRatio: 1, noise: 0.05, attack: 0.26, decay: 0.38, sustain: 0.87, release: 1.1,
      cutoff: 3800, resonance: 1.25, filterEnv: 0.55, lfoRate: 5.3, lfoDepth: 10, unison: 4, spread: 14,
      formant: 'tenor',
    },
  },
  {
    id: 'synth.coro-bajos',
    name: 'Coro · Bajos Profundos',
    category: 'Voces',
    section: 'Coro SATB · Voz por voz',
    favorite: true,
    description: 'Bajos corales profundos estilo coro ortodoxo y catedralicio: cimiento vocal grave y solemne.',
    tags: ['bajos', 'barítonos', 'coro', 'satb', 'voces', 'profundo'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.68, osc1Octave: 0, osc2: 'triangle', osc2Gain: 0.44, osc2Octave: -1, osc2Detune: 6,
      fmIndex: 0.08, fmRatio: 1, noise: 0.05, attack: 0.35, decay: 0.5, sustain: 0.88, release: 1.3,
      cutoff: 2400, resonance: 1.2, filterEnv: 0.4, lfoRate: 4.5, lfoDepth: 7, unison: 4, spread: 13,
      formant: 'bass',
    },
  },
  {
    id: 'synth.coro-infantil',
    name: 'Coro · Voces Blancas',
    category: 'Voces',
    section: 'Coros especiales',
    description: 'Coro infantil de vocal «u» pura, íntimo y luminoso, con vibrato muy contenido.',
    tags: ['voces blancas', 'coro infantil', 'ooh', 'coro', 'puro'],
    patch: {
      osc1: 'triangle', osc1Gain: 0.68, osc2: 'sine', osc2Gain: 0.4, osc2Octave: 1, osc2Detune: 4,
      fmIndex: 0.05, fmRatio: 2, noise: 0.07, attack: 0.25, decay: 0.35, sustain: 0.86, release: 1.15,
      cutoff: 4800, resonance: 1.0, filterEnv: 0.3, lfoRate: 4.6, lfoDepth: 4, unison: 3, spread: 10,
      formant: 'ooh',
    },
  },
  {
    id: 'synth.coro-epico',
    name: 'Coro Épico · Fortissimo',
    category: 'Voces',
    section: 'Coro completo',
    favorite: true,
    description: 'Coro cinematográfico masivo de ataque firme y gran anchura para clímax orquestales y bandas sonoras.',
    tags: ['coro épico', 'banda sonora', 'fortissimo', 'orquesta', 'cine', 'coro'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.74, osc2: 'sawtooth', osc2Gain: 0.46, osc2Octave: -1, osc2Detune: 12,
      fmIndex: 0.16, fmRatio: 1, noise: 0.075, attack: 0.16, decay: 0.35, sustain: 0.92, release: 1.45,
      cutoff: 4800, resonance: 1.35, filterEnv: 0.95, lfoRate: 5.5, lfoDepth: 12, unison: 4, spread: 20,
      formant: 'epic',
    },
  },
  {
    id: 'synth.coro',
    name: 'Coro Etéreo',
    category: 'Voces',
    section: 'Atmósferas vocales',
    description: 'Voces sin texto, suspendidas en el aire. Un colchón armónico para cualquier melodía.',
    tags: ['coro', 'voces', 'atmósfera'],
    patch: {
      osc1: 'sine', osc1Gain: 0.7, osc2: 'triangle', osc2Gain: 0.3, osc2Octave: 1, osc2Detune: 5,
      fmIndex: 0.2, fmRatio: 2, noise: 0.05, attack: 0.5, decay: 0.45, sustain: 0.85, release: 1.5,
      cutoff: 4400, resonance: 0.8, filterEnv: 0.5, lfoRate: 5, lfoDepth: 11, unison: 3, spread: 16,
      formant: 'ooh',
    },
  },
  {
    id: 'synth.pad-neon',
    name: 'Pad Marea Alta',
    category: 'Sintetizadores',
    description: 'Pad analógico estéreo, ancho y luminoso. Cuatro voces desafinadas que flotan.',
    tags: ['pad', 'analógico', 'estéreo'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.48, osc2: 'sawtooth', osc2Gain: 0.42, osc2Octave: 0, osc2Detune: 9,
      fmIndex: 0, noise: 0.012, attack: 0.48, decay: 0.65, sustain: 0.78, release: 1.4,
      cutoff: 3000, resonance: 1.4, filterEnv: 1.2, lfoRate: 0.45, lfoDepth: 4, unison: 4, spread: 14,
    },
  },
  {
    id: 'synth.synth-brillo',
    name: 'Synth Brillo',
    category: 'Sintetizadores',
    description: 'Lead analógico con filtro resonante y un mordisco brillante en cada nota.',
    tags: ['lead', 'synth', 'brillante'],
    patch: {
      osc1: 'sawtooth', osc1Gain: 0.65, osc2: 'square', osc2Gain: 0.24, osc2Octave: 0, osc2Detune: 4,
      fmIndex: 0.4, fmRatio: 2, noise: 0.01, attack: 0.01, decay: 0.55, sustain: 0.36, release: 0.55,
      cutoff: 5200, resonance: 3.4, filterEnv: 2.4, lfoRate: 5.6, lfoDepth: 3, unison: 2, spread: 7,
    },
  },
  {
    id: 'synth.synth-aire',
    name: 'Synth Aire',
    category: 'Sintetizadores',
    description: 'Pluck sedoso y abierto, perfecto para arpegios rápidos con cola de reverb.',
    tags: ['pluck', 'aire', 'arpegio'],
    patch: {
      osc1: 'triangle', osc1Gain: 0.75, osc2: 'sine', osc2Gain: 0.25, osc2Octave: 1, osc2Detune: 2,
      fmIndex: 0, noise: 0.015, attack: 0.025, decay: 0.9, sustain: 0.12, release: 1.5,
      cutoff: 7000, resonance: 1.4, filterEnv: 1.2, lfoRate: 0.6, lfoDepth: 3, unison: 2, spread: 9,
    },
  },
  {
    id: 'synth.voz-cristal',
    name: 'Voz de Cristal',
    category: 'Sintetizadores',
    description: 'Un theremín contemporáneo: puro, vibrante y ligeramente inquietante.',
    tags: ['theremín', 'cristal', 'vibrato'],
    patch: {
      osc1: 'sine', osc1Gain: 0.95, osc2: 'triangle', osc2Gain: 0.08, osc2Octave: 1, osc2Detune: 1,
      fmIndex: 0.3, fmRatio: 3, noise: 0.01, attack: 0.18, decay: 0.3, sustain: 0.9, release: 0.6,
      cutoff: 6000, resonance: 1, filterEnv: 0.4, lfoRate: 5.8, lfoDepth: 12, unison: 1, spread: 0,
    },
  },
];

export const BUILTIN_INSTRUMENTS: Instrument[] = seeds.map((seed, index) => ({
  id: seed.id,
  name: seed.name,
  category: seed.category,
  section: seed.section,
  description: seed.description,
  source: 'synth',
  favorite: seed.favorite !== undefined ? seed.favorite : index < 4,
  builtin: true,
  tags: seed.tags,
  gmProgram: gmProgramForSynthId(seed.id) ?? index,
  synth: { ...DEFAULT_SYNTH, ...seed.patch },
  createdAt: '2026-01-01T00:00:00.000Z',
}));

export const BUILTIN_INSTRUMENT_MAP = new Map(BUILTIN_INSTRUMENTS.map((instrument) => [instrument.id, instrument]));

/** Copias limpias: el renderer nunca debe mutar las plantillas compartidas. */
export function builtinInstrumentCopies(): Instrument[] {
  return BUILTIN_INSTRUMENTS.map((instrument) => ({
    ...instrument,
    tags: [...instrument.tags],
    synth: instrument.synth ? { ...instrument.synth } : undefined,
  }));
}

export function getBuiltinInstrument(id: string): Instrument | undefined {
  const found = BUILTIN_INSTRUMENT_MAP.get(id);
  return found
    ? {
        ...found,
        tags: [...found.tags],
        synth: found.synth ? { ...found.synth } : undefined,
      }
    : undefined;
}
