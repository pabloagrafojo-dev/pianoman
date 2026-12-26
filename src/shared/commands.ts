import type {
  Cue,
  Instrument,
  NewSongInput,
  Note,
  Project,
  ScorePattern,
  Song,
  SongTrack,
  TrackClip,
  TrackCreateInput,
  UIState,
  ViewId,
  Workspace,
} from './types';
import type {
  Command,
  CommandResult,
  Quantize,
  Settings,
  ThemeMode,
  AccentId,
  VelocityCurve,
} from './types';
import {
  beatsPerBar,
  clamp,
  maxNoteEnd,
} from './music';
import {
  CommandError,
  bool,
  cleanId,
  fail,
  finite,
  hexColor,
  integer,
  oneOf,
  text,
  validateClef,
  validateClip,
  validateCue,
  validateCuePatch,
  validateFxHit,
  validateFxPatch,
  validateFxPresetId,
  validateInstrument,
  validateKeySignature,
  validateMidiMappings,
  validateNote,
  validateNotePatch,
  validatePattern,
  validateSampleRef,
  validateSynthPatch,
  validateTimeSignature,
} from './validation';
import { MAX_EXPANDED_NOTES_PER_CLIP } from './clips';
import { builtinInstrumentCopies, getBuiltinInstrument } from './builtinInstruments';
import { createEmptyProject, createEmptySong, createTrackForSong, defaultSettings } from './factory';

export interface ApplySuccess {
  ok: true;
  workspace: Workspace;
  data?: unknown;
}

export interface ApplyFailure {
  ok: false;
  error: string;
  workspace: Workspace;
}

export type ApplyResult = ApplySuccess | ApplyFailure;

interface Context {
  now: string;
}

const VIEWS: readonly ViewId[] = ['hub', 'orchestra', 'studio', 'score', 'arranger', 'conductor', 'instruments', 'mix'];
const THEMES: readonly ThemeMode[] = ['light', 'dark', 'system'];
const ACCENTS: readonly AccentId[] = ['teal', 'cobalt', 'coral', 'violet', 'amber'];
const QUANTIZES: readonly Quantize[] = ['off', '1/4', '1/8', '1/16', '1/32'];
const CURVES: readonly VelocityCurve[] = ['soft', 'linear', 'hard'];

function projectOf(ws: Workspace, id: unknown): Project {
  cleanId(id, 'Proyecto');
  const project = ws.projects.find((p) => p.id === id);
  if (!project) fail('El proyecto indicado no existe.');
  return project;
}

function songOf(_ws: Workspace, project: Project, id: unknown): Song {
  cleanId(id, 'Canción');
  const song = project.songs.find((s) => s.id === id);
  if (!song) fail('La canción indicada no existe en este proyecto.');
  return song;
}

function trackOf(song: Song, id: unknown): SongTrack {
  cleanId(id, 'Pista');
  const track = song.tracks.find((t) => t.id === id);
  if (!track) fail('La pista indicada no existe en esta canción.');
  return track;
}

function instrumentOf(ws: Workspace, id: unknown): Instrument {
  if (typeof id !== 'string') fail('Instrumento no válido.');
  const instrument = ws.instruments.find((i) => i.id === id);
  if (!instrument) fail('El instrumento indicado no existe.');
  return instrument;
}

function touchProject(project: Project, now: string): void {
  project.updatedAt = now;
}

function touchSong(project: Project, song: Song, now: string): void {
  song.updatedAt = now;
  project.updatedAt = now;
}

function ensureBars(song: Song, endBeat: number): void {
  const barLen = beatsPerBar(song.timeSignature);
  const needed = Math.ceil((endBeat - 1e-7) / barLen);
  if (needed > 512) fail('La partitura no puede superar 512 compases.');
  if (needed > song.measures) song.measures = needed;
}

function activeIdsForProject(project: Project | undefined): Pick<UIState, 'activeSongId' | 'activeTrackId' | 'loopStartBar' | 'loopEndBar'> {
  const song = project?.songs[0];
  return {
    activeSongId: song?.id ?? null,
    activeTrackId: song?.tracks[0]?.id ?? null,
    loopStartBar: 1,
    loopEndBar: Math.max(1, Math.min(song?.measures ?? 16, 512)),
  };
}

