import type { Instrument, Project, Song, SongTrack, Workspace } from '../../shared/types';
import { totalBeats, songStats, formatSeconds } from '../../shared/music';
import { getBuiltinInstrument } from '../../shared/builtinInstruments';

export function activeProject(ws: Workspace): Project | null {
  return ws.projects.find((p) => p.id === ws.ui.activeProjectId) ?? null;
}

export function activeSong(ws: Workspace): Song | null {
  const project = activeProject(ws);
  return project?.songs.find((s) => s.id === ws.ui.activeSongId) ?? null;
}

export function activeTrack(ws: Workspace): SongTrack | null {
  const song = activeSong(ws);
  return song?.tracks.find((t) => t.id === ws.ui.activeTrackId) ?? null;
}

export function findInstrument(ws: Workspace, id: string | undefined | null): Instrument {
  return ws.instruments.find((i) => i.id === id) ?? getBuiltinInstrument('synth.gran-piano')!;
}

export function songSummary(song: Song): { seconds: number; noteCount: number; bars: number } {
  const stats = songStats(song);
  return { seconds: stats.seconds, noteCount: stats.noteCount, bars: Math.max(song.measures, stats.barCount) };
}

export function formatDuration(seconds: number): string {
  return formatSeconds(seconds);
}

export function fmtBeats(beats: number): string {
  return `${Number(beats.toFixed(3))}`;
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function beatPercent(beat: number, song: Song): number {
  const total = Math.max(0.001, totalBeats(song));
  return Math.max(0, Math.min(100, (beat / total) * 100));
}

export function daysLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(date);
}

export function categoryIconName(category: string): string {
  switch (category) {
    case 'Teclados': return 'piano';
    case 'Cuerdas frotadas': return 'strings';
    case 'Guitarras y pulsadas': return 'guitar';
    case 'Vientos madera': return 'wind';
    case 'Vientos metal': return 'brass';
    case 'Bajos': return 'bass';
    case 'Sintetizadores': return 'synth';
    case 'Voces': return 'voice';
    case 'Percusión': return 'percussion';
    case 'Efectos': return 'effects';
    default: return 'sample';
  }
}

export function clampNum(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
