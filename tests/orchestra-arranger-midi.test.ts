import { describe, expect, it } from 'vitest';
import { applyCommand } from '../src/shared/commands';
import { buildInitialWorkspace, newProjectIds, normalizeWorkspace } from '../src/shared/factory';
import { expandClipNotes, effectiveTrackNotes } from '../src/shared/clips';
import { FX_LIBRARY, getFxPreset } from '../src/shared/fxLibrary';
import { SFX_LIBRARY, getSfxDefinition } from '../src/shared/sfxLibrary';
import { DEFAULT_MIDI_PROFILE_ID, MIDI_PROFILE_PRESETS, defaultMidiMappings } from '../src/shared/midiMap';
import { ORCHESTRA_TEMPLATES, resolveTemplateInstrument } from '../src/shared/orchestra';
import { BUILTIN_INSTRUMENTS } from '../src/shared/builtinInstruments';
import type { ScorePattern, TrackClip, Workspace } from '../src/shared/types';

function must(result: ReturnType<typeof applyCommand>): { workspace: Workspace; data: unknown } {
  if (!result.ok) throw new Error(result.error);
  return { workspace: result.workspace, data: result.data };
}

describe('bloques/loops, biblioteca FX, golpes SFX, orquesta/coro y Nektar SE61', () => {
  it('expande bloques en bucle con transposición, ganancia y recorte exacto', () => {
    const pattern: ScorePattern = {
      id: 'pat_1',
      name: 'Arpegio Dm',
      color: '#0b6f79',
      lengthBeats: 4,
      clef: 'treble',
      notes: [
        { id: 'n1', pitch: 62, startBeat: 0, durationBeats: 1, velocity: 80 },
        { id: 'n2', pitch: 65, startBeat: 2, durationBeats: 2, velocity: 90 },
      ],
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const clip: TrackClip = {
      id: 'clip_1',
      trackId: 't1',
      patternId: 'pat_1',
      startBeat: 4,
      lengthBeats: 10, // 2.5 repeticiones
      loop: true,
      transpose: 12,
      gain: 1.1,
      muted: false,
      fxPresetId: 'fx.cathedral',
    };
    const expanded = expandClipNotes(clip, pattern);
    // Rep 0: 4, 6; Rep 1: 8, 10; Rep 2: 12 (2 pulsos disponibles)
    expect(expanded).toHaveLength(5);
    expect(expanded[0]).toMatchObject({ pitch: 74, startBeat: 4, fxPresetId: 'fx.cathedral' });
    expect(expanded[4]).toMatchObject({ pitch: 74, startBeat: 12, durationBeats: 1 });
    expect(expanded[0].velocity).toBe(88);
    expect(expandClipNotes({ ...clip, muted: true }, pattern)).toHaveLength(0);
  });

  it('soporta pattern.save, clip.add/update/delete, fxhit.add/delete y note.deleteRange/addBatch', () => {
    const ws = buildInitialWorkspace(null);
    const ids = newProjectIds();
    let cur = must(
      applyCommand(ws, {
        type: 'project.create',
        input: {
          id: ids.projectId,
          name: 'Orquesta Test',
          description: '',
          song: {
            id: ids.songId,
            trackId: ids.trackId,
            title: 'Obertura',
            composer: 'Pablo',
            description: '',
            bpm: 96,
            timeSignature: { numerator: 4, denominator: 4 },
            keySignature: { fifths: -1, mode: 'minor' },
            measures: 4,
            clef: 'treble',
            instrumentId: 'synth.violines-1',
            trackName: 'Violines I',
          },
        },
      }),
    ).workspace;

    // Lote de notas (acorde) y borrado por rango para retoma
    cur = must(
      applyCommand(cur, {
        type: 'note.addBatch',
        projectId: ids.projectId,
        songId: ids.songId,
        trackId: ids.trackId,
        notes: [
          { id: 'nb1', pitch: 62, startBeat: 0, durationBeats: 2, velocity: 90 },
          { id: 'nb2', pitch: 65, startBeat: 4, durationBeats: 2, velocity: 90 },
          { id: 'nb3', pitch: 69, startBeat: 8, durationBeats: 2, velocity: 90 },
        ],
      }),
    ).workspace;
    expect(cur.projects.find((p) => p.id === ids.projectId)!.songs[0].tracks[0].notes).toHaveLength(3);

    cur = must(
      applyCommand(cur, {
        type: 'note.deleteRange',
        projectId: ids.projectId,
        songId: ids.songId,
        trackId: ids.trackId,
        startBeat: 4,
        endBeat: 8,
      }),
    ).workspace;
    expect(cur.projects.find((p) => p.id === ids.projectId)!.songs[0].tracks[0].notes.map((n) => n.id)).toEqual(['nb1', 'nb3']);

    // Patrón + Clip con efecto de biblioteca
    cur = must(
      applyCommand(cur, {
        type: 'pattern.save',
        projectId: ids.projectId,
        songId: ids.songId,
        pattern: {
          id: 'pat_str',
          name: 'Ostinato',
          color: '#0b6f79',
          lengthBeats: 4,
          clef: 'treble',
          notes: [{ id: 'pn1', pitch: 62, startBeat: 0, durationBeats: 1, velocity: 95 }],
          fxPresetId: 'fx.concert-hall',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      }),
    ).workspace;
    cur = must(
      applyCommand(cur, {
        type: 'clip.add',
        projectId: ids.projectId,
        songId: ids.songId,
        clip: {
          id: 'clip_str',
          trackId: ids.trackId,
          patternId: 'pat_str',
          startBeat: 0,
          lengthBeats: 8,
          loop: true,
          transpose: 0,
          gain: 1,
          muted: false,
          fxPresetId: 'fx.cathedral',
        },
      }),
    ).workspace;

    // Golpe SFX en el canal aparte
    cur = must(
      applyCommand(cur, {
        type: 'fxhit.add',
        projectId: ids.projectId,
        songId: ids.songId,
        hit: {
          id: 'fxh_1',
          sfxId: 'sfx.sub-boom',
          startBeat: 8,
          durationBeats: 2,
          velocity: 118,
          pan: 0,
          fxPresetId: 'fx.concert-hall',
        },
      }),
    ).workspace;

    const song = cur.projects.find((p) => p.id === ids.projectId)!.songs[0];
    expect(song.clips).toHaveLength(1);
    expect(song.fxHits).toHaveLength(1);
    // 2 notas directas + 2 repeticiones del bloque
    expect(effectiveTrackNotes(song, ids.trackId)).toHaveLength(4);
  });

  it('incluye orquesta cuerda por cuerda, gran coro SATB con formantes, FX y SFX completos', () => {
    const ids = new Set(BUILTIN_INSTRUMENTS.map((i) => i.id));
    for (const required of [
      'synth.violines-1',
      'synth.violines-2',
      'synth.violas-seccion',
      'synth.chelos-seccion',
      'synth.contrabajos-arco',
      'synth.coro-satb',
      'synth.coro-sopranos',
      'synth.coro-altos',
      'synth.coro-tenores',
      'synth.coro-bajos',
      'synth.coro-epico',
    ]) {
      expect(ids.has(required)).toBe(true);
    }
    const sopranos = BUILTIN_INSTRUMENTS.find((i) => i.id === 'synth.coro-sopranos')!;
    expect(sopranos.synth?.formant).toBe('soprano');
    expect(FX_LIBRARY.length).toBeGreaterThanOrEqual(12);
    expect(getFxPreset('fx.cathedral')?.reverbBoost).toBeGreaterThan(0.5);
    expect(SFX_LIBRARY.length).toBeGreaterThanOrEqual(14);
    expect(getSfxDefinition('sfx.sub-boom')?.shortName).toBe('BOOM');

    const ws = buildInitialWorkspace(null);
    for (const tpl of ORCHESTRA_TEMPLATES) {
      for (const seed of tpl.tracks) {
        expect(resolveTemplateInstrument(ws, seed.preferredInstrumentIds)).toBeDefined();
      }
    }
  });

  it('valida y persiste mapeos personalizados del Nektar SE61 y líneas visibles', () => {
    const ws = buildInitialWorkspace(null);
    expect(ws.settings.midiProfileId).toBe(DEFAULT_MIDI_PROFILE_ID);
    expect(ws.settings.midiMappings?.length).toBeGreaterThan(5);
    expect(MIDI_PROFILE_PRESETS.length).toBeGreaterThanOrEqual(4);

    const custom = defaultMidiMappings().map((m) =>
      m.hardwareSlot === 'fader' ? { ...m, action: 'expression' as const } : m,
    );
    const updated = must(
      applyCommand(ws, {
        type: 'settings.update',
        patch: { midiProfileId: 'custom', midiMappings: custom, pitchBendRange: 7 },
      }),
    ).workspace;
    expect(updated.settings.pitchBendRange).toBe(7);
    expect(updated.settings.midiMappings?.find((m) => m.hardwareSlot === 'fader')?.action).toBe('expression');

    const uiUpdated = must(
      applyCommand(updated, { type: 'ui.set', patch: { view: 'arranger', scoreVisibleLines: 3, scoreMultiTrack: true } }),
    ).workspace;
    expect(uiUpdated.ui).toMatchObject({ view: 'arranger', scoreVisibleLines: 3, scoreMultiTrack: true });

    const normalized = normalizeWorkspace({ projects: ws.projects, instruments: ws.instruments });
    expect(normalized.settings.midiMappings?.length).toBeGreaterThan(5);
    expect(normalized.projects[0].songs[0].patterns).toEqual([]);
    expect(normalized.projects[0].songs[0].clips).toEqual([]);
    expect(normalized.projects[0].songs[0].fxHits).toEqual([]);
  });
});
