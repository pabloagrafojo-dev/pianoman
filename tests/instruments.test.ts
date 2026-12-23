import { describe, expect, it } from 'vitest';
import type { Instrument, Workspace } from '../src/shared/types';
import { INSTRUMENT_CATEGORIES, builtinInstrumentCopies } from '../src/shared/builtinInstruments';
import {
  DEFAULT_INSTRUMENT_ID,
  LEGACY_DEFAULT_INSTRUMENT_ID,
  buildInitialWorkspace,
  getDefaultInstrument,
  instrumentsByFamily,
  migrateDefaultPianoToSteinway,
  normalizeWorkspace,
} from '../src/shared/factory';
import { categoryForGmProgram, gmProgramForInstrument } from '../src/shared/gm';

describe('biblioteca de instrumentos · familias, valores por defecto y migración', () => {
  const builtins = builtinInstrumentCopies();
  const byId = (id: string) => builtins.find((i) => i.id === id)!;

  it('clasifica los sintetizadores en familias coherentes y sin categorías vacías', () => {
    expect(new Set(INSTRUMENT_CATEGORIES).size).toBe(INSTRUMENT_CATEGORIES.length);
    for (const instrument of builtins) {
      expect(INSTRUMENT_CATEGORIES).toContain(instrument.category);
    }
    expect(byId('synth.gran-piano').category).toBe('Teclados');
    expect(byId('synth.cuerdas').category).toBe('Cuerdas frotadas');
    expect(byId('synth.guitarra-nylon').category).toBe('Guitarras y pulsadas');
    expect(byId('synth.arpa').category).toBe('Guitarras y pulsadas');
    expect(byId('synth.flauta').category).toBe('Vientos madera');
    expect(byId('synth.trompeta').category).toBe('Vientos metal');
    expect(byId('synth.voz-cristal').category).toBe('Sintetizadores');
  });

  it('ordena por familia, con los favoritos primero dentro de cada una', () => {
    const groups = instrumentsByFamily(builtins);
    const order = groups.map((g) => g.category);
    const rank = (category: string) => INSTRUMENT_CATEGORIES.indexOf(category);
    expect(order).toEqual([...order].sort((a, b) => rank(a) - rank(b)));
    expect(order.indexOf('Cuerdas frotadas')).toBeLessThan(order.indexOf('Guitarras y pulsadas'));
    expect(order.indexOf('Vientos madera')).toBeLessThan(order.indexOf('Vientos metal'));
    for (const group of groups) {
      const favorites = group.instruments.map((i) => Number(Boolean(i.favorite)));
      expect(favorites).toEqual([...favorites].sort((a, b) => b - a));
    }
  });

  it('reconoce por GM guitarras, cuerdas frotadas, maderas, metales, efectos y percusión', () => {
    expect(categoryForGmProgram(0)).toBe('Teclados');
    expect(categoryForGmProgram(24)).toBe('Guitarras y pulsadas');
    expect(categoryForGmProgram(40)).toBe('Cuerdas frotadas');
    expect(categoryForGmProgram(46)).toBe('Guitarras y pulsadas');
    expect(categoryForGmProgram(47)).toBe('Percusión');
    expect(categoryForGmProgram(56)).toBe('Vientos metal');
    expect(categoryForGmProgram(64)).toBe('Vientos madera');
    expect(categoryForGmProgram(80)).toBe('Sintetizadores');
    expect(categoryForGmProgram(98)).toBe('Efectos');
    expect(categoryForGmProgram(104)).toBe('Guitarras y pulsadas');
    expect(categoryForGmProgram(108)).toBe('Percusión');
    expect(categoryForGmProgram(110)).toBe('Cuerdas frotadas');
    expect(categoryForGmProgram(120)).toBe('Efectos');
  });

  it('exporta a MIDI el programa GM real de cada sintetizador, no el índice del seed', () => {
    expect(gmProgramForInstrument(byId('synth.cuerdas'))).toBe(48);
    expect(gmProgramForInstrument(byId('synth.guitarra-nylon'))).toBe(24);
    expect(gmProgramForInstrument(byId('synth.trompeta'))).toBe(56);
    expect(gmProgramForInstrument(byId('synth.clarinete'))).toBe(71);
    expect(byId('synth.cuerdas').gmProgram).toBe(48);
  });

  it('elige Piano Steinway D como predeterminado y recurre a los pianos anteriores si falta', () => {
    const withoutBank = buildInitialWorkspace(null);
    expect(getDefaultInstrument(withoutBank)?.id).toBe('synth.gran-piano');

    const withPiano: Workspace = buildInitialWorkspace(null);
    const fakeGrand: Instrument = {
      ...withPiano.instruments[0],
      id: DEFAULT_INSTRUMENT_ID,
      name: 'Piano Steinway D',
      category: 'Teclados',
      source: 'sf2',
      sf2: { fileName: 'GeneralUserGSv1.471.sf2', presetIndex: 0, bank: 0, program: 0, origin: 'bundled' },
    };
    withPiano.instruments.unshift(fakeGrand);
    expect(getDefaultInstrument(withPiano)?.id).toBe(DEFAULT_INSTRUMENT_ID);

    const withLegacy: Workspace = buildInitialWorkspace(null);
    withLegacy.instruments.unshift({ ...fakeGrand, id: LEGACY_DEFAULT_INSTRUMENT_ID, name: 'Piano clásico' });
    expect(getDefaultInstrument(withLegacy)?.id).toBe(LEGACY_DEFAULT_INSTRUMENT_ID);
  });

  it('migra una sola vez las pistas del antiguo piano por defecto al Steinway D', () => {
    const ws = buildInitialWorkspace(null);
    const song = ws.projects[0].songs[0];
    song.tracks[0].instrumentId = LEGACY_DEFAULT_INSTRUMENT_ID;
    const stringsBefore = song.tracks[1].instrumentId;
    const steinway: Instrument = {
      ...ws.instruments[0],
      id: DEFAULT_INSTRUMENT_ID,
      name: 'Piano Steinway D',
      category: 'Teclados',
      source: 'sf2',
      favorite: true,
      sf2: { fileName: 'SteinwayD-Splendid.sf2', presetIndex: 0, bank: 0, program: 0, origin: 'bundled' },
    };
    expect(migrateDefaultPianoToSteinway(ws, [steinway])).toBe(true);
    expect(ws.instruments.some((i) => i.id === DEFAULT_INSTRUMENT_ID)).toBe(true);
    expect(song.tracks[0].instrumentId).toBe(DEFAULT_INSTRUMENT_ID);
    expect(song.tracks[1].instrumentId).toBe(stringsBefore);
    expect(ws.settings.pianoMigration).toBe(1);
    expect(migrateDefaultPianoToSteinway(ws, [steinway])).toBe(false);
  });

  it('migra familias y nombre antiguos al normalizar un workspace guardado', () => {
    const ws = buildInitialWorkspace(null);
    const strings = ws.instruments.find((i) => i.id === 'synth.cuerdas')!;
    strings.category = 'Cuerdas';
    strings.name = 'Mi sección de cuerda';
    const nylon = ws.instruments.find((i) => i.id === 'synth.guitarra-nylon')!;
    nylon.category = 'Cuerdas';
    const trumpet = ws.instruments.find((i) => i.id === 'synth.trompeta')!;
    trumpet.category = 'Vientos';
    const customGuitar: Instrument = {
      ...ws.instruments.find((i) => i.id === 'synth.guitarra-nylon')!,
      id: 'synth.mi_guitarra_copia',
      builtin: false,
      name: 'Guitarra propia',
      category: 'Cuerdas',
      tags: ['guitarra', 'copia'],
    };
    ws.instruments.push(customGuitar);
    const customSample: Instrument = {
      ...ws.instruments.find((i) => i.id === 'synth.gran-piano')!,
      id: 'sample.mi_muestra',
      builtin: false,
      name: 'Mi muestra',
      source: 'sample',
      category: 'Mis sonidos',
      tags: [],
    };
    ws.instruments.push(customSample);
    const oldGrand: Instrument = {
      ...customSample,
      id: LEGACY_DEFAULT_INSTRUMENT_ID,
      name: 'Piano de Concierto',
      category: 'Teclados',
      source: 'sf2',
      sf2: { fileName: 'GeneralUserGSv1.471.sf2', presetIndex: 0, bank: 0, program: 0, origin: 'bundled' },
      tags: ['soundfont', 'piano'],
    };
    ws.instruments.push(oldGrand);

    const normalized = normalizeWorkspace(ws);
    const find = (id: string) => normalized.instruments.find((i) => i.id === id)!;
    expect(find('synth.cuerdas').category).toBe('Cuerdas frotadas');
    expect(find('synth.cuerdas').name).toBe('Mi sección de cuerda');
    expect(find('synth.guitarra-nylon').category).toBe('Guitarras y pulsadas');
    expect(find('synth.trompeta').category).toBe('Vientos metal');
    expect(find('synth.mi_guitarra_copia').category).toBe('Guitarras y pulsadas');
    expect(find('sample.mi_muestra').category).toBe('Muestras propias');
    expect(find(LEGACY_DEFAULT_INSTRUMENT_ID).name).toBe('Piano clásico');
  });
});
