import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CircleDot, FastForward, Play, Plus, Radio, Rewind, RotateCcw, Sliders, SlidersHorizontal, Trash2, Zap } from 'lucide-react';
import type { MidiActionId, MidiControlMapping, Settings } from '../../shared/types';
import {
  DEFAULT_MIDI_PROFILE_ID,
  MIDI_ACTIONS,
  MIDI_PROFILE_PRESETS,
  defaultMidiMappings,
  describeMidiTrigger,
  getMidiProfile,
} from '../../shared/midiMap';
import { SFX_LIBRARY } from '../../shared/sfxLibrary';
import { uid } from '../../shared/music';
import { studio } from '../state/studio';

export function NektarMapper({
  settings,
  onUpdate,
  toast,
}: {
  settings: Settings;
  onUpdate: (patch: Partial<Settings>) => void;
  toast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const snapshot = useSyncExternalStore(studio.subscribe, studio.getSnapshot);
  const [learningId, setLearningId] = useState<string | null>(null);

  const mappings = Array.isArray(settings.midiMappings) ? settings.midiMappings : defaultMidiMappings();
  const mappingsRef = useRef(mappings);
  mappingsRef.current = mappings;
  const profileId = settings.midiProfileId || DEFAULT_MIDI_PROFILE_ID;
  const pitchRange = settings.pitchBendRange ?? 2;

  useEffect(() => {
    return () => studio.cancelMidiLearn();
  }, []);

  const saveMappings = (next: MidiControlMapping[], nextProfile = 'custom') => {
    onUpdate({ midiMappings: next, midiProfileId: nextProfile });
  };

  const applyProfile = (id: string) => {
    studio.cancelMidiLearn();
    setLearningId(null);
    const preset = getMidiProfile(id);
    onUpdate({
      midiProfileId: preset.id,
      midiMappings: preset.mappings.map((m) => ({ ...m })),
    });
    toast(`Perfil «${preset.name}» aplicado.`, 'success');
  };

  const startLearn = (mappingId: string) => {
    if (learningId === mappingId) {
      studio.cancelMidiLearn();
      setLearningId(null);
      return;
    }
    setLearningId(mappingId);
    studio.startMidiLearn((captured) => {
      const next = mappingsRef.current.map((m) =>
        m.id === mappingId
          ? { ...m, kind: captured.kind, number: captured.number }
          : m,
      );
      saveMappings(next);
      setLearningId(null);
      toast(`Control aprendido: ${captured.summary}.`, 'success');
    });
  };

  const updateRow = (id: string, patch: Partial<MidiControlMapping>) => {
    saveMappings(mappings.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const addCustomRow = () => {
    const newRow: MidiControlMapping = {
      id: uid('map'),
      label: `Control personalizado ${mappings.length + 1}`,
      hardwareSlot: 'custom',
      kind: 'cc',
      number: 74,
      action: 'reverbSend',
      mode: 'continuous',
    };
    saveMappings([...mappings, newRow]);
  };

  const removeRow = (id: string) => {
    if (learningId === id) {
      studio.cancelMidiLearn();
      setLearningId(null);
    }
    saveMappings(mappings.filter((m) => m.id !== id));
  };

  const slotActionLabel = (slot: string): string => {
    const found = mappings.find((m) => m.hardwareSlot === slot);
    if (!found) return 'Libre';
    return MIDI_ACTIONS.find((a) => a.id === found.action)?.label ?? found.action;
  };

  const isSlotLit = (slot: string): boolean => {
    if (!snapshot.lastMidiEvent) return false;
    return snapshot.lastMidiEvent.hardwareSlot === slot && Date.now() - snapshot.lastMidiEvent.at < 1500;
  };

  const actionGroups = ['Continuo (fader / ruedas)', 'Transporte y retoma', 'Navegación y directo'] as const;

  return (
    <section className="settings-section nektar-section">
      <div className="settings-section-head">
        <div>
          <div className="eyebrow">PERSONALIZACIÓN NEKTAR SE61 / IMPACT</div>
          <h3>Botones, fader y ruedas a tu medida</h3>
        </div>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => applyProfile(DEFAULT_MIDI_PROFILE_ID)}>
          <RotateCcw size={13} /> Restaurar SE61
        </button>
      </div>

      {/* Selector de perfiles oficiales */}
      <div className="nektar-profiles" role="group" aria-label="Perfiles preconfigurados Nektar">
        {MIDI_PROFILE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`nektar-profile-card ${profileId === preset.id ? 'is-active' : ''}`}
            onClick={() => applyProfile(preset.id)}
          >
            <strong>{preset.name}</strong>
            <small>{preset.description}</small>
          </button>
        ))}
      </div>

      {/* Esquema interactivo del panel izquierdo del Nektar SE61 */}
      <div className="nektar-hardware-panel" aria-label="Esquema en directo del Nektar SE61">
        <div className="nektar-hw-head">
          <span>NEKTAR SE61 · PANEL DE CONTROLES</span>
          <span className={`nektar-live-pill ${snapshot.lastMidiEvent ? 'is-active' : ''}`}>
            <Radio size={12} />
            {snapshot.lastMidiEvent ? `Último: ${snapshot.lastMidiEvent.summary}` : 'Mueve el fader o pulsa un botón…'}
          </span>
        </div>
        <div className="nektar-hw-grid">
          <div className={`nektar-hw-slot ${isSlotLit('fader') ? 'is-lit' : ''}`}>
            <span className="nektar-hw-icon"><Sliders size={15} /></span>
            <strong>Fader 30 mm (CC7)</strong>
            <small>{slotActionLabel('fader')}</small>
          </div>
          <div className={`nektar-hw-slot ${isSlotLit('mod') ? 'is-lit' : ''}`}>
            <span className="nektar-hw-icon"><Zap size={15} /></span>
            <strong>Rueda Mod (CC1)</strong>
            <small>{slotActionLabel('mod')}</small>
          </div>
          <div className={`nektar-hw-slot ${isSlotLit('pitch') ? 'is-lit' : ''}`}>
            <span className="nektar-hw-icon"><SlidersHorizontal size={15} /></span>
            <strong>Pitch Bend (±{pitchRange} st)</strong>
            <small>{slotActionLabel('pitch')}</small>
          </div>
          <div className={`nektar-hw-slot ${isSlotLit('pedal') ? 'is-lit' : ''}`}>
            <span className="nektar-hw-icon"><CircleDot size={15} /></span>
            <strong>Pedal (CC64)</strong>
            <small>{slotActionLabel('pedal')}</small>
          </div>
          <div className={`nektar-hw-slot ${isSlotLit('btn1') ? 'is-lit' : ''}`}>
            <span className="nektar-hw-icon"><Rewind size={15} /></span>
            <strong>Botón 1 · Rew</strong>
            <small>{slotActionLabel('btn1')}</small>
          </div>
          <div className={`nektar-hw-slot ${isSlotLit('btn2') ? 'is-lit' : ''}`}>
            <span className="nektar-hw-icon"><FastForward size={15} /></span>
            <strong>Botón 2 · Fwd</strong>
            <small>{slotActionLabel('btn2')}</small>
          </div>
          <div className={`nektar-hw-slot ${isSlotLit('btn3') ? 'is-lit' : ''}`}>
            <span className="nektar-hw-icon"><Play size={15} /></span>
            <strong>Botón 3 · Play</strong>
            <small>{slotActionLabel('btn3')}</small>
          </div>
          <div className={`nektar-hw-slot ${isSlotLit('btn4') ? 'is-lit' : ''}`}>
            <span className="nektar-hw-icon"><Radio size={15} /></span>
            <strong>Botón 4 · Rec</strong>
            <small>{slotActionLabel('btn4')}</small>
          </div>
        </div>
      </div>

      {/* Rango de Pitch Bend */}
      <div className="nektar-pitch-row">
        <label className="field">
          <span>Rango de la rueda de Pitch Bend</span>
          <select
            value={pitchRange}
            onChange={(e) => onUpdate({ pitchBendRange: Number(e.target.value) || 2 })}
          >
            <option value={1}>±1 semitono (sutil)</option>
            <option value={2}>±2 semitonos (estándar piano/orquesta)</option>
            <option value={5}>±5 semitonos (cuarta)</option>
            <option value={7}>±7 semitonos (quinta)</option>
            <option value={12}>±12 semitonos (octava completa)</option>
          </select>
        </label>
        <button type="button" className="btn btn-secondary btn-sm" onClick={addCustomRow}>
          <Plus size={14} /> Añadir control MIDI
        </button>
      </div>

      {/* Tabla editable con MIDI Learn */}
      <div className="nektar-table">
        {mappings.map((row) => {
          const isLearning = learningId === row.id;
          return (
            <div key={row.id} className={`nektar-map-row ${isLearning ? 'is-learning' : ''}`}>
              <input
                type="text"
                className="nektar-label-input"
                value={row.label}
                aria-label="Nombre del control"
                onChange={(e) => updateRow(row.id, { label: e.target.value })}
              />
              <button
                type="button"
                className={`btn btn-sm ${isLearning ? 'btn-primary' : 'btn-quiet'} nektar-learn-btn`}
                onClick={() => startLearn(row.id)}
                title="Pulsa y mueve cualquier fader, rueda o botón de tu teclado Nektar"
              >
                {isLearning ? 'Mueve el control…' : describeMidiTrigger(row.kind, row.number)}
              </button>
              <select
                className="nektar-action-select"
                value={row.action}
                aria-label={`Acción para ${row.label}`}
                onChange={(e) => updateRow(row.id, { action: e.target.value as MidiActionId })}
              >
                {actionGroups.map((group) => (
                  <optgroup key={group} label={group}>
                    {MIDI_ACTIONS.filter((a) => a.group === group).map((act) => (
                      <option key={act.id} value={act.id}>{act.label}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {row.action === 'triggerFxHit' && (
                <select
                  className="nektar-sfx-select"
                  value={row.sfxId ?? SFX_LIBRARY[0].id}
                  onChange={(e) => updateRow(row.id, { sfxId: e.target.value })}
                  aria-label="Golpe SFX a disparar"
                >
                  {SFX_LIBRARY.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              )}
              <label className="nektar-invert-check" title="Invertir dirección del fader o pedal">
                <input
                  type="checkbox"
                  checked={Boolean(row.invert)}
                  onChange={(e) => updateRow(row.id, { invert: e.target.checked })}
                />
                <span>Inv</span>
              </label>
              <button
                type="button"
                className="icon-btn icon-btn-sm icon-btn-danger"
                aria-label={`Quitar ${row.label}`}
                onClick={() => removeRow(row.id)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          );
        })}
      </div>

      {/* Guía oficial de hardware del Nektar SE61 */}
      <div className="settings-note nektar-guide-note">
        <div>
          <strong>Guía rápida oficial de tu Nektar SE61:</strong>
          <ul className="nektar-hw-tips">
            <li><strong>Activar botones de transporte (Play/Rec/Rew/Fwd):</strong> pulsa a la vez <code>Play + Rewind</code> en tu SE61, o entra en Setup (<code>Oct+ + Trans+</code>), pulsa <code>A2</code>, teclea <code>3</code> y pulsa <code>Enter (C5)</code> para enviar MMC estándar que PianoMan reconoce al instante.</li>
            <li><strong>Reasignar el fader de 30 mm o la rueda Mod en el teclado:</strong> pulsa <code>Oct+ + Trans+</code> (LED naranja), pulsa <code>C#1</code>, mueve el fader, introduce el número CC deseado (p. ej. <code>07</code> o <code>11</code>) y pulsa <code>Enter (C5)</code>. También puedes dejarlo en CC7 y cambiar aquí arriba qué controla en PianoMan sin tocar el hardware.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
