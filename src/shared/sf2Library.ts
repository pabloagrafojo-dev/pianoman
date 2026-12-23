import type { Instrument } from './types';
import type { Sf2File, Sf2Preset } from './sf2';
import { categoryForGmProgram } from './gm';

interface CuratedDefinition {
  suffix: string;
  bank?: number;
  program: number;
  name: string;
  category: string;
  section?: string;
  description: string;
  favorite?: boolean;
  tags?: string[];
}

/** Selección curada del banco GeneralUser GS v1.471 (orquesta completa cuerda por cuerda, coros y estudio). */
export const GENERALUSER_CURATED: CuratedDefinition[] = [
  { suffix: 'grand', program: 0, name: 'Piano clásico', category: 'Teclados', section: 'Pianos acústicos', favorite: true, description: 'El gran piano acústico de concierto del banco GeneralUser GS: ataque limpio, cuerpo cálido y resonancia amplia.' },
  { suffix: 'bright', program: 1, name: 'Piano Brillante', category: 'Teclados', section: 'Pianos acústicos', description: 'Piano con más presencia en el registro agudo; se abre paso en mezclas densas.' },
  { suffix: 'tine-ep', program: 4, name: 'Piano Eléctrico de Tino', category: 'Teclados', section: 'Pianos eléctricos', description: 'Rhodes sampled con campanas dulces y un decaimiento orgánico.' },
  { suffix: 'harpsichord', program: 6, name: 'Clavicémbalo', category: 'Teclados', section: 'Teclados históricos', description: 'Cuerda pulsada barroca, nítida y articulada, muestreada nota a nota.' },
  { suffix: 'vibraphone', program: 11, name: 'Vibráfono', category: 'Percusión', section: 'Láminas', description: 'Láminas metálicas con vibrato y una cola dulce. Un color de jazz atemporal.' },
  { suffix: 'marimba', program: 12, name: 'Marimba de Concierto', category: 'Percusión', section: 'Láminas', description: 'Marimba sampled, cálida y seca, con gran definición en arpegios.' },
  { suffix: 'tonewheel', program: 16, name: 'Órgano de Ruedas', category: 'Teclados', section: 'Órganos', description: 'Órgano tonewheel clásico, con cuerpo rotundo y sostén infinito.' },
  { suffix: 'pipe-organ', program: 19, name: 'Órgano de Tubos', category: 'Teclados', section: 'Órganos', description: 'Gran órgano de tubos para himnos, finales y pasajes solemnes.' },
  { suffix: 'reed-organ', program: 20, name: 'Armonio', category: 'Teclados', section: 'Órganos', description: 'Órgano de lengüeta suave, íntimo y ligeramente ahumado.' },
  { suffix: 'nylon-guitar', program: 24, name: 'Guitarra de Nylon', category: 'Guitarras y pulsadas', section: 'Guitarras', description: 'Guitarra clásica con ataque de uña y resonancia de madera.' },
  { suffix: 'steel-guitar', program: 25, name: 'Guitarra de Acero', category: 'Guitarras y pulsadas', section: 'Guitarras', description: 'Guitarra acústica brillante, ideal para arpegios y acompañamiento.' },
  { suffix: 'clean-guitar', program: 27, name: 'Guitarra Limpia', category: 'Guitarras y pulsadas', section: 'Guitarras', description: 'Guitarra eléctrica cristalina, con un leve chorus natural.' },
  { suffix: 'drive-guitar', program: 30, name: 'Guitarra Distorsionada', category: 'Guitarras y pulsadas', section: 'Guitarras', description: 'Guitarra con saturación para riffs y clímax de concierto.' },
  { suffix: 'acoustic-bass', program: 32, name: 'Contrabajo Pizzicato', category: 'Bajos', section: 'Contrabajo', description: 'Contrabajo pizzicato con madera, aire y fundamental sólida.' },
  { suffix: 'finger-bass', program: 33, name: 'Bajo Eléctrico', category: 'Bajos', section: 'Bajos eléctricos', description: 'Bajo de dedos, redondo y definido, listo para cualquier sección rítmica.' },

  // --- ORQUESTA · CUERDAS FROTADAS (CUERDA POR CUERDA + ARTICULACIONES) ---
  { suffix: 'violin', program: 40, name: 'Violín Solista', category: 'Cuerdas frotadas', section: 'Violines', favorite: true, tags: ['orquesta', 'violín', 'cuerdas'], description: 'Violín solista muestreado, expresivo y con cuerpo en todo su registro.' },
  { suffix: 'viola', program: 41, name: 'Viola Solista', category: 'Cuerdas frotadas', section: 'Violas', favorite: true, tags: ['orquesta', 'viola', 'cuerdas'], description: 'Voz interior de la orquesta: cálida, noble y ligeramente nasal.' },
  { suffix: 'cello', program: 42, name: 'Violonchelo Solista', category: 'Cuerdas frotadas', section: 'Violonchelos', favorite: true, tags: ['orquesta', 'chelo', 'violonchelo', 'cuerdas'], description: 'Chelo profundo y cantable, perfecto para contracantos y temas graves.' },
  { suffix: 'double-bass', program: 43, name: 'Contrabajo de Arco', category: 'Cuerdas frotadas', section: 'Contrabajos', favorite: true, tags: ['orquesta', 'contrabajo', 'double bass', 'cuerdas'], description: 'Contrabajo sinfónico frotado con arco: fundamento grave y resonancia de madera.' },
  { suffix: 'strings-trem', program: 44, name: 'Cuerdas · Trémolo Sinfónico', category: 'Cuerdas frotadas', section: 'Articulaciones', tags: ['orquesta', 'trémolo', 'suspense', 'cuerdas'], description: 'Cuerdas en trémolo estéreo para tensión cinematográfica y crescendos dramáticos.' },
  { suffix: 'pizzicato', program: 45, name: 'Cuerdas · Pizzicato', category: 'Cuerdas frotadas', section: 'Articulaciones', tags: ['orquesta', 'pizzicato', 'cuerdas'], description: 'Cuerdas pulsadas con dedo, breves, ligeras y teatrales.' },
  { suffix: 'harp', program: 46, name: 'Arpa Orquestal', category: 'Guitarras y pulsadas', section: 'Arpa sinfónica', favorite: true, tags: ['orquesta', 'arpa'], description: 'Arpa de concierto con ataques nítidos y cola luminosa.' },
  { suffix: 'timpani', program: 47, name: 'Timbales Sinfónicos', category: 'Percusión', section: 'Percusión sinfónica', favorite: true, tags: ['orquesta', 'timbales', 'timpani'], description: 'Timbales afinados de orquesta con ataque contundente y resonancia grave.' },
  { suffix: 'strings-fast', program: 48, name: 'Cuerdas · Tutti Rápido', category: 'Cuerdas frotadas', section: 'Conjunto de cuerdas', favorite: true, tags: ['orquesta', 'tutti', 'cuerdas'], description: 'Sección amplia de cuerdas estéreo con ataque ágil: el corazón del tutti orquestal.' },
  { suffix: 'strings-slow', program: 49, name: 'Cuerdas · Legato Lento', category: 'Cuerdas frotadas', section: 'Conjunto de cuerdas', favorite: true, tags: ['orquesta', 'legato', 'cuerdas'], description: 'Cuerdas sostenidas de entrada sedosa, ideales para adagios y colchones armónicos.' },
  { suffix: 'strings-velo', bank: 11, program: 49, name: 'Cuerdas · Dinámica Expresiva', category: 'Cuerdas frotadas', section: 'Conjunto de cuerdas', favorite: true, tags: ['orquesta', 'expresivo', 'velocity', 'cuerdas'], description: 'Sección de cuerdas sensible a la pulsación: suave en pianissimo y brillante en fortissimo.' },
  { suffix: 'full-orchestra', bank: 12, program: 48, name: 'Orquesta Sinfónica · Tutti', category: 'Cuerdas frotadas', section: 'Orquesta completa', favorite: true, tags: ['orquesta', 'sinfónica', 'tutti'], description: 'Sección orquestal completa lista para bosquejar grandes pasajes sinfónicos a dos manos.' },

  // --- CORO Y VOCES ---
  { suffix: 'choir', program: 52, name: 'Coro Sinfónico · Aah', category: 'Voces', section: 'Coro completo', favorite: true, tags: ['coro', 'orquesta', 'aah', 'satb'], description: 'Coro mixto de concierto muestreado en estéreo con vocales abiertas y un halo amplio.' },
  { suffix: 'voices', program: 53, name: 'Coro de Cámara · Ooh', category: 'Voces', section: 'Coro completo', favorite: true, tags: ['coro', 'voces', 'ooh', 'cámara'], description: 'Voces suaves con vocal «u», perfectas para envolver una melodía o un coral.' },
  { suffix: 'choir-mono', bank: 1, program: 52, name: 'Coro Íntimo · Enfocado', category: 'Voces', section: 'Coros especiales', tags: ['coro', 'voces', 'íntimo'], description: 'Coro centrado y cercano para situar con precisión en el panorama de la mezcla.' },
  { suffix: 'synth-voice', program: 54, name: 'Voz Coral Atmosférica', category: 'Voces', section: 'Atmósferas vocales', tags: ['voz', 'coro', 'pad'], description: 'Textura vocal aterciopelada para transiciones y coros etéreos.' },
  { suffix: 'orch-hit', program: 55, name: 'Impacto Orquestal · Hit', category: 'Efectos', section: 'Impactos', tags: ['orquesta', 'golpe', 'impacto'], description: 'Golpe sinfónico completo para acentos dramáticos y finales.' },

  // --- VIENTOS METAL ---
  { suffix: 'trumpet', program: 56, name: 'Trompeta', category: 'Vientos metal', section: 'Trompetas', description: 'Trompeta solista brillante y directa, con gran presencia en el clímax.' },
  { suffix: 'muted-trumpet', program: 59, name: 'Trompeta con Sordina', category: 'Vientos metal', section: 'Trompetas', description: 'Trompeta íntima y enfocada con sordina Harmon/recta.' },
  { suffix: 'trombone', program: 57, name: 'Trombón', category: 'Vientos metal', section: 'Trombones y Tuba', description: 'Metal grave y redondo, con cuerpo para secciones y contracantos.' },
  { suffix: 'tuba', program: 58, name: 'Tuba', category: 'Vientos metal', section: 'Trombones y Tuba', description: 'El fundamento de los metales: profundo, cálido y rotundo.' },
  { suffix: 'french-horns', program: 60, name: 'Sección de Trompas', category: 'Vientos metal', section: 'Trompas', favorite: true, tags: ['orquesta', 'trompas', 'horns'], description: 'Trompas francesas en sección con un timbre noble, heroico y aterciopelado.' },
  { suffix: 'solo-horn', bank: 1, program: 60, name: 'Trompa Solista', category: 'Vientos metal', section: 'Trompas', tags: ['orquesta', 'trompa', 'solista'], description: 'Trompa francesa solista cálida y expresiva para temas líricos.' },
  { suffix: 'brass', program: 61, name: 'Sección de Metales', category: 'Vientos metal', section: 'Conjunto de metales', favorite: true, tags: ['orquesta', 'metales', 'brass'], description: 'Tutti de metales con fuerza y amplitud para himnos y fanfarrias.' },

  // --- VIENTOS MADERA ---
  { suffix: 'piccolo', program: 72, name: 'Flautín (Piccolo)', category: 'Vientos madera', section: 'Flautas', tags: ['orquesta', 'piccolo', 'flauta'], description: 'Registro agudo y chispeante que corona las melodías de toda la orquesta.' },
  { suffix: 'flute', program: 73, name: 'Flauta Travesera', category: 'Vientos madera', section: 'Flautas', favorite: true, tags: ['orquesta', 'flauta'], description: 'Flauta dulce y luminosa, con un aire natural entre las notas.' },
  { suffix: 'oboe', program: 68, name: 'Oboe', category: 'Vientos madera', section: 'Lengüeta doble', favorite: true, tags: ['orquesta', 'oboe'], description: 'Oboe solista de timbre penetrante y expresivo; excelente para temas.' },
  { suffix: 'english-horn', program: 69, name: 'Corno Inglés', category: 'Vientos madera', section: 'Lengüeta doble', tags: ['orquesta', 'corno inglés', 'oboe'], description: 'Voz melancólica y oscura de la familia del oboe, célebre en movimientos lentos.' },
  { suffix: 'clarinet', program: 71, name: 'Clarinete', category: 'Vientos madera', section: 'Clarinetes', favorite: true, tags: ['orquesta', 'clarinete'], description: 'Clarinete cálido y flexible, desde el registro chalumeau al agudo.' },
  { suffix: 'bassoon', program: 70, name: 'Fagot', category: 'Vientos madera', section: 'Lengüeta doble', tags: ['orquesta', 'fagot'], description: 'Fagot de madera oscura, con carácter y una gran humanidad.' },
  { suffix: 'woodwind-choir', bank: 13, program: 48, name: 'Coro de Maderas', category: 'Vientos madera', section: 'Conjunto de maderas', tags: ['orquesta', 'maderas'], description: 'Sección completa de vientos madera equilibrada para armonías orquestales.' },
  { suffix: 'alto-sax', program: 65, name: 'Saxo Alto', category: 'Vientos madera', section: 'Saxofones', description: 'Saxo alto con madera y chispa, tan cómodo en jazz como en banda.' },
  { suffix: 'tenor-sax', program: 66, name: 'Saxo Tenor', category: 'Vientos madera', section: 'Saxofones', description: 'Saxo tenor de sonido pleno, cercano y ligeramente ronco.' },
  { suffix: 'pan-flute', program: 75, name: 'Flauta de Pan', category: 'Vientos madera', section: 'Flautas étnicas', description: 'Flauta de pan con un timbre ancestral y muy reconocible.' },

  // --- PERCUSIÓN ORQUESTAL EXTRA ---
  { suffix: 'concert-bass-drum', bank: 8, program: 116, name: 'Bombo de Concierto', category: 'Percusión', section: 'Percusión sinfónica', tags: ['orquesta', 'bombo', 'gran cassa'], description: 'Gran cassa sinfónica para golpes profundos y remates épicos.' },
  { suffix: 'orchestral-kit', bank: 128, program: 48, name: 'Percusión Orquestal · Kit', category: 'Percusión', section: 'Percusión sinfónica', tags: ['orquesta', 'percusión', 'kit', 'platos', 'caja'], description: 'Kit completo de percusión sinfónica: timbales, caja, bombo, platos y campanas.' },

  // --- SINTETIZADORES, EFECTOS Y ÉTNICOS ---
  { suffix: 'fantasia', program: 88, name: 'Fantasia', category: 'Sintetizadores', section: 'Pads', description: 'Pad luminoso del banco GeneralUser, con movimiento interno y espacio.' },
  { suffix: 'warm-pad', program: 89, name: 'Pad Cálido', category: 'Sintetizadores', section: 'Pads', description: 'Pad sampled cálido y envolvente, perfecto bajo la melodía.' },
  { suffix: 'space-voice', program: 91, name: 'Voz Espacial', category: 'Sintetizadores', section: 'Pads vocales', description: 'Textura vocal atmosférica, suspendida y algo irreal.' },
  { suffix: 'crystal', program: 98, name: 'Cristal', category: 'Efectos', section: 'Brillos', description: 'Campanas sintéticas y cristalinas que centellean sobre la armonía.' },
  { suffix: 'sitar', program: 104, name: 'Sitar', category: 'Guitarras y pulsadas', section: 'Cuerdas del mundo', description: 'Cuerdas resonantes de la India, con bordones y un timbre inconfundible.' },
  { suffix: 'kalimba', program: 108, name: 'Kalimba', category: 'Percusión', section: 'Láminas', description: 'Láminas metálicas africanas, dulces y con un ataque diminuto.' },
  { suffix: 'fiddle', program: 110, name: 'Violín Popular', category: 'Cuerdas frotadas', section: 'Violines', description: 'Violín de aire folk, con más mordiente y ritmo que el solista clásico.' },
];

