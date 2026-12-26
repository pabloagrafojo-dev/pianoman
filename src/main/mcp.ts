import { randomBytes, timingSafeEqual } from 'node:crypto';
import { writeFileSync, renameSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type {
  Command,
  CommandResult,
  Instrument,
  LiveEvent,
  LiveSnapshot,
  McpStatus,
  RenderAudioAck,
  Song,
  Workspace,
} from '../shared/types';
import type { TransportRequest } from '../shared/types';
import {
  beatsPerBar,
  keyName,
  midiToName,
  timeSignatureName,
  totalBeats,
  uid,
} from '../shared/music';
import { songStats } from '../shared/music';
import { effectiveTrackNotes } from '../shared/clips';
import { FX_LIBRARY } from '../shared/fxLibrary';
import { SFX_LIBRARY } from '../shared/sfxLibrary';
import { ORCHESTRA_TEMPLATES, resolveTemplateInstrument } from '../shared/orchestra';
import { buildChordNotes, parseNoteName, summarizeSongByBar, type ChordVoicing } from '../shared/chords';
import { getDefaultInstrument, newSongIds, newTrackId } from '../shared/factory';

export interface McpHost {
  getWorkspace(): Workspace;
  applyCommand(command: Command): CommandResult;
  getLiveState(): LiveSnapshot;
  requestTransport(action: TransportRequest['action'], beat?: number): Promise<{ ok: boolean; error?: string; state?: LiveSnapshot }>;
  requestAudioRender?(
    projectId: string | undefined,
    songId: string,
    format: 'wav' | 'mp3',
    startBar?: number,
    endBar?: number,
  ): Promise<RenderAudioAck>;
  getEventSequence(): number;
  waitForEvents(
    sinceSequence: number,
    timeoutMs: number,
    types?: string[],
  ): Promise<{ events: LiveEvent[]; nextSequence: number; timedOut: boolean; bufferGap: boolean }>;
  getVersion(): string;
}

export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const LATEST_PROTOCOL = MCP_PROTOCOL_VERSIONS[0];
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_TOOL_OUTPUT = 120_000;

type JsonObject = Record<string, unknown>;

function obj(value: unknown): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : {};
}

class RpcError extends Error {
  readonly code: number;
  readonly httpStatus: number;
  constructor(code: number, message: string, httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

interface SchemaNode {
  type?: string | string[];
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  required?: string[];
  additionalProperties?: boolean;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  minItems?: number;
  maxItems?: number;
}

function matchesSchemaType(type: string, value: unknown): boolean {
  switch (type) {
    case 'object':
      return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'null':
      return value === null;
    default:
      return true;
  }
}

function validateSchema(schema: SchemaNode, value: unknown, label: string): void {
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.length > 0 && !types.some((type) => matchesSchemaType(type, value))) {
    throw new RpcError(-32602, `El argumento ${label} no tiene el tipo esperado.`);
  }
  if (schema.enum && !schema.enum.includes(value)) {
    throw new RpcError(-32602, `El argumento ${label} debe ser uno de: ${schema.enum.map(String).join(', ')}.`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) throw new RpcError(-32602, `${label} debe ser ≥ ${schema.minimum}.`);
    if (schema.maximum !== undefined && value > schema.maximum) throw new RpcError(-32602, `${label} debe ser ≤ ${schema.maximum}.`);
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      throw new RpcError(-32602, `${label} debe ser > ${schema.exclusiveMinimum}.`);
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) throw new RpcError(-32602, `${label} necesita al menos ${schema.minItems} elementos.`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) throw new RpcError(-32602, `${label} admite como máximo ${schema.maxItems} elementos.`);
    if (schema.items) value.forEach((item, index) => validateSchema(schema.items!, item, `${label}[${index}]`));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const properties = schema.properties ?? {};
    if (schema.additionalProperties === false) {
      const unknown = Object.keys(record).find((key) => !(key in properties));
      if (unknown) throw new RpcError(-32602, `Argumento desconocido en ${label}: ${unknown}.`);
    }
    for (const required of schema.required ?? []) {
      if (record[required] === undefined) throw new RpcError(-32602, `Falta el argumento obligatorio ${label}.${required}.`);
    }
    for (const [key, property] of Object.entries(properties)) {
      if (record[key] !== undefined) validateSchema(property, record[key], `${label}.${key}`);
    }
  }
}

function optString(args: JsonObject, key: string): string | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || v.length === 0) throw new Error(`El parámetro «${key}» debe ser un texto no vacío.`);
  return v;
}

function requiredString(args: JsonObject, key: string): string {
  const v = optString(args, key);
  if (v === undefined) throw new Error(`Falta el parámetro obligatorio «${key}».`);
  return v;
}

function optNumber(args: JsonObject, key: string): number | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`El parámetro «${key}» debe ser un número.`);
  return v;
}

function optBoolean(args: JsonObject, key: string, fallback: boolean): boolean {
  const v = args[key];
  if (v === undefined || v === null) return fallback;
  if (typeof v !== 'boolean') throw new Error(`El parámetro «${key}» debe ser booleano.`);
  return v;
}

function clipJson(value: unknown, max = MAX_TOOL_OUTPUT): unknown {
  const text = JSON.stringify(value);
  if (text.length <= max) return value;
  return { truncated: true, message: 'La salida era muy grande; usa get_score con trackId y includeNotes para acotar.', preview: text.slice(0, max) };
}

function summarizeInstrument(i: Instrument): JsonObject {
  return {
    id: i.id,
    name: i.name,
    category: i.category,
    source: i.source,
    description: i.description,
    favorite: i.favorite,
    builtin: i.builtin,
    tags: i.tags,
    gmProgram: i.gmProgram,
    sf2: i.sf2 ? { bank: i.sf2.bank, program: i.sf2.program, presetIndex: i.sf2.presetIndex } : undefined,
    sample: i.sample ? { rootKey: i.sample.rootKey, originalName: i.sample.originalName } : undefined,
  };
}

function projectSummary(ws: Workspace, projectId: string): JsonObject | null {
  const project = ws.projects.find((p) => p.id === projectId);
  if (!project) return null;
  let notes = 0;
  let seconds = 0;
  const instrumentIds = new Set<string>();
  for (const song of project.songs) {
    const st = songStats(song);
    notes += st.noteCount;
    seconds += st.seconds;
    song.tracks.forEach((t) => instrumentIds.add(t.instrumentId));
  }
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    songCount: project.songs.length,
    noteCount: notes,
    totalSeconds: Math.round(seconds * 10) / 10,
    instrumentCount: instrumentIds.size,
    updatedAt: project.updatedAt,
    songs: project.songs.map((song) => ({
      id: song.id,
      title: song.title,
      bpm: song.bpm,
      timeSignature: timeSignatureName(song.timeSignature),
      key: keyName(song.keySignature),
      bars: song.measures,
      trackCount: song.tracks.length,
    })),
  };
}

function listProjects(ws: Workspace): JsonObject {
  return {
    activeProjectId: ws.ui.activeProjectId,
    projects: ws.projects.map((p) => projectSummary(ws, p.id)).filter(Boolean),
  };
}

function getProject(ws: Workspace, args: JsonObject): JsonObject {
  const projectId = optString(args, 'projectId') ?? ws.ui.activeProjectId;
  if (!projectId) throw new Error('No hay proyecto activo. Indica projectId.');
  const project = ws.projects.find((p) => p.id === projectId);
  if (!project) throw new Error('El proyecto indicado no existe.');
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    songs: project.songs.map((song) => ({
      id: song.id,
      title: song.title,
      composer: song.composer,
      description: song.description,
      bpm: song.bpm,
      timeSignature: song.timeSignature,
      keySignature: song.keySignature,
      key: keyName(song.keySignature),
      measures: song.measures,
      totalBeats: totalBeats(song),
      stats: songStats(song),
      fx: song.fx,
      audioTrack: song.audioTrack,
      cues: song.cues,
      tracks: song.tracks.map((track) => {
        const instrument = ws.instruments.find((i) => i.id === track.instrumentId);
        return {
          id: track.id,
          name: track.name,
          instrumentId: track.instrumentId,
          instrumentName: instrument?.name ?? '(instrumento ausente)',
          clef: track.clef,
          color: track.color,
          volume: track.volume,
          pan: track.pan,
          muted: track.muted,
          solo: track.solo,
          sends: { reverb: track.reverbSend, delay: track.delaySend, chorus: track.chorusSend },
          noteCount: track.notes.length,
          range: track.notes.length
            ? {
                low: midiToName(Math.min(...track.notes.map((n) => n.pitch))),
                high: midiToName(Math.max(...track.notes.map((n) => n.pitch))),
              }
            : null,
        };
      }),
    })),
  };
}

