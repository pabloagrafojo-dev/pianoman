import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSf2 } from '../src/shared/sf2';
import { buildCuratedGeneralUserBank, buildFullGeneralUserBank, buildSteinwayPianoBank } from '../src/shared/sf2Library';
import { DEFAULT_INSTRUMENT_ID, buildInitialWorkspace, getDefaultInstrument } from '../src/shared/factory';

const SF2_PATH = path.resolve(process.cwd(), 'resources/soundfonts/GeneralUserGSv1.471.sf2');
const hasBank = existsSync(SF2_PATH);
const STEINWAY_PATH = path.resolve(process.cwd(), 'resources/soundfonts/SteinwayD-Splendid.sf2');
const hasSteinway = existsSync(STEINWAY_PATH);

describe.runIf(hasBank)('lector SoundFont SF2 (GeneralUser GS)', () => {
  const data = new Uint8Array(readFileSync(SF2_PATH));
  const bank = parseSf2(data);

  it('lee presets, zonas y audio PCM del banco real', () => {
    expect(bank.presets.length).toBeGreaterThan(250);
    expect(bank.samples.length).toBeGreaterThan(500);
    expect(bank.pcm.length).toBeGreaterThan(10_000_000);
    const grand = bank.presets.find((p) => p.bank === 0 && p.program === 0);
    expect(grand?.name).toMatch(/Grand/i);
    expect(grand?.zoneCount).toBeGreaterThan(5);
    const zones = bank.zones[grand!.index];
    expect(zones.length).toBe(grand!.zoneCount);
    for (const z of zones.slice(0, 12)) {
      expect(z.keyHigh).toBeGreaterThanOrEqual(z.keyLow);
      expect(z.velHigh).toBeGreaterThanOrEqual(z.velLow);
      expect(z.rootKey).toBeGreaterThanOrEqual(0);
      expect(z.rootKey).toBeLessThanOrEqual(127);
      expect(z.sampleStart).toBeGreaterThanOrEqual(0);
      expect(z.sampleEnd).toBeLessThanOrEqual(bank.pcm.length);
      expect(z.attack).toBeGreaterThan(0);
      expect(z.release).toBeGreaterThan(0);
      expect(z.sustain).toBeGreaterThanOrEqual(0);
      expect(z.sustain).toBeLessThanOrEqual(1);
    }
  });

  it('genera la selección curada y el banco completo con ids estables', () => {
    const curated = buildCuratedGeneralUserBank(bank, 'GeneralUserGSv1.471.sf2', 'bundled');
    expect(curated.length).toBeGreaterThanOrEqual(38);
    expect(new Set(curated.map((i) => i.id)).size).toBe(curated.length);
    const grand = curated.find((i) => i.id === 'sf2.generaluser.grand')!;
    expect(grand.sf2).toMatchObject({ bank: 0, program: 0, origin: 'bundled', fileName: 'GeneralUserGSv1.471.sf2' });
    expect(grand.name).toBe('Piano clásico');
    expect(grand.category).toBe('Teclados');
    expect(curated.find((i) => i.id === 'sf2.generaluser.violin')?.category).toBe('Cuerdas frotadas');
    expect(curated.find((i) => i.id === 'sf2.generaluser.nylon-guitar')?.category).toBe('Guitarras y pulsadas');
    expect(curated.find((i) => i.id === 'sf2.generaluser.trumpet')?.category).toBe('Vientos metal');
    expect(curated.find((i) => i.id === 'sf2.generaluser.crystal')?.category).toBe('Efectos');
    expect(grand.builtin).toBe(true);
    const full = buildFullGeneralUserBank(bank, 'GeneralUserGSv1.471.sf2', 'bundled');
    expect(full.length).toBe(bank.presets.length);
    expect(new Set(full.map((i) => i.id)).size).toBe(full.length);
    expect(full.some((i) => i.category === 'Percusión')).toBe(true);
  });

  it('siembra el workspace con los instrumentos muestreados y la demo', () => {
    const ws = buildInitialWorkspace({ fileName: 'GeneralUserGSv1.471.sf2', bank });
    expect(ws.instruments.some((i) => i.id === 'sf2.generaluser.grand')).toBe(true);
    expect(ws.instruments.some((i) => i.id === 'synth.gran-piano')).toBe(true);
    const song = ws.projects[0].songs[0];
    expect(song.tracks[0].instrumentId).toBe('sf2.generaluser.grand');
    expect(song.tracks[1].instrumentId).toBe('sf2.generaluser.strings-slow');
    expect(song.tracks[0].notes.length).toBeGreaterThan(100);
    expect(song.cues).toHaveLength(6);
  });

  it('rechaza archivos que no son SoundFont', () => {
    expect(() => parseSf2(new Uint8Array([1, 2, 3, 4, 5, 6]))).toThrow(/SoundFont/);
    const notRiff = new Uint8Array(32);
    notRiff.set([0x52, 0x49, 0x46, 0x46]);
    expect(() => parseSf2(notRiff)).toThrow(/SoundFont/);
  });

  it('lee filtros paso-bajo, envolvente y vibrato nativo SF2.01 (p. ej. trompeta y piano)', () => {
    const trumpet = bank.presets.find((p) => p.bank === 0 && p.program === 56);
    expect(trumpet).toBeTruthy();
    const zones = bank.zones[trumpet!.index];
    expect(zones.length).toBeGreaterThan(0);
    for (const z of zones) {
      expect(z.filterFc).toBeGreaterThanOrEqual(20);
      expect(z.filterFc).toBeLessThanOrEqual(20000);
      expect(z.filterQ).toBeGreaterThanOrEqual(0.5);
      expect(z.vibLfoFreq).toBeGreaterThan(0);
      expect(z.vibLfoDelay).toBeGreaterThan(0);
    }
    // Al menos varios presets de GeneralUser GS traen filtro o vibrato SF2 real
    const allZones = bank.zones.flat();
    expect(allZones.some((z) => z.filterFc < 15000)).toBe(true);
    expect(allZones.some((z) => Math.abs(z.vibLfoToPitch) >= 2)).toBe(true);
  });

  it('combina generadores de preset e instrumento: intersección de rangos, no solape', () => {
    const marimba = bank.presets.find((p) => p.bank === 0 && p.program === 12 && /marimba/i.test(p.name));
    expect(marimba).toBeTruthy();
    const zones = bank.zones[marimba!.index];
    expect(zones.some((z) => z.keyLow === 0 && z.keyHigh === 48)).toBe(true);
    expect(zones.some((z) => z.keyHigh > 64)).toBe(true);
    expect(zones.every((z) => z.keyHigh >= z.keyLow && z.velHigh >= z.velLow)).toBe(true);
  });
});

