import type {
  Clef,
  Instrument,
  KeySignature,
  Note,
  Song,
  TimeSignature,
} from './types';
import {
  TRACK_COLORS,
  beatsPerBar,
  clamp,
  midiToName,
  uid,
} from './music';
import { createEmptySong, createTrackForSong } from './factory';
import { gmProgramForInstrument, instrumentForGmProgram } from './gm';
import { effectiveTrackNotes } from './clips';

export interface ParsedMidiTrack {
  name: string;
  channel: number;
  program: number;
  notes: Note[];
}

export interface ParsedMidi {
  format: number;
  ppqn: number;
  bpm: number;
  timeSignature: TimeSignature;
  keySignature: KeySignature;
  tracks: ParsedMidiTrack[];
  warnings: string[];
}

export interface MidiBuildOptions {
  songId?: string;
  title: string;
  composer?: string;
  resolveInstrument?: (program: number) => string;
}

function fourCC(view: DataView, pos: number): string {
  return String.fromCharCode(view.getUint8(pos), view.getUint8(pos + 1), view.getUint8(pos + 2), view.getUint8(pos + 3));
}

function readVarLen(view: DataView, state: { pos: number; end: number }): number {
  let value = 0;
  for (let i = 0; i < 4; i++) {
    if (state.pos >= state.end) throw new Error('MIDI truncado en un número variable.');
    const b = view.getUint8(state.pos++);
    value = (value << 7) | (b & 0x7f);
    if (!(b & 0x80)) return value;
  }
  throw new Error('Número variable MIDI no válido (más de 4 bytes).');
}

function decodeText(view: DataView, start: number, length: number): string {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + start, length);
  let out = '';
  for (const b of bytes) out += b >= 32 && b < 127 ? String.fromCharCode(b) : b >= 160 ? String.fromCharCode(b) : ' ';
  return out.replace(/\s+/g, ' ').trim();
}

interface RawNote {
  startTick: number;
  durationTicks: number;
  pitch: number;
  velocity: number;
  channel: number;
  program: number;
}

interface TrackResult {
  name: string;
  notes: RawNote[];
  endTick: number;
}

interface TempoInfo {
  tick: number;
  usPerQuarter: number;
}

interface TimeSigInfo {
  tick: number;
  numerator: number;
  denominator: number;
}

interface KeySigInfo {
  tick: number;
  fifths: number;
  minor: boolean;
}

interface ParseContext {
  tempo: TempoInfo[];
  timeSigs: TimeSigInfo[];
  keySigs: KeySigInfo[];
}