interface ResolvedIds {
  projectId: string;
  songId: string;
  trackId: string;
  project: NonNullable<ReturnType<typeof findProject>>;
  song: Song;
  track: Song['tracks'][number];
  ws: Workspace;
}

function findProject(ws: Workspace, id: string) {
  return ws.projects.find((p) => p.id === id);
}

function resolveIds(ws: Workspace, args: JsonObject): ResolvedIds {
  const projectId = optString(args, 'projectId') ?? ws.ui.activeProjectId;
  if (!projectId) throw new Error('No hay proyecto activo. Indica projectId.');
  const project = findProject(ws, projectId);
  if (!project) throw new Error('El proyecto indicado no existe.');
  const songId = optString(args, 'songId') ?? (ws.ui.activeProjectId === projectId ? ws.ui.activeSongId : undefined) ?? project.songs[0]?.id;
  if (!songId) throw new Error('El proyecto no tiene canciones.');
  const song = project.songs.find((s) => s.id === songId);
  if (!song) throw new Error('La canción indicada no existe en este proyecto.');
  const trackId =
    optString(args, 'trackId') ??
    (ws.ui.activeSongId === songId && ws.ui.activeProjectId === projectId ? ws.ui.activeTrackId : undefined) ??
    song.tracks[0]?.id;
  if (!trackId) throw new Error('La canción no tiene pistas.');
  const track = song.tracks.find((t) => t.id === trackId);
  if (!track) throw new Error('La pista indicada no existe en esta canción.');
  return { projectId, songId, trackId, project, song, track, ws };
}

function activeContext(ws: Workspace, live: LiveSnapshot): JsonObject {
  const project = ws.ui.activeProjectId ? findProject(ws, ws.ui.activeProjectId) : undefined;
  const song = project?.songs.find((s) => s.id === ws.ui.activeSongId);
  const track = song?.tracks.find((t) => t.id === ws.ui.activeTrackId);
  const instrument = track ? ws.instruments.find((i) => i.id === track.instrumentId) : undefined;
  return {
    view: ws.ui.view,
    project: project ? { id: project.id, name: project.name, description: project.description } : null,
    song: song
      ? {
          id: song.id,
          title: song.title,
          composer: song.composer,
          bpm: song.bpm,
          timeSignature: song.timeSignature,
          keySignature: song.keySignature,
          key: keyName(song.keySignature),
          measures: song.measures,
          stats: songStats(song),
        }
      : null,
    track: track
      ? {
          id: track.id,
          name: track.name,
          clef: track.clef,
          color: track.color,
          noteCount: track.notes.length,
          instrumentId: track.instrumentId,
          instrumentName: instrument?.name ?? null,
        }
      : null,
    loop: { enabled: ws.ui.loopEnabled, startBar: ws.ui.loopStartBar, endBar: ws.ui.loopEndBar },
    live: {
      playing: live.playing,
      recording: live.recording,
      currentBeat: live.currentBeat,
      activeNotes: live.activeNotes,
      midiConnected: live.midiConnected,
      midiDeviceName: live.midiDeviceName,
      sustain: live.sustain,
    },
  };
}

function scorePayload(ws: Workspace, args: JsonObject): JsonObject {
  const ids = resolveIds(ws, args);
  const onlyTrack = optString(args, 'trackId');
  const includeNotes = optBoolean(args, 'includeNotes', true);
  const selected = onlyTrack ? ids.song.tracks.filter((t) => t.id === onlyTrack) : ids.song.tracks;
  if (selected.length === 0) throw new Error('La pista indicada no existe en esta canción.');
  return {
    context: { projectId: ids.projectId, songId: ids.songId, activeTrackId: ws.ui.activeTrackId },
    song: {
      id: ids.song.id,
      title: ids.song.title,
      composer: ids.song.composer,
      description: ids.song.description,
      bpm: ids.song.bpm,
      timeSignature: ids.song.timeSignature,
      timeSignatureName: timeSignatureName(ids.song.timeSignature),
      keySignature: ids.song.keySignature,
      keyName: keyName(ids.song.keySignature),
      measures: ids.song.measures,
      beatsPerBar: beatsPerBar(ids.song.timeSignature),
      totalBeats: totalBeats(ids.song),
      stats: songStats(ids.song),
      cues: ids.song.cues,
      patterns: ids.song.patterns ?? [],
      clips: ids.song.clips ?? [],
      fxHits: ids.song.fxHits ?? [],
    },
    tracks: selected.map((track) => {
      const instrument = ws.instruments.find((i) => i.id === track.instrumentId);
      const effective = effectiveTrackNotes(ids.song, track.id);
      return {
        id: track.id,
        name: track.name,
        instrumentId: track.instrumentId,
        instrumentName: instrument?.name ?? null,
        section: instrument?.section ?? instrument?.category ?? null,
        clef: track.clef,
        fxPresetId: track.fxPresetId ?? null,
        notes: includeNotes
          ? effective.map((n) => ({
              id: n.id,
              pitch: n.pitch,
              name: midiToName(n.pitch),
              startBeat: n.startBeat,
              durationBeats: n.durationBeats,
              velocity: n.velocity,
              fromClipId: n.clipId,
              fxPresetId: n.fxPresetId ?? null,
            }))
          : undefined,
        noteCount: effective.length,
        directNoteCount: track.notes.length,
        noteRange: effective.length
          ? { min: Math.min(...effective.map((n) => n.pitch)), max: Math.max(...effective.map((n) => n.pitch)) }
          : null,
      };
    }),
  };
}

