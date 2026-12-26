import { describe, expect, it } from 'vitest';
import type { Instrument, SongTrack } from '../src/shared/types';
import { BUILTIN_INSTRUMENTS } from '../src/shared/builtinInstruments';
import {
  CHAIR_ROLES,
  audioQuality,
  bestInstrumentForRole,
  chairRole,
  existingChairCount,
  sectionOfInstrument,
  sortByQuality,
  soundingSummary,
} from '../src/shared/ensemble';

function sf2(id: string, name: string, category: string, program: number, fileName: string, origin: 'bundled' | 'user'): Instrument {
  return {
    id, name, category, description: '', source: 'sf2', favorite: false, builtin: origin === 'bundled', tags: [],
    sf2: { fileName, presetIndex: 0, bank: 0, program, origin }, createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function track(id: string, name: string, instrumentId: string, extra: Partial<SongTrack> = {}): SongTrack {
  return {
    id, name, instrumentId, color: '#000000', clef: 'treble', volume: 0.8, pan: 0, muted: false, solo: false,
    reverbSend: 0, delaySend: 0, chorusSend: 0, notes: [], ...extra,
  };
}

const steinway = sf2('sf2.steinway.grand', 'Piano Steinway D', 'Teclados', 0, 'SteinwayD-Splendid.sf2', 'bundled');
const guViolin = sf2('sf2.generaluser.violin', 'Violín Solista', 'Cuerdas frotadas', 40, 'GeneralUserGSv1.471.sf2', 'bundled');
const hqViolin = sf2('sf2.user.violin', 'Violin', 'Cuerdas frotadas', 40, 'musescore-general-abcd1234.sf2', 'user');
const guGrand = sf2('sf2.generaluser.grand', 'Piano clásico', 'Teclados', 0, 'GeneralUserGSv1.471.sf2', 'bundled');
const synths = BUILTIN_INSTRUMENTS;

describe('orquesta del director', () => {
  it('clasifica la calidad: concierto > banco HQ > muestreado > síntesis', () => {
    const synthViolins = synths.find((i) => i.id === 'synth.violines-1')!;
    const scores = [steinway, hqViolin, guViolin, synthViolins].map((i) => audioQuality(i).score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(new Set(scores).size).toBe(4);
    expect(sortByQuality([synthViolins, guViolin, hqViolin])[0]).toBe(hqViolin);
  });

  it('cada atril recibe el mejor sonido disponible', () => {
    const violins = chairRole('violins-1')!;
    expect(bestInstrumentForRole({ instruments: synths }, violins)?.id).toBe('synth.violines-1');
    expect(bestInstrumentForRole({ instruments: [...synths, guViolin] }, violins)?.id).toBe(guViolin.id);
    expect(bestInstrumentForRole({ instruments: [...synths, guViolin, hqViolin] }, violins)?.id).toBe(hqViolin.id);
    expect(bestInstrumentForRole({ instruments: [guGrand, steinway, ...synths] }, chairRole('piano')!)?.id).toBe(steinway.id);
    expect(bestInstrumentForRole({ instruments: [] }, violins)).toBeNull();
  });

  it('sitúa cada sonido en su familia y los atriles tienen ids únicos', () => {
    expect(sectionOfInstrument(guViolin)).toBe('strings');
    expect(sectionOfInstrument(steinway)).toBe('keys');
    expect(sectionOfInstrument(synths.find((i) => i.id === 'synth.coro-sopranos'))).toBe('choir');
    expect(new Set(CHAIR_ROLES.map((r) => r.id)).size).toBe(CHAIR_ROLES.length);
  });

  it('cuenta atriles existentes y resume quién suena', () => {
    const flutes = chairRole('flutes')!;
    const tracks = [track('a', 'Flautas', 'x'), track('b', 'Flautas 2', 'x'), track('c', 'Flautas dulces', 'x')];
    expect(existingChairCount({ tracks }, flutes)).toBe(2);

    const ws = { instruments: [guViolin, steinway] };
    const song = { tracks: [track('v1', 'Violines I', guViolin.id), track('v2', 'Violines II', guViolin.id), track('p', 'Piano', steinway.id)] };
    expect(soundingSummary(ws, song)).toBe('Tutti');
    song.tracks[0].solo = true;
    song.tracks[1].solo = true;
    expect(soundingSummary(ws, song)).toBe('Cuerdas');
    song.tracks[1].solo = false;
    expect(soundingSummary(ws, song)).toBe('Violines I');
    song.tracks.forEach((t) => { t.solo = false; t.muted = true; });
    expect(soundingSummary(ws, song)).toBe('Silencio');
  });
});