function normalizeTimeIds(ws: Workspace, patch: Partial<UIState>): void {
  const ui = ws.ui;
  let project = ui.activeProjectId ? ws.projects.find((p) => p.id === ui.activeProjectId) : undefined;

  if (patch.view !== undefined) ui.view = oneOf(patch.view, 'Vista', VIEWS);
  if (patch.activeProjectId !== undefined) {
    if (patch.activeProjectId === null) {
      project = undefined;
      ui.activeProjectId = null;
      const ids = activeIdsForProject(undefined);
      ui.activeSongId = ids.activeSongId;
      ui.activeTrackId = ids.activeTrackId;
    } else {
      project = projectOf(ws, patch.activeProjectId);
      if (ui.activeProjectId !== project.id) {
        ui.activeProjectId = project.id;
        const ids = activeIdsForProject(project);
        ui.activeSongId = ids.activeSongId;
        ui.activeTrackId = ids.activeTrackId;
        ui.loopStartBar = ids.loopStartBar;
        ui.loopEndBar = ids.loopEndBar;
      }
    }
  }
  if (patch.activeSongId !== undefined) {
    if (patch.activeSongId === null) {
      ui.activeSongId = null;
      ui.activeTrackId = null;
    } else if (!project) {
      fail('Elige un proyecto antes de seleccionar una canción.');
    } else {
      const song = songOf(ws, project, patch.activeSongId);
      if (ui.activeSongId !== song.id) {
        ui.activeSongId = song.id;
        ui.activeTrackId = song.tracks[0]?.id ?? null;
        ui.loopStartBar = 1;
        ui.loopEndBar = Math.max(1, Math.min(song.measures, 512));
      }
    }
  }
  if (patch.activeTrackId !== undefined) {
    if (patch.activeTrackId === null) {
      ui.activeTrackId = null;
    } else if (!project || !ui.activeSongId) {
      fail('Elige una canción antes de seleccionar una pista.');
    } else {
      const song = songOf(ws, project, ui.activeSongId);
      trackOf(song, patch.activeTrackId);
      ui.activeTrackId = patch.activeTrackId;
    }
  }
  if (!project) {
    ui.activeSongId = null;
    ui.activeTrackId = null;
  } else if (!ui.activeSongId) {
    const ids = activeIdsForProject(project);
    ui.activeSongId = ids.activeSongId;
    ui.activeTrackId = ids.activeTrackId;
  } else {
    const song = songOf(ws, project, ui.activeSongId);
    if (!song.tracks.some((t) => t.id === ui.activeTrackId)) ui.activeTrackId = song.tracks[0]?.id ?? null;
  }

  if (patch.loopEnabled !== undefined) ui.loopEnabled = bool(patch.loopEnabled, 'Bucle');
  if (patch.loopStartBar !== undefined) ui.loopStartBar = integer(patch.loopStartBar, 'Compás inicial del bucle', 1, 512);
  if (patch.loopEndBar !== undefined) ui.loopEndBar = integer(patch.loopEndBar, 'Compás final del bucle', 1, 512);
  if (patch.scoreVisibleLines !== undefined) ui.scoreVisibleLines = integer(patch.scoreVisibleLines, 'Líneas visibles de partitura', 0, 24);
  if (patch.scoreMultiTrack !== undefined) ui.scoreMultiTrack = bool(patch.scoreMultiTrack, 'Partitura multipista');
  if (ui.loopEndBar < ui.loopStartBar) fail('El bucle debe terminar en un compás igual o posterior al inicial.');
  if (ui.view !== 'hub' && !project) fail('Elige un proyecto para entrar al estudio.');
  if (ui.activeProjectId) {
    const activeProject = ws.projects.find((p) => p.id === ui.activeProjectId);
    if (activeProject) {
      const activeSong = activeProject.songs.find((s) => s.id === ui.activeSongId);
      if (activeSong) {
        const maxBar = Math.max(1, Math.min(512, activeSong.measures));
        ui.loopEndBar = clamp(ui.loopEndBar, 1, maxBar);
        ui.loopStartBar = clamp(ui.loopStartBar, 1, maxBar);
        if (ui.loopEndBar < ui.loopStartBar) ui.loopStartBar = ui.loopEndBar;
      }
    }
  }
}

function validateNewSongInput(ws: Workspace, raw: unknown): NewSongInput {
  if (!raw || typeof raw !== 'object') fail('Datos de canción no válidos.');
  const input = raw as Partial<NewSongInput>;
  const instrument = instrumentOf(ws, input.instrumentId);
  void instrument;
  return {
    id: cleanId(input.id, 'Canción (id)'),
    title: text(input.title, 'Título', 120),
    composer: text(input.composer ?? '', 'Compositor/a', 100, false),
    description: text(input.description ?? '', 'Descripción', 600, false),
    bpm: integer(input.bpm, 'Tempo', 30, 300),
    timeSignature: validateTimeSignature(input.timeSignature),
    keySignature: validateKeySignature(input.keySignature),
    measures: integer(input.measures, 'Compases', 1, 256),
    clef: validateClef(input.clef),
    instrumentId: instrument.id,
    trackId: cleanId(input.trackId, 'Pista (id)'),
    trackName: input.trackName !== undefined ? text(input.trackName, 'Nombre de pista', 80) : undefined,
  };
}

function allTrackIds(project: Project): Set<string> {
  const ids = new Set<string>();
  for (const song of project.songs) for (const track of song.tracks) ids.add(track.id);
  return ids;
}