function orchestraBriefPayload(ws: Workspace, args: JsonObject): JsonObject {
  const ids = resolveIds(ws, args);
  const song = ids.song;
  return {
    project: { id: ids.project.id, name: ids.project.name },
    song: {
      id: song.id,
      title: song.title,
      composer: song.composer,
      description: song.description,
      bpm: song.bpm,
      timeSignature: song.timeSignature,
      key: keyName(song.keySignature),
      measures: song.measures,
      beatsPerBar: beatsPerBar(song.timeSignature),
      totalBeats: totalBeats(song),
      globalFx: song.fx,
      cues: song.cues,
    },
    orchestraSections: song.tracks.map((tr) => {
      const inst = ws.instruments.find((i) => i.id === tr.instrumentId);
      const effective = effectiveTrackNotes(song, tr.id);
      return {
        trackId: tr.id,
        name: tr.name,
        instrumentId: tr.instrumentId,
        instrumentName: inst?.name ?? tr.instrumentId,
        category: inst?.category ?? null,
        section: inst?.section ?? null,
        clef: tr.clef,
        volume: tr.volume,
        pan: tr.pan,
        muted: tr.muted,
        solo: tr.solo,
        fxPresetId: tr.fxPresetId ?? null,
        sends: { reverb: tr.reverbSend, delay: tr.delaySend, chorus: tr.chorusSend },
        effectiveNoteCount: effective.length,
        clipCount: (song.clips ?? []).filter((c) => c.trackId === tr.id).length,
      };
    }),
    patterns: (song.patterns ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      lengthBeats: p.lengthBeats,
      noteCount: p.notes.length,
      fxPresetId: p.fxPresetId ?? null,
    })),
    clips: song.clips ?? [],
    fxHitsChannel: song.fxHits ?? [],
    availableFxPresets: FX_LIBRARY.map((fx) => ({ id: fx.id, name: fx.name, category: fx.category })),
    availableSfxHits: SFX_LIBRARY.map((s) => ({ id: s.id, name: s.name, category: s.category, defaultDurationBeats: s.defaultDurationBeats })),
    orchestraTemplates: ORCHESTRA_TEMPLATES.map((t) => ({ id: t.id, name: t.name, tracks: t.tracks.map((tr) => tr.name) })),
    harmonicOverview: summarizeSongByBar(song),
  };
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const TOOL_DEFINITIONS = [
  {
    name: 'get_live_state',
    title: 'Estado musical en tiempo real',
    description:
      'Devuelve el transporte (reproduciendo/grabando), el pulso actual, la canción y pista activas, las notas que se están tocando ahora mismo (MIDI, teclado del PC o ratón) y el estado de la conexión MIDI. Es barato: úsalo para seguir una sesión.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
  {
    name: 'get_active_context',
    title: 'Contexto activo',
    description: 'Resume proyecto, canción, pista, instrumento, bucle activo y estado del transporte. Punto de partida recomendado antes de leer o editar.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
  {
    name: 'list_projects',
    title: 'Listar proyectos',
    description: 'Lista todos los proyectos del usuario con número de canciones, notas y resumen de cada canción.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
  },
  {
    name: 'get_project',
    title: 'Leer un proyecto',
    description: 'Devuelve un proyecto: canciones, compás, tonalidad, tempo, pistas, instrumentos, notas por pista (resumen), cues del director y efectos.',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string', description: 'Proyecto a leer; por defecto el activo.' } },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'get_score',
    title: 'Leer partituras',
    description:
      'Lee la partitura de una canción. Por defecto devuelve todas las pistas con sus notas; puedes filtrar con trackId. Cada nota incluye pitch, nombre, startBeat (en pulsos de negra), durationBeats y velocity.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        trackId: { type: 'string', description: 'Pista concreta; si se omite devuelve todas las pistas de la canción.' },
        includeNotes: { type: 'boolean', description: 'Si es false devuelve solo metadatos y conteos.' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'list_instruments',
    title: 'Listar instrumentos',
    description: 'Busca instrumentos en la biblioteca (sintetizadores propios, SoundFonts y muestras). Devuelve identificadores que puedes usar al crear pistas o consultar.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Texto a buscar en nombre, descripción, etiquetas o categoría.' },
        category: { type: 'string' },
        favoritesOnly: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 300 },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'select_context',
    title: 'Seleccionar proyecto, canción o pista',
    description: 'Cambia lo que se muestra en la interfaz (y dónde graban los siguientes add_note/update_note si no indicas ids). Detiene el transporte antes de cambiar de contexto.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        trackId: { type: 'string' },
        view: { type: 'string', enum: ['hub', 'orchestra', 'studio', 'score', 'arranger', 'conductor', 'instruments', 'mix'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'add_note',
    title: 'Añadir nota',
    description: 'Añade una nota a una pista de la canción indicada (por defecto, el contexto activo). Puedes pasar pitch MIDI (0–127) o note por nombre ("C4", "F#3", "Bb4"). Es idempotente si envías noteId y ya existe.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        trackId: { type: 'string' },
        noteId: { type: 'string', description: 'Opcional; permite reintentos idempotentes.' },
        pitch: { type: 'integer', minimum: 0, maximum: 127, description: 'Altura MIDI (C4 = 60). Opcional si indicas note.' },
        note: { type: 'string', description: 'Nombre de nota opcional (p. ej. "C4", "D#4", "Bb3", "Re4") en lugar de pitch.' },
        startBeat: { type: 'number', minimum: 0, maximum: 16384 },
        durationBeats: { type: 'number', minimum: 0.01, maximum: 1024 },
        velocity: { type: 'integer', minimum: 1, maximum: 127, description: 'Por defecto 96.' },
      },
      required: ['startBeat', 'durationBeats'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_note',
    title: 'Editar nota',
    description: 'Modifica pitch, startBeat, durationBeats o velocity de una nota existente. La interfaz se actualiza al instante.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        trackId: { type: 'string' },
        noteId: { type: 'string' },
        pitch: { type: 'integer', minimum: 0, maximum: 127 },
        startBeat: { type: 'number', minimum: 0, maximum: 16384 },
        durationBeats: { type: 'number', minimum: 0.01, maximum: 1024 },
        velocity: { type: 'integer', minimum: 1, maximum: 127 },
      },
      required: ['noteId'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_note',
    title: 'Borrar nota',
    description: 'Borra una nota por su id. Es idempotente: si ya no existe devuelve deleted=false.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        trackId: { type: 'string' },
        noteId: { type: 'string' },
      },
      required: ['noteId'],
      additionalProperties: false,
    },
  },
  {
    name: 'transport_control',
    title: 'Controlar el transporte',
    description: 'Reproduce, pausa, detiene, arma/grabala pista activa, mueve el cursor a un pulso o activa/desactiva el bucle. Grabar desde parado inicia también la reproducción.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['play', 'pause', 'stop', 'record', 'stop_record', 'seek', 'toggle_loop'] },
        beat: { type: 'number', minimum: 0, description: 'Solo para action=seek.' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'wait_for_musical_events',
    title: 'Esperar eventos musicales',
    description:
      'Long-poll: espera hasta timeoutMs a que ocurra un evento (noteOn, noteOff, grabación, transporte, edición de partitura) y devuelve hasta 100 eventos nuevos en orden. Pasa nextSequence como sinceSequence en la siguiente llamada para drenar los restantes o esperar más. Si bufferGap es true, el cursor quedó fuera del búfer de 800 eventos y conviene resincronizar con get_live_state/get_score.',
    inputSchema: {
      type: 'object',
      properties: {
        sinceSequence: { type: 'integer', minimum: 0, description: 'Último sequence ya procesado. Si se omite, espera al siguiente evento.' },
        timeoutMs: { type: 'integer', minimum: 0, maximum: 20000 },
        types: { type: 'array', items: { type: 'string' }, description: 'Filtro opcional de tipos, p. ej. ["noteOn","noteOff"].' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_orchestra_brief',
    title: 'Dossier completo de orquesta, bloques y efectos',
    description:
      'Devuelve el mapa completo de la canción para dirigir la orquesta: secciones instrumentales y corales, volumen/paneo, bloques/loops colocados, efectos de biblioteca aplicados, canal de golpes SFX, indicaciones y catálogo de efectos disponibles.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
  },
  {
    name: 'create_track',
    title: 'Crear pista de orquesta o coro',
    description: 'Añade una nueva pista a la canción con instrumento (p. ej. Violines I, Violas, Coro SATB), clave, paneo, volumen y efecto de biblioteca.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        name: { type: 'string' },
        instrumentId: { type: 'string' },
        clef: { type: 'string', enum: ['treble', 'bass'] },
        pan: { type: 'number', minimum: -1, maximum: 1 },
        volume: { type: 'number', minimum: 0, maximum: 1.2 },
        fxPresetId: { type: 'string' },
      },
      required: ['name', 'instrumentId'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_track',
    title: 'Configurar pista y efecto de biblioteca',
    description: 'Modifica nombre, clave, instrumento, volumen, paneo, mute/solo, envíos o el efecto de biblioteca (fxPresetId) de una pista.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        trackId: { type: 'string' },
        name: { type: 'string' },
        clef: { type: 'string', enum: ['treble', 'bass'] },
        instrumentId: { type: 'string' },
        volume: { type: 'number', minimum: 0, maximum: 1.2 },
        pan: { type: 'number', minimum: -1, maximum: 1 },
        muted: { type: 'boolean' },
        solo: { type: 'boolean' },
        reverbSend: { type: 'number', minimum: 0, maximum: 1 },
        delaySend: { type: 'number', minimum: 0, maximum: 1 },
        chorusSend: { type: 'number', minimum: 0, maximum: 1 },
        fxPresetId: { type: ['string', 'null'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'add_notes_batch',
    title: 'Añadir lote de notas (acordes, cuerdas o pasaje)',
    description: 'Añade varias notas (acordes, arpegios o líneas orquestales completas) de forma atómica a una pista. Cada nota acepta pitch MIDI o note por nombre ("D4", "Bb3"). Opcionalmente limpia antes un rango con replaceRange.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        trackId: { type: 'string' },
        replaceRange: {
          type: 'object',
          properties: {
            startBeat: { type: 'number', minimum: 0, maximum: 16384 },
            endBeat: { type: 'number', minimum: 0.01, maximum: 16384 },
          },
          required: ['startBeat', 'endBeat'],
          additionalProperties: false,
        },
        notes: {
          type: 'array',
          minItems: 1,
          maxItems: 2000,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              pitch: { type: 'integer', minimum: 0, maximum: 127 },
              note: { type: 'string' },
              startBeat: { type: 'number', minimum: 0, maximum: 16384 },
              durationBeats: { type: 'number', minimum: 0.01, maximum: 1024 },
              velocity: { type: 'integer', minimum: 1, maximum: 127 },
            },
            required: ['startBeat', 'durationBeats'],
            additionalProperties: false,
          },
        },
      },
      required: ['notes'],
      additionalProperties: false,
    },
  },
  {
    name: 'add_chords',
    title: 'Escribir progresión de acordes en una pista',
    description:
      'Escribe acordes musicales directamente por cifrado (p. ej. "Dm", "Bb", "Fmaj7", "G7", "D/F#") o por lista de pitches MIDI, en bloque cerrado, voicing abierto orquestal, colchón (pad) o arpegio. Ideal para acompañar una melodía con piano, cuerdas o coro.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        trackId: { type: 'string' },
        replaceRange: {
          type: 'object',
          properties: {
            startBeat: { type: 'number', minimum: 0, maximum: 16384 },
            endBeat: { type: 'number', minimum: 0.01, maximum: 16384 },
          },
          required: ['startBeat', 'endBeat'],
          additionalProperties: false,
        },
        chords: {
          type: 'array',
          minItems: 1,
          maxItems: 256,
          items: {
            type: 'object',
            properties: {
              chord: { type: 'string', description: 'Cifrado del acorde: C, Am, Dm7, G7, Fmaj7, D/F#, Bb, etc.' },
              pitches: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 127 }, minItems: 1, maxItems: 12 },
              startBeat: { type: 'number', minimum: 0, maximum: 16384 },
              durationBeats: { type: 'number', minimum: 0.125, maximum: 1024 },
              octave: { type: 'integer', minimum: 1, maximum: 7, description: 'Octava base (por defecto 3).' },
              velocity: { type: 'integer', minimum: 1, maximum: 127 },
              voicing: { type: 'string', enum: ['close', 'open', 'pad', 'arpeggio'] },
              arpeggioStepBeats: { type: 'number', minimum: 0.125, maximum: 2 },
            },
            required: ['startBeat', 'durationBeats'],
            additionalProperties: false,
          },
        },
      },
      required: ['chords'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_notes_range',
    title: 'Borrar notas de un rango de compases o pulsos',
    description: 'Elimina las notas de una pista dentro de [startBeat, endBeat) o entre startBar y endBar (inclusivo) para corregir o rehacer un fragmento.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        trackId: { type: 'string' },
        startBeat: { type: 'number', minimum: 0, maximum: 16384 },
        endBeat: { type: 'number', minimum: 0.01, maximum: 16384 },
        startBar: { type: 'integer', minimum: 1, maximum: 512 },
        endBar: { type: 'integer', minimum: 1, maximum: 512 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_song',
    title: 'Crear libro de partituras nuevo en blanco',
    description: 'Crea una nueva canción/libro en blanco en el proyecto (por defecto 16 compases en 4/4 con Piano Steinway D) y la deja activa para empezar a escribir o tocar.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        title: { type: 'string' },
        composer: { type: 'string' },
        description: { type: 'string' },
        bpm: { type: 'number', minimum: 30, maximum: 300 },
        numerator: { type: 'integer', minimum: 1, maximum: 12 },
        denominator: { type: 'integer', enum: [2, 4, 8] },
        fifths: { type: 'integer', minimum: -7, maximum: 7 },
        mode: { type: 'string', enum: ['major', 'minor'] },
        measures: { type: 'integer', minimum: 1, maximum: 512 },
        instrumentId: { type: 'string' },
        clef: { type: 'string', enum: ['treble', 'bass'] },
        activate: { type: 'boolean', description: 'Si es true (por defecto) selecciona la nueva canción en la interfaz.' },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'apply_orchestra_template',
    title: 'Añadir sección completa de orquesta o coro',
    description:
      'Añade en 1 paso una formación sinfónica o coral completa a la canción (p. ej. "tpl.strings-section" cuerda por cuerda, "tpl.choir-satb", "tpl.piano-chords", "tpl.full-symphonic") con paneo de auditorio, acústica y los mejores sonidos locales.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        templateId: { type: 'string', enum: ['tpl.strings-section', 'tpl.choir-satb', 'tpl.piano-chords', 'tpl.full-symphonic'] },
      },
      required: ['templateId'],
      additionalProperties: false,
    },
  },
  {
    name: 'manage_clips',
    title: 'Gestionar bloques y loops en el arreglista',
    description: 'Crea un patrón reutilizable (action="save_pattern"), coloca un bloque/loop en la línea temporal (action="add_clip"), actualiza sus efectos/repetición (action="update_clip") o lo borra (action="delete_clip").',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['save_pattern', 'add_clip', 'update_clip', 'delete_clip'] },
        projectId: { type: 'string' },
        songId: { type: 'string' },
        trackId: { type: 'string' },
        patternId: { type: 'string' },
        clipId: { type: 'string' },
        name: { type: 'string' },
        startBeat: { type: 'number', minimum: 0 },
        lengthBeats: { type: 'number', minimum: 0.25 },
        loop: { type: 'boolean' },
        transpose: { type: 'number', minimum: -24, maximum: 24 },
        gain: { type: 'number', minimum: 0, maximum: 1.5 },
        muted: { type: 'boolean' },
        fxPresetId: { type: ['string', 'null'] },
        notes: {
          type: 'array',
          maxItems: 5000,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              pitch: { type: 'integer', minimum: 0, maximum: 127 },
              startBeat: { type: 'number', minimum: 0, maximum: 16384 },
              durationBeats: { type: 'number', minimum: 0.01, maximum: 1024 },
              velocity: { type: 'integer', minimum: 1, maximum: 127 },
            },
            required: ['pitch', 'startBeat', 'durationBeats'],
            additionalProperties: false,
          },
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'add_fx_hit',
    title: 'Colocar golpe o efecto en el canal SFX',
    description: 'Coloca un impacto cinematográfico, timbal, plato, riser o efecto foley (sfxId de get_orchestra_brief) en el canal aparte de golpes.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        sfxId: { type: 'string' },
        startBeat: { type: 'number', minimum: 0 },
        durationBeats: { type: 'number', minimum: 0.125 },
        velocity: { type: 'number', minimum: 1, maximum: 127 },
        pan: { type: 'number', minimum: -1, maximum: 1 },
        label: { type: 'string' },
        fxPresetId: { type: ['string', 'null'] },
      },
      required: ['sfxId', 'startBeat'],
      additionalProperties: false,
    },
  },
  {
    name: 'render_audio_mix',
    title: 'Renderizar mezcla de audio (WAV/MP3) para IA',
    description:
      'Renderiza offline la mezcla real de la orquesta (todas las pistas, bloques/loops, biblioteca de efectos y canal de golpes) a un archivo WAV o MP3 en la carpeta local renders/ y devuelve la ruta exacta, duración y niveles pico/RMS.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        songId: { type: 'string' },
        format: { type: 'string', enum: ['wav', 'mp3'] },
        startBar: { type: 'integer', minimum: 1 },
        endBar: { type: 'integer', minimum: 1 },
      },
      additionalProperties: false,
    },
  },
];