function parseTrack(view: DataView, start: number, end: number, trackIndex: number, ctx: ParseContext): TrackResult {
  const state = { pos: start, end };
  const notes: RawNote[] = [];
  const programs = new Array<number>(16).fill(0);
  const open = new Map<string, Array<{ startTick: number; velocity: number; program: number }>>();
  let tick = 0;
  let running = 0;
  let name = '';
  let maxTick = 0;

  const closeNote = (pitch: number, channel: number, atTick: number): void => {
    const stack = open.get(`${channel}:${pitch}`);
    if (!stack || stack.length === 0) return;
    const started = stack.pop()!;
    notes.push({
      startTick: started.startTick,
      durationTicks: Math.max(1, atTick - started.startTick),
      pitch,
      velocity: clamp(Math.round(started.velocity), 1, 127),
      channel,
      program: started.program,
    });
  };

  while (state.pos < state.end) {
    tick += readVarLen(view, state);
    if (state.pos >= state.end) break;
    let status = view.getUint8(state.pos);
    if (status & 0x80) {
      state.pos++;
      if (status >= 0x80 && status < 0xf0) running = status;
      else if (status !== 0xff) running = 0;
    } else {
      if (!running) throw new Error(`MIDI no válido: falta el byte de estado en la pista ${trackIndex + 1}.`);
      status = running;
    }
    maxTick = Math.max(maxTick, tick);

    if (status === 0xff) {
      if (state.pos >= state.end) break;
      const metaType = view.getUint8(state.pos++);
      const len = readVarLen(view, state);
      if (state.pos + len > state.end) throw new Error('MIDI truncado dentro de un evento meta.');
      const p = state.pos;
      if (metaType === 0x03 && name === '') name = decodeText(view, p, len);
      else if (metaType === 0x51 && len === 3) {
        const us = (view.getUint8(p) << 16) | (view.getUint8(p + 1) << 8) | view.getUint8(p + 2);
        if (us > 0) ctx.tempo.push({ tick, usPerQuarter: us });
      } else if (metaType === 0x58 && len >= 2) {
        const numerator = clamp(view.getUint8(p), 1, 16);
        const denominator = 2 ** clamp(view.getUint8(p + 1), 0, 6);
        ctx.timeSigs.push({ tick, numerator, denominator });
      } else if (metaType === 0x59 && len >= 2) {
        const sf = view.getInt8(p);
        const mi = view.getUint8(p + 1);
        ctx.keySigs.push({ tick, fifths: clamp(sf, -7, 7), minor: mi === 1 });
      } else if (metaType === 0x2f) {
        state.pos += len;
        break;
      }
      state.pos += len;
      running = 0;
      continue;
    }

    if (status === 0xf0 || status === 0xf7) {
      const len = readVarLen(view, state);
      state.pos = Math.min(state.end, state.pos + len);
      running = 0;
      continue;
    }
    if (status >= 0xf1) {
      // Mensajes de tiempo real dentro de un SMF: se ignoran sin consumir datos.
      running = 0;
      continue;
    }

    const kind = status & 0xf0;
    const channel = status & 0x0f;
    const dataLen = kind === 0xc0 || kind === 0xd0 ? 1 : 2;
    if (state.pos + dataLen > state.end) break;
    const d1 = view.getUint8(state.pos++);
    const d2 = dataLen === 2 ? view.getUint8(state.pos++) : 0;
    maxTick = Math.max(maxTick, tick);
    if (kind === 0xc0) {
      programs[channel] = d1 & 0x7f;
    } else if (kind === 0x90 && d2 > 0) {
      const key = `${channel}:${d1}`;
      const stack = open.get(key) ?? [];
      stack.push({ startTick: tick, velocity: d2, program: programs[channel] });
      open.set(key, stack);
    } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
      closeNote(d1, channel, tick);
    }
  }

  for (const [key, stack] of open) {
    const pitch = Number(key.split(':')[1]);
    const channel = Number(key.split(':')[0]);
    while (stack.length > 0) closeNote(pitch, channel, Math.max(tick, maxTick));
  }
  return { name, notes, endTick: maxTick };
}

