import { describe, expect, it } from 'vitest';
import { applyCommand } from '../src/shared/commands';
import { buildInitialWorkspace, normalizeWorkspace, newProjectIds } from '../src/shared/factory';
import { totalBeats } from '../src/shared/music';
import { expandClipNotes } from '../src/shared/clips';
import type { Note, ScorePattern, TrackClip, Workspace } from '../src/shared/types';

function must(result: ReturnType<typeof applyCommand>): { workspace: Workspace; data: unknown } {
  if (!result.ok) throw new Error(result.error);
  return { workspace: result.workspace, data: result.data };
}

function createProject(ws = buildInitialWorkspace(null)): { ws: Workspace; ids: { projectId: string; songId: string; trackId: string } } {
  const ids = newProjectIds();
  const { workspace } = must(
    applyCommand(ws, {
      type: 'project.create',
      input: {
        id: ids.projectId,
        name: 'Proyecto de prueba',
        description: 'Sala pequeña',
        song: {
          id: ids.songId,
          trackId: ids.trackId,
          title: 'Tema de prueba',
          composer: 'Vitest',
          description: '',
          bpm: 92,
          timeSignature: { numerator: 4, denominator: 4 },
          keySignature: { fifths: 0, mode: 'major' },
          measures: 4,
          clef: 'treble',
          instrumentId: 'synth.gran-piano',
          trackName: 'Piano',
        },
      },
    }),
  );
  return { ws: workspace, ids };
}

function addNote(ws: Workspace, ids: { projectId: string; songId: string; trackId: string }, note: Partial<Note> = {}): Note {
  const full: Note = { id: 'n_test_1', pitch: 64, startBeat: 1, durationBeats: 1, velocity: 90, ...note };
  must(applyCommand(ws, { type: 'note.add', ...ids, note: full }));
  return full;
}

