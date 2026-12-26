import { audioQuality } from './ensemble';
import type {
  Cue,
  Instrument,
  NewSongInput,
  Note,
  Project,
  ProjectCreateInput,
  Settings,
  Song,
  SongFx,
  SongTrack,
  TrackCreateInput,
  UIState,
  Workspace,
} from './types';
import {
  DEFAULT_FX,
  TRACK_COLORS,
  clamp,
  uid,
} from './music';
import { INSTRUMENT_CATEGORIES, builtinInstrumentCopies, getBuiltinInstrument } from './builtinInstruments';
import type { Sf2File } from './sf2';
import { GENERALUSER_CURATED, buildCuratedGeneralUserBank, buildSteinwayPianoBank } from './sf2Library';
import { categoryForGmProgram } from './gm';
import { DEFAULT_MIDI_PROFILE_ID, defaultMidiMappings } from './midiMap';

export const BUNDLED_SOUNDFONT_NAME = 'GeneralUserGSv1.471.sf2';
export const STEINWAY_SOUNDFONT_NAME = 'SteinwayD-Splendid.sf2';
/** Piano acústico Steinway Model D incluido; primer sonido y opción por defecto. */
export const DEFAULT_INSTRUMENT_ID = 'sf2.steinway.grand';
/** Antiguo piano por defecto (GeneralUser GS); se conserva como «Piano clásico» alternativo. */
export const LEGACY_DEFAULT_INSTRUMENT_ID = 'sf2.generaluser.grand';

/** Instrumento predeterminado: Steinway D; si no está, el piano clásico anterior o el piano Aero. */
export function getDefaultInstrument(workspace: Pick<Workspace, 'instruments'>): Instrument | undefined {
  return (
    workspace.instruments.find((i) => i.id === DEFAULT_INSTRUMENT_ID) ??
    workspace.instruments.find((i) => i.id === LEGACY_DEFAULT_INSTRUMENT_ID) ??
    workspace.instruments.find((i) => i.id === 'synth.gran-piano') ??
    workspace.instruments.find((i) => i.favorite) ??
    workspace.instruments[0]
  );
}

/** Agrupa y ordena la biblioteca por familia, con los favoritos primero dentro de cada una. */
export function instrumentsByFamily(instruments: Instrument[]): Array<{ category: string; instruments: Instrument[] }> {
  const order = new Map(INSTRUMENT_CATEGORIES.map((category, index) => [category, index]));
  const groups = new Map<string, Instrument[]>();
  for (const instrument of instruments) {
    const list = groups.get(instrument.category) ?? [];
    list.push(instrument);
    groups.set(instrument.category, list);
  }
  return [...groups.entries()]
    .map(([category, items]) => ({
      category,
      instruments: items
        .slice()
        .sort(
          (a, b) =>
            Number(b.id === DEFAULT_INSTRUMENT_ID) - Number(a.id === DEFAULT_INSTRUMENT_ID) ||
            Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) ||
            audioQuality(b).score - audioQuality(a).score ||
            a.name.localeCompare(b.name, 'es'),
        ),
    }))
    .sort(
      (a, b) =>
        (order.get(a.category) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.category) ?? Number.MAX_SAFE_INTEGER) ||
        a.category.localeCompare(b.category, 'es'),
    );
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'light',
  accent: 'teal',
  glass: true,
  reducedMotion: false,
  masterVolume: 0.82,
  metronome: false,
  recordQuantize: '1/16',
  inputOctave: 4,
  velocityCurve: 'linear',
  computerKeyboard: true,
  midiInputId: null,
  autoConnectMidi: true,
  midiProfileId: DEFAULT_MIDI_PROFILE_ID,
  midiMappings: defaultMidiMappings(),
  pitchBendRange: 2,
  mcpEnabled: true,
  mcpPort: 8765,
  mcpToken: '',
};

export const DEFAULT_UI: UIState = {
  view: 'hub',
  activeProjectId: null,
  activeSongId: null,
  activeTrackId: null,
  loopEnabled: false,
  loopStartBar: 1,
  loopEndBar: 16,
  scoreVisibleLines: 4,
  scoreMultiTrack: false,
};

export function defaultFx(): SongFx {
  return { ...DEFAULT_FX };
}

export function defaultSettings(): Settings {
  return {
    ...DEFAULT_SETTINGS,
    midiMappings: defaultMidiMappings(),
  };
}

export function defaultUi(): UIState {
  return { ...DEFAULT_UI };
}