export function parseMidiFile(data: Uint8Array): ParsedMidi {
  const ctx: ParseContext = { tempo: [], timeSigs: [], keySigs: [] };
  if (data.byteLength < 14) throw new Error('El archivo MIDI está vacío o incompleto.');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (fourCC(view, 0) !== 'MThd') throw new Error('El archivo no es un MIDI estándar (falta MThd).');
  const headerLen = view.getUint32(4, false);
  if (headerLen < 6) throw new Error('Cabecera MIDI no válida.');
  const format = view.getUint16(8, false);
  const ntrks = view.getUint16(10, false);
  const division = view.getUint16(12, false);
  if (division & 0x8000) throw new Error('Los MIDI con división SMPTE no están soportados; usa un MIDI con PPQN.');
  const ppqn = division || 480;
  let pos = 8 + headerLen;
  const parsedTracks: TrackResult[] = [];
  let trackIndex = 0;
  while (pos + 8 <= data.byteLength && trackIndex < ntrks) {
    const id = fourCC(view, pos);
    const len = view.getUint32(pos + 4, false);
    const start = pos + 8;
    const end = Math.min(data.byteLength, start + len);
    if (id === 'MTrk') {
      parsedTracks.push(parseTrack(view, start, end, trackIndex, ctx));
      trackIndex++;
    }
    // Los chunks SMF no llevan relleno de alineación (a diferencia de RIFF).
    pos = start + len;
  }
  if (parsedTracks.length === 0) throw new Error('El MIDI no contiene pistas legibles.');
  const warnings: string[] = [];

  const earliest = <T extends { tick: number }>(events: T[]): T | undefined =>
    events.slice().sort((a, b) => a.tick - b.tick)[0];
  const tempo = earliest(ctx.tempo);
  const rawBpm = tempo ? 60_000_000 / tempo.usPerQuarter : 120;
  const bpm = clamp(Math.round(rawBpm), 30, 300);
  if (Math.abs(rawBpm - bpm) > 0.51) warnings.push(`El tempo original (${rawBpm.toFixed(1)} BPM) se ajustó a ${bpm} BPM.`);
  if (ctx.tempo.filter((t) => t.usPerQuarter !== tempo?.usPerQuarter).length > 0) {
    warnings.push('El MIDI contiene cambios de tempo: se importa el tempo inicial como tempo único.');
  }
  const ts = earliest(ctx.timeSigs);
  const timeSignatureVal = ts ? { numerator: ts.numerator, denominator: ts.denominator } : { numerator: 4, denominator: 4 };
  const key = earliest(ctx.keySigs);
  const keySignatureVal = key ? { fifths: key.fifths, mode: key.minor ? ('minor' as const) : ('major' as const) } : { fifths: 0, mode: 'major' as const };

  const groups = new Map<string, ParsedMidiTrack>();
  parsedTracks.forEach((tr, ti) => {
    if (tr.notes.length === 0) return;
    const byGroup = new Map<string, RawNote[]>();
    for (const n of tr.notes) {
      const keyGrp = `${n.channel}:${n.program}`;
      const arr = byGroup.get(keyGrp) ?? [];
      arr.push(n);
      byGroup.set(keyGrp, arr);
    }
    let sub = 0;
    for (const [keyGrp, groupNotes] of byGroup) {
      const [channelStr, programStr] = keyGrp.split(':');
      const channel = Number(channelStr);
      const program = Number(programStr);
      const baseName = tr.name || `Pista ${ti + 1}`;
      const name = byGroup.size > 1 ? `${baseName} · ${sub + 1}` : baseName;
      sub++;
      groups.set(`${ti}:${keyGrp}`, {
        name,
        channel,
        program,
        notes: groupNotes
          .map<Note>((n, i) => ({
            id: `n_midi_${ti}_${groups.size}_${i}`,
            pitch: n.pitch,
            startBeat: Math.round((n.startTick / ppqn) * 10000) / 10000,
            durationBeats: Math.round(Math.max(0.01, n.durationTicks / ppqn) * 10000) / 10000,
            velocity: n.velocity,
          }))
          .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch),
      });
    }
  });

  const tracks = [...groups.values()];
  if (tracks.length === 0) throw new Error('El MIDI no contiene notas que se puedan importar.');
  if (format === 1 && ntrks > 1 && parsedTracks[0] && parsedTracks[0].notes.length === 0) {
    // La pista 0 suele ser la pista de dirección: no se convierte en instrumento.
  }
  return {
    format,
    ppqn,
    bpm,
    timeSignature: timeSignatureVal,
    keySignature: keySignatureVal,
    tracks,
    warnings,
  };
}

function clefForImportedTrack(program: number, notes: Note[]): Clef {
  const low = program >= 32 && program <= 43;
  if (low) return 'bass';
  const avg = notes.reduce((sum, n) => sum + n.pitch, 0) / Math.max(1, notes.length);
  return avg < 58 ? 'bass' : 'treble';
}

