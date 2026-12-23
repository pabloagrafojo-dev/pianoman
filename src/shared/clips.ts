import type { Note, ScorePattern, Song, TrackClip } from './types';
import { clamp } from './music';

export const MAX_EXPANDED_NOTES_PER_CLIP = 50_000;

export interface ExpandedClipNote extends Note {
  clipId: string;
  patternId: string;
  fxPresetId: string | null;
}

/**
 * Expande un bloque/loop colocado en la línea temporal en notas absolutas.
 * Si `clip.loop` es true y `clip.lengthBeats > pattern.lengthBeats`,
 * el patrón se repite limpiamente recortando las notas que sobresalgan al final.
 */
export function expandClipNotes(clip: TrackClip, pattern: ScorePattern): ExpandedClipNote[] {
  if (clip.muted || (clip.gain ?? 1) <= 0) return [];
  const patLen = Math.max(0.25, pattern.lengthBeats);
  const clipLen = Math.max(0.25, clip.lengthBeats);
  const repetitions = clip.loop ? Math.ceil((clipLen - 1e-6) / patLen) : 1;
  const playable = pattern.notes.filter((note) => note.startBeat >= 0 && note.startBeat < patLen - 1e-6);
  if (playable.length * repetitions > MAX_EXPANDED_NOTES_PER_CLIP) {
    throw new Error('El bloque genera más de 50.000 notas al repetirse. Acorta su duración o el patrón.');
  }
  const out: ExpandedClipNote[] = [];

  for (let rep = 0; rep < repetitions; rep++) {
    const repOffset = rep * patLen;
    if (repOffset >= clipLen - 1e-6) break;
    for (const note of playable) {
      const localStart = repOffset + note.startBeat;
      if (localStart >= clipLen - 1e-6) continue;
      const maxDur = clipLen - localStart;
    const durationBeats = Math.max(0.02, Math.min(note.durationBeats, maxDur));
    const pitch = clamp(Math.round(note.pitch + (clip.transpose || 0)), 0, 127);
    const velocity = clamp(Math.round(note.velocity * clamp(clip.gain ?? 1, 0, 1.5)), 1, 127);
      out.push({
        id: `${clip.id}:r${rep}:${note.id}`,
        pitch,
        startBeat: Math.round((clip.startBeat + localStart) * 10000) / 10000,
        durationBeats: Math.round(durationBeats * 10000) / 10000,
        velocity,
        clipId: clip.id,
        patternId: pattern.id,
        fxPresetId: clip.fxPresetId ?? pattern.fxPresetId ?? null,
      });
    }
  }
  return out;
}

const effectiveNotesCache = new WeakMap<Song, Map<string, ReturnType<typeof buildEffectiveTrackNotes>>>();

function buildEffectiveTrackNotes(song: Song, trackId: string): Array<Note & { clipId?: string; fxPresetId?: string | null }> {
  const track = song.tracks.find((t) => t.id === trackId);
  if (!track) return [];
  const direct = track.notes.map((n) => ({ ...n, fxPresetId: track.fxPresetId ?? null }));
  const fromClips = expandTrackClips(song, trackId);
  if (fromClips.length === 0) return direct;
  return [...direct, ...fromClips].sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
}

/** Devuelve todas las notas generadas por los bloques/loops de una pista concreta. */
export function expandTrackClips(song: Song, trackId: string): ExpandedClipNote[] {
  const clips = song.clips ?? [];
  const patterns = song.patterns ?? [];
  if (clips.length === 0 || patterns.length === 0) return [];
  const patternMap = new Map(patterns.map((p) => [p.id, p]));
  const out: ExpandedClipNote[] = [];
  for (const clip of clips) {
    if (clip.trackId !== trackId || clip.muted) continue;
    const pattern = patternMap.get(clip.patternId);
    if (!pattern) continue;
    out.push(...expandClipNotes(clip, pattern));
  }
  out.sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
  return out;
}

/** Devuelve las notas directas de una pista combinadas con sus bloques/loops expandidos. */
export function effectiveTrackNotes(song: Song, trackId: string): Array<Note & { clipId?: string; fxPresetId?: string | null }> {
  let cache = effectiveNotesCache.get(song);
  if (!cache) {
    cache = new Map();
    effectiveNotesCache.set(song, cache);
  }
  const existing = cache.get(trackId);
  if (existing) return existing;
  const result = buildEffectiveTrackNotes(song, trackId);
  cache.set(trackId, result);
  return result;
}

/** Calcula el último pulso ocupado en la canción teniendo en cuenta notas, bloques y golpes FX. */
export function effectiveSongEndBeat(song: Song): number {
  let maxEnd = 0;
  for (const track of song.tracks) {
    for (const note of track.notes) {
      const end = note.startBeat + note.durationBeats;
      if (end > maxEnd) maxEnd = end;
    }
  }
  for (const clip of song.clips ?? []) {
    const end = clip.startBeat + clip.lengthBeats;
    if (end > maxEnd) maxEnd = end;
  }
  for (const hit of song.fxHits ?? []) {
    const end = hit.startBeat + hit.durationBeats;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}