export function makeSf2InstrumentId(prefix: string, preset: Sf2Preset, curatedSuffix?: string): string {
  return curatedSuffix ? `${prefix}.${curatedSuffix}` : `${prefix}.p${preset.index}`;
}

export function buildCuratedGeneralUserBank(
  bank: Sf2File,
  fileName: string,
  origin: 'bundled' | 'user',
  prefix = 'sf2.generaluser',
): Instrument[] {
  const result: Instrument[] = [];
  for (const def of GENERALUSER_CURATED) {
    const targetBank = def.bank ?? 0;
    const preset = bank.presets.find((p) => p.bank === targetBank && p.program === def.program);
    if (!preset) continue;
    result.push({
      id: makeSf2InstrumentId(prefix, preset, def.suffix),
      name: def.name,
      category: def.category,
      section: def.section,
      description: def.description,
      source: 'sf2',
      favorite: Boolean(def.favorite) || result.length < 3,
      builtin: true,
      tags: ['soundfont', 'GeneralUser GS', preset.name, ...(def.tags ?? [])],
      gmProgram: targetBank >= 120 ? undefined : def.program,
      sf2: { fileName, presetIndex: preset.index, bank: preset.bank, program: preset.program, origin },
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  }
  return result;
}

/**
 * Piano principal de PianoMan: Steinway Model D «Splendid Grand».
 * Las muestras son de AKAI (dominio público), editadas por S. Christian Collins para
 * MuseScore_General.sf2 (MIT). Se extrae el preset 000:000 a un SF2 propio para cargarlo rápido.
 */
export function buildSteinwayPianoBank(
  bank: Sf2File,
  fileName: string,
  origin: 'bundled' | 'user' = 'bundled',
): Instrument[] {
  const preset = bank.presets.find((p) => p.bank === 0 && p.program === 0) ?? bank.presets[0];
  if (!preset) return [];
  return [{
    id: makeSf2InstrumentId('sf2.steinway', preset, 'grand'),
    name: 'Piano Steinway D',
    category: 'Teclados',
    description: 'Gran piano de concierto Steinway Model D, con muestras «Splendid Grand» de AKAI (dominio público) editadas por S. Christian Collins. Cuerpo cálido, ataque definido y dinámica por capas de velocidad.',
    source: 'sf2',
    favorite: true,
    builtin: true,
    tags: ['piano', 'steinway', 'steinway d', 'splendid grand', 'concierto', 'acústico', 'soundfont', 'gran cola'],
    gmProgram: 0,
    sf2: { fileName, presetIndex: preset.index, bank: preset.bank, program: preset.program, origin },
    createdAt: '2026-01-01T00:00:00.000Z',
  }];
}

export function buildFullGeneralUserBank(
  bank: Sf2File,
  fileName: string,
  origin: 'bundled' | 'user',
  prefix = 'sf2.generaluser',
): Instrument[] {
  return bank.presets.map((preset) => {
    const isDrum = preset.bank >= 120;
    return {
      id: makeSf2InstrumentId(prefix, preset),
      name: `${preset.name}${isDrum ? ' · kit' : ''}`,
      category: isDrum ? 'Percusión' : categoryForGmProgram(preset.program),
      description: `Preset «${preset.name}» · banco ${preset.bank}, programa ${preset.program}. Importado de GeneralUser GS v1.471.`,
      source: 'sf2' as const,
      favorite: false,
      builtin: true,
      tags: ['soundfont', 'GeneralUser GS', `banco ${preset.bank}`, `prog ${preset.program}`],
      gmProgram: isDrum ? undefined : preset.program,
      sf2: { fileName, presetIndex: preset.index, bank: preset.bank, program: preset.program, origin },
      createdAt: '2026-01-01T00:00:00.000Z',
    };
  });
}

/** Crea los instrumentos de un SoundFont importado por el usuario. */
export function buildUserSf2Bank(
  bank: Sf2File,
  fileName: string,
  prefix: string,
  displayName?: string,
): Instrument[] {
  const cleanDisplay = (displayName ?? bank.name ?? 'SoundFont').trim() || 'SoundFont';
  return bank.presets.map((preset) => {
    const isDrum = preset.bank >= 120;
    return {
      id: makeSf2InstrumentId(prefix, preset),
      name: preset.name || `Preset ${preset.index + 1}`,
      category: isDrum ? 'Percusión' : categoryForGmProgram(preset.program),
      description: `${cleanDisplay} · banco ${preset.bank}, programa ${preset.program} · ${preset.zoneCount} zonas.`,
      source: 'sf2' as const,
      favorite: false,
      builtin: false,
      tags: ['soundfont', cleanDisplay, `banco ${preset.bank}`],
      gmProgram: isDrum ? undefined : preset.program,
      sf2: { fileName, presetIndex: preset.index, bank: preset.bank, program: preset.program, origin: 'user' as const },
      createdAt: new Date().toISOString(),
    };
  });
}
