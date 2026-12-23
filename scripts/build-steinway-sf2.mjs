/*
 * Extrae el Grand Piano (Steinway Model D «Splendid Grand», muestras públicas de AKAI,
 * edición S. Christian Collins, licencia MIT de MuseScore_General.sf2) a un SF2 propio.
 *
 * Uso: node scripts/build-steinway-sf2.mjs <ruta/MuseScore_General.sf2> <ruta/salida.sf2>
 * El SF2 de origen NO se distribuye en este repositorio; se descarga de:
 * https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf2
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSf2 } from '../src/shared/sf2.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = process.argv[2] ?? path.join(root, 'artifacts', 'MuseScore_General.sf2');
const output = process.argv[3] ?? path.join(root, 'resources', 'soundfonts', 'SteinwayD-Splendid.sf2');

const input = new Uint8Array(readFileSync(source));
const bank = parseSf2(input);
// El Grand Piano original tiene mucho margen dinámico y sale muy bajo en un reproductor
// SF2 básico. Compensamos ~+14 dB para que su nivel sea comparable al piano anterior.
const OUTPUT_GAIN = Number(process.env.STEINWAY_GAIN ?? 5);
const presetIndex = bank.presets.findIndex((p) => p.bank === 0 && p.program === 0);
if (presetIndex < 0) throw new Error('No se encontró el preset 0:0 (Grand Piano).');
const preset = bank.presets[presetIndex];
const zones = bank.zones[presetIndex];
const usedSamples = [...new Set(zones.map((z) => z.sampleIndex))];
console.log(`preset ${preset.name}: ${zones.length} zonas, ${usedSamples.length} muestras`);

function ascii(text, length) {
  const clean = String(text ?? '')
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '?');
  const out = Buffer.alloc(length, 0);
  out.write(clean.slice(0, length - 1), 0, 'ascii');
  return out;
}

function int16Buffer(values) {
  const out = Buffer.alloc(values.length * 2);
  for (let i = 0; i < values.length; i++) out.writeInt16LE(values[i], i * 2);
  return out;
}

function chunk(id, data) {
  const padding = data.length & 1;
  const out = Buffer.alloc(8 + data.length + padding);
  out.write(id, 0, 'ascii');
  out.writeUInt32LE(data.length, 4);
  data.copy(out, 8);
  return out;
}

function list(type, children) {
  return chunk('LIST', Buffer.concat([Buffer.from(type, 'ascii'), ...children]));
}

function infoString(type, value) {
  return chunk(type, Buffer.from(`${value}\0`, 'ascii'));
}

const newSamples = [];
const pcmChunks = [];
const oldToNew = new Map();
let cursor = 0;
for (const oldIndex of usedSamples) {
  const old = bank.samples[oldIndex];
  const length = old.end - old.start;
  if (length <= 0) throw new Error(`Muestra vacía: ${oldIndex}`);
  const samples = int16Buffer(bank.pcm.subarray(old.start, old.end));
  const base = cursor;
  pcmChunks.push(samples);
  const entry = { old, base, length, loopStart: base + (old.loopStart - old.start), loopEnd: base + (old.loopEnd - old.start) };
  oldToNew.set(oldIndex, entry);
  newSamples.push(entry);
  cursor += length;
}
pcmChunks.push(Buffer.alloc(46 * 2)); // muestras de guarda para interpolación, como exige SF2
const smplChunk = chunk('smpl', Buffer.concat(pcmChunks));

const pdta = { phdr: Buffer.alloc(0), pbag: [], pmod: Buffer.alloc(10), pgen: [], inst: Buffer.alloc(0), ibag: [], imod: Buffer.alloc(10), igen: [], shdr: [] };
const pgenEntries = [];
const igenEntries = [];
const ibagEntries = [];
const itoa = (amount) => amount & 0xffff;
const addGen = (list, oper, raw) => {
  const b = Buffer.alloc(4);
  b.writeUInt16LE(oper, 0);
  b.writeUInt16LE(itoa(raw), 2);
  list.push(b);
};

function splitOffset(delta) {
  let fine = delta % 32768;
  let coarse = Math.trunc(delta / 32768);
  if (fine > 32767) { fine -= 32768; coarse += 1; }
  if (fine < -32768) { fine += 32768; coarse -= 1; }
  return { fine, coarse };
}

function timecents(seconds) {
  return Math.round(1200 * Math.log2(Math.min(20, Math.max(0.001, seconds))));
}

for (const zone of zones) {
  const localSampleId = usedSamples.indexOf(zone.sampleIndex);
  const entry = oldToNew.get(zone.sampleIndex);
  if (localSampleId < 0 || !entry) throw new Error('Muestra no encontrada al reasignar índices.');
  ibagEntries.push(igenEntries.length);
  addGen(igenEntries, 43, zone.keyLow | (zone.keyHigh << 8));
  addGen(igenEntries, 44, zone.velLow | (zone.velHigh << 8));
  addGen(igenEntries, 54, zone.loopMode);
  addGen(igenEntries, 58, zone.rootKey);
  if (zone.coarseTune) addGen(igenEntries, 51, zone.coarseTune);
  if (zone.fineTune) addGen(igenEntries, 52, zone.fineTune);
  if (zone.scaleTuning !== 100) addGen(igenEntries, 56, zone.scaleTuning);
  addGen(igenEntries, 34, timecents(zone.attack));
  addGen(igenEntries, 36, timecents(zone.decay));
  addGen(igenEntries, 37, -Math.round(200 * Math.log10(Math.max(1e-6, zone.sustain))));
  addGen(igenEntries, 38, timecents(zone.release));
  addGen(igenEntries, 48, -Math.round(200 * Math.log10(Math.max(1e-6, Math.min(1, zone.attenuation * OUTPUT_GAIN)))));
  if (zone.pan) addGen(igenEntries, 17, Math.round(zone.pan * 500));
  const offsets = [
    [0, 4, zone.sampleStart - entry.old.start],
    [1, 12, zone.sampleEnd - entry.old.end],
    [2, 45, zone.loopStart - entry.old.loopStart],
    [3, 50, zone.loopEnd - entry.old.loopEnd],
  ];
  for (const [fineOper, coarseOper, delta] of offsets) {
    if (!delta) continue;
    const { fine, coarse } = splitOffset(delta);
    if (fine) addGen(igenEntries, fineOper, fine);
    if (coarse) addGen(igenEntries, coarseOper, coarse);
  }
  addGen(igenEntries, 53, localSampleId); // sampleID debe ser el último generador de la zona
}
// Generador centinela (no se referencia desde ninguna bolsa real).
addGen(igenEntries, 0, 0);

// Instrumento único con todas las zonas ligadas a su bolsa de generadores.
const instBuf = Buffer.alloc(22);
ascii('Grand Piano', 20).copy(instBuf, 0);
instBuf.writeUInt16LE(0, 20);
const instTerm = Buffer.alloc(22);
ascii('EOI', 20).copy(instTerm, 0);
instTerm.writeUInt16LE(ibagEntries.length, 20);
pdta.inst = Buffer.concat([instBuf, instTerm]);

const ibagTerm = Buffer.alloc(4);
// La bolsa terminal apunta al final de los generadores reales (el centinela no cuenta).
ibagTerm.writeUInt16LE(igenEntries.length - 1, 0);
for (const genNdx of ibagEntries) {
  const b = Buffer.alloc(4);
  b.writeUInt16LE(genNdx, 0);
  b.writeUInt16LE(0, 2);
  pdta.ibag.push(b);
}
pdta.ibag.push(ibagTerm);
pdta.igen = Buffer.concat(igenEntries);
// Un nombre de preset y un enlace al instrumento.
addGen(pgenEntries, 41, 0);
addGen(pgenEntries, 0, 0); // centinela
for (const entry of pgenEntries) pdta.pgen.push(entry);
const pbag0 = Buffer.alloc(4); pbag0.writeUInt16LE(0,0); pbag0.writeUInt16LE(0,2); pdta.pbag.push(pbag0);
const pbagTerm = Buffer.alloc(4); pbagTerm.writeUInt16LE(pgenEntries.length - 1,0); pbagTerm.writeUInt16LE(0,2); pdta.pbag.push(pbagTerm);
const ph = Buffer.alloc(38);
ascii('Grand Piano', 20).copy(ph, 0);
ph.writeUInt16LE(0, 20); ph.writeUInt16LE(0, 22); ph.writeUInt16LE(0, 24); // program, bank, bagNdx
const phTerm = Buffer.alloc(38);
ascii('EOP', 20).copy(phTerm, 0);
phTerm.writeUInt16LE(1, 24);
pdta.phdr = Buffer.concat([ph, phTerm]);

for (const entry of newSamples) {
  const sh = Buffer.alloc(46);
  ascii(entry.old.name, 20).copy(sh, 0);
  sh.writeUInt32LE(entry.base, 20);
  sh.writeUInt32LE(entry.base + entry.length, 24);
  sh.writeUInt32LE(entry.loopStart, 28);
  sh.writeUInt32LE(entry.loopEnd, 32);
  sh.writeUInt32LE(entry.old.sampleRate, 36);
  sh.writeUInt8(entry.old.originalPitch, 40);
  sh.writeInt8(entry.old.pitchCorrection, 41);
  sh.writeUInt16LE(0, 42);
  sh.writeUInt16LE(entry.old.sampleType, 44);
  pdta.shdr.push(sh);
}
const shTerm = Buffer.alloc(46);
ascii('EOS', 20).copy(shTerm, 0);
pdta.shdr.push(shTerm);

const info = list('INFO', [
  chunk('ifil', Buffer.from([2, 0, 1, 0])),
  infoString('isng', 'EMU8000'),
  infoString('INAM', 'Steinway D - Splendid Grand'),
  infoString('IENG', 'AKAI Splendid Grand samples; edited by S. Christian Collins'),
  infoString('ICOP', 'Samples: AKAI (public domain). Edit: S. Christian Collins / MuseScore General (MIT).'),
  infoString('ICMT', 'Extracted for PianoMan from MuseScore_General_Full.sf2 0.2.1 (HQ). Only preset 000:000 Grand Piano.'),
]);
const sdtaList = list('sdta', [smplChunk]);
const pdtaList = list('pdta', [
  chunk('phdr', pdta.phdr), chunk('pbag', Buffer.concat(pdta.pbag)), chunk('pmod', pdta.pmod), chunk('pgen', Buffer.concat(pdta.pgen)),
  chunk('inst', pdta.inst), chunk('ibag', Buffer.concat(pdta.ibag)), chunk('imod', pdta.imod), chunk('igen', pdta.igen),
  chunk('shdr', Buffer.concat(pdta.shdr)),
]);
const file = chunk('RIFF', Buffer.concat([Buffer.from('sfbk', 'ascii'), info, sdtaList, pdtaList]));
writeFileSync(output, file);

const check = parseSf2(new Uint8Array(file));
console.log(`escrito ${output}: ${file.length} bytes`);
console.log(`verificado: ${check.presets.length} preset, ${check.zones[0]?.length ?? 0} zonas, ${check.samples.length} muestras, ${check.pcm.length} frames`);
console.log(JSON.stringify({ originalZones: zones.length, outputZones: check.zones[0]?.length ?? 0, sampleNames: newSamples.slice(0, 8).map((s) => s.old.name) }));