/** Convierte MIDI importado en una canción con pistas, colores, claves y compases suficientes. */
export function buildSongFromMidi(parsed: ParsedMidi, options: MidiBuildOptions): Song {
  const first = parsed.tracks[0];
  const tooMany = parsed.tracks.find((tr) => tr.notes.length > 50_000);
  if (tooMany) {
    throw new Error(`La pista «${tooMany.name}» contiene ${tooMany.notes.length.toLocaleString('es-ES')} notas y supera el límite de 50.000.`);
  }
  const resolve = options.resolveInstrument ?? instrumentForGmProgram;
  const songId = options.songId ?? uid('song');
  const firstId = uid('track');
  const firstClef = clefForImportedTrack(first.program, first.notes);
  const song = createEmptySong({
    id: songId,
    title: options.title.trim() || 'Importación MIDI',
    composer: options.composer ?? '',
    description: `Importado desde MIDI · ${parsed.tracks.length} pista(s) con notas · ${parsed.ppqn} PPQN.`,
    bpm: parsed.bpm,
    timeSignature: parsed.timeSignature,
    keySignature: parsed.keySignature,
    measures: 4,
    clef: firstClef,
    instrumentId: resolve(first.program),
    trackId: firstId,
    trackName: first.name,
  });
  song.audioTrack = null;
  const baseTrack = song.tracks[0];
  baseTrack.notes = first.notes.map((n, i) => ({ ...n, id: `n_imp_${songId}_0_${i}` }));
  baseTrack.color = TRACK_COLORS[0];
  parsed.tracks.slice(1).forEach((tr, idx) => {
    const newId = uid('track');
    const track = createTrackForSong(song, {
      id: newId,
      name: tr.name,
      instrumentId: resolve(tr.program),
      clef: clefForImportedTrack(tr.program, tr.notes),
      color: TRACK_COLORS[(idx + 1) % TRACK_COLORS.length],
    });
    track.notes = tr.notes.map((n, i) => ({ ...n, id: `n_imp_${songId}_${idx + 1}_${i}` }));
    track.reverbSend = 0.25;
    track.delaySend = 0.08;
    track.chorusSend = 0.1;
    song.tracks.push(track);
  });
  let end = 0;
  for (const tr of song.tracks) for (const n of tr.notes) end = Math.max(end, n.startBeat + n.durationBeats);
  song.measures = Math.max(1, Math.ceil((end - 1e-7) / beatsPerBar(song.timeSignature)));
  if (song.measures > 512) {
    throw new Error(`La canción importada ocupa ${song.measures} compases y supera el límite de 512.`);
  }
  return song;
}

