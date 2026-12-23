import type { Instrument, Song, SongTrack, Workspace } from '../../shared/types';
import { beatsPerBar, clamp, totalBeats } from '../../shared/music';
import { getBuiltinInstrument } from '../../shared/builtinInstruments';
import { effectiveTrackNotes } from '../../shared/clips';
import { getFxPreset } from '../../shared/fxLibrary';
import type { AudioEngine } from './engine';
import { createSynthVoice } from './synth';
import { buildFxInsertChain, scheduleSfxHit } from './sfx';

function makeOfflineImpulse(ctx: OfflineAudioContext, time: number): AudioBuffer {
  const seconds = Math.max(0.2, Math.min(8, time));
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  const predelay = Math.floor(ctx.sampleRate * 0.012);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let lp = 0;
    for (let i = predelay; i < length; i++) {
      const t = (i - predelay) / (length - predelay);
      const decay = (1 - t) ** 2.6;
      const noise = Math.random() * 2 - 1;
      lp = lp * 0.55 + noise * 0.45;
      const early = i < predelay + ctx.sampleRate * 0.06 ? 0.4 : 0.15;
      data[i] = (lp + noise * early) * decay * 0.7;
    }
  }
  return buffer;
}

function instrumentFor(ws: Workspace, track: SongTrack): Instrument {
  return ws.instruments.find((i) => i.id === track.instrumentId) ?? getBuiltinInstrument('synth.gran-piano')!;
}

export interface OfflineRenderOptions {
  projectId?: string;
  startBar?: number;
  endBar?: number;
}

/**
 * Renderiza la canción completa (o un rango de compases) sin depender de la reproducción en tiempo real.
 * Respeta mute/solo, volumen, paneo, bloques/loops, biblioteca de efectos por pista/bloque,
 * canal de golpes SFX, efectos globales, audio de acompañamiento y cola de reverb.
 */
