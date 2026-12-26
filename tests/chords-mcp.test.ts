import { describe, expect, it } from 'vitest';
import { buildChordNotes, parseChordSymbol, parseNoteName, summarizeSongByBar } from '../src/shared/chords';
import { buildInitialWorkspace } from '../src/shared/factory';

describe('Acordes, nombres de nota y resumen para IA (MCP)', () => {
  it('convierte nombres de nota en inglés y español a MIDI exacto', () => {
    expect(parseNoteName('C4')).toBe(60);
    expect(parseNoteName('A4')).toBe(69);
    expect(parseNoteName('F#3')).toBe(54);
    expect(parseNoteName('Bb4')).toBe(70);
    expect(parseNoteName('Re4')).toBe(62);
    expect(parseNoteName('Sib3')).toBe(58);
    expect(() => parseNoteName('X9')).toThrow();
  });

  it('construye voicings de acordes estándar, abiertos, pad, slash y arpegio', () => {
    expect(parseChordSymbol('C', 4, 'close')).toEqual([60, 64, 67]);
    expect(parseChordSymbol('Dm7', 3, 'close')).toEqual([50, 53, 57, 60]);
    expect(parseChordSymbol('D/F#', 4, 'close')[0]).toBe(54);
    const open = parseChordSymbol('Fmaj7', 3, 'open');
    expect(open.length).toBe(4);
    expect(open[open.length - 1] - open[0]).toBeGreaterThan(12);
    const pad = parseChordSymbol('Am', 3, 'pad');
    expect(pad).toEqual([45, 57, 60, 64]);
    const arp = buildChordNotes({ chord: 'Dm', startBeat: 0, durationBeats: 2, octave: 4, voicing: 'arpeggio', arpeggioStepBeats: 0.5 });
    expect(arp.length).toBe(4);
    expect(arp[0].startBeat).toBe(0);
    expect(arp[1].startBeat).toBe(0.5);
  });

  it('resume compás a compás el contenido de una canción para la IA', () => {
    const ws = buildInitialWorkspace(null);
    const song = ws.projects[0].songs[0];
    const overview = summarizeSongByBar(song);
    expect(overview.length).toBeGreaterThanOrEqual(8);
    expect(overview[0].bar).toBe(1);
    expect(overview[0].tracks[0].notes.length).toBeGreaterThan(0);
  });
});