const RESOURCES = [
  { uri: 'pianoman://live', name: 'Estado musical en tiempo real', description: 'Transporte, notas activas, tempo y conexión MIDI.', mimeType: 'application/json' },
  { uri: 'pianoman://context', name: 'Contexto activo', description: 'Proyecto, canción, pista e instrumento seleccionados.', mimeType: 'application/json' },
  { uri: 'pianoman://projects', name: 'Proyectos', description: 'Lista resumida de proyectos.', mimeType: 'application/json' },
  { uri: 'pianoman://score/active', name: 'Partitura activa', description: 'Notas, bloques y golpes de todas las pistas de la canción activa.', mimeType: 'application/json' },
  { uri: 'pianoman://orchestra/brief', name: 'Dossier de orquesta y efectos', description: 'Mapa orquestal completo, loops, efectos de biblioteca y canal de golpes para IA.', mimeType: 'application/json' },
];

interface RpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
}

export class PianoManMcp {
  private server: http.Server | null = null;
  private lifecycle: Promise<unknown> = Promise.resolve();
  private host: McpHost;
  private getToken: () => string;
  private dataDir: string;
  private getBridgePath: () => string;
  private status: McpStatus;
  private readonly logs: string[] = [];

  constructor(options: {
    host: McpHost;
    getToken: () => string;
    dataDir: string;
    getBridgePath: () => string;
    initialPort: number;
  }) {
    this.host = options.host;
    this.getToken = options.getToken;
    this.dataDir = options.dataDir;
    this.getBridgePath = options.getBridgePath;
    this.status = {
      running: false,
      enabled: false,
      port: options.initialPort,
      url: '',
      token: options.getToken(),
      configPath: path.join(options.dataDir, 'mcp.json'),
      bridgePath: options.getBridgePath(),
    };
  }

  getStatus(): McpStatus {
    return { ...this.status, bridgePath: this.getBridgePath(), token: this.getToken() };
  }

  private writeBridgeConfig(): void {
    try {
      mkdirSync(this.dataDir, { recursive: true });
      const file = this.status.configPath;
      const payload = {
        name: 'piano-man',
        url: this.status.running ? this.status.url : '',
        token: this.getToken(),
        port: this.status.port,
        running: this.status.running,
        updatedAt: new Date().toISOString(),
        hint: 'Este archivo lo usa resources/mcp-bridge.cjs para el transporte stdio. No lo compartas: contiene tu token local.',
      };
      writeFileSync(`${file}.tmp`, JSON.stringify(payload, null, 2), 'utf8');
      renameSync(`${file}.tmp`, file);
    } catch (error) {
      console.error('[mcp] No se pudo escribir mcp.json:', error);
    }
  }

