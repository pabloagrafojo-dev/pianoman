/** Mapa orientativo General MIDI → instrumentos sintetizados incluidos. */

const FAMILY_INSTRUMENT: string[] = [
  ...Array(8).fill('synth.gran-piano'),
  ...Array(8).fill('synth.celesta'),
  ...Array(8).fill('synth.organo-aero'),
  ...Array(8).fill('synth.guitarra-nylon'),
  ...Array(8).fill('synth.bajo-electrico'),
  ...Array(8).fill('synth.cuerdas'),
  ...Array(8).fill('synth.coro'),
  ...Array(8).fill('synth.trompeta'),
  ...Array(8).fill('synth.saxo'),
  ...Array(8).fill('synth.flauta'),
  ...Array(8).fill('synth.synth-brillo'),
  ...Array(8).fill('synth.pad-neon'),
  ...Array(8).fill('synth.synth-aire'),
  ...Array(8).fill('synth.guitarra-nylon'),
  ...Array(8).fill('synth.marimba'),
  ...Array(8).fill('synth.celesta'),
];

const EXACT_OVERRIDES: Record<number, string> = {
  4: 'synth.piano-electrico',
  5: 'synth.piano-electrico',
  6: 'synth.clavicordio',
  7: 'synth.celesta',
  8: 'synth.celesta',
  11: 'synth.celesta',
  12: 'synth.marimba',
  14: 'synth.marimba',
  19: 'synth.organo-aero',
  20: 'synth.organo-aero',
  24: 'synth.guitarra-nylon',
  25: 'synth.guitarra-nylon',
  26: 'synth.guitarra-electrica',
  27: 'synth.guitarra-electrica',
  28: 'synth.guitarra-electrica',
  29: 'synth.guitarra-electrica',
  30: 'synth.guitarra-electrica',
  31: 'synth.guitarra-electrica',
  32: 'synth.contrabajo',
  33: 'synth.bajo-electrico',
  34: 'synth.bajo-electrico',
  35: 'synth.bajo-electrico',
  36: 'synth.bajo-electrico',
  37: 'synth.bajo-electrico',
  38: 'synth.bajo-sintetico',
  39: 'synth.bajo-sintetico',
  40: 'synth.camara',
  41: 'synth.camara',
  42: 'synth.cello',
  43: 'synth.cello',
  44: 'synth.camara',
  45: 'synth.camara',
  46: 'synth.arpa',
  47: 'synth.arpa',
  48: 'synth.cuerdas',
  49: 'synth.cuerdas',
  50: 'synth.cuerdas',
  51: 'synth.coro',
  52: 'synth.coro',
  53: 'synth.coro',
  54: 'synth.coro',
  55: 'synth.coro',
  56: 'synth.trompeta',
  57: 'synth.trompeta',
  58: 'synth.trompeta',
  59: 'synth.trompeta',
  60: 'synth.trompeta',
  61: 'synth.trompeta',
  62: 'synth.trompeta',
  63: 'synth.trompeta',
  64: 'synth.saxo',
  65: 'synth.saxo',
  66: 'synth.saxo',
  67: 'synth.saxo',
  68: 'synth.clarinete',
  69: 'synth.clarinete',
  70: 'synth.clarinete',
  71: 'synth.clarinete',
  72: 'synth.flauta',
  73: 'synth.flauta',
  74: 'synth.flauta',
  75: 'synth.flauta',
  76: 'synth.flauta',
  77: 'synth.flauta',
  78: 'synth.flauta',
  79: 'synth.flauta',
  80: 'synth.synth-brillo',
  81: 'synth.synth-brillo',
  82: 'synth.synth-brillo',
  83: 'synth.synth-brillo',
  84: 'synth.voz-cristal',
  85: 'synth.voz-cristal',
  86: 'synth.voz-cristal',
  87: 'synth.voz-cristal',
  88: 'synth.pad-neon',
  89: 'synth.pad-neon',
  90: 'synth.pad-neon',
  91: 'synth.coro',
  92: 'synth.coro',
  93: 'synth.coro',
  94: 'synth.synth-aire',
  95: 'synth.synth-aire',
  96: 'synth.synth-aire',
  97: 'synth.synth-aire',
  98: 'synth.celesta',
  99: 'synth.celesta',
  100: 'synth.synth-aire',
  101: 'synth.synth-aire',
  102: 'synth.synth-aire',
  103: 'synth.marimba',
  104: 'synth.guitarra-nylon',
  105: 'synth.guitarra-nylon',
  106: 'synth.arpa',
  107: 'synth.arpa',
  108: 'synth.marimba',
  109: 'synth.celesta',
  110: 'synth.camara',
  111: 'synth.camara',
  112: 'synth.marimba',
  113: 'synth.marimba',
  114: 'synth.celesta',
  115: 'synth.marimba',
  116: 'synth.marimba',
  117: 'synth.marimba',
  118: 'synth.marimba',
  119: 'synth.marimba',
};