describe('comandos del workspace', () => {
  it('crea un proyecto completo y lo deja activo en el estudio', () => {
    const { ws, ids } = createProject();
    expect(ws.projects).toHaveLength(2);
    expect(ws.ui).toMatchObject({ activeProjectId: ids.projectId, activeSongId: ids.songId, activeTrackId: ids.trackId, view: 'studio' });
    const project = ws.projects.find((p) => p.id === ids.projectId)!;
    expect(project.songs[0].title).toBe('Tema de prueba');
    expect(project.songs[0].tracks[0].clef).toBe('treble');
    expect(project.songs[0].fx.reverbTime).toBeGreaterThan(0);
  });

  it('añade notas, crece en compases y es idempotente', () => {
    const { ws, ids } = createProject();
    const note = addNote(ws, ids, { startBeat: 14, durationBeats: 3 });
    const added = applyCommand(ws, { type: 'note.add', ...ids, note });
    expect(added.ok).toBe(true);
    const withNote = must(added).workspace;
    const project = withNote.projects.find((p) => p.id === ids.projectId)!;
    const song = project.songs[0];
    expect(song.measures).toBeGreaterThanOrEqual(5);
    expect(song.tracks[0].notes).toHaveLength(1);
    const again = must(applyCommand(withNote, { type: 'note.add', ...ids, note })).data as { created: boolean; note: Note };
    expect(again.created).toBe(false);
    expect(totalBeats(song)).toBe(20);
  });

  it('actualiza y elimina notas, también de forma idempotente al eliminar', () => {
    const { ws, ids } = createProject();
    const note = addNote(ws, ids);
    const withNote = must(applyCommand(ws, { type: 'note.add', ...ids, note })).workspace;
    const moved = must(
      applyCommand(withNote, { type: 'note.update', ...ids, noteId: note.id, patch: { pitch: 67, durationBeats: 2, velocity: 110 } }),
    ).workspace;
    const updated = moved.projects.find((p) => p.id === ids.projectId)!.songs[0].tracks[0].notes[0];
    expect(updated).toMatchObject({ pitch: 67, durationBeats: 2, velocity: 110, startBeat: 1 });
    const deleted = must(applyCommand(moved, { type: 'note.delete', ...ids, noteId: note.id }));
    expect((deleted.data as { deleted: boolean }).deleted).toBe(true);
    const again = must(applyCommand(deleted.workspace, { type: 'note.delete', ...ids, noteId: note.id }));
    expect((again.data as { deleted: boolean }).deleted).toBe(false);
  });

  it('rechaza datos inválidos sin modificar el workspace original', () => {
    const { ws, ids } = createProject();
    const before = JSON.stringify(ws);
    const badPitch = applyCommand(ws, { type: 'note.add', ...ids, note: { id: 'n_bad', pitch: 128, startBeat: 0, durationBeats: 1, velocity: 90 } });
    expect(badPitch.ok).toBe(false);
    if (!badPitch.ok) expect(badPitch.error).toMatch(/altura/i);
    const badVelocity = applyCommand(ws, { type: 'note.update', ...ids, noteId: 'no_existe', patch: { velocity: 200 } });
    expect(badVelocity.ok).toBe(false);
    const badTime = applyCommand(ws, { type: 'song.update', projectId: ids.projectId, songId: ids.songId, patch: { timeSignature: { numerator: 4, denominator: 5 } } });
    expect(badTime.ok).toBe(false);
    const badEdit = applyCommand(ws, { type: 'settings.update', patch: { masterVolume: 4 } });
    expect(badEdit.ok).toBe(false);
    expect(JSON.stringify(ws)).toBe(before);
  });

  it('protege la última pista y la última canción', () => {
    const { ws, ids } = createProject();
    expect(applyCommand(ws, { type: 'track.delete', ...ids, trackId: ids.trackId }).ok).toBe(false);
    expect(applyCommand(ws, { type: 'song.delete', projectId: ids.projectId, songId: ids.songId }).ok).toBe(false);
  });

  it('crea pistas y cues, y autoguarda los cambios de efectos', () => {
    const { ws, ids } = createProject();
    const trackId = 'track_test_2';
    const withTrack = must(
      applyCommand(ws, {
        type: 'track.create',
        ...ids,
        input: { id: trackId, name: 'Cuerdas', instrumentId: 'synth.cuerdas', clef: 'bass' },
      }),
    ).workspace;
    const song = withTrack.projects.find((p) => p.id === ids.projectId)!.songs[0];
    expect(song.tracks).toHaveLength(2);
    expect(song.tracks[1].clef).toBe('bass');
    const withCue = must(
      applyCommand(withTrack, {
        type: 'cue.add',
        projectId: ids.projectId,
        songId: ids.songId,
        cue: { id: 'cue_test', beat: 8, label: 'Entra la cuerda', note: 'Muy piano' },
      }),
    ).workspace;
    expect(withCue.projects.find((p) => p.id === ids.projectId)!.songs[0].cues).toHaveLength(1);
    const withFx = must(
      applyCommand(withCue, { type: 'fx.update', projectId: ids.projectId, songId: ids.songId, patch: { reverbMix: 0.5, delayTime: 0.5 } }),
    ).workspace;
    expect(withFx.projects.find((p) => p.id === ids.projectId)!.songs[0].fx).toMatchObject({ reverbMix: 0.5, delayTime: 0.5 });
    expect(applyCommand(withFx, { type: 'fx.update', projectId: ids.projectId, songId: ids.songId, patch: { reverbMix: 4 } }).ok).toBe(false);
  });

  it('duplica instrumentos, restaura sintetizadores y no deja borrar los incluidos', () => {
    const ws = buildInitialWorkspace(null);
    const duplicated = must(applyCommand(ws, { type: 'instrument.duplicate', instrumentId: 'synth.celesta', newId: 'inst_copy' }));
    const copy = duplicated.workspace.instruments.find((i) => i.id === 'inst_copy')!;
    expect(copy.builtin).toBe(false);
    expect(copy.synth?.fmIndex).toBe(ws.instruments.find((i) => i.id === 'synth.celesta')!.synth?.fmIndex);
    const edited = must(
      applyCommand(duplicated.workspace, { type: 'instrument.update', instrumentId: 'inst_copy', patch: { synth: { cutoff: 900 } } }),
    ).workspace;
    expect(edited.instruments.find((i) => i.id === 'inst_copy')!.synth!.cutoff).toBe(900);
    expect(applyCommand(edited, { type: 'instrument.update', instrumentId: 'inst_copy', patch: { synth: { cutoff: 99999 } } }).ok).toBe(false);
    expect(applyCommand(edited, { type: 'instrument.delete', instrumentId: 'synth.gran-piano' }).ok).toBe(false);
    const reset = must(applyCommand(edited, { type: 'instrument.reset', instrumentId: 'synth.celesta' })).workspace;
    expect(reset.instruments.find((i) => i.id === 'synth.celesta')!.synth!.cutoff).not.toBe(900);
  });

  it('cambia pista activa y bucle con validación', () => {
    const { ws, ids } = createProject();
    const changed = must(applyCommand(ws, { type: 'ui.set', patch: { loopEnabled: true, loopStartBar: 2, loopEndBar: 4 } })).workspace;
    expect(changed.ui).toMatchObject({ loopEnabled: true, loopStartBar: 2, loopEndBar: 4 });
    expect(applyCommand(ws, { type: 'ui.set', patch: { loopStartBar: 4, loopEndBar: 2 } }).ok).toBe(false);
    expect(applyCommand(ws, { type: 'ui.set', patch: { activeTrackId: 'no_existe' } }).ok).toBe(false);
    const cleared = must(applyCommand(ws, { type: 'ui.set', patch: { view: 'hub' } })).workspace;
    expect(cleared.ui.activeProjectId).toBe(ids.projectId);
  });

  it('normaliza un workspace incompleto sin perder proyectos', () => {
    const ws = buildInitialWorkspace(null);
    const normalized = normalizeWorkspace({ projects: ws.projects, instruments: ws.instruments, settings: { theme: 'dark', masterVolume: 9 } });
    expect(normalized.projects).toHaveLength(1);
    expect(normalized.settings.masterVolume).toBe(1);
    expect(normalized.instruments.some((i) => i.id === 'synth.gran-piano')).toBe(true);
  });

  it('mantiene el orden de canciones con song.reorder', () => {
    const { ws: first, ids } = createProject();
    const second = must(
      applyCommand(first, {
        type: 'song.create',
        projectId: ids.projectId,
        input: {
          id: 'song_test_2', trackId: 'track_test_3', title: 'Segunda', composer: '', description: '', bpm: 100,
          timeSignature: { numerator: 3, denominator: 4 }, keySignature: { fifths: -2, mode: 'major' }, measures: 6, clef: 'treble',
          instrumentId: 'synth.pad-neon', trackName: 'Pad',
        },
      }),
    ).workspace;
    const project = second.projects.find((p) => p.id === ids.projectId)!;
    const idsOrder = [project.songs[1].id, project.songs[0].id];
    const reordered = must(applyCommand(second, { type: 'song.reorder', projectId: ids.projectId, ids: idsOrder })).workspace;
    expect(reordered.projects.find((p) => p.id === ids.projectId)!.songs.map((s) => s.id)).toEqual(idsOrder);
    expect(applyCommand(second, { type: 'song.reorder', projectId: ids.projectId, ids: ['x', 'y'] }).ok).toBe(false);
  });

  it('normaliza sin perder masterVolume 0 ni los mapeos MIDI vacíos explícitos', () => {
    const ws = buildInitialWorkspace(null);
    const normalized = normalizeWorkspace({
      ...ws,
      settings: { ...ws.settings, masterVolume: 0, midiMappings: [], midiProfileId: 'custom' },
    });
    expect(normalized.settings.masterVolume).toBe(0);
    expect(normalized.settings.midiMappings).toEqual([]);
  });

  it('limita el bucle explícito a los compases de la canción activa', () => {
    const { ws, ids } = createProject();
    const song = ws.projects.find((p) => p.id === ids.projectId)!.songs[0];
    expect(song.measures).toBe(4);
    const applied = must(applyCommand(ws, { type: 'ui.set', patch: { loopEnabled: true, loopStartBar: 3, loopEndBar: 512 } }));
    expect(applied.workspace.ui.loopEndBar).toBe(4);
    expect(applied.workspace.ui.loopStartBar).toBe(3);
  });

  it('ignora notas de un bloque con ganancia cero y rechaza expansiones gigantes', () => {
    const note = { id: 'pn', pitch: 60, startBeat: 0, durationBeats: 0.1, velocity: 100 };
    const pattern = {
      id: 'pat', name: 'Test', color: '#0b6f79', lengthBeats: 0.25, clef: 'treble', notes: [note], createdAt: '',
    } as ScorePattern;
    const clip = {
      id: 'clip', trackId: 't', patternId: 'pat', startBeat: 0, lengthBeats: 1, loop: true, transpose: 0, gain: 0, muted: false,
    } as TrackClip;
    expect(expandClipNotes(clip, pattern)).toEqual([]);
    const giant = {
      ...pattern,
      notes: Array.from({ length: 5000 }, (_, i) => ({ ...note, id: `pn_${i}` })),
    } as ScorePattern;
    expect(() => expandClipNotes({ ...clip, gain: 1, lengthBeats: 1024 }, giant)).toThrow(/50\.000/);
  });
});
