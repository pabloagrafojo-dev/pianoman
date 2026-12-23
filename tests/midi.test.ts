import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildInitialWorkspace } from '../src/shared/factory';
import { buildSongFromMidi, parseMidiFile, writeMidiFile } from '../src/shared/midiFile';

function ascii(text: string): number[] {
  return [...text].map((c) => c.charCodeAt(0));
}

function vlq(value: number): number[] {
  const out = [value & 0x7f];
  value >>= 7;
  while (value > 0) {
    out.unshift((value & 0x7f) | 0x80);
    value >>= 7;
  }
  return out;
}

describe('archivos MIDI', () => {
  it('exporta una canción y la vuelve a leer conservando notas, tempo, compás y tonalidad', () => {
    const ws = buildInitialWorkspace(null);
    const song = ws.projects[0].songs[0];
    const bytes = writeMidiFile(song, ws.instruments);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    expect(bytes[8] * 256 + bytes[9]).toBe(1); // formato 1
    const parsed = parseMidiFile(bytes);
    expect(parsed.ppqn).toBe(480);
    expect(parsed.bpm).toBe(song.bpm);
    expect(parsed.timeSignature).toEqual(song.timeSignature);
    expect(parsed.keySignature).toEqual(song.keySignature);
    expect(parsed.tracks).toHaveLength(song.tracks.length);
    const totalSongNotes = song.tracks.reduce((n, t) => n + t.notes.length, 0);
    const totalParsedNotes = parsed.tracks.reduce((n, t) => n + t.notes.length, 0);
    expect(totalParsedNotes).toBe(totalSongNotes);
    const firstTrackNotes = parsed.tracks[0].notes;
    expect(firstTrackNotes.length).toBe(song.tracks[0].notes.length);
    for (let i = 0; i < Math.min(12, firstTrackNotes.length); i++) {
      expect(firstTrackNotes[i].pitch).toBe(song.tracks[0].notes[i].pitch);
      expect(firstTrackNotes[i].velocity).toBe(song.tracks[0].notes[i].velocity);
      // La cuantización a ticks de 480 PPQN admite 1/480 de pulso de diferencia.
      expect(Math.abs(firstTrackNotes[i].startBeat - song.tracks[0].notes[i].startBeat)).toBeLessThan(0.005);
    }
    const built = buildSongFromMidi(parsed, { title: 'Reimportada' });
    expect(built.tracks.length).toBe(song.tracks.length);
    expect(built.bpm).toBe(song.bpm);
    expect(built.tracks[0].name).toContain('Piano');
    expect(built.measures).toBeGreaterThanOrEqual(song.measures);
  });

  it('lee un MIDI formato 0 con running status, notas solapadas y cambios de programa', () => {
    const events: number[] = [];
    const push = (delta: number, data: number[]) => events.push(...vlq(delta), ...data);
    // Channel 0, programa 80 (lead synth), dos notas C4 y E4 con running status en los note-on.
    push(0, [0xc0, 80]);
    push(0, [0x90, 60, 96]);
    push(0, [64, 90]); // running status: note-on E4
    push(480, [60, 0]); // running status: note-on C4 velocity 0 -> note-off
    push(0, [0x80, 64, 64]);
    events.push(0, 0xff, 0x2f, 0x00);
    const track = new Uint8Array(8 + events.length);
    track.set(ascii('MTrk'), 0);
    new DataView(track.buffer).setUint32(4, events.length, false);
    track.set(events, 8);
    const header = new Uint8Array(14);
    header.set(ascii('MThd'), 0);
    const hv = new DataView(header.buffer);
    hv.setUint32(4, 6, false);
    hv.setUint16(8, 0, false);
    hv.setUint16(10, 1, false);
    hv.setUint16(12, 480, false);
    const out = new Uint8Array(14 + track.length);
    out.set(header, 0);
    out.set(track, 14);
    const parsed = parseMidiFile(out);
    expect(parsed.bpm).toBe(120);
    expect(parsed.tracks).toHaveLength(1);
    expect(parsed.tracks[0].program).toBe(80);
    expect(parsed.tracks[0].notes).toHaveLength(2);
    const c4 = parsed.tracks[0].notes.find((n) => n.pitch === 60)!;
    const e4 = parsed.tracks[0].notes.find((n) => n.pitch === 64)!;
    expect(c4).toMatchObject({ startBeat: 0, durationBeats: 1, velocity: 96 });
    expect(e4).toMatchObject({ startBeat: 0, durationBeats: 1, velocity: 90 });
  });

  it('rechaza archivos vacíos o que no son MIDI', () => {
    expect(() => parseMidiFile(new Uint8Array([]))).toThrow(/MIDI/);
    expect(() => parseMidiFile(new Uint8Array(32))).toThrow(/MIDI/);
    const headerOnly = new Uint8Array(14);
    headerOnly.set(ascii('MThd'), 0);
    expect(() => parseMidiFile(headerOnly)).toThrow(/MIDI/);
  });

  it('incluye siempre notas y pistas válidas al construir una canción desde MIDI', () => {
    const ws = buildInitialWorkspace(null);
    const song = ws.projects[0].songs[0];
    const parsed = parseMidiFile(writeMidiFile(song, ws.instruments));
    const built = buildSongFromMidi(parsed, { title: 'Tema importado', resolveInstrument: () => 'synth.gran-piano', songId: 'song_import' });
    expect(built.id).toBe('song_import');
    expect(built.title).toBe('Tema importado');
    expect(built.tracks.every((t) => t.instrumentId === 'synth.gran-piano')).toBe(true);
    expect(built.tracks.every((t) => t.notes.length > 0)).toBe(true);
    const sf2Path = path.resolve(process.cwd(), 'resources/soundfonts/GeneralUserGSv1.471.sf2');
    if (existsSync(sf2Path)) {
      const bank = parseMidiFile(writeMidiFile(song, ws.instruments));
      const resolved = buildSongFromMidi(bank, { title: 'Con SF2', resolveInstrument: () => 'sf2.generaluser.grand' });
      expect(resolved.tracks[0].instrumentId).toBe('sf2.generaluser.grand');
    }
    void readFileSync;
  });

  it('escribe y lee chunks MTrk impares sin relleno no estándar', () => {
    const ws = buildInitialWorkspace(null);
    const bytes = writeMidiFile(ws.projects[0].songs[0], ws.instruments);
    const view = new DataView(bytes.buffer);
    let pos = 14;
    let chunks = 0;
    let oddTracks = 0;
    while (pos + 8 <= bytes.length) {
      expect(String.fromCharCode(...bytes.slice(pos, pos + 4))).toBe('MTrk');
      const len = view.getUint32(pos + 4, false);
      if ((len & 1) === 1) oddTracks++;
      pos += 8 + len;
      chunks++;
    }
    expect(pos).toBe(bytes.length);
    expect(oddTracks).toBeGreaterThan(0);
    expect(chunks).toBeGreaterThan(1);
    expect(() => parseMidiFile(bytes)).not.toThrow();
  });

  it('rechaza exportar más de 15 pistas melódicas MIDI', () => {
    const ws = buildInitialWorkspace(null);
    const song = ws.projects[0].songs[0];
    const many = { ...song, tracks: Array.from({ length: 16 }, (_, i) => ({ ...song.tracks[0], id: `t_${i}`, name: `Pista ${i}` })) };
    expect(() => writeMidiFile(many, ws.instruments)).toThrow(/15 pistas/);
  });

  it('rechaza una importación que supera los 512 compases o 50.000 notas', () => {
    const ws = buildInitialWorkspace(null);
    const parsed = parseMidiFile(writeMidiFile(ws.projects[0].songs[0], ws.instruments));
    const longNote = { ...parsed.tracks[0].notes[0], startBeat: 100_000, durationBeats: 1 };
    const longParsed = { ...parsed, tracks: [{ ...parsed.tracks[0], notes: [longNote] }] };
    expect(() => buildSongFromMidi(longParsed, { title: 'Demasiado largo' })).toThrow(/512/);
    const note = parsed.tracks[0].notes[0];
    const denseParsed = { ...parsed, tracks: [{ ...parsed.tracks[0], notes: Array.from({ length: 50_001 }, (_, i) => ({ ...note, id: `n_${i}` })) }] };
    expect(() => buildSongFromMidi(denseParsed, { title: 'Demasiada densidad' })).toThrow(/50\.000/);
  });
});