function makeTrack(input: TrackCreateInput, colorIndex = 0): SongTrack {
  return {
    id: input.id,
    name: input.name.trim() || 'Pista',
    instrumentId: input.instrumentId,
    color: input.color ?? TRACK_COLORS[Math.abs(colorIndex) % TRACK_COLORS.length],
    clef: input.clef,
    volume: input.volume ?? 0.82,
    pan: input.pan ?? 0,
    muted: false,
    solo: false,
    reverbSend: 0.35,
    delaySend: 0.12,
    chorusSend: 0.18,
    fxPresetId: input.fxPresetId ?? null,
    notes: [],
  };
}

export function createEmptySong(input: NewSongInput): Song {
  const now = new Date().toISOString();
  return {
    id: input.id,
    title: input.title.trim() || 'Canción sin título',
    composer: input.composer.trim(),
    description: input.description.trim(),
    bpm: clamp(Math.round(input.bpm), 30, 260),
    timeSignature: { ...input.timeSignature },
    keySignature: { ...input.keySignature },
    measures: clamp(Math.round(input.measures), 1, 256),
    tracks: [
      makeTrack(
        {
          id: input.trackId,
          name: input.trackName?.trim() || 'Piano',
          instrumentId: input.instrumentId,
          clef: input.clef,
        },
        0,
      ),
    ],
    patterns: [],
    clips: [],
    fxHits: [],
    cues: [],
    fx: defaultFx(),
    audioTrack: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function createEmptyProject(input: ProjectCreateInput): Project {
  const now = new Date().toISOString();
  return {
    id: input.id,
    name: input.name.trim() || 'Proyecto sin título',
    description: input.description.trim(),
    songs: [createEmptySong(input.song)],
    createdAt: now,
    updatedAt: now,
  };
}

export function createTrackForSong(song: Song, input: TrackCreateInput): SongTrack {
  return makeTrack(input, song.tracks.length);
}

function addNote(
  notes: Note[],
  prefix: string,
  pitch: number,
  startBeat: number,
  durationBeats: number,
  velocity: number,
): void {
  notes.push({
    id: `${prefix}_${notes.length}`,
    pitch,
    startBeat,
    durationBeats,
    velocity,
  });
}

function buildDemoSong(pianoInstrumentId: string, stringsInstrumentId: string): Song {
  const now = new Date().toISOString();
  const pianoNotes: Note[] = [];
  const stringNotes: Note[] = [];

  // Ocho bloques de dos compases: Dm · Bb · F · C · Dm · Gm · A7 · Dm.
  const arpeggios: number[][] = [
    [50, 57, 62, 65, 69, 65, 62, 57],
    [46, 53, 58, 62, 65, 62, 58, 53],
    [41, 48, 53, 57, 60, 57, 53, 48],
    [48, 55, 60, 64, 67, 64, 60, 55],
    [50, 57, 62, 65, 69, 65, 62, 57],
    [43, 50, 55, 58, 62, 58, 55, 50],
    [45, 52, 55, 61, 64, 61, 55, 52],
    [50, 57, 62, 65, 69, 65, 62, 57],
  ];
  const pads: number[][] = [
    [50, 57, 62, 65],
    [46, 53, 58, 62],
    [53, 57, 60, 65],
    [48, 55, 60, 64],
    [50, 57, 62, 65],
    [43, 50, 55, 58],
    [45, 52, 55, 61],
    [50, 57, 62, 65],
  ];

  for (let bar = 0; bar < 16; bar++) {
    const block = Math.floor(bar / 2);
    const pattern = arpeggios[block];
    for (let i = 0; i < pattern.length; i++) {
      const vel = (bar < 2 ? 56 : bar >= 10 && bar < 14 ? 70 : 61) + (i % 4 === 0 ? 5 : 0) + (i === 4 ? 3 : 0);
      addNote(pianoNotes, 'ndp', pattern[i], bar * 4 + i * 0.5, 0.48, vel);
    }
  }
  for (let block = 0; block < 8; block++) {
    for (const pitch of pads[block]) {
      addNote(stringNotes, 'nds', pitch, block * 8, 7.85, block >= 5 ? 60 : 52);
    }
  }

  // Melodía de la mano derecha: [pitch, inicio en el compás, duración, velocity].
  const melody: Array<Array<[number, number, number, number]>> = [
    [[69, 0, 2, 82], [74, 2, 1, 88], [77, 3, 1, 84]],
    [[76, 0, 2, 82], [74, 2, 2, 78]],
    [[65, 0, 2, 76], [74, 2, 2, 84]],
    [[72, 0, 2, 78], [77, 2, 1, 82], [74, 3, 1, 76]],
    [[69, 0, 2, 78], [72, 2, 2, 80]],
    [[74, 0, 2, 84], [72, 2, 2, 78]],
    [[76, 0, 2, 82], [79, 2, 2, 88]],
    [[76, 0, 2, 82], [72, 2, 2, 76]],
    [[74, 0, 2, 86], [77, 2, 2, 88]],
    [[69, 0, 1, 78], [74, 1, 1, 82], [77, 2, 1, 86], [76, 3, 1, 82]],
    [[74, 0, 2, 84], [70, 2, 2, 80]],
    [[69, 0, 2, 78], [67, 2, 2, 74]],
    [[76, 0, 2, 86], [73, 2, 1, 84], [76, 3, 1, 84]],
    [[74, 0, 2, 82], [69, 2, 2, 78]],
    [[77, 0, 2, 88], [76, 2, 1, 82], [74, 3, 1, 78]],
    [[69, 0, 4, 82]],
  ];
  melody.forEach((barNotes, bar) => {
    for (const [pitch, offset, duration, velocity] of barNotes) {
      addNote(pianoNotes, 'ndm', pitch, bar * 4 + offset, duration, velocity);
    }
  });
  pianoNotes.sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);

  const cues: Cue[] = [
    { id: 'cue_demo_1', beat: 0, label: 'Umbral', note: 'Piano solo: arpegio en Re menor, pianissimo. Dejar sonar la resonancia.', color: '#0b6f79' },
    { id: 'cue_demo_2', beat: 16, label: 'Entra la cuerda', note: 'Las cuerdas sostienen el coral; mantener pp y dejar respirar el arpegio.', color: '#4a67b1' },
    { id: 'cue_demo_3', beat: 32, label: 'Segunda ola', note: 'La melodía sube al registro agudo; crescendo hasta el compás 11.', color: '#217a59' },
    { id: 'cue_demo_4', beat: 40, label: 'Marea alta', note: 'Punto de mayor tensión armónica (Sol menor). Sostener el tempo, sin accelerando.', color: '#d0522d' },
    { id: 'cue_demo_5', beat: 48, label: 'Dominante', note: 'La séptima de dominante (La7) prepara la cadencia final.', color: '#7a4da0' },
    { id: 'cue_demo_6', beat: 56, label: 'Coda', note: 'Ritardando leve; dejar que el piano termine solo y apagar con la última nota.', color: '#0b6f79' },
  ];

  const pianoTrack: SongTrack = {
    ...makeTrack({ id: 'track_demo_piano', name: 'Piano', instrumentId: pianoInstrumentId, clef: 'treble' }, 0),
    volume: 0.86,
    reverbSend: 0.38,
    delaySend: 0.08,
    chorusSend: 0.08,
    notes: pianoNotes,
  };
  const stringsTrack: SongTrack = {
    ...makeTrack({ id: 'track_demo_strings', name: 'Cuerdas', instrumentId: stringsInstrumentId, clef: 'bass' }, 1),
    instrumentId: stringsInstrumentId,
    volume: 0.58,
    pan: 0.18,
    reverbSend: 0.62,
    delaySend: 0.05,
    chorusSend: 0.26,
    notes: stringNotes,
  };

  return {
    id: 'song_demo_marea',
    title: 'Marea baja',
    composer: 'Pablo',
    description: 'Pequeño nocturno en Re menor para piano y cuerdas. Un guion para empezar a tocar.',
    bpm: 80,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: { fifths: -1, mode: 'minor' },
    measures: 16,
    tracks: [pianoTrack, stringsTrack],
    cues,
    fx: {
      reverbTime: 2.9,
      reverbMix: 0.3,
      delayTime: 0.36,
      delayFeedback: 0.24,
      delayMix: 0.1,
      chorusRate: 0.55,
      chorusDepth: 0.4,
      chorusMix: 0.18,
    },
    audioTrack: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function buildInitialWorkspace(
  bundled?: { fileName: string; bank: Sf2File } | null,
  steinway?: { fileName: string; bank: Sf2File } | null,
): Workspace {
  const instruments: Instrument[] = builtinInstrumentCopies();
  let pianoId = 'synth.gran-piano';
  let stringsId = 'synth.cuerdas';
  if (bundled) {
    const curated = buildCuratedGeneralUserBank(bundled.bank, bundled.fileName, 'bundled');
    const curatedMap = new Map(curated.map((i) => [i.id, i]));
    const knownIds = new Set(instruments.map((i) => i.id));
    for (const instrument of curated) {
      if (!knownIds.has(instrument.id)) instruments.push(instrument);
    }
    if (curatedMap.has('sf2.generaluser.grand')) pianoId = 'sf2.generaluser.grand';
    if (curatedMap.has('sf2.generaluser.strings-slow')) stringsId = 'sf2.generaluser.strings-slow';
  }
  if (steinway) {
    const pianoBank = buildSteinwayPianoBank(steinway.bank, steinway.fileName, 'bundled');
    const knownIds = new Set(instruments.map((i) => i.id));
    for (const instrument of pianoBank) {
      if (!knownIds.has(instrument.id)) instruments.push(instrument);
      if (instrument.id === DEFAULT_INSTRUMENT_ID) pianoId = DEFAULT_INSTRUMENT_ID;
    }
  }
  const song = buildDemoSong(pianoId, stringsId);
  const now = new Date().toISOString();
  const project: Project = {
    id: 'proj_demo_invierno',
    name: 'Cuaderno de invierno',
    description: 'Recital íntimo para piano y cuerdas · sesiones de diciembre.',
    songs: [song],
    createdAt: now,
    updatedAt: now,
  };
  return {
    schemaVersion: 1,
    settings: defaultSettings(),
    ui: {
      view: 'hub',
      activeProjectId: project.id,
      activeSongId: song.id,
      activeTrackId: song.tracks[0].id,
      loopEnabled: false,
      loopStartBar: 1,
      loopEndBar: 16,
    },
    instruments,
    projects: [project],
  };
}

/**
 * Migración única al Piano Steinway D: añade el instrumento si falta y cambia las
 * pistas que usaban el antiguo piano por defecto. No toca pistas con otros sonidos.
 */
export function migrateDefaultPianoToSteinway(ws: Workspace, steinway: Instrument[]): boolean {
  let changed = false;
  const knownIds = new Set(ws.instruments.map((i) => i.id));
  for (const instrument of steinway) {
    if (knownIds.has(instrument.id)) continue;
    ws.instruments.push(structuredClone(instrument));
    knownIds.add(instrument.id);
    changed = true;
  }
  if ((ws.settings.pianoMigration ?? 0) < 1) {
    for (const project of ws.projects) {
      for (const song of project.songs) {
        for (const track of song.tracks) {
          if (track.instrumentId === LEGACY_DEFAULT_INSTRUMENT_ID) {
            track.instrumentId = DEFAULT_INSTRUMENT_ID;
            changed = true;
          }
        }
      }
    }
    ws.settings.pianoMigration = 1;
    changed = true;
  }
  return changed;
}

/** Devuelve un instrumento existente o, como red de seguridad, el piano sintetizado. */
export function resolveInstrument(workspace: Workspace, instrumentId: string): Instrument {
  return (
    workspace.instruments.find((i) => i.id === instrumentId) ??
    getBuiltinInstrument('synth.gran-piano')!
  );
}

/** Saneamiento defensivo al cargar datos de disco o de una versión anterior. */
export function normalizeWorkspace(raw: unknown): Workspace {
  if (!raw || typeof raw !== 'object') throw new Error('El archivo de datos no contiene un workspace.');
  const candidate = raw as Partial<Workspace>;
  if (!Array.isArray(candidate.instruments) || !Array.isArray(candidate.projects)) {
    throw new Error('El workspace no tiene instrumentos o proyectos válidos.');
  }
  const builtinCopies = builtinInstrumentCopies();
  const incoming = candidate.instruments.filter(
    (i): i is Instrument => Boolean(i && typeof i === 'object' && typeof (i as Instrument).id === 'string'),
  );
  const byId = new Map<string, Instrument>();
  for (const b of builtinCopies) byId.set(b.id, b);
  for (const i of incoming) byId.set(i.id, i);
  const canonicalById = new Map(builtinCopies.map((i) => [i.id, i]));
  const curatedById = new Map(GENERALUSER_CURATED.map((def) => [`sf2.generaluser.${def.suffix}`, def]));
  for (const [id, instrument] of byId) {
    const canonical = canonicalById.get(id);
    if (canonical) {
      // Las familias y secciones son datos de la versión: se actualizan aunque el workspace sea antiguo.
      instrument.category = canonical.category;
      instrument.section = canonical.section;
      if (canonical.source === 'synth') instrument.gmProgram = canonical.gmProgram;
      if (id === LEGACY_DEFAULT_INSTRUMENT_ID && instrument.name === 'Piano de Concierto') instrument.name = canonical.name;
      continue;
    }
    if (instrument.source === 'sf2') {
      const curated = curatedById.get(id);
      const isDrum = (instrument.sf2?.bank ?? 0) >= 120;
      instrument.category = curated?.category ?? (isDrum ? 'Percusión' : categoryForGmProgram(instrument.sf2?.program ?? instrument.gmProgram ?? 0));
      if (curated?.section) instrument.section = curated.section;
      if (instrument.id === LEGACY_DEFAULT_INSTRUMENT_ID && instrument.name === 'Piano de Concierto') {
        instrument.name = 'Piano clásico';
      }
    } else if (instrument.source === 'sample') {
      instrument.category = 'Muestras propias';
    } else if (!INSTRUMENT_CATEGORIES.includes(instrument.category)) {
      // Migra las familias antiguas de instrumentos duplicados por el usuario.
      const tags = Array.isArray(instrument.tags) ? instrument.tags.map((t) => t.toLowerCase()) : [];
      const hay = (needle: string) => tags.some((t) => t.includes(needle)) || instrument.name.toLowerCase().includes(needle);
      if (instrument.category === 'Cuerdas') {
        instrument.category = hay('guitarra') || hay('arpa') ? 'Guitarras y pulsadas' : 'Cuerdas frotadas';
      } else if (instrument.category === 'Vientos') {
        instrument.category = hay('trompeta') || hay('tromb') || hay('trompa') || hay('metal') ? 'Vientos metal' : 'Vientos madera';
      } else {
        instrument.category = 'Sintetizadores';
      }
    }
  }
  const projects = (candidate.projects as Project[]).filter(
    (p) => p && typeof p.id === 'string' && Array.isArray(p.songs),
  );
  for (const project of projects) {
    for (const song of project.songs) {
      if (!Array.isArray(song.patterns)) song.patterns = [];
      if (!Array.isArray(song.clips)) song.clips = [];
      if (!Array.isArray(song.fxHits)) song.fxHits = [];
    }
  }
  const settings = { ...defaultSettings(), ...(candidate.settings ?? {}) };
  if (!Array.isArray(settings.midiMappings)) {
    settings.midiMappings = defaultMidiMappings();
  }
  if (typeof settings.midiProfileId !== 'string' || !settings.midiProfileId) {
    settings.midiProfileId = DEFAULT_MIDI_PROFILE_ID;
  }
  settings.pitchBendRange = clamp(Math.round(Number(settings.pitchBendRange) || 2), 1, 12);
  // La clave MCP se genera siempre; nunca se confía en un archivo manipulado.
  settings.mcpToken = typeof settings.mcpToken === 'string' ? settings.mcpToken : '';
  const rawVolume: unknown = settings.masterVolume;
  const parsedVolume = typeof rawVolume === 'number' ? rawVolume : rawVolume === '' || rawVolume == null ? NaN : Number(rawVolume);
  settings.masterVolume = Number.isFinite(parsedVolume) ? clamp(parsedVolume, 0, 1) : 0.82;
  const ui = { ...DEFAULT_UI, ...(candidate.ui ?? {}) };
  return {
    schemaVersion: 1,
    settings,
    ui,
    instruments: [...byId.values()],
    projects,
  };
}

export function defaultTrackName(workspace: Workspace, song: Song, instrumentId: string): string {
  const instrument = resolveInstrument(workspace, instrumentId);
  const base = instrument.name.split(' · ')[0];
  const existing = new Set(song.tracks.map((t) => t.name.toLowerCase()));
  if (!existing.has(base.toLowerCase())) return base;
  let n = 2;
  while (existing.has(`${base} ${n}`.toLowerCase())) n++;
  return `${base} ${n}`;
}

export function newProjectIds(): { projectId: string; songId: string; trackId: string } {
  return { projectId: uid('proj'), songId: uid('song'), trackId: uid('track') };
}

export function newSongIds(): { songId: string; trackId: string } {
  return { songId: uid('song'), trackId: uid('track') };
}

export function newTrackId(): string {
  return uid('track');
}

export function defaultClefForInstrument(instrument: Instrument): 'treble' | 'bass' {
  if (instrument.category === 'Bajos' || instrument.id === 'synth.cello' || instrument.id === 'synth.contrabajo') return 'bass';
  if (instrument.source === 'sf2' && instrument.sf2 && instrument.sf2.program >= 32 && instrument.sf2.program <= 43) return 'bass';
  return 'treble';
}
