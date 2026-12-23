import { describe, expect, it } from 'vitest';
import {
  beatFromBar,
  beatsPerBar,
  barBeat,
  diatonicStepToMidi,
  durationLabel,
  keyName,
  keySignaturePitchClasses,
  midiToName,
  quantize,
  quantizeGrid,
  spellPitch,
  totalBeats,
} from '../src/shared/music';
import { buildInitialWorkspace } from '../src/shared/factory';

describe('teoría musical y transporte', () => {
  it('nombra notas y calcula posiciones de compás', () => {
    expect(midiToName(60)).toBe('C4');
    expect(midiToName(70, true)).toBe('B♭4');
    expect(beatsPerBar({ numerator: 6, denominator: 8 })).toBe(3);
    expect(barBeat(0, { numerator: 4, denominator: 4 })).toMatchObject({ bar: 1, beat: 1 });
    expect(barBeat(5.5, { numerator: 4, denominator: 4 })).toMatchObject({ bar: 2, beat: 2 });
    expect(barBeat(3, { numerator: 6, denominator: 8 })).toMatchObject({ bar: 2, beat: 1 });
    expect(beatFromBar(3, { numerator: 4, denominator: 4 }, 2)).toBe(9);
    expect(beatFromBar(2, { numerator: 6, denominator: 8 })).toBe(3);
  });

  it('deletrea según la armadura y respeta la escala', () => {
    const dMinor = { fifths: -1, mode: 'minor' as const };
    expect(keyName(dMinor)).toBe('Re menor · 1 ♭');
    expect(spellPitch(70, dMinor)).toMatchObject({ letter: 'B', accidental: -1, octave: 4 });
    expect(spellPitch(61, dMinor)).toMatchObject({ accidental: 1 });
    expect(spellPitch(66, { fifths: 2, mode: 'major' })).toMatchObject({ letter: 'F', accidental: 1 });
    expect(keySignaturePitchClasses(dMinor)).toEqual([0, 2, 4, 5, 7, 9, 10]);
    expect(diatonicStepToMidi(35, dMinor)).toBe(60);
    expect(diatonicStepToMidi(41, dMinor)).toBe(70);
  });

  it('cuantiza a la rejilla solicitada', () => {
    expect(quantizeGrid('1/16')).toBe(0.25);
    expect(quantizeGrid('off')).toBe(0);
    expect(quantize(1.12, 0.25, 'round')).toBe(1);
    expect(quantize(1.12, 0.25, 'floor')).toBe(1);
    expect(quantize(1.26, 0.25, 'floor')).toBe(1.25);
    expect(quantize(1.26, 0, 'round')).toBe(1.26);
  });

  it('etiqueta figuras y calcula la duración total', () => {
    expect(durationLabel(1)).toBe('Negra');
    expect(durationLabel(1.5)).toBe('Negra con puntillo');
    expect(durationLabel(0.75)).toBe('Corchea con puntillo');
    expect(durationLabel(0.125)).toBe('Fusa');
    const ws = buildInitialWorkspace(null);
    const song = ws.projects[0].songs[0];
    expect(totalBeats(song)).toBeGreaterThanOrEqual(64);
    expect(song.tracks[0].notes.length).toBeGreaterThan(70);
  });
});