export function gmProgramForSynthId(instrumentId: string): number | null {
  const index = BUILTIN_BY_ID_INDEX[instrumentId];
  return index === undefined ? null : index;
}

const BUILTIN_BY_ID_INDEX: Record<string, number> = {
  'synth.gran-piano': 0,
  'synth.piano-salon': 1,
  'synth.piano-electrico': 4,
  'synth.organo-aero': 16,
  'synth.clavicordio': 6,
  'synth.celesta': 8,
  'synth.marimba': 12,
  'synth.cuerdas': 48,
  'synth.camara': 40,
  'synth.violines-1': 40,
  'synth.violines-2': 40,
  'synth.violas-seccion': 41,
  'synth.chelos-seccion': 42,
  'synth.contrabajos-arco': 43,
  'synth.cuerdas-spiccato': 45,
  'synth.cello': 42,
  'synth.contrabajo': 32,
  'synth.bajo-electrico': 33,
  'synth.bajo-sintetico': 38,
  'synth.guitarra-nylon': 24,
  'synth.guitarra-electrica': 27,
  'synth.arpa': 46,
  'synth.flauta': 73,
  'synth.saxo': 65,
  'synth.trompeta': 56,
  'synth.clarinete': 71,
  'synth.coro': 52,
  'synth.coro-satb': 52,
  'synth.coro-sopranos': 52,
  'synth.coro-altos': 53,
  'synth.coro-tenores': 52,
  'synth.coro-bajos': 52,
  'synth.coro-infantil': 53,
  'synth.coro-epico': 52,
  'synth.pad-neon': 89,
  'synth.synth-brillo': 80,
  'synth.synth-aire': 84,
  'synth.voz-cristal': 85,
};

export function instrumentForGmProgram(program: number): string {
  const p = Math.max(0, Math.min(127, Math.round(program)));
  return EXACT_OVERRIDES[p] ?? FAMILY_INSTRUMENT[p] ?? 'synth.gran-piano';
}

export function gmProgramForInstrument(instrument: {
  source: string;
  gmProgram?: number;
  sf2?: { program: number; bank: number };
  id: string;
}): number {
  if (instrument.source === 'sf2' && instrument.sf2) return instrument.sf2.program & 0x7f;
  // Los sintetizadores incluidos llevan su programa GM real en este mapa; el
  // índice interno del seed no coincide con el número de programa GM.
  if (BUILTIN_BY_ID_INDEX[instrument.id] !== undefined) return BUILTIN_BY_ID_INDEX[instrument.id];
  if (typeof instrument.gmProgram === 'number') return instrument.gmProgram & 0x7f;
  return 0;
}

/** Familia de sonido a partir del programa GM. */
export function categoryForGmProgram(program: number): string {
  if (program <= 7 || (program >= 16 && program <= 23)) return 'Teclados';
  if (program >= 8 && program <= 15) return 'Percusión';
  if (program >= 24 && program <= 31) return 'Guitarras y pulsadas';
  if (program >= 32 && program <= 39) return 'Bajos';
  if (program >= 40 && program <= 47) {
    if (program === 46) return 'Guitarras y pulsadas'; // Arpa
    if (program === 47) return 'Percusión'; // Timbales
    return 'Cuerdas frotadas';
  }
  if (program >= 48 && program <= 55) {
    if (program === 55) return 'Efectos'; // Orchestra Hit
    return program >= 52 ? 'Voces' : 'Cuerdas frotadas';
  }
  if (program >= 56 && program <= 63) return 'Vientos metal';
  if (program >= 64 && program <= 79) return 'Vientos madera';
  if (program >= 80 && program <= 95) return 'Sintetizadores';
  if (program >= 96 && program <= 103) return 'Efectos';
  if (program >= 104 && program <= 111) {
    if (program <= 107) return 'Guitarras y pulsadas'; // Sitar, banjo, shamisen, koto
    if (program === 108) return 'Percusión'; // Kalimba
    if (program === 110) return 'Cuerdas frotadas'; // Violín popular
    return 'Vientos madera'; // Gaita y shanai
  }
  if (program >= 112 && program <= 119) return 'Percusión';
  if (program >= 120 && program <= 127) return 'Efectos';
  return 'Sintetizadores';
}