  private runLifecycle<T>(task: () => Promise<T>): Promise<T> {
    const run = this.lifecycle.then(task, task);
    this.lifecycle = run.then(() => undefined, () => undefined);
    return run;
  }

  configure(enabled: boolean, preferredPort: number): Promise<McpStatus> {
    return this.runLifecycle(() => this.configureLocked(enabled, preferredPort));
  }

  stop(): Promise<void> {
    return this.runLifecycle(() => this.stopLocked());
  }

  private async configureLocked(enabled: boolean, preferredPort: number): Promise<McpStatus> {
    await this.stopLocked();
    this.status.enabled = enabled;
    this.status.port = preferredPort;
    this.status.lastError = undefined;
    if (!enabled) {
      this.status.running = false;
      this.status.url = '';
      this.writeBridgeConfig();
      return this.getStatus();
    }
    let lastError: unknown;
    for (let offset = 0; offset < 20; offset++) {
      const port = preferredPort + offset;
      if (port > 65535) break;
      const server = http.createServer((req, res) => {
        void this.handleHttp(req, res);
      });
      server.keepAliveTimeout = 65_000;
      try {
        await new Promise<void>((resolve, reject) => {
          const onError = (error: NodeJS.ErrnoException) => {
            server.removeListener('listening', onListening);
            reject(error);
          };
          const onListening = () => {
            server.removeListener('error', onError);
            resolve();
          };
          server.once('error', onError);
          server.once('listening', onListening);
          server.listen(port, '127.0.0.1');
        });
        this.server = server;
        this.status.running = true;
        this.status.port = port;
        this.status.url = `http://127.0.0.1:${port}/mcp`;
        this.status.lastError = undefined;
        server.on('error', (error) => {
          this.logs.push(`server error: ${error.message}`);
          console.error('[mcp] Error del servidor:', error.message);
        });
        this.writeBridgeConfig();
        return this.getStatus();
      } catch (error) {
        lastError = error;
        try {
          server.close();
        } catch {
          // El servidor nunca llegó a escuchar.
        }
        const code = (error as NodeJS.ErrnoException)?.code;
        if (code !== 'EADDRINUSE') break;
      }
    }
    this.status.running = false;
    this.status.url = '';
    this.status.lastError = `No se pudo abrir el puerto ${preferredPort} (${lastError instanceof Error ? lastError.message : 'ocupado'}).`;
    this.writeBridgeConfig();
    return this.getStatus();
  }

  private async stopLocked(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.status.running = false;
    this.status.url = '';
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1200);
        server.close(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    this.writeBridgeConfig();
  }