export async function renderSongOffline(
  engine: AudioEngine,
  workspace: Workspace,
  song: Song,
  options: OfflineRenderOptions = {},
): Promise<AudioBuffer> {
  const decodeCtx = engine.getContext() ?? (await engine.ensureContext());
  engine.attachWorkspace(workspace);
  const sampleRate = decodeCtx.sampleRate;
  const spb = 60 / clamp(song.bpm, 30, 300);
  const barLen = beatsPerBar(song.timeSignature);
  const fullBeats = totalBeats(song);
  const maxBars = Math.max(1, Math.ceil(fullBeats / barLen - 1e-9));
  if (options.startBar !== undefined && (!Number.isInteger(options.startBar) || options.startBar < 1)) {
    throw new Error('startBar debe ser un compás entero mayor o igual que 1.');
  }
  if (options.endBar !== undefined && (!Number.isInteger(options.endBar) || options.endBar < 1)) {
    throw new Error('endBar debe ser un compás entero mayor o igual que 1.');
  }
  if (options.startBar !== undefined && options.endBar !== undefined && options.endBar < options.startBar) {
    throw new Error('endBar debe ser mayor o igual que startBar.');
  }
  if ((options.startBar !== undefined && options.startBar > maxBars) || (options.endBar !== undefined && options.endBar > maxBars)) {
    throw new Error(`El rango de compases debe estar entre 1 y ${maxBars}.`);
  }
  const rangeStartBeat = options.startBar !== undefined ? clamp((Math.max(1, Math.round(options.startBar)) - 1) * barLen, 0, fullBeats) : 0;
  const rangeEndBeat =
    options.endBar !== undefined
      ? clamp(Math.max(1, Math.round(options.endBar)) * barLen, rangeStartBeat + barLen * 0.25, Math.max(fullBeats, barLen))
      : fullBeats;
  const beats = Math.max(barLen * 0.25, rangeEndBeat - rangeStartBeat);
  const songSeconds = beats * spb;
  let maxRelease = 0;
  for (const track of song.tracks) {
    const instrument = instrumentFor(workspace, track);
    try {
      maxRelease = Math.max(maxRelease, await engine.getInstrumentReleaseSeconds(instrument));
    } catch {
      // Un instrumento ausente fallará al programar; no impide calcular una cola segura.
      maxRelease = Math.max(maxRelease, 1);
    }
  }
  const reverbTail = song.fx.reverbMix > 0.001 ? clamp(song.fx.reverbTime, 0.2, 8) * 1.15 + 0.8 : 0;
  let delayTail = 0;
  if (song.fx.delayMix > 0.001) {
    const feedback = clamp(song.fx.delayFeedback, 0.01, 0.95);
    const repeats = Math.ceil(Math.log(0.001) / Math.log(feedback));
    delayTail = Math.max(0, repeats) * clamp(song.fx.delayTime, 0.04, 1.6);
  }
  let maxSfxTail = 0;
  for (const hit of song.fxHits ?? []) {
    maxSfxTail = Math.max(maxSfxTail, Math.max(0.15, hit.durationBeats * spb) + 0.6);
  }
  const tail = Math.max(2.5, reverbTail, maxRelease + 0.35, delayTail, maxSfxTail);
  const startOffset = 0.05;
  const frames = Math.ceil((startOffset + songSeconds + tail + 0.1) * sampleRate);
  const ctx = new OfflineAudioContext(2, frames, sampleRate);

  const masterInput = ctx.createGain();
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 20;
  compressor.ratio.value = 3;
  compressor.attack.value = 0.008;
  compressor.release.value = 0.22;
  const masterGain = ctx.createGain();
  masterGain.gain.value = clamp(workspace.settings.masterVolume, 0, 1) * 0.86;
  masterInput.connect(compressor);
  compressor.connect(masterGain);
  masterGain.connect(ctx.destination);

  const reverbBus = ctx.createGain();
  const convolver = ctx.createConvolver();
  convolver.buffer = makeOfflineImpulse(ctx, song.fx.reverbTime);
  const reverbReturn = ctx.createGain();
  reverbReturn.gain.value = clamp(song.fx.reverbMix, 0, 1);
  reverbBus.connect(convolver);
  convolver.connect(reverbReturn);
  reverbReturn.connect(masterInput);

  const delayBus = ctx.createGain();
  const delayNode = ctx.createDelay(2);
  delayNode.delayTime.value = clamp(song.fx.delayTime, 0.04, 1.6);
  const delayFeedback = ctx.createGain();
  delayFeedback.gain.value = clamp(song.fx.delayFeedback, 0, 0.85);
  const delayReturn = ctx.createGain();
  delayReturn.gain.value = clamp(song.fx.delayMix, 0, 1);
  delayBus.connect(delayNode);
  delayNode.connect(delayReturn);
  delayReturn.connect(masterInput);
  delayNode.connect(delayFeedback);
  delayFeedback.connect(delayNode);

  const chorusBus = ctx.createGain();
  const chorusDelay = ctx.createDelay(0.1);
  chorusDelay.delayTime.value = 0.018;
  const chorusLfo = ctx.createOscillator();
  chorusLfo.frequency.value = clamp(song.fx.chorusRate, 0.05, 5);
  const chorusDepth = ctx.createGain();
  chorusDepth.gain.value = clamp(song.fx.chorusDepth, 0, 1) * 0.007;
  chorusLfo.connect(chorusDepth);
  chorusDepth.connect(chorusDelay.delayTime);
  chorusLfo.start(0);
  const chorusReturn = ctx.createGain();
  chorusReturn.gain.value = clamp(song.fx.chorusMix, 0, 1) * 0.8;
  chorusBus.connect(chorusDelay);
  chorusDelay.connect(chorusReturn);
  chorusReturn.connect(masterInput);

  const anySolo = song.tracks.some((t) => t.solo);
  const sf2 = engine.getSf2Player();
  const samples = engine.getSamplePlayer();

  for (const track of song.tracks) {
    const audible = !track.muted && (!anySolo || track.solo);
    if (!audible) continue;
    const trackPreset = getFxPreset(track.fxPresetId);
    const trackChain = buildFxInsertChain(ctx, trackPreset);
    const fader = ctx.createGain();
    fader.gain.value = clamp(track.volume, 0, 1.2);
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(track.pan, -1, 1);
    trackChain.output.connect(fader);
    fader.connect(panner);
    panner.connect(masterInput);
    const reverbSend = ctx.createGain();
    reverbSend.gain.value = clamp(track.reverbSend + (trackPreset?.reverbBoost ?? 0), 0, 1);
    fader.connect(reverbSend);
    reverbSend.connect(reverbBus);
    const delaySend = ctx.createGain();
    delaySend.gain.value = clamp(track.delaySend + (trackPreset?.delayBoost ?? 0), 0, 1);
    fader.connect(delaySend);
    delaySend.connect(delayBus);
    const chorusSend = ctx.createGain();
    chorusSend.gain.value = clamp(track.chorusSend + (trackPreset?.chorusBoost ?? 0), 0, 1);
    fader.connect(chorusSend);
    chorusSend.connect(chorusBus);

    const clipInputs = new Map<string, AudioNode>();
    const destinationForPreset = (presetId: string | null | undefined): AudioNode => {
      if (!presetId || presetId === track.fxPresetId) return trackChain.input;
      const existing = clipInputs.get(presetId);
      if (existing) return existing;
      const preset = getFxPreset(presetId);
      if (!preset) return trackChain.input;
      const chain = buildFxInsertChain(ctx, preset);
      const clipFader = ctx.createGain();
      clipFader.gain.value = clamp(track.volume, 0, 1.2);
      chain.output.connect(clipFader);
      clipFader.connect(panner);
      const clipReverb = ctx.createGain();
      clipReverb.gain.value = clamp(track.reverbSend + preset.reverbBoost, 0, 1);
      clipFader.connect(clipReverb);
      clipReverb.connect(reverbBus);
      const clipDelay = ctx.createGain();
      clipDelay.gain.value = clamp(track.delaySend + preset.delayBoost, 0, 1);
      clipFader.connect(clipDelay);
      clipDelay.connect(delayBus);
      const clipChorus = ctx.createGain();
      clipChorus.gain.value = clamp(track.chorusSend + preset.chorusBoost, 0, 1);
      clipFader.connect(clipChorus);
      clipChorus.connect(chorusBus);
      clipInputs.set(presetId, chain.input);
      return chain.input;
    };

    const instrument = instrumentFor(workspace, track);
    const synth = instrument.synth ?? getBuiltinInstrument('synth.gran-piano')?.synth;

    for (const note of effectiveTrackNotes(song, track.id)) {
      if (note.startBeat + note.durationBeats <= rangeStartBeat + 1e-5 || note.startBeat >= rangeEndBeat - 1e-5) continue;
      const localStart = Math.max(0, note.startBeat - rangeStartBeat);
      const localEnd = Math.min(beats, note.startBeat + note.durationBeats - rangeStartBeat);
      const when = startOffset + localStart * spb;
      const duration = Math.max(0.02, (localEnd - localStart) * spb);
      const dest = destinationForPreset(note.fxPresetId);
      if (instrument.source === 'sf2' && instrument.sf2) {
        await sf2.createVoice(ctx, dest, instrument.sf2, note.pitch, note.velocity, { when, duration });
      } else if (instrument.source === 'sample' && instrument.sample) {
        await samples.createVoice(ctx, dest, instrument.sample, note.pitch, note.velocity, { when, duration }, decodeCtx);
      } else if (synth) {
        createSynthVoice(ctx, dest, synth, note.pitch, note.velocity, { when, duration });
      }
    }
  }

  // Canal aparte de golpes, impactos y efectos SFX.
  const fxHits = song.fxHits ?? [];
  if (fxHits.length > 0) {
    const sfxMaster = ctx.createGain();
    sfxMaster.gain.value = 0.92;
    sfxMaster.connect(masterInput);
    const sfxRev = ctx.createGain();
    sfxRev.gain.value = 0.28;
    sfxMaster.connect(sfxRev);
    sfxRev.connect(reverbBus);
    for (const hit of fxHits) {
      if (hit.startBeat < rangeStartBeat - 1e-5 || hit.startBeat >= rangeEndBeat - 1e-5) continue;
      const when = startOffset + (hit.startBeat - rangeStartBeat) * spb;
      const durationSec = Math.max(0.15, hit.durationBeats * spb);
      const preset = getFxPreset(hit.fxPresetId);
      if (preset && preset.id !== 'fx.clean') {
        const chain = buildFxInsertChain(ctx, preset);
        chain.output.connect(sfxMaster);
        scheduleSfxHit(ctx, chain.input, hit.sfxId, { when, durationSec, velocity: hit.velocity, pan: hit.pan });
      } else {
        scheduleSfxHit(ctx, sfxMaster, hit.sfxId, { when, durationSec, velocity: hit.velocity, pan: hit.pan });
      }
    }
  }

  if (song.audioTrack && !song.audioTrack.muted) {
    try {
      const buffer = await engine.loadAudioBuffer(song.audioTrack.fileName);
      if (buffer && buffer.duration > 0) {
        const offsetSec = rangeStartBeat * spb;
        if (offsetSec < buffer.duration - 0.02) {
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          const gain = ctx.createGain();
          gain.gain.value = clamp(song.audioTrack.gain, 0, 1.5);
          source.connect(gain);
          gain.connect(masterInput);
          source.start(startOffset, offsetSec);
          source.stop(startOffset + Math.min(buffer.duration - offsetSec, songSeconds + 0.05));
        }
      }
    } catch (error) {
      throw new Error(`No se pudo incluir el audio de acompañamiento en la mezcla: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return ctx.startRendering();
}

/** Codifica un AudioBuffer estéreo a WAV PCM 16 bits, sin pérdida. */
function quantizeOutputSample(value: number): number {
  return Math.round(clamp(Math.tanh(value * 1.05) * 0.96, -1, 1) * 32767);
}

export function audioBufferToWav(buffer: AudioBuffer): Uint8Array {
  const channels = Math.min(2, buffer.numberOfChannels);
  const frames = buffer.length;
  const dataBytes = frames * channels * 2;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) out[offset + i] = text.charCodeAt(i);
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);
  const left = buffer.getChannelData(0);
  const right = channels > 1 ? buffer.getChannelData(1) : left;
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    view.setInt16(offset, quantizeOutputSample(left[i]), true);
    offset += 2;
    if (channels > 1) {
      view.setInt16(offset, quantizeOutputSample(right[i]), true);
      offset += 2;
    }
  }
  return out;
}

async function resampleForMp3(buffer: AudioBuffer): Promise<AudioBuffer> {
  const valid = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
  if (valid.includes(buffer.sampleRate)) return buffer;
  const targetRate = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(buffer.duration * targetRate), targetRate);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0);
  return ctx.startRendering();
}

/** Codifica un AudioBuffer a MP3 estéreo (192 kbps) con LAME. */
export async function audioBufferToMp3(buffer: AudioBuffer): Promise<Uint8Array> {
  const source = await resampleForMp3(buffer);
  const lame = (await import('@breezystack/lamejs')) as unknown as {
    Mp3Encoder: new (channels: number, sampleRate: number, kbps: number) => {
      encodeBuffer(left: Int16Array, right: Int16Array): Uint8Array;
      flush(): Uint8Array;
    };
  };
  const encoder = new lame.Mp3Encoder(2, source.sampleRate, 192);
  const left = source.getChannelData(0);
  const right = source.numberOfChannels > 1 ? source.getChannelData(1) : left;
  const chunks: Uint8Array[] = [];
  const block = 1152;
  for (let start = 0; start < source.length; start += block) {
    const end = Math.min(source.length, start + block);
    const l = new Int16Array(end - start);
    const r = new Int16Array(end - start);
    for (let i = start; i < end; i++) {
      l[i - start] = quantizeOutputSample(left[i]);
      r[i - start] = quantizeOutputSample(right[i]);
    }
    const encoded = encoder.encodeBuffer(l, r);
    if (encoded.length > 0) chunks.push(encoded);
  }
  const tail = encoder.flush();
  if (tail.length > 0) chunks.push(tail);
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}
