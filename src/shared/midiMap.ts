import type { MidiActionId, MidiControlMapping, MidiTriggerKind } from './types';

/**
 * Perfiles oficiales y personalizables para Nektar SE61 (y serie Impact LX61+).
 *
 * Referencias oficiales del manual de Nektar SE61:
 * - Rueda Pitch Bend: mensaje Pitch Bend 14 bits (0xE0)
 * - Rueda de Modulación: CC #1 por defecto (reasignable con [Oct+]+[Trans+] -> C#1)
 * - Fader de 30 mm (Slider): CC #7 (Volumen) por defecto (en DAW Integration controla
 *   el volumen de la pista seleccionada; reasignable a CC #11 Expresión, CC #74 Cutoff, etc.)
 * - 4 botones físicos (Octave - / Octave + / Transpose - / Transpose +):
 *   en modo transporte/MMC ([Play]+[Rewind] o Setup -> A2 -> 3 -> Enter) envían
 *   comandos MMC SysEx (01 Stop, 02 Play, 04 Forward, 05 Rewind, 06 Record) o CC/Program Change.
 * - Pedal Footswitch: CC #64 (Sostén por defecto; configurable como Punch-in / Play / Loop).
 */

export interface MidiActionMeta {
  id: MidiActionId;
  label: string;
  group: 'Continuo (fader / ruedas)' | 'Transporte y retoma' | 'Navegación y directo';
  continuous: boolean;
  description: string;
}

export const MIDI_ACTIONS: MidiActionMeta[] = [
  { id: 'trackVolume', label: 'Volumen de pista activa', group: 'Continuo (fader / ruedas)', continuous: true, description: 'Controla el fader de volumen de la pista seleccionada (uso oficial del fader SE61).' },
  { id: 'masterVolume', label: 'Volumen general (Master)', group: 'Continuo (fader / ruedas)', continuous: true, description: 'Controla el volumen maestro de salida de todo el estudio.' },
  { id: 'expression', label: 'Expresión orquestal (CC11)', group: 'Continuo (fader / ruedas)', continuous: true, description: 'Modula en vivo la dinámica de cuerdas, vientos y coro para crescendos naturales.' },
  { id: 'reverbSend', label: 'Envío de Reverb (sala)', group: 'Continuo (fader / ruedas)', continuous: true, description: 'Ajusta cuánta sala/catedral recibe la pista activa en tiempo real.' },
  { id: 'delaySend', label: 'Envío de Eco (Delay)', group: 'Continuo (fader / ruedas)', continuous: true, description: 'Ajusta el envío de eco de la pista activa.' },
  { id: 'chorusSend', label: 'Envío de Chorus (anchura)', group: 'Continuo (fader / ruedas)', continuous: true, description: 'Ajusta el ensanche estéreo de la pista activa.' },
  { id: 'synthCutoff', label: 'Brillo / Filtro Cutoff', group: 'Continuo (fader / ruedas)', continuous: true, description: 'Abre o cierra el filtro del sintetizador activo en directo.' },
  { id: 'trackPan', label: 'Paneo de pista (Izq–Der)', group: 'Continuo (fader / ruedas)', continuous: true, description: 'Coloca el instrumento en el panorama estéreo de la orquesta.' },
  { id: 'bpm', label: 'Tempo (BPM)', group: 'Continuo (fader / ruedas)', continuous: true, description: 'Varía el tempo de la canción entre 40 y 220 BPM.' },
  { id: 'pitchBend', label: 'Pitch Bend (inflexión tonal)', group: 'Continuo (fader / ruedas)', continuous: true, description: 'Desliza la afinación de las notas activas según el rango en semitonos.' },

  { id: 'playPause', label: 'Reproducir / Pausar', group: 'Transporte y retoma', continuous: false, description: 'Inicia o pausa la reproducción de la canción.' },
  { id: 'stop', label: 'Detener y volver al inicio', group: 'Transporte y retoma', continuous: false, description: 'Detiene el transporte y devuelve el cursor al principio.' },
  { id: 'recordToggle', label: 'Grabar / Parar toma', group: 'Transporte y retoma', continuous: false, description: 'Empieza o termina la grabación en la pista activa.' },
  { id: 'punchInRecord', label: 'Regrabar trozo seleccionado', group: 'Transporte y retoma', continuous: false, description: 'Regraba solo el rango de compases del bucle/selección (retoma sin tocar el resto).' },
  { id: 'loopToggle', label: 'Activar / Desactivar bucle', group: 'Transporte y retoma', continuous: false, description: 'Enciende o apaga la repetición del rango de compases.' },
  { id: 'metronomeToggle', label: 'Metrónomo (Sí / No)', group: 'Transporte y retoma', continuous: false, description: 'Activa o silencia la claqueta del compás.' },
  { id: 'rewindBar', label: 'Retroceder 1 compás', group: 'Transporte y retoma', continuous: false, description: 'Mueve el cursor un compás atrás para repetir un pasaje.' },
  { id: 'forwardBar', label: 'Avanzar 1 compás', group: 'Transporte y retoma', continuous: false, description: 'Mueve el cursor un compás adelante.' },

  { id: 'sustain', label: 'Pedal de sostén (Sustain)', group: 'Navegación y directo', continuous: false, description: 'Mantiene sonando las notas al soltar las teclas.' },
  { id: 'nextTrack', label: 'Siguiente pista (capa inferior)', group: 'Navegación y directo', continuous: false, description: 'Salta a la siguiente pista de la canción (p. ej. de melodía a acordes o cuerdas).' },
  { id: 'prevTrack', label: 'Pista anterior', group: 'Navegación y directo', continuous: false, description: 'Vuelve a la pista anterior de la canción.' },
  { id: 'nextInstrument', label: 'Siguiente instrumento', group: 'Navegación y directo', continuous: false, description: 'Cambia al siguiente timbre de la misma familia en la pista activa.' },
  { id: 'prevInstrument', label: 'Instrumento anterior', group: 'Navegación y directo', continuous: false, description: 'Vuelve al timbre anterior en la pista activa.' },
  { id: 'triggerFxHit', label: 'Disparar golpe / efecto SFX', group: 'Navegación y directo', continuous: false, description: 'Dispara un impacto o golpe del canal de efectos (y lo graba si REC está activo).' },
  { id: 'none', label: 'Sin asignar', group: 'Navegación y directo', continuous: false, description: 'Ignora este control MIDI.' },
];