function applySettings(ws: Workspace, patch: unknown): void {
  if (!patch || typeof patch !== 'object') fail('Ajustes no válidos.');
  const p = patch as Partial<Settings>;
  if (Object.keys(p).length === 0) fail('No hay ajustes que aplicar.');
  const next: Settings = { ...ws.settings };
  for (const key of Object.keys(p)) {
    switch (key) {
      case 'theme': next.theme = oneOf(p.theme, 'Tema', THEMES); break;
      case 'accent': next.accent = oneOf(p.accent, 'Acento', ACCENTS); break;
      case 'glass': next.glass = bool(p.glass, 'Cristal'); break;
      case 'reducedMotion': next.reducedMotion = bool(p.reducedMotion, 'Reducir movimiento'); break;
      case 'masterVolume': next.masterVolume = finite(p.masterVolume, 'Volumen general', 0, 1); break;
      case 'metronome': next.metronome = bool(p.metronome, 'Metrónomo'); break;
      case 'recordQuantize': next.recordQuantize = oneOf(p.recordQuantize, 'Cuantización', QUANTIZES); break;
      case 'inputOctave': next.inputOctave = integer(p.inputOctave, 'Octava del teclado', 1, 7); break;
      case 'velocityCurve': next.velocityCurve = oneOf(p.velocityCurve, 'Curva de velocidad', CURVES); break;
      case 'computerKeyboard': next.computerKeyboard = bool(p.computerKeyboard, 'Teclado del PC'); break;
      case 'midiInputId': {
        if (p.midiInputId === null) next.midiInputId = null;
        else if (typeof p.midiInputId === 'string' && p.midiInputId.length <= 256) next.midiInputId = p.midiInputId;
        else fail('Dispositivo MIDI no válido.');
        break;
      }
      case 'autoConnectMidi': next.autoConnectMidi = bool(p.autoConnectMidi, 'Conexión automática MIDI'); break;
      case 'midiProfileId': next.midiProfileId = text(p.midiProfileId, 'Perfil MIDI', 64); break;
      case 'midiMappings': next.midiMappings = validateMidiMappings(p.midiMappings); break;
      case 'pitchBendRange': next.pitchBendRange = integer(p.pitchBendRange, 'Rango de Pitch Bend', 1, 12); break;
      case 'mcpEnabled': next.mcpEnabled = bool(p.mcpEnabled, 'Servidor MCP'); break;
      case 'mcpPort': next.mcpPort = integer(p.mcpPort, 'Puerto MCP', 1024, 65535); break;
      default:
        fail(`Ajuste desconocido: ${key}.`);
    }
  }
  ws.settings = next;
}

function applyProjectCreate(ws: Workspace, command: Extract<Command, { type: 'project.create' }>, ctx: Context): unknown {
  const input = command.input;
  if (!input || typeof input !== 'object') fail('Datos de proyecto no válidos.');
  const id = cleanId(input.id, 'Proyecto (id)');
  if (ws.projects.some((p) => p.id === id)) fail('Ya existe un proyecto con ese identificador.');
  const name = text(input.name, 'Nombre del proyecto', 90);
  const description = text(input.description ?? '', 'Descripción del proyecto', 600, false);
  const song = validateNewSongInput(ws, input.song);
  const project = createEmptyProject({ id, name, description, song });
  ws.projects.push(project);
  ws.ui.activeProjectId = project.id;
  ws.ui.activeSongId = song.id;
  ws.ui.activeTrackId = song.trackId;
  ws.ui.view = 'studio';
  ws.ui.loopStartBar = 1;
  ws.ui.loopEndBar = Math.max(1, Math.min(song.measures, 512));
  ws.ui.loopEnabled = false;
  void ctx;
  return { projectId: project.id, songId: song.id, trackId: song.trackId };
}