describe.runIf(hasSteinway)('Piano principal Steinway D (Splendid Grand)', () => {
  const data = new Uint8Array(readFileSync(STEINWAY_PATH));
  const bank = parseSf2(data);
  const curated = buildSteinwayPianoBank(bank, 'SteinwayD-Splendid.sf2', 'bundled');

  it('conserva las 612 zonas y las 144 muestras del Grand Piano original', () => {
    expect(data.byteLength).toBeGreaterThan(90_000_000);
    expect(bank.presets).toHaveLength(1);
    expect(bank.presets[0]).toMatchObject({ bank: 0, program: 0 });
    expect(bank.presets[0].zoneCount).toBe(612);
    expect(bank.samples).toHaveLength(144);
    expect(bank.pcm.length).toBeGreaterThan(40_000_000);
    expect(new Set(bank.samples.map((s) => s.sampleRate))).toEqual(new Set([44100]));
    const zones = bank.zones[0];
    expect(new Set(zones.map((z) => z.keyLow)).size).toBeGreaterThan(30);
    const layers = new Set(zones.map((z) => `${z.velLow}-${z.velHigh}`));
    expect(layers.size).toBeGreaterThanOrEqual(5);
    expect(zones.some((z) => z.velLow >= 3 && z.velHigh <= 32)).toBe(true);
    expect(zones.some((z) => z.velLow >= 64 && z.keyHigh === 108)).toBe(true);
    for (const zone of zones.slice(0, 30)) {
      expect(zone.sampleEnd).toBeGreaterThan(zone.sampleStart);
      expect(zone.loopStart).toBeGreaterThanOrEqual(zone.sampleStart);
      expect(zone.loopEnd).toBeLessThanOrEqual(zone.sampleEnd);
    }
  });

  it('crea el instrumento por defecto y lo elige para la demo cuando está presente', () => {
    expect(curated).toHaveLength(1);
    expect(curated[0]).toMatchObject({
      id: DEFAULT_INSTRUMENT_ID,
      name: 'Piano Steinway D',
      category: 'Teclados',
      favorite: true,
      builtin: true,
      sf2: { fileName: 'SteinwayD-Splendid.sf2', presetIndex: 0, bank: 0, program: 0, origin: 'bundled' },
    });
    if (hasBank) {
      const general = parseSf2(new Uint8Array(readFileSync(SF2_PATH)));
      const ws = buildInitialWorkspace(
        { fileName: 'GeneralUserGSv1.471.sf2', bank: general },
        { fileName: 'SteinwayD-Splendid.sf2', bank },
      );
      const song = ws.projects[0].songs[0];
      expect(song.tracks[0].instrumentId).toBe(DEFAULT_INSTRUMENT_ID);
      expect(song.tracks[1].instrumentId).toBe('sf2.generaluser.strings-slow');
      expect(ws.instruments.some((i) => i.id === 'sf2.generaluser.grand')).toBe(true);
      expect(getDefaultInstrument(ws)?.id).toBe(DEFAULT_INSTRUMENT_ID);
    }
  });
});