export const MIDI_ACTION_IDS: readonly MidiActionId[] = MIDI_ACTIONS.map((a) => a.id);

export interface MidiProfilePreset {
  id: string;
  name: string;
  keyboard: string;
  description: string;
  mappings: MidiControlMapping[];
}

export const MIDI_PROFILE_PRESETS: MidiProfilePreset[] = [
  {
    id: 'nektar-se61-studio',
    name: 'Nektar SE61 · Estudio y DAW',
    keyboard: 'Nektar SE61 / SE49',
    description: 'Configuración oficial estilo DAW Integration: el fader de 30 mm controla el volumen de la pista activa, la rueda Mod la expresión orquestal, los 4 botones en modo MMC controlan el transporte y el pedal sostiene las notas.',
    mappings: [
      { id: 'se61-fader', label: 'Fader 30 mm (Slider)', hardwareSlot: 'fader', kind: 'cc', number: 7, action: 'trackVolume', mode: 'continuous' },
      { id: 'se61-mod', label: 'Rueda de Modulación', hardwareSlot: 'mod', kind: 'cc', number: 1, action: 'expression', mode: 'continuous' },
      { id: 'se61-pitch', label: 'Rueda de Pitch Bend', hardwareSlot: 'pitch', kind: 'pitchbend', number: 0, action: 'pitchBend', mode: 'continuous' },
      { id: 'se61-pedal', label: 'Pedal / Footswitch', hardwareSlot: 'pedal', kind: 'cc', number: 64, action: 'sustain', mode: 'toggle' },
      { id: 'se61-mmc-rew', label: 'Botón 1 · Rewind (MMC 05)', hardwareSlot: 'btn1', kind: 'mmc', number: 5, action: 'rewindBar', mode: 'trigger' },
      { id: 'se61-mmc-fwd', label: 'Botón 2 · Forward (MMC 04)', hardwareSlot: 'btn2', kind: 'mmc', number: 4, action: 'forwardBar', mode: 'trigger' },
      { id: 'se61-mmc-play', label: 'Botón 3 · Play (MMC 02)', hardwareSlot: 'btn3', kind: 'mmc', number: 2, action: 'playPause', mode: 'trigger' },
      { id: 'se61-mmc-rec', label: 'Botón 4 · Record (MMC 06)', hardwareSlot: 'btn4', kind: 'mmc', number: 6, action: 'recordToggle', mode: 'trigger' },
      { id: 'se61-mmc-stop', label: 'Parada (MMC 01)', hardwareSlot: 'custom', kind: 'mmc', number: 1, action: 'stop', mode: 'trigger' },
      { id: 'se61-cc11', label: 'Expresión alternativa (CC11)', hardwareSlot: 'custom', kind: 'cc', number: 11, action: 'expression', mode: 'continuous' },
      { id: 'se61-prog', label: 'Cambio de Programa (Patch)', hardwareSlot: 'custom', kind: 'program', number: 0, action: 'nextInstrument', mode: 'trigger' },
    ],
  },
  {
    id: 'nektar-se61-orchestra',
    name: 'Nektar SE61 · Director Orquestal',
    keyboard: 'Nektar SE61 / SE49',
    description: 'Pensado para cuerdas y coro: el fader moldea la expresión dinámica (crescendos), la rueda Mod controla la sala de catedral, el botón Record hace retoma del trozo y los botones de navegación cambian entre pistas de la orquesta.',
    mappings: [
      { id: 'orch-fader', label: 'Fader 30 mm (Expresión)', hardwareSlot: 'fader', kind: 'cc', number: 7, action: 'expression', mode: 'continuous' },
      { id: 'orch-mod', label: 'Rueda Modulación (Reverb)', hardwareSlot: 'mod', kind: 'cc', number: 1, action: 'reverbSend', mode: 'continuous' },
      { id: 'orch-pitch', label: 'Rueda Pitch Bend', hardwareSlot: 'pitch', kind: 'pitchbend', number: 0, action: 'pitchBend', mode: 'continuous' },
      { id: 'orch-pedal', label: 'Pedal (Sustain)', hardwareSlot: 'pedal', kind: 'cc', number: 64, action: 'sustain', mode: 'toggle' },
      { id: 'orch-btn1', label: 'Botón 1 · Pista anterior (MMC 05)', hardwareSlot: 'btn1', kind: 'mmc', number: 5, action: 'prevTrack', mode: 'trigger' },
      { id: 'orch-btn2', label: 'Botón 2 · Siguiente pista (MMC 04)', hardwareSlot: 'btn2', kind: 'mmc', number: 4, action: 'nextTrack', mode: 'trigger' },
      { id: 'orch-btn3', label: 'Botón 3 · Play / Pausa (MMC 02)', hardwareSlot: 'btn3', kind: 'mmc', number: 2, action: 'playPause', mode: 'trigger' },
      { id: 'orch-btn4', label: 'Botón 4 · Retoma de trozo (MMC 06)', hardwareSlot: 'btn4', kind: 'mmc', number: 6, action: 'punchInRecord', mode: 'trigger' },
      { id: 'orch-stop', label: 'Parada (MMC 01)', hardwareSlot: 'custom', kind: 'mmc', number: 1, action: 'stop', mode: 'trigger' },
    ],
  },
  {
    id: 'nektar-se61-synth',
    name: 'Nektar SE61 · Sintetizador y FX en vivo',
    keyboard: 'Nektar SE61 / SE49',
    description: 'El fader barre el brillo del filtro (Cutoff), la rueda Mod añade chorus/espacio y el pedal dispara una retoma manos libres.',
    mappings: [
      { id: 'syn-fader', label: 'Fader 30 mm (Filtro Cutoff)', hardwareSlot: 'fader', kind: 'cc', number: 7, action: 'synthCutoff', mode: 'continuous' },
      { id: 'syn-mod', label: 'Rueda Modulación (Chorus)', hardwareSlot: 'mod', kind: 'cc', number: 1, action: 'chorusSend', mode: 'continuous' },
      { id: 'syn-pitch', label: 'Rueda Pitch Bend', hardwareSlot: 'pitch', kind: 'pitchbend', number: 0, action: 'pitchBend', mode: 'continuous' },
      { id: 'syn-pedal', label: 'Pedal (Sustain)', hardwareSlot: 'pedal', kind: 'cc', number: 64, action: 'sustain', mode: 'toggle' },
      { id: 'syn-btn1', label: 'Botón 1 · Instrumento anterior', hardwareSlot: 'btn1', kind: 'mmc', number: 5, action: 'prevInstrument', mode: 'trigger' },
      { id: 'syn-btn2', label: 'Botón 2 · Siguiente instrumento', hardwareSlot: 'btn2', kind: 'mmc', number: 4, action: 'nextInstrument', mode: 'trigger' },
      { id: 'syn-btn3', label: 'Botón 3 · Bucle On/Off', hardwareSlot: 'btn3', kind: 'mmc', number: 2, action: 'loopToggle', mode: 'trigger' },
      { id: 'syn-btn4', label: 'Botón 4 · Golpe Cinematográfico', hardwareSlot: 'btn4', kind: 'mmc', number: 6, action: 'triggerFxHit', mode: 'trigger', sfxId: 'sfx.sub-boom' },
    ],
  },
  {
    id: 'nektar-lx61-learn',
    name: 'Nektar Impact LX61+ · Preset 4 Learn',
    keyboard: 'Nektar Impact LX61+ / LX49+',
    description: 'Para teclados Nektar con 9 faders y 8 potenciómetros (Preset 4 oficial): F1 Volumen pista, F2 Expresión, F3 Reverb, F4 Eco, F5 Chorus, F9 Master, y botones B1–B4 de transporte.',
    mappings: [
      { id: 'lx-f1', label: 'Fader F1 (CC80)', hardwareSlot: 'fader', kind: 'cc', number: 80, action: 'trackVolume', mode: 'continuous' },
      { id: 'lx-f2', label: 'Fader F2 (CC81)', hardwareSlot: 'custom', kind: 'cc', number: 81, action: 'expression', mode: 'continuous' },
      { id: 'lx-f3', label: 'Fader F3 (CC82)', hardwareSlot: 'custom', kind: 'cc', number: 82, action: 'reverbSend', mode: 'continuous' },
      { id: 'lx-f4', label: 'Fader F4 (CC83)', hardwareSlot: 'custom', kind: 'cc', number: 83, action: 'delaySend', mode: 'continuous' },
      { id: 'lx-f5', label: 'Fader F5 (CC84)', hardwareSlot: 'custom', kind: 'cc', number: 84, action: 'chorusSend', mode: 'continuous' },
      { id: 'lx-f6', label: 'Fader F6 (CC85)', hardwareSlot: 'custom', kind: 'cc', number: 85, action: 'synthCutoff', mode: 'continuous' },
      { id: 'lx-f9', label: 'Fader F9 Master (CC3)', hardwareSlot: 'custom', kind: 'cc', number: 3, action: 'masterVolume', mode: 'continuous' },
      { id: 'lx-mod', label: 'Rueda Modulación (CC1)', hardwareSlot: 'mod', kind: 'cc', number: 1, action: 'expression', mode: 'continuous' },
      { id: 'lx-pitch', label: 'Rueda Pitch Bend', hardwareSlot: 'pitch', kind: 'pitchbend', number: 0, action: 'pitchBend', mode: 'continuous' },
      { id: 'lx-pedal', label: 'Pedal Sustain (CC64)', hardwareSlot: 'pedal', kind: 'cc', number: 64, action: 'sustain', mode: 'toggle' },
      { id: 'lx-b1', label: 'Botón B1 (CC66)', hardwareSlot: 'btn1', kind: 'cc', number: 66, action: 'playPause', mode: 'trigger' },
      { id: 'lx-b2', label: 'Botón B2 (CC67)', hardwareSlot: 'btn2', kind: 'cc', number: 67, action: 'recordToggle', mode: 'trigger' },
      { id: 'lx-b3', label: 'Botón B3 (CC68)', hardwareSlot: 'btn3', kind: 'cc', number: 68, action: 'loopToggle', mode: 'trigger' },
      { id: 'lx-b4', label: 'Botón B4 (CC69)', hardwareSlot: 'btn4', kind: 'cc', number: 69, action: 'metronomeToggle', mode: 'trigger' },
    ],
  },
];

export const DEFAULT_MIDI_PROFILE_ID = 'nektar-se61-studio';

export function defaultMidiMappings(): MidiControlMapping[] {
  return MIDI_PROFILE_PRESETS[0].mappings.map((m) => ({ ...m }));
}

export function getMidiProfile(id: string | undefined): MidiProfilePreset {
  return MIDI_PROFILE_PRESETS.find((p) => p.id === id) ?? MIDI_PROFILE_PRESETS[0];
}

export function describeMidiTrigger(kind: MidiTriggerKind, number: number): string {
  switch (kind) {
    case 'cc':
      return `CC #${number}`;
    case 'mmc': {
      const names: Record<number, string> = { 1: 'Stop', 2: 'Play', 4: 'Forward', 5: 'Rewind', 6: 'Record', 7: 'Rec Exit', 9: 'Pause' };
      return `MMC ${names[number] ?? `#${number}`}`;
    }
    case 'pitchbend':
      return 'Pitch Bend';
    case 'program':
      return 'Program Change';
    case 'note':
      return `Nota #${number}`;
  }
}