function applySongCreate(ws: Workspace, command: Extract<Command, { type: 'song.create' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const input = validateNewSongInput(ws, command.input);
  if (project.songs.some((s) => s.id === input.id)) fail('Ya existe una canción con ese identificador.');
  if (allTrackIds(project).has(input.trackId)) fail('Ya existe una pista con ese identificador.');
  const song = createEmptySong(input);
  song.createdAt = ctx.now;
  song.updatedAt = ctx.now;
  project.songs.push(song);
  touchProject(project, ctx.now);
  ws.ui.activeSongId = song.id;
  ws.ui.activeTrackId = input.trackId;
  ws.ui.loopStartBar = 1;
  ws.ui.loopEndBar = Math.max(1, Math.min(song.measures, 512));
  return { songId: song.id, trackId: input.trackId };
}

function applySongUpdate(ws: Workspace, command: Extract<Command, { type: 'song.update' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const patch = command.patch;
  if (!patch || typeof patch !== 'object' || Object.keys(patch).length === 0) fail('No hay cambios de canción que aplicar.');
  if (patch.title !== undefined) song.title = text(patch.title, 'Título', 120);
  if (patch.composer !== undefined) song.composer = text(patch.composer, 'Compositor/a', 100, false);
  if (patch.description !== undefined) song.description = text(patch.description, 'Descripción', 600, false);
  if (patch.bpm !== undefined) song.bpm = integer(patch.bpm, 'Tempo', 30, 300);
  if (patch.timeSignature !== undefined) song.timeSignature = validateTimeSignature(patch.timeSignature);
  if (patch.keySignature !== undefined) song.keySignature = validateKeySignature(patch.keySignature);
  if (patch.measures !== undefined) song.measures = integer(patch.measures, 'Compases', 1, 512);
  const barLen = beatsPerBar(song.timeSignature);
  let maxEnd = 0;
  for (const track of song.tracks) maxEnd = Math.max(maxEnd, maxNoteEnd(track));
  for (const cue of song.cues) maxEnd = Math.max(maxEnd, cue.beat + barLen);
  for (const clip of song.clips ?? []) maxEnd = Math.max(maxEnd, clip.startBeat + clip.lengthBeats);
  for (const hit of song.fxHits ?? []) maxEnd = Math.max(maxEnd, hit.startBeat + hit.durationBeats);
  const needed = Math.ceil((maxEnd - 1e-7) / barLen);
  if (needed > 512) fail('La canción no puede superar 512 compases.');
  song.measures = Math.max(song.measures, needed);
  if (ws.ui.activeSongId === song.id) {
    ws.ui.loopEndBar = clamp(ws.ui.loopEndBar, 1, song.measures);
    ws.ui.loopStartBar = clamp(ws.ui.loopStartBar, 1, ws.ui.loopEndBar);
  }
  touchSong(project, song, ctx.now);
  return { song };
}

function applyTrackCreate(ws: Workspace, command: Extract<Command, { type: 'track.create' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const raw = command.input;
  if (!raw || typeof raw !== 'object') fail('Datos de pista no válidos.');
  const input: TrackCreateInput = {
    id: cleanId(raw.id, 'Pista (id)'),
    name: text(raw.name, 'Nombre de pista', 80),
    instrumentId: instrumentOf(ws, raw.instrumentId).id,
    clef: validateClef(raw.clef),
    color: raw.color !== undefined ? hexColor(raw.color) : undefined,
    pan: raw.pan !== undefined ? finite(raw.pan, 'Paneo', -1, 1) : undefined,
    volume: raw.volume !== undefined ? finite(raw.volume, 'Volumen de pista', 0, 1.2) : undefined,
    fxPresetId: raw.fxPresetId !== undefined ? validateFxPresetId(raw.fxPresetId) : undefined,
  };
  if (allTrackIds(project).has(input.id)) fail('Ya existe una pista con ese identificador.');
  const track = createTrackForSong(song, input);
  song.tracks.push(track);
  touchSong(project, song, ctx.now);
  if (ws.ui.activeSongId === song.id) ws.ui.activeTrackId = track.id;
  return { track };
}

function applyTrackUpdate(ws: Workspace, command: Extract<Command, { type: 'track.update' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const track = trackOf(song, command.trackId);
  const patch = command.patch;
  if (!patch || typeof patch !== 'object' || Object.keys(patch).length === 0) fail('No hay cambios de pista que aplicar.');
  const before = JSON.stringify(track);
  if (patch.name !== undefined) track.name = text(patch.name, 'Nombre de pista', 80);
  if (patch.instrumentId !== undefined) track.instrumentId = instrumentOf(ws, patch.instrumentId).id;
  if (patch.clef !== undefined) track.clef = validateClef(patch.clef);
  if (patch.color !== undefined) track.color = hexColor(patch.color);
  if (patch.volume !== undefined) track.volume = finite(patch.volume, 'Volumen de pista', 0, 1.2);
  if (patch.pan !== undefined) track.pan = finite(patch.pan, 'Paneo', -1, 1);
  if (patch.muted !== undefined) track.muted = bool(patch.muted, 'Silenciar');
  if (patch.solo !== undefined) track.solo = bool(patch.solo, 'Solo');
  if (patch.reverbSend !== undefined) track.reverbSend = finite(patch.reverbSend, 'Envío a reverb', 0, 1);
  if (patch.delaySend !== undefined) track.delaySend = finite(patch.delaySend, 'Envío a delay', 0, 1);
  if (patch.chorusSend !== undefined) track.chorusSend = finite(patch.chorusSend, 'Envío a chorus', 0, 1);
  if (patch.fxPresetId !== undefined) track.fxPresetId = validateFxPresetId(patch.fxPresetId);
  if (before !== JSON.stringify(track)) touchSong(project, song, ctx.now);
  return { track };
}

function applyTrackDelete(ws: Workspace, command: Extract<Command, { type: 'track.delete' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  if (song.tracks.length <= 1) fail('Una canción debe conservar al menos una pista.');
  const index = song.tracks.findIndex((t) => t.id === command.trackId);
  if (index < 0) fail('La pista indicada no existe en esta canción.');
  song.tracks.splice(index, 1);
  if (song.clips) song.clips = song.clips.filter((c) => c.trackId !== command.trackId);
  if (ws.ui.activeSongId === song.id && ws.ui.activeTrackId === command.trackId) {
    ws.ui.activeTrackId = song.tracks[Math.min(index, song.tracks.length - 1)]?.id ?? null;
  }
  touchSong(project, song, ctx.now);
  return { trackId: command.trackId };
}

function applyNoteAdd(ws: Workspace, command: Extract<Command, { type: 'note.add' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const track = trackOf(song, command.trackId);
  const note = validateNote(command.note);
  const existing = track.notes.find((n) => n.id === note.id);
  if (existing) return { note: existing, created: false };
  if (track.notes.length >= 50000) fail('La pista alcanzó el límite de 50.000 notas.');
  ensureBars(song, note.startBeat + note.durationBeats);
  ensureBars(song, note.startBeat);
  track.notes.push(note);
  touchSong(project, song, ctx.now);
  return { note, created: true };
}

function applyNoteUpdate(ws: Workspace, command: Extract<Command, { type: 'note.update' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const track = trackOf(song, command.trackId);
  const index = track.notes.findIndex((n) => n.id === command.noteId);
  if (index < 0) fail('La nota indicada ya no existe.');
  const existing = track.notes[index];
  const merged: Note = {
    ...existing,
    ...validateNotePatch(command.patch),
    id: existing.id,
  };
  const note = validateNote(merged);
  ensureBars(song, note.startBeat + note.durationBeats);
  track.notes[index] = note;
  touchSong(project, song, ctx.now);
  return { note };
}

function applyNoteDelete(ws: Workspace, command: Extract<Command, { type: 'note.delete' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const track = trackOf(song, command.trackId);
  const index = track.notes.findIndex((n) => n.id === command.noteId);
  if (index < 0) return { deleted: false };
  track.notes.splice(index, 1);
  touchSong(project, song, ctx.now);
  return { deleted: true };
}

function applyNoteAddBatch(ws: Workspace, command: Extract<Command, { type: 'note.addBatch' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const track = trackOf(song, command.trackId);
  if (!Array.isArray(command.notes) || command.notes.length === 0) fail('La lista de notas no puede estar vacía.');
  if (command.notes.length > 2000) fail('No se pueden añadir más de 2.000 notas de una vez.');
  const existing = new Set(track.notes.map((n) => n.id));
  const added: Note[] = [];
  for (const raw of command.notes) {
    const note = validateNote(raw);
    if (existing.has(note.id)) continue;
    if (track.notes.length + added.length >= 50000) fail('La pista alcanzó el límite de 50.000 notas.');
    ensureBars(song, note.startBeat + note.durationBeats);
    added.push(note);
    existing.add(note.id);
  }
  if (added.length > 0) {
    track.notes.push(...added);
    touchSong(project, song, ctx.now);
  }
  return { addedCount: added.length, notes: added };
}

function applyNoteDeleteRange(ws: Workspace, command: Extract<Command, { type: 'note.deleteRange' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const track = trackOf(song, command.trackId);
  const startBeat = finite(command.startBeat, 'Inicio del rango', 0, 16384);
  const endBeat = finite(command.endBeat, 'Final del rango', 0, 16384);
  if (endBeat <= startBeat) fail('El final del rango debe ser mayor que el inicio.');
  const removed: Note[] = [];
  track.notes = track.notes.filter((note) => {
    const inside = note.startBeat >= startBeat - 1e-5 && note.startBeat < endBeat - 1e-5;
    if (inside) removed.push(note);
    return !inside;
  });
  if (removed.length > 0) touchSong(project, song, ctx.now);
  return { removedCount: removed.length, removed };
}

function assertClipExpansionWithinLimit(clip: TrackClip, pattern: ScorePattern): void {
  if (clip.muted || clip.gain <= 0) return;
  const patLen = Math.max(0.25, pattern.lengthBeats);
  const clipLen = Math.max(0.25, clip.lengthBeats);
  const repetitions = clip.loop ? Math.ceil((clipLen - 1e-6) / patLen) : 1;
  const playable = pattern.notes.filter((note) => note.startBeat >= 0 && note.startBeat < patLen - 1e-6).length;
  if (playable * repetitions > MAX_EXPANDED_NOTES_PER_CLIP) {
    fail('El bloque generaría más de 50.000 notas al repetirse. Acorta su duración o el patrón.');
  }
}

function definedCommandPatch(patch: unknown, message: string): Record<string, unknown> {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) fail(message);
  const entries = Object.entries(patch as Record<string, unknown>).filter(([, value]) => value !== undefined);
  if (entries.length === 0) fail(message);
  return Object.fromEntries(entries);
}

function applyPatternSave(ws: Workspace, command: Extract<Command, { type: 'pattern.save' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const pattern = validatePattern(command.pattern);
  for (const clip of song.clips ?? []) {
    if (clip.patternId === pattern.id) assertClipExpansionWithinLimit(clip, pattern);
  }
  if (!song.patterns) song.patterns = [];
  const index = song.patterns.findIndex((p) => p.id === pattern.id);
  if (index >= 0) song.patterns[index] = pattern;
  else song.patterns.push(pattern);
  touchSong(project, song, ctx.now);
  return { pattern };
}

function applyPatternDelete(ws: Workspace, command: Extract<Command, { type: 'pattern.delete' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  if (!song.patterns) return { deleted: false };
  const index = song.patterns.findIndex((p) => p.id === command.patternId);
  if (index < 0) return { deleted: false };
  song.patterns.splice(index, 1);
  if (song.clips) song.clips = song.clips.filter((c) => c.patternId !== command.patternId);
  touchSong(project, song, ctx.now);
  return { deleted: true };
}

function applyClipAdd(ws: Workspace, command: Extract<Command, { type: 'clip.add' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const clip = validateClip(command.clip);
  trackOf(song, clip.trackId);
  const pattern = (song.patterns ?? []).find((p) => p.id === clip.patternId);
  if (!pattern) fail('El patrón indicado no existe en esta canción.');
  assertClipExpansionWithinLimit(clip, pattern);
  if (!song.clips) song.clips = [];
  const existing = song.clips.find((c) => c.id === clip.id);
  if (existing) return { clip: existing, created: false };
  ensureBars(song, clip.startBeat + clip.lengthBeats);
  song.clips.push(clip);
  touchSong(project, song, ctx.now);
  return { clip, created: true };
}

function applyClipUpdate(ws: Workspace, command: Extract<Command, { type: 'clip.update' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  if (!song.clips) fail('El bloque indicado no existe.');
  const index = song.clips.findIndex((c) => c.id === command.clipId);
  if (index < 0) fail('El bloque indicado no existe.');
  const merged = validateClip({
    ...song.clips[index],
    ...definedCommandPatch(command.patch, 'No hay cambios de bloque que aplicar.'),
    id: command.clipId,
  });
  trackOf(song, merged.trackId);
  const pattern = (song.patterns ?? []).find((p) => p.id === merged.patternId);
  if (!pattern) fail('El patrón indicado no existe en esta canción.');
  assertClipExpansionWithinLimit(merged, pattern);
  ensureBars(song, merged.startBeat + merged.lengthBeats);
  song.clips[index] = merged;
  touchSong(project, song, ctx.now);
  return { clip: merged };
}

function applyClipDelete(ws: Workspace, command: Extract<Command, { type: 'clip.delete' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  if (!song.clips) return { deleted: false };
  const index = song.clips.findIndex((c) => c.id === command.clipId);
  if (index < 0) return { deleted: false };
  song.clips.splice(index, 1);
  touchSong(project, song, ctx.now);
  return { deleted: true };
}

function applyFxHitAdd(ws: Workspace, command: Extract<Command, { type: 'fxhit.add' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const hit = validateFxHit(command.hit);
  if (!song.fxHits) song.fxHits = [];
  const existing = song.fxHits.find((h) => h.id === hit.id);
  if (existing) return { hit: existing, created: false };
  ensureBars(song, hit.startBeat + hit.durationBeats);
  song.fxHits.push(hit);
  song.fxHits.sort((a, b) => a.startBeat - b.startBeat);
  touchSong(project, song, ctx.now);
  return { hit, created: true };
}

function applyFxHitUpdate(ws: Workspace, command: Extract<Command, { type: 'fxhit.update' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  if (!song.fxHits) fail('El golpe/efecto indicado no existe.');
  const index = song.fxHits.findIndex((h) => h.id === command.hitId);
  if (index < 0) fail('El golpe/efecto indicado no existe.');
  const merged = validateFxHit({
    ...song.fxHits[index],
    ...definedCommandPatch(command.patch, 'No hay cambios de golpe/efecto que aplicar.'),
    id: command.hitId,
  });
  ensureBars(song, merged.startBeat + merged.durationBeats);
  song.fxHits[index] = merged;
  song.fxHits.sort((a, b) => a.startBeat - b.startBeat);
  touchSong(project, song, ctx.now);
  return { hit: merged };
}

function applyFxHitDelete(ws: Workspace, command: Extract<Command, { type: 'fxhit.delete' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  if (!song.fxHits) return { deleted: false };
  const index = song.fxHits.findIndex((h) => h.id === command.hitId);
  if (index < 0) return { deleted: false };
  song.fxHits.splice(index, 1);
  touchSong(project, song, ctx.now);
  return { deleted: true };
}

function applyCueAdd(ws: Workspace, command: Extract<Command, { type: 'cue.add' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const cue = validateCue(command.cue);
  const existing = song.cues.find((c) => c.id === cue.id);
  if (existing) return { cue: existing, created: false };
  const barLen = beatsPerBar(song.timeSignature);
  ensureBars(song, cue.beat + barLen);
  song.cues.push(cue);
  song.cues.sort((a, b) => a.beat - b.beat);
  touchSong(project, song, ctx.now);
  return { cue, created: true };
}

function applyCueUpdate(ws: Workspace, command: Extract<Command, { type: 'cue.update' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const index = song.cues.findIndex((c) => c.id === command.cueId);
  if (index < 0) fail('La indicación ya no existe.');
  const cue: Cue = { ...song.cues[index], ...validateCuePatch(command.patch), id: command.cueId };
  const clean = validateCue(cue);
  const barLen = beatsPerBar(song.timeSignature);
  ensureBars(song, clean.beat + barLen);
  song.cues[index] = clean;
  song.cues.sort((a, b) => a.beat - b.beat);
  touchSong(project, song, ctx.now);
  return { cue: clean };
}

function applyCueDelete(ws: Workspace, command: Extract<Command, { type: 'cue.delete' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  const index = song.cues.findIndex((c) => c.id === command.cueId);
  if (index < 0) return { deleted: false };
  song.cues.splice(index, 1);
  touchSong(project, song, ctx.now);
  return { deleted: true };
}

function applyInstrumentUpdate(ws: Workspace, command: Extract<Command, { type: 'instrument.update' }>): unknown {
  const instrument = instrumentOf(ws, command.instrumentId);
  const patch = command.patch;
  if (!patch || typeof patch !== 'object' || Object.keys(patch).length === 0) fail('No hay cambios de instrumento que aplicar.');
  if (patch.name !== undefined) instrument.name = text(patch.name, 'Nombre del instrumento', 90);
  if (patch.description !== undefined) instrument.description = text(patch.description, 'Descripción del instrumento', 400, false);
  if (patch.category !== undefined) instrument.category = text(patch.category, 'Categoría', 40);
  if (patch.section !== undefined) {
    const section = text(patch.section, 'Sección', 40, false).trim();
    instrument.section = section || undefined;
  }
  if (patch.favorite !== undefined) instrument.favorite = bool(patch.favorite, 'Favorito');
  if (patch.tags !== undefined) {
    if (!Array.isArray(patch.tags) || patch.tags.some((t) => typeof t !== 'string')) fail('Etiquetas no válidas.');
    instrument.tags = patch.tags.slice(0, 16).map((t) => (t as string).trim().slice(0, 48)).filter(Boolean);
  }
  if (patch.synth !== undefined) {
    if (instrument.source !== 'synth' || !instrument.synth) fail('Solo los instrumentos sintetizados tienen parámetros de síntesis.');
    instrument.synth = validateSynthPatch(instrument.synth, patch.synth);
  }
  if (patch.sample !== undefined) {
    if (instrument.source !== 'sample' || !instrument.sample) fail('Solo las muestras tienen parámetros de muestra.');
    const current = instrument.sample;
    const incoming = { ...current, ...patch.sample };
    validateSampleRef(incoming);
    instrument.sample = {
      fileName: current.fileName,
      originalName: current.originalName,
      rootKey: integer(incoming.rootKey, 'Nota raíz', 0, 127),
      gain: finite(incoming.gain, 'Ganancia de muestra', 0, 2),
      attack: finite(incoming.attack, 'Ataque de muestra', 0, 3),
      release: finite(incoming.release, 'Release de muestra', 0.02, 5),
      loop: bool(incoming.loop, 'Bucle de muestra'),
    };
  }
  return { instrument };
}

function applyInstrumentAdd(ws: Workspace, command: Extract<Command, { type: 'instrument.add' }>): unknown {
  const instrument = validateInstrument(command.instrument);
  if (ws.instruments.some((i) => i.id === instrument.id)) fail('Ya existe un instrumento con ese identificador.');
  ws.instruments.push(instrument);
  return { instrument };
}

function applyInstrumentDelete(ws: Workspace, instrumentId: string): unknown {
  const index = ws.instruments.findIndex((i) => i.id === instrumentId);
  if (index < 0) fail('El instrumento indicado no existe.');
  const instrument = ws.instruments[index];
  if (instrument.builtin) fail('Los instrumentos incluidos no se pueden eliminar; puedes ocultarlos o crear una copia.');
  const usage = ws.projects.flatMap((p) => p.songs).flatMap((s) => s.tracks).find((t) => t.instrumentId === instrumentId);
  if (usage) fail(`El instrumento está asignado a la pista «${usage.name}». Cámbialo antes de eliminarlo.`);
  ws.instruments.splice(index, 1);
  return { instrumentId };
}

function applyInstrumentDuplicate(ws: Workspace, command: Extract<Command, { type: 'instrument.duplicate' }>, ctx: Context): unknown {
  const source = instrumentOf(ws, command.instrumentId);
  const newId = cleanId(command.newId, 'Nuevo instrumento (id)');
  if (ws.instruments.some((i) => i.id === newId)) fail('Ya existe un instrumento con ese identificador.');
  const name = command.name !== undefined
    ? text(command.name, 'Nombre del instrumento', 90)
    : text(`${source.name} · copia`.slice(0, 90), 'Nombre del instrumento', 90);
  const copy = structuredClone(source);
  copy.id = newId;
  copy.name = name;
  copy.builtin = false;
  copy.favorite = false;
  copy.createdAt = ctx.now;
  ws.instruments.push(copy);
  return { instrument: copy };
}

function applyInstrumentReset(ws: Workspace, instrumentId: string): unknown {
  const instrument = instrumentOf(ws, instrumentId);
  if (!instrument.builtin || instrument.source !== 'synth') fail('Solo los sintetizadores incluidos tienen un sonido original que restaurar.');
  const original = getBuiltinInstrument(instrument.id);
  if (!original?.synth) fail('No se encontró el sonido original de este instrumento.');
  instrument.synth = { ...original.synth };
  return { instrument };
}

function applyAudioSet(ws: Workspace, command: Extract<Command, { type: 'audio.set' }>, ctx: Context): unknown {
  const project = projectOf(ws, command.projectId);
  const song = songOf(ws, project, command.songId);
  if (command.audioTrack === null) {
    song.audioTrack = null;
  } else {
    const a = command.audioTrack;
    if (!a || typeof a !== 'object') fail('Pista de audio no válida.');
    if (typeof a.fileName !== 'string' || !/^[a-zA-Z0-9_.-]{1,160}\.(mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(a.fileName) || a.fileName.includes('..')) {
      fail('Pista de audio: nombre de archivo no válido.');
    }
    song.audioTrack = {
      fileName: a.fileName,
      originalName: text(a.originalName, 'Nombre del audio', 255),
      gain: finite(a.gain, 'Volumen del audio', 0, 1.5),
      muted: bool(a.muted, 'Silenciar audio'),
    };
  }
  touchSong(project, song, ctx.now);
  return { audioTrack: song.audioTrack };
}

function apply(ws: Workspace, command: Command, ctx: Context): unknown {
  switch (command.type) {
    case 'ui.set': {
      if (!command.patch || typeof command.patch !== 'object') fail('Cambios de interfaz no válidos.');
      if (Object.keys(command.patch).length === 0) fail('No hay cambios de interfaz que aplicar.');
      normalizeTimeIds(ws, command.patch);
      return undefined;
    }
    case 'settings.update':
      applySettings(ws, command.patch);
      return { settings: ws.settings };
    case 'project.create':
      return applyProjectCreate(ws, command, ctx);
    case 'project.update': {
      const project = projectOf(ws, command.id);
      const patch = command.patch;
      if (!patch || typeof patch !== 'object' || Object.keys(patch).length === 0) fail('No hay cambios de proyecto que aplicar.');
      if (patch.name !== undefined) project.name = text(patch.name, 'Nombre del proyecto', 90);
      if (patch.description !== undefined) project.description = text(patch.description, 'Descripción del proyecto', 600, false);
      touchProject(project, ctx.now);
      return { project };
    }
    case 'project.delete': {
      const index = ws.projects.findIndex((p) => p.id === command.id);
      if (index < 0) fail('El proyecto indicado no existe.');
      ws.projects.splice(index, 1);
      if (ws.ui.activeProjectId === command.id) {
        const next = ws.projects[Math.min(index, ws.projects.length - 1)];
        ws.ui.activeProjectId = next?.id ?? null;
        Object.assign(ws.ui, activeIdsForProject(next));
        if (!next) ws.ui.view = 'hub';
      }
      return { deleted: true };
    }
    case 'song.create':
      return applySongCreate(ws, command, ctx);
    case 'song.update':
      return applySongUpdate(ws, command, ctx);
    case 'song.delete': {
      const project = projectOf(ws, command.projectId);
      const song = songOf(ws, project, command.songId);
      if (project.songs.length <= 1) fail('Una canción del proyecto debe permanecer.');
      const index = project.songs.indexOf(song);
      project.songs.splice(index, 1);
      if (ws.ui.activeProjectId === project.id && ws.ui.activeSongId === song.id) {
        const next = project.songs[Math.min(index, project.songs.length - 1)];
        ws.ui.activeSongId = next.id;
        ws.ui.activeTrackId = next.tracks[0]?.id ?? null;
        ws.ui.loopStartBar = 1;
        ws.ui.loopEndBar = Math.max(1, Math.min(next.measures, 512));
      }
      touchProject(project, ctx.now);
      return { songId: command.songId };
    }
    case 'song.reorder': {
      const project = projectOf(ws, command.projectId);
      if (!Array.isArray(command.ids) || command.ids.length !== project.songs.length) fail('Lista de canciones no válida.');
      const map = new Map(project.songs.map((s) => [s.id, s]));
      if (new Set(command.ids).size !== project.songs.length || command.ids.some((id) => !map.has(id))) {
        fail('La nueva lista de canciones no coincide con el proyecto.');
      }
      project.songs = command.ids.map((id) => map.get(id)!);
      touchProject(project, ctx.now);
      return { ids: command.ids };
    }
    case 'track.create':
      return applyTrackCreate(ws, command, ctx);
    case 'track.update':
      return applyTrackUpdate(ws, command, ctx);
    case 'track.delete':
      return applyTrackDelete(ws, command, ctx);
    case 'note.add':
      return applyNoteAdd(ws, command, ctx);
    case 'note.addBatch':
      return applyNoteAddBatch(ws, command, ctx);
    case 'note.update':
      return applyNoteUpdate(ws, command, ctx);
    case 'note.delete':
      return applyNoteDelete(ws, command, ctx);
    case 'note.deleteRange':
      return applyNoteDeleteRange(ws, command, ctx);
    case 'pattern.save':
      return applyPatternSave(ws, command, ctx);
    case 'pattern.delete':
      return applyPatternDelete(ws, command, ctx);
    case 'clip.add':
      return applyClipAdd(ws, command, ctx);
    case 'clip.update':
      return applyClipUpdate(ws, command, ctx);
    case 'clip.delete':
      return applyClipDelete(ws, command, ctx);
    case 'fxhit.add':
      return applyFxHitAdd(ws, command, ctx);
    case 'fxhit.update':
      return applyFxHitUpdate(ws, command, ctx);
    case 'fxhit.delete':
      return applyFxHitDelete(ws, command, ctx);
    case 'cue.add':
      return applyCueAdd(ws, command, ctx);
    case 'cue.update':
      return applyCueUpdate(ws, command, ctx);
    case 'cue.delete':
      return applyCueDelete(ws, command, ctx);
    case 'fx.update': {
      const project = projectOf(ws, command.projectId);
      const song = songOf(ws, project, command.songId);
      song.fx = validateFxPatch(song.fx, command.patch);
      touchSong(project, song, ctx.now);
      return { fx: song.fx };
    }
    case 'instrument.update':
      return applyInstrumentUpdate(ws, command);
    case 'instrument.add':
      return applyInstrumentAdd(ws, command);
    case 'instrument.delete':
      return applyInstrumentDelete(ws, command.instrumentId);
    case 'instrument.duplicate':
      return applyInstrumentDuplicate(ws, command, ctx);
    case 'instrument.reset':
      return applyInstrumentReset(ws, command.instrumentId);
    case 'audio.set':
      return applyAudioSet(ws, command, ctx);
    default:
      fail('Comando desconocido.');
  }
}

/** Aplica un comando de forma atómica sobre una copia del workspace. */
export function applyCommand(current: Workspace, command: Command, now = new Date().toISOString()): ApplyResult {
  if (!command || typeof command !== 'object' || typeof (command as Command).type !== 'string') {
    return { ok: false, error: 'Comando no válido.', workspace: current };
  }
  try {
    const ws = structuredClone(current);
    const data = apply(ws, command, { now });
    return { ok: true, workspace: ws, data };
  } catch (error) {
    if (error instanceof CommandError) return { ok: false, error: error.message, workspace: current };
    return {
      ok: false,
      error: `Error interno al aplicar el comando: ${error instanceof Error ? error.message : String(error)}`,
      workspace: current,
    };
  }
}

/** Devuelve error legible para la UI/MCP y un booleano de conveniencia. */
export function asCommandResult(result: ApplyResult): CommandResult {
  return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error };
}

/** Comandos que deben persistirse de inmediato (no esperar al debounce de sliders). */
export const IMMEDIATE_COMMAND_TYPES = new Set<Command['type']>([
  'project.create',
  'project.update',
  'project.delete',
  'song.create',
  'song.update',
  'song.delete',
  'song.reorder',
  'track.create',
  'track.update',
  'track.delete',
  'note.add',
  'note.addBatch',
  'note.update',
  'note.delete',
  'note.deleteRange',
  'pattern.save',
  'pattern.delete',
  'clip.add',
  'clip.update',
  'clip.delete',
  'fxhit.add',
  'fxhit.update',
  'fxhit.delete',
  'cue.add',
  'cue.update',
  'cue.delete',
  'audio.set',
  'instrument.add',
  'instrument.delete',
  'instrument.duplicate',
  'instrument.reset',
]);

export function freshDemoWorkspace(): Workspace {
  // Utilidad para pruebas: un workspace vacío con los ajustes por defecto.
  return {
    schemaVersion: 1,
    settings: defaultSettings(),
    ui: {
      view: 'hub',
      activeProjectId: null,
      activeSongId: null,
      activeTrackId: null,
      loopEnabled: false,
      loopStartBar: 1,
      loopEndBar: 16,
    },
    instruments: builtinInstrumentCopies(),
    projects: [],
  };
}