  private authorized(req: http.IncomingMessage): boolean {
    const header = req.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
    const supplied = Buffer.from(header.slice(7).trim(), 'utf8');
    const expected = Buffer.from(this.getToken(), 'utf8');
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }

  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://127.0.0.1');
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'URL de petición no válida.' }));
      return;
    }
    if (url.pathname !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Not found. El endpoint MCP es /mcp.' }));
      return;
    }
    if (!this.authorized(req)) {
      res.writeHead(401, {
        'Content-Type': 'application/json; charset=utf-8',
        'WWW-Authenticate': 'Bearer realm="piano-man"',
      });
      res.end(JSON.stringify({ error: 'No autorizado. Copia la URL y el token desde Ajustes → MCP.' }));
      return;
    }
    const origin = req.headers.origin;
    if (typeof origin === 'string') {
      const allowedOrigin = `http://127.0.0.1:${this.status.port}`;
      const allowedLocalhost = `http://localhost:${this.status.port}`;
      if (origin !== allowedOrigin && origin !== allowedLocalhost) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Origen no permitido para el servidor MCP local.' }));
        return;
      }
    }
    const requestedVersion = req.headers['mcp-protocol-version'];
    if (typeof requestedVersion === 'string' && requestedVersion.trim() && !MCP_PROTOCOL_VERSIONS.includes(requestedVersion.trim())) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(this.rpcError(null, -32600, `Versión MCP no soportada: ${requestedVersion}`)));
      return;
    }
    if (req.method === 'GET') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8', Allow: 'POST, DELETE' });
      res.end(JSON.stringify({ error: 'Este servidor MCP responde por POST (JSON-RPC); no ofrece stream SSE.' }));
      return;
    }
    if (req.method === 'DELETE') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8', Allow: 'POST, DELETE' });
      res.end(JSON.stringify({ error: 'Método no permitido.' }));
      return;
    }
    let raw = '';
    try {
      raw = await this.readBody(req);
    } catch (error) {
      res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8', Connection: 'close' });
      res.end(JSON.stringify(this.rpcError(null, -32600, error instanceof Error ? error.message : 'Cuerpo no válido.')));
      req.resume();
      return;
    }
    let message: RpcMessage;
    try {
      message = JSON.parse(raw) as RpcMessage;
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(this.rpcError(null, -32700, 'JSON no válido.')));
      return;
    }
    if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0') {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(this.rpcError(null, -32600, 'Se esperaba un único objeto JSON-RPC.')));
      return;
    }
    const isNotification = message.id === undefined || message.id === null;
    if (isNotification && typeof message.method === 'string' && message.method.startsWith('notifications/')) {
      res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end();
      return;
    }
    try {
      const result = await this.handleRpc(message);
      if (isNotification) {
        res.writeHead(202);
        res.end();
        return;
      }
      const body = result && typeof result === 'object' && 'jsonrpc' in result
        ? result
        : { jsonrpc: '2.0', id: message.id, result };
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    } catch (error) {
      if (res.headersSent) return;
      const rpc = error instanceof RpcError ? error : null;
      res.writeHead(rpc?.httpStatus ?? 200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(
        JSON.stringify(
          this.rpcError(message.id ?? null, rpc?.code ?? -32603, error instanceof Error ? error.message : String(error)),
        ),
      );
    }
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      let tooLarge = false;
      req.on('data', (chunk: Buffer) => {
        if (tooLarge) return;
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          tooLarge = true;
          chunks.length = 0;
          reject(new Error('El cuerpo de la petición MCP supera 1 MB.'));
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (!tooLarge) resolve(Buffer.concat(chunks).toString('utf8'));
      });
      req.on('error', (error) => {
        if (!tooLarge) reject(error);
      });
    });
  }

  private rpcError(id: string | number | null, code: number, message: string): JsonObject {
    return { jsonrpc: '2.0', id, error: { code, message } };
  }

  private async handleRpc(message: RpcMessage): Promise<unknown> {
    const method = message.method;
    const params = obj(message.params);
    if (typeof method !== 'string') throw new RpcError(-32600, 'Método JSON-RPC no válido.');
    if (method.startsWith('notifications/')) return {};
    switch (method) {
      case 'initialize': {
        const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        const version = MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_PROTOCOL;
        return {
          protocolVersion: version,
          capabilities: { tools: { listChanged: false }, resources: { subscribe: false, listChanged: false } },
          serverInfo: { name: 'piano-man', title: 'PianoMan Aero Studio', version: this.host.getVersion() },
          instructions:
            'Servidor MCP local de PianoMan. Empieza por get_active_context, get_score o get_orchestra_brief (incluye harmonicOverview compás a compás). Puedes crear libros en blanco (create_song), añadir pistas/instrumentos (create_track, list_instruments, apply_orchestra_template), escribir acordes por cifrado (add_chords), líneas de cuerdas/coro (add_notes_batch o add_note aceptando pitch MIDI o note como "D4"), corregir rangos (delete_notes_range), armar bloques/golpes y renderizar WAV (render_audio_mix).',
        };
      }
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: TOOL_DEFINITIONS };
      case 'tools/call':
        return this.callTool(params);
      case 'resources/list':
        return { resources: RESOURCES };
      case 'resources/templates/list':
        return { resourceTemplates: [] };
      case 'resources/read':
        return this.readResource(params);
      case 'prompts/list':
        return { prompts: [] };
      case 'logging/setLevel':
        return {};
      default:
        return this.rpcError(message.id ?? null, -32601, `Método no encontrado: ${method}`);
    }
  }

  private async callTool(params: JsonObject): Promise<unknown> {
    if (typeof params.name !== 'string' || params.name.length === 0) {
      throw new RpcError(-32602, 'Falta el parámetro obligatorio «name».');
    }
    const name = params.name;
    const tool = TOOL_DEFINITIONS.find((candidate) => candidate.name === name);
    if (!tool) throw new RpcError(-32602, `Herramienta desconocida: ${name}.`);
    if (params.arguments !== undefined && (typeof params.arguments !== 'object' || params.arguments === null || Array.isArray(params.arguments))) {
      throw new RpcError(-32602, 'Los argumentos de la herramienta deben ser un objeto JSON.');
    }
    const args = (params.arguments ?? {}) as JsonObject;
    validateSchema(tool.inputSchema as SchemaNode, args, 'arguments');
    if (name === 'manage_clips') {
      if (args.action === 'save_pattern' && !Array.isArray(args.notes)) {
        throw new RpcError(-32602, 'manage_clips(action="save_pattern") necesita el array de notas.');
      }
      if (args.action === 'add_clip' && typeof args.patternId !== 'string') {
        throw new RpcError(-32602, 'manage_clips(action="add_clip") necesita patternId.');
      }
      if ((args.action === 'update_clip' || args.action === 'delete_clip') && typeof args.clipId !== 'string') {
        throw new RpcError(-32602, `manage_clips(action="${String(args.action)}") necesita clipId.`);
      }
    }
    try {
      const data = await this.executeTool(name, args);
      const clipped = clipJson(data) as JsonObject;
      return {
        content: [{ type: 'text', text: JSON.stringify(clipped, null, 2) }],
        structuredContent: clipped,
        isError: false,
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  }

  private async readResource(params: JsonObject): Promise<unknown> {
    const uri = requiredString(params, 'uri');
    const ws = this.host.getWorkspace();
    let data: unknown;
    switch (uri) {
      case 'pianoman://live':
        data = this.host.getLiveState();
        break;
      case 'pianoman://context':
        data = activeContext(ws, this.host.getLiveState());
        break;
      case 'pianoman://projects':
        data = listProjects(ws);
        break;
      case 'pianoman://score/active':
        data = scorePayload(ws, {});
        break;
      case 'pianoman://orchestra/brief':
        data = orchestraBriefPayload(ws, {});
        break;
      default:
        throw new Error(`Recurso no encontrado: ${uri}`);
    }
    const bounded = clipJson(data);
    return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(bounded, null, 2) }] };
  }

  private requireOk(result: CommandResult): unknown {
    if (!result.ok) throw new Error(result.error ?? 'La operación no se pudo completar.');
    return result.data;
  }

  private async executeTool(name: string, args: JsonObject): Promise<unknown> {
    const ws = this.host.getWorkspace();
    switch (name) {
      case 'get_live_state':
        return this.host.getLiveState();
      case 'get_active_context':
        return activeContext(ws, this.host.getLiveState());
      case 'list_projects':
        return listProjects(ws);
      case 'get_project':
        return getProject(ws, args);
      case 'get_score':
        return scorePayload(ws, args);
      case 'list_instruments': {
        const query = (optString(args, 'query') ?? '').toLowerCase();
        const category = optString(args, 'category');
        const favoritesOnly = optBoolean(args, 'favoritesOnly', false);
        const limitRaw = optNumber(args, 'limit') ?? 80;
        const limit = Math.max(1, Math.min(300, Math.floor(limitRaw)));
        const all = ws.instruments.filter((i) => {
          if (favoritesOnly && !i.favorite) return false;
          if (category && i.category.toLowerCase() !== category.toLowerCase()) return false;
          if (!query) return true;
          return `${i.name} ${i.description} ${i.category} ${i.tags.join(' ')}`.toLowerCase().includes(query);
        });
        return { total: all.length, returned: Math.min(all.length, limit), instruments: all.slice(0, limit).map(summarizeInstrument) };
      }
      case 'select_context': {
        const ids = resolveIds(ws, args);
        const view = optString(args, 'view');
        const validViews = ['hub', 'orchestra', 'studio', 'score', 'arranger', 'conductor', 'instruments', 'mix'];
        if (view && !validViews.includes(view)) throw new Error(`Vista no válida: ${view}.`);
        const stop = await this.host.requestTransport('stop');
        if (!stop.ok) throw new Error(stop.error ?? 'No se pudo detener el transporte antes de cambiar de contexto.');
        const patch: Record<string, unknown> = { activeProjectId: ids.projectId, activeSongId: ids.songId, activeTrackId: ids.trackId };
        if (view) patch.view = view;
        this.requireOk(this.host.applyCommand({ type: 'ui.set', patch } as Command));
        return activeContext(this.host.getWorkspace(), this.host.getLiveState());
      }
      case 'add_note': {
        const ids = resolveIds(ws, args);
        const noteName = optString(args, 'note');
        const pitch = optNumber(args, 'pitch') ?? (noteName ? parseNoteName(noteName) : undefined);
        const startBeat = optNumber(args, 'startBeat');
        const durationBeats = optNumber(args, 'durationBeats');
        if (pitch === undefined || startBeat === undefined || durationBeats === undefined) {
          throw new Error('add_note necesita pitch (o note como "C4"), startBeat y durationBeats.');
        }
        const note = {
          id: optString(args, 'noteId') ?? uid('n'),
          pitch,
          startBeat,
          durationBeats,
          velocity: optNumber(args, 'velocity') ?? 96,
        };
        const data = this.requireOk(
          this.host.applyCommand({
            type: 'note.add',
            projectId: ids.projectId,
            songId: ids.songId,
            trackId: ids.trackId,
            note,
          }),
        ) as { note: unknown; created: boolean };
        return { ...data, projectId: ids.projectId, songId: ids.songId, trackId: ids.trackId };
      }
      case 'update_note': {
        const ids = resolveIds(ws, args);
        const noteId = requiredString(args, 'noteId');
        const patch: Record<string, number> = {};
        for (const key of ['pitch', 'startBeat', 'durationBeats', 'velocity'] as const) {
          const value = optNumber(args, key);
          if (value !== undefined) patch[key] = value;
        }
        if (Object.keys(patch).length === 0) throw new Error('update_note necesita al menos un campo: pitch, startBeat, durationBeats o velocity.');
        const data = this.requireOk(
          this.host.applyCommand({
            type: 'note.update',
            projectId: ids.projectId,
            songId: ids.songId,
            trackId: ids.trackId,
            noteId,
            patch,
          }),
        );
        return { ...(data as JsonObject), projectId: ids.projectId, songId: ids.songId, trackId: ids.trackId };
      }
      case 'delete_note': {
        const ids = resolveIds(ws, args);
        const noteId = requiredString(args, 'noteId');
        const data = this.requireOk(
          this.host.applyCommand({
            type: 'note.delete',
            projectId: ids.projectId,
            songId: ids.songId,
            trackId: ids.trackId,
            noteId,
          }),
        );
        return { ...(data as JsonObject), projectId: ids.projectId, songId: ids.songId, trackId: ids.trackId };
      }
      case 'transport_control': {
        const action = requiredString(args, 'action');
        if (!['play', 'pause', 'stop', 'record', 'stop_record', 'seek', 'toggle_loop'].includes(action)) {
          throw new Error('Acción de transporte no válida.');
        }
        const beat = optNumber(args, 'beat');
        if (action === 'seek' && beat === undefined) throw new Error('seek necesita el parámetro beat.');
        const ack = await this.host.requestTransport(action as TransportRequest['action'], beat);
        if (!ack.ok) throw new Error(ack.error ?? 'El transporte no respondió.');
        return { ok: true, state: ack.state ?? this.host.getLiveState() };
      }
      case 'wait_for_musical_events': {
        const sinceArg = optNumber(args, 'sinceSequence');
        const since = Math.floor(sinceArg ?? this.host.getEventSequence());
        const timeout = Math.max(0, Math.min(20_000, Math.floor(optNumber(args, 'timeoutMs') ?? 1500)));
        let types: string[] | undefined;
        if (args.types !== undefined) {
          if (!Array.isArray(args.types) || args.types.some((t) => typeof t !== 'string')) throw new Error('types debe ser una lista de textos.');
          types = args.types as string[];
        }
        const result = await this.host.waitForEvents(since, timeout, types);
        return { ...result, events: result.events.slice(-100) };
      }
      case 'get_orchestra_brief':
        return orchestraBriefPayload(ws, args);
      case 'create_track': {
        const ids = resolveIds(ws, args);
        const name = requiredString(args, 'name');
        const instrumentId = requiredString(args, 'instrumentId');
        const clef = (optString(args, 'clef') ?? 'treble') as 'treble' | 'bass';
        const data = this.requireOk(
          this.host.applyCommand({
            type: 'track.create',
            projectId: ids.projectId,
            songId: ids.songId,
            input: {
              id: uid('track'),
              name,
              instrumentId,
              clef,
              pan: optNumber(args, 'pan'),
              volume: optNumber(args, 'volume'),
              fxPresetId: optString(args, 'fxPresetId') ?? null,
            },
          }),
        );
        return { ...(data as JsonObject), projectId: ids.projectId, songId: ids.songId };
      }
      case 'update_track': {
        const ids = resolveIds(ws, args);
        const patch: Record<string, unknown> = {};
        for (const k of ['name', 'clef', 'instrumentId'] as const) {
          const v = optString(args, k);
          if (v !== undefined) patch[k] = v;
        }
        for (const k of ['volume', 'pan', 'reverbSend', 'delaySend', 'chorusSend'] as const) {
          const v = optNumber(args, k);
          if (v !== undefined) patch[k] = v;
        }
        for (const k of ['muted', 'solo'] as const) {
          if (typeof args[k] === 'boolean') patch[k] = args[k];
        }
        if (args.fxPresetId === null || typeof args.fxPresetId === 'string') patch.fxPresetId = args.fxPresetId;
        if (Object.keys(patch).length === 0) throw new Error('update_track necesita al menos un parámetro que modificar.');
        const data = this.requireOk(
          this.host.applyCommand({
            type: 'track.update',
            projectId: ids.projectId,
            songId: ids.songId,
            trackId: ids.trackId,
            patch,
          } as Command),
        );
        return { ...(data as JsonObject), projectId: ids.projectId, songId: ids.songId, trackId: ids.trackId };
      }
      case 'add_notes_batch': {
        const ids = resolveIds(ws, args);
        if (!Array.isArray(args.notes) || args.notes.length === 0) throw new Error('add_notes_batch necesita un array de notas no vacío.');
        const notes = args.notes.map((raw) => {
          const r = obj(raw);
          const noteName = optString(r, 'note');
          const pitch = optNumber(r, 'pitch') ?? (noteName ? parseNoteName(noteName) : undefined);
          const startBeat = optNumber(r, 'startBeat');
          const durationBeats = optNumber(r, 'durationBeats');
          if (pitch === undefined || startBeat === undefined || durationBeats === undefined) {
            throw new Error('Cada nota necesita pitch (o note como "D4"), startBeat y durationBeats.');
          }
          return {
            id: optString(r, 'id') ?? uid('n'),
            pitch,
            startBeat,
            durationBeats,
            velocity: optNumber(r, 'velocity') ?? 92,
          };
        });
        let removedCount = 0;
        if (args.replaceRange) {
          const rr = obj(args.replaceRange);
          const rStart = optNumber(rr, 'startBeat');
          const rEnd = optNumber(rr, 'endBeat');
          if (rStart === undefined || rEnd === undefined || rEnd <= rStart) {
            throw new Error('replaceRange necesita startBeat y endBeat con endBeat > startBeat.');
          }
          const del = this.requireOk(
            this.host.applyCommand({
              type: 'note.deleteRange',
              projectId: ids.projectId,
              songId: ids.songId,
              trackId: ids.trackId,
              startBeat: rStart,
              endBeat: rEnd,
            }),
          ) as { removedCount?: number };
          removedCount = del.removedCount ?? 0;
        }
        const data = this.requireOk(
          this.host.applyCommand({
            type: 'note.addBatch',
            projectId: ids.projectId,
            songId: ids.songId,
            trackId: ids.trackId,
            notes,
          }),
        );
        return { ...(data as JsonObject), removedCount, projectId: ids.projectId, songId: ids.songId, trackId: ids.trackId };
      }
      case 'add_chords': {
        const ids = resolveIds(ws, args);
        if (!Array.isArray(args.chords) || args.chords.length === 0) throw new Error('add_chords necesita un array de acordes no vacío.');
        const allNotes = args.chords.flatMap((raw) => {
          const r = obj(raw);
          const startBeat = optNumber(r, 'startBeat');
          const durationBeats = optNumber(r, 'durationBeats');
          if (startBeat === undefined || durationBeats === undefined) {
            throw new Error('Cada acorde necesita startBeat y durationBeats.');
          }
          const pitches = Array.isArray(r.pitches) ? (r.pitches as number[]) : undefined;
          return buildChordNotes({
            chord: optString(r, 'chord'),
            pitches,
            startBeat,
            durationBeats,
            octave: optNumber(r, 'octave'),
            velocity: optNumber(r, 'velocity'),
            voicing: optString(r, 'voicing') as ChordVoicing | undefined,
            arpeggioStepBeats: optNumber(r, 'arpeggioStepBeats'),
          });
        });
        if (allNotes.length > 2000) throw new Error('La progresión supera el límite de 2.000 notas por llamada.');
        let removedCount = 0;
        if (args.replaceRange) {
          const rr = obj(args.replaceRange);
          const rStart = optNumber(rr, 'startBeat');
          const rEnd = optNumber(rr, 'endBeat');
          if (rStart === undefined || rEnd === undefined || rEnd <= rStart) {
            throw new Error('replaceRange necesita startBeat y endBeat con endBeat > startBeat.');
          }
          const del = this.requireOk(
            this.host.applyCommand({
              type: 'note.deleteRange',
              projectId: ids.projectId,
              songId: ids.songId,
              trackId: ids.trackId,
              startBeat: rStart,
              endBeat: rEnd,
            }),
          ) as { removedCount?: number };
          removedCount = del.removedCount ?? 0;
        }
        const data = this.requireOk(
          this.host.applyCommand({
            type: 'note.addBatch',
            projectId: ids.projectId,
            songId: ids.songId,
            trackId: ids.trackId,
            notes: allNotes,
          }),
        );
        return {
          ...(data as JsonObject),
          chordCount: args.chords.length,
          removedCount,
          projectId: ids.projectId,
          songId: ids.songId,
          trackId: ids.trackId,
        };
      }
      case 'delete_notes_range': {
        const ids = resolveIds(ws, args);
        const barLen = beatsPerBar(ids.song.timeSignature);
        const startBar = optNumber(args, 'startBar');
        const endBar = optNumber(args, 'endBar');
        const startBeat = optNumber(args, 'startBeat') ?? (startBar !== undefined ? (startBar - 1) * barLen : undefined);
        const endBeat = optNumber(args, 'endBeat') ?? (endBar !== undefined ? endBar * barLen : undefined);
        if (startBeat === undefined || endBeat === undefined || endBeat <= startBeat) {
          throw new Error('delete_notes_range necesita startBeat/endBeat o startBar/endBar válidos.');
        }
        const data = this.requireOk(
          this.host.applyCommand({
            type: 'note.deleteRange',
            projectId: ids.projectId,
            songId: ids.songId,
            trackId: ids.trackId,
            startBeat,
            endBeat,
          }),
        );
        return { ...(data as JsonObject), startBeat, endBeat, projectId: ids.projectId, songId: ids.songId, trackId: ids.trackId };
      }
      case 'create_song': {
        const projectId = optString(args, 'projectId') ?? ws.ui.activeProjectId;
        if (!projectId) throw new Error('No hay proyecto activo. Indica projectId.');
        const title = requiredString(args, 'title');
        const defaultInst = getDefaultInstrument(ws);
        const instrumentId = optString(args, 'instrumentId') ?? defaultInst?.id ?? 'synth.gran-piano';
        const { songId, trackId } = newSongIds();
        const data = this.requireOk(
          this.host.applyCommand({
            type: 'song.create',
            projectId,
            input: {
              id: songId,
              trackId,
              title,
              composer: optString(args, 'composer') ?? '',
              description: optString(args, 'description') ?? '',
              bpm: optNumber(args, 'bpm') ?? 90,
              timeSignature: {
                numerator: optNumber(args, 'numerator') ?? 4,
                denominator: (optNumber(args, 'denominator') ?? 4) as 2 | 4 | 8,
              },
              keySignature: {
                fifths: optNumber(args, 'fifths') ?? 0,
                mode: (optString(args, 'mode') ?? 'major') as 'major' | 'minor',
              },
              measures: optNumber(args, 'measures') ?? 16,
              clef: (optString(args, 'clef') ?? 'treble') as 'treble' | 'bass',
              instrumentId,
            },
          }),
        );
        if (optBoolean(args, 'activate', true)) {
          this.requireOk(this.host.applyCommand({ type: 'ui.set', patch: { activeProjectId: projectId, activeSongId: songId } }));
        }
        return { ...(data as JsonObject), projectId, songId };
      }
      case 'apply_orchestra_template': {
        const ids = resolveIds(ws, args);
        const templateId = requiredString(args, 'templateId');
        const tpl = ORCHESTRA_TEMPLATES.find((t) => t.id === templateId);
        if (!tpl) throw new Error(`Plantilla orquestal no encontrada: ${templateId}.`);
        const created: Array<{ trackId: string; name: string; instrumentId: string }> = [];
        for (const seed of tpl.tracks) {
          const latest = this.host.getWorkspace();
          const curSong = latest.projects.find((p) => p.id === ids.projectId)?.songs.find((s) => s.id === ids.songId);
          if (curSong?.tracks.some((t) => t.name.toLowerCase() === seed.name.toLowerCase())) continue;
          const inst = resolveTemplateInstrument(latest, seed.preferredInstrumentIds);
          const trackId = newTrackId();
          this.requireOk(
            this.host.applyCommand({
              type: 'track.create',
              projectId: ids.projectId,
              songId: ids.songId,
              input: {
                id: trackId,
                name: seed.name,
                instrumentId: inst.id,
                clef: seed.clef,
                color: seed.color,
                pan: seed.pan,
                volume: seed.volume,
                fxPresetId: seed.fxPresetId,
              },
            }),
          );
          created.push({ trackId, name: seed.name, instrumentId: inst.id });
        }
        return { templateId: tpl.id, templateName: tpl.name, createdCount: created.length, tracks: created, projectId: ids.projectId, songId: ids.songId };
      }
      case 'manage_clips': {
        const ids = resolveIds(ws, args);
        const action = requiredString(args, 'action');
        if (action === 'save_pattern') {
          if (!Array.isArray(args.notes)) throw new Error('manage_clips(action="save_pattern") necesita el array de notas.');
          const rawNotes = args.notes;
          const notes = rawNotes.map((raw) => {
            const r = obj(raw);
            const pitch = optNumber(r, 'pitch');
            const startBeat = optNumber(r, 'startBeat');
            const durationBeats = optNumber(r, 'durationBeats');
            if (pitch === undefined || startBeat === undefined || durationBeats === undefined) {
              throw new Error('Cada nota del patrón necesita pitch, startBeat y durationBeats.');
            }
            return {
              id: optString(r, 'id') ?? uid('pn'),
              pitch,
              startBeat,
              durationBeats,
              velocity: optNumber(r, 'velocity') ?? 92,
            };
          });
          const patternId = optString(args, 'patternId') ?? uid('pat');
          return this.requireOk(
            this.host.applyCommand({
              type: 'pattern.save',
              projectId: ids.projectId,
              songId: ids.songId,
              pattern: {
                id: patternId,
                name: optString(args, 'name') ?? 'Patrón MCP',
                color: ids.track.color,
                lengthBeats: optNumber(args, 'lengthBeats') ?? beatsPerBar(ids.song.timeSignature) * 2,
                clef: ids.track.clef,
                instrumentId: ids.track.instrumentId,
                notes,
                fxPresetId: typeof args.fxPresetId === 'string' ? args.fxPresetId : null,
                createdAt: new Date().toISOString(),
              },
            }),
          );
        }
        if (action === 'add_clip') {
          const patternId = requiredString(args, 'patternId');
          const pat = (ids.song.patterns ?? []).find((p) => p.id === patternId);
          return this.requireOk(
            this.host.applyCommand({
              type: 'clip.add',
              projectId: ids.projectId,
              songId: ids.songId,
              clip: {
                id: optString(args, 'clipId') ?? uid('clip'),
                trackId: ids.trackId,
                patternId,
                name: optString(args, 'name') ?? pat?.name,
                startBeat: optNumber(args, 'startBeat') ?? 0,
                lengthBeats: optNumber(args, 'lengthBeats') ?? pat?.lengthBeats ?? beatsPerBar(ids.song.timeSignature) * 2,
                loop: optBoolean(args, 'loop', true),
                transpose: optNumber(args, 'transpose') ?? 0,
                gain: optNumber(args, 'gain') ?? 1,
                muted: false,
                fxPresetId: typeof args.fxPresetId === 'string' ? args.fxPresetId : null,
              },
            }),
          );
        }
        if (action === 'update_clip') {
          const clipId = requiredString(args, 'clipId');
          const patch: Record<string, unknown> = {};
          for (const k of ['startBeat', 'lengthBeats', 'transpose', 'gain'] as const) {
            const v = optNumber(args, k);
            if (v !== undefined) patch[k] = v;
          }
          if (typeof args.loop === 'boolean') patch.loop = args.loop;
          if (typeof args.name === 'string') patch.name = args.name;
          if (typeof args.patternId === 'string') patch.patternId = args.patternId;
          if (typeof args.trackId === 'string') patch.trackId = args.trackId;
          if (typeof args.muted === 'boolean') patch.muted = args.muted;
          if (args.fxPresetId === null || typeof args.fxPresetId === 'string') patch.fxPresetId = args.fxPresetId;
          return this.requireOk(
            this.host.applyCommand({
              type: 'clip.update',
              projectId: ids.projectId,
              songId: ids.songId,
              clipId,
              patch,
            } as Command),
          );
        }
        if (action === 'delete_clip') {
          const clipId = requiredString(args, 'clipId');
          return this.requireOk(
            this.host.applyCommand({ type: 'clip.delete', projectId: ids.projectId, songId: ids.songId, clipId }),
          );
        }
        throw new Error('Acción de manage_clips no reconocida.');
      }
      case 'add_fx_hit': {
        const ids = resolveIds(ws, args);
        const sfxId = requiredString(args, 'sfxId');
        const startBeat = optNumber(args, 'startBeat');
        if (startBeat === undefined) throw new Error('add_fx_hit necesita startBeat.');
        const def = SFX_LIBRARY.find((s) => s.id === sfxId);
        return this.requireOk(
          this.host.applyCommand({
            type: 'fxhit.add',
            projectId: ids.projectId,
            songId: ids.songId,
            hit: {
              id: uid('fxh'),
              sfxId,
              startBeat,
              durationBeats: optNumber(args, 'durationBeats') ?? def?.defaultDurationBeats ?? 1,
              velocity: optNumber(args, 'velocity') ?? 108,
              pan: optNumber(args, 'pan') ?? 0,
              label: optString(args, 'label'),
              fxPresetId: typeof args.fxPresetId === 'string' ? args.fxPresetId : null,
            },
          }),
        );
      }
      case 'render_audio_mix': {
        if (!this.host.requestAudioRender) {
          throw new Error('El renderizado de audio offline no está disponible en este entorno.');
        }
        const ids = resolveIds(ws, args);
        const format = (optString(args, 'format') ?? 'wav') as 'wav' | 'mp3';
        if (format !== 'wav' && format !== 'mp3') throw new Error('format debe ser wav o mp3.');
        const startBar = optNumber(args, 'startBar');
        const endBar = optNumber(args, 'endBar');
        if (startBar !== undefined && (!Number.isInteger(startBar) || startBar < 1)) throw new Error('startBar debe ser un compás entero mayor o igual que 1.');
        if (endBar !== undefined && (!Number.isInteger(endBar) || endBar < 1)) throw new Error('endBar debe ser un compás entero mayor o igual que 1.');
        if (startBar !== undefined && endBar !== undefined && endBar < startBar) throw new Error('endBar debe ser mayor o igual que startBar.');
        const maxBars = Math.max(1, Math.ceil(totalBeats(ids.song) / beatsPerBar(ids.song.timeSignature) - 1e-9));
        if ((startBar !== undefined && startBar > maxBars) || (endBar !== undefined && endBar > maxBars)) {
          throw new Error(`El rango de compases debe estar entre 1 y ${maxBars}.`);
        }
        const ack = await this.host.requestAudioRender(ids.projectId, ids.songId, format, startBar, endBar);
        if (!ack.ok) throw new Error(ack.error ?? 'No se pudo renderizar el audio.');
        return {
          ok: true,
          songId: ids.songId,
          songTitle: ids.song.title,
          format: ack.format ?? format,
          path: ack.path,
          durationSeconds: ack.durationSeconds,
          sampleRate: ack.sampleRate,
          peak: ack.peak,
          rms: ack.rms,
        };
      }
      default:
        throw new Error(`Herramienta desconocida: ${name}`);
    }
  }

  /** Diagnóstico local sin exponer tokens ni datos de usuario. */
  getDiagnostics(): JsonObject {
    return {
      running: this.status.running,
      enabled: this.status.enabled,
      port: this.status.port,
      lastError: this.status.lastError ?? null,
      recentErrors: this.logs.slice(-5),
      protocolVersions: MCP_PROTOCOL_VERSIONS,
    };
  }
}

/** Genera un token local aleatorio para autenticar el endpoint MCP. */
export function generateMcpToken(): string {
  return randomBytes(24).toString('hex');
}