function variableLength(value: number): number[] {
  let v = Math.max(0, Math.round(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

function asciiBytes(text: string): number[] {
  return [...text].map((ch) => {
    const code = ch.codePointAt(0) ?? 63;
    return code >= 32 && code <= 126 ? code : 63;
  });
}

function eventMeta(type: number, data: number[]): number[] {
  return [0xff, type, ...variableLength(data.length), ...data];
}

function eventText(type: number, text: string): number[] {
  return eventMeta(type, asciiBytes(text));
}

function buildTrackChunk(events: Array<{ tick: number; priority: number; bytes: number[] }>, endTick: number): Uint8Array {
  const sorted = events.slice().sort((a, b) => a.tick - b.tick || a.priority - b.priority);
  const bytes: number[] = [];
  let lastTick = 0;
  for (const event of sorted) {
    bytes.push(...variableLength(Math.max(0, event.tick - lastTick)), ...event.bytes);
    lastTick = event.tick;
  }
  bytes.push(...variableLength(Math.max(0, endTick - lastTick)), 0xff, 0x2f, 0x00);
  const out = new Uint8Array(8 + bytes.length);
  const view = new DataView(out.buffer);
  out.set([0x4d, 0x54, 0x72, 0x6b], 0);
  view.setUint32(4, bytes.length, false);
  out.set(bytes, 8);
  return out;
}

/** Exporta la canción como SMF formato 1, PPQN 480, sin cambios de tempo. */
export function writeMidiFile(song: Song, instruments: Instrument[]): Uint8Array {
  const ppqn = 480;
  const melodicChannels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
  if (song.tracks.length > melodicChannels.length) {
    throw new Error('El MIDI estándar admite 15 pistas melódicas; reduce las pistas para exportar a MIDI.');
  }
  const tempo = Math.round(60_000_000 / clamp(song.bpm, 30, 300));
  const denomPow = clamp(Math.round(Math.log2(song.timeSignature.denominator)), 0, 6);
  const keyBytes = [song.keySignature.fifths & 0xff, song.keySignature.mode === 'minor' ? 1 : 0];
  const conductorEvents = [
    { tick: 0, priority: 0, bytes: eventText(0x03, song.title) },
    { tick: 0, priority: 1, bytes: eventMeta(0x51, [(tempo >> 16) & 0xff, (tempo >> 8) & 0xff, tempo & 0xff]) },
    { tick: 0, priority: 2, bytes: eventMeta(0x58, [song.timeSignature.numerator, denomPow, 24, 8]) },
    { tick: 0, priority: 3, bytes: eventMeta(0x59, keyBytes) },
  ];
  let maxTick = 0;
  for (const tr of song.tracks) {
    for (const n of effectiveTrackNotes(song, tr.id)) {
      maxTick = Math.max(maxTick, Math.round((n.startBeat + n.durationBeats) * ppqn));
    }
  }
  const endTick = Math.max(ppqn, maxTick + 1);
  const chunks: Uint8Array[] = [buildTrackChunk(conductorEvents, endTick)];
  song.tracks.forEach((tr, ti) => {
    const instrument = instruments.find((i) => i.id === tr.instrumentId);
    const program = instrument ? gmProgramForInstrument(instrument) : 0;
    const channel = melodicChannels[ti];
    const events: Array<{ tick: number; priority: number; bytes: number[] }> = [
      { tick: 0, priority: 0, bytes: eventText(0x03, tr.name) },
      { tick: 0, priority: 1, bytes: [0xc0 | channel, program & 0x7f] },
    ];
    for (const n of effectiveTrackNotes(song, tr.id)) {
      const on = Math.round(n.startBeat * ppqn);
      const off = Math.max(on + 1, Math.round((n.startBeat + n.durationBeats) * ppqn));
      events.push({ tick: off, priority: 3, bytes: [0x80 | channel, n.pitch & 0x7f, 0x40] });
      events.push({ tick: on, priority: 4, bytes: [0x90 | channel, n.pitch & 0x7f, clamp(Math.round(n.velocity), 1, 127)] });
    }
    chunks.push(buildTrackChunk(events, endTick));
  });

  const header = new Uint8Array(14);
  const hv = new DataView(header.buffer);
  header.set([0x4d, 0x54, 0x68, 0x64], 0);
  hv.setUint32(4, 6, false);
  hv.setUint16(8, 1, false);
  hv.setUint16(10, chunks.length, false);
  hv.setUint16(12, ppqn, false);
  const total = 14 + chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  out.set(header, 0);
  let pos = 14;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/** Texto de ayuda para nombrar la importación desde el nombre de archivo. */
export function midiFileNameToTitle(fileName: string): string {
  return fileName.replace(/\.(mid|midi)$/i, '').replace(/[_-]+/g, ' ').trim() || 'Importación MIDI';
}

/** Resumen legible de alturas para diagnósticos e IA. */
export function describeMidiPitchRange(notes: Note[]): string {
  if (notes.length === 0) return 'sin notas';
  let low = 127;
  let high = 0;
  for (const n of notes) {
    low = Math.min(low, n.pitch);
    high = Math.max(high, n.pitch);
  }
  return `${midiToName(low)}–${midiToName(high)}`;
}
