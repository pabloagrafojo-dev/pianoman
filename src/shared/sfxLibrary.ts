/**
 * Biblioteca de golpes, impactos cinematográficos, percusión sinfónica y foley
 * para el canal aparte de efectos sobre la partitura.
 * Todos se sintetizan de forma determinista por Web Audio (directo y render offline).
 */

export interface SfxDefinition {
  id: string;
  name: string;
  shortName: string;
  category: 'Impactos' | 'Percusión sinfónica' | 'Transiciones' | 'Acentos y foley';
  description: string;
  defaultDurationBeats: number;
  color: string;
}

export const SFX_LIBRARY: SfxDefinition[] = [
  {
    id: 'sfx.sub-boom',
    name: 'Golpe Sub · Boom',
    shortName: 'BOOM',
    category: 'Impactos',
    description: 'Impacto cinematográfico profundo con caída subgrave y golpe inicial.',
    defaultDurationBeats: 2,
    color: '#b5482d',
  },
  {
    id: 'sfx.orch-impact',
    name: 'Impacto Orquestal',
    shortName: 'IMPACTO',
    category: 'Impactos',
    description: 'Acento dramático que combina bombo, metal grave y aire de sala.',
    defaultDurationBeats: 2,
    color: '#c05633',
  },
  {
    id: 'sfx.bass-drum',
    name: 'Bombo de Concierto',
    shortName: 'BOMBO',
    category: 'Percusión sinfónica',
    description: 'Gran cassa sinfónica de resonancia grave y redonda.',
    defaultDurationBeats: 1.5,
    color: '#8a5a2b',
  },
  {
    id: 'sfx.timpani-hit',
    name: 'Golpe de Timbal',
    shortName: 'TIMBAL',
    category: 'Percusión sinfónica',
    description: 'Timbal orquestal afinado con ataque claro de maza.',
    defaultDurationBeats: 1.5,
    color: '#94600b',
  },
  {
    id: 'sfx.timpani-roll',
    name: 'Redoble de Timbal',
    shortName: 'REDOBLE',
    category: 'Transiciones',
    description: 'Crescendo de timbal que conduce hacia un clímax o cambio de compás.',
    defaultDurationBeats: 4,
    color: '#a86a16',
  },
  {
    id: 'sfx.snare-hit',
    name: 'Caja Orquestal',
    shortName: 'CAJA',
    category: 'Percusión sinfónica',
    description: 'Golpe seco de caja con bordonera metálica nítida.',
    defaultDurationBeats: 0.5,
    color: '#c05633',
  },
  {
    id: 'sfx.cymbal-crash',
    name: 'Plato Crash',
    shortName: 'CRASH',
    category: 'Percusión sinfónica',
    description: 'Explosión brillante de platos chocados para rematar frases.',
    defaultDurationBeats: 3,
    color: '#0b6f79',
  },
  {
    id: 'sfx.cymbal-swell',
    name: 'Plato Suspendido · Swell',
    shortName: 'SWELL',
    category: 'Transiciones',
    description: 'Crescendo metálico progresivo de plato con baquetas blandas.',
    defaultDurationBeats: 4,
    color: '#2d7a75',
  },
  {
    id: 'sfx.gong',
    name: 'Gong · Tam-Tam',
    shortName: 'GONG',
    category: 'Impactos',
    description: 'Resonancia metálica oscura, inmensa y duradera.',
    defaultDurationBeats: 6,
    color: '#6346a6',
  },
  {
    id: 'sfx.tubular-bell',
    name: 'Campana Tubular',
    shortName: 'CAMPANA',
    category: 'Percusión sinfónica',
    description: 'Campana de iglesia/orquesta con parciales metálicos solemnes.',
    defaultDurationBeats: 3,
    color: '#2556a6',
  },
  {
    id: 'sfx.riser-tension',
    name: 'Subida de Tensión · Riser',
    shortName: 'RISER',
    category: 'Transiciones',
    description: 'Barrido ascendente filtrado que prepara la entrada de la orquesta.',
    defaultDurationBeats: 4,
    color: '#7a4da0',
  },
  {
    id: 'sfx.sub-drop',
    name: 'Caída Grave · Drop',
    shortName: 'DROP',
    category: 'Impactos',
    description: 'Descenso subgrave suave para transiciones cinematográficas.',
    defaultDurationBeats: 2,
    color: '#4a67b1',
  },
  {
    id: 'sfx.wood-knock',
    name: 'Golpe de Madera · Clave',
    shortName: 'MADERA',
    category: 'Acentos y foley',
    description: 'Toque seco y percusivo de madera; excelente para marcar acentos.',
    defaultDurationBeats: 0.5,
    color: '#8a5a2b',
  },
  {
    id: 'sfx.clap-snap',
    name: 'Palma / Chasquido',
    shortName: 'PALMA',
    category: 'Acentos y foley',
    description: 'Chasquido orgánico y vivo para ritmos acústicos o corales.',
    defaultDurationBeats: 0.5,
    color: '#b04b6c',
  },
  {
    id: 'sfx.heartbeat',
    name: 'Latido Profundo',
    shortName: 'LATIDO',
    category: 'Acentos y foley',
    description: 'Doble pulsación grave e íntima para pasajes de suspense.',
    defaultDurationBeats: 1,
    color: '#b5482d',
  },
  {
    id: 'sfx.breath-wind',
    name: 'Brisa / Aire de Sala',
    shortName: 'AIRE',
    category: 'Transiciones',
    description: 'Soplo atmosférico suave que une dos secciones sin corte brusco.',
    defaultDurationBeats: 4,
    color: '#356a9a',
  },
];

export const SFX_MAP = new Map(SFX_LIBRARY.map((item) => [item.id, item]));

export function getSfxDefinition(id: string): SfxDefinition | undefined {
  return SFX_MAP.get(id);
}
