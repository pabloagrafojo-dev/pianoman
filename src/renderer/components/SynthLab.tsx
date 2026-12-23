import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Heart,
  Play,
  RefreshCcw,
  SlidersHorizontal,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { SampleRef, SynthConfig, VocalFormant, Waveform } from '../../shared/types';
import { DEFAULT_SYNTH, SYNTH_LIMITS } from '../../shared/builtinInstruments';
import { clamp, midiToName, uid } from '../../shared/music';
import { useApp } from '../state/AppContext';
import { studio } from '../state/studio';
import { activeProject, activeSong, activeTrack } from '../lib/selectors';

function fmtTime(value: number): string {
  return value < 1 ? `${Math.round(value * 1000)} ms` : `${value.toFixed(2)} s`;
}

function fmtHz(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)} kHz` : `${Math.round(value)} Hz`;
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  onChange,
  display,
  title,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  display: string;
  title?: string;
}) {
  const pct = clamp(((value - min) / (max - min)) * 100, 0, 100);
  return (
    <label className="lab-slider" title={title}>
      <span className="lab-slider-head">
        <span>{label}</span>
        <strong>{display}</strong>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ ['--range-pct' as string]: `${pct}%` }}
        aria-label={label}
      />
    </label>
  );
}

const WAVES: Array<{ id: Waveform; label: string }> = [
  { id: 'sine', label: 'Seno' },
  { id: 'triangle', label: 'Triángulo' },
  { id: 'sawtooth', label: 'Sierra' },
  { id: 'square', label: 'Cuadrada' },
];

const FORMANTS: Array<{ id: VocalFormant; label: string }> = [
  { id: 'none', label: 'Sin formante (instrumental)' },
  { id: 'aah', label: 'Coro Aah · Catedral' },
  { id: 'ooh', label: 'Coro Ooh · Suave' },
  { id: 'eeh', label: 'Coro Eeh · Luminoso' },
  { id: 'soprano', label: 'Sopranos' },
  { id: 'alto', label: 'Mezzos / Altos' },
  { id: 'tenor', label: 'Tenores' },
  { id: 'bass', label: 'Bajos profundos' },
  { id: 'epic', label: 'Coro épico fortissimo' },
];

export function SynthLab({ instrumentId, onSelectInstrument }: { instrumentId: string; onSelectInstrument: (id: string) => void }) {
  const { workspace, dispatch, toast } = useApp();
  const project = activeProject(workspace);
  const song = activeSong(workspace);
  const active = activeTrack(workspace);
  const instrument = workspace.instruments.find((i) => i.id === instrumentId) ?? workspace.instruments[0];
  const [synthDraft, setSynthDraft] = useState<SynthConfig>(instrument?.synth ?? DEFAULT_SYNTH);
  const [sampleDraft, setSampleDraft] = useState<SampleRef | null>(instrument?.sample ?? null);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    setSynthDraft(instrument?.synth ?? DEFAULT_SYNTH);
    setSampleDraft(instrument?.sample ?? null);
  }, [instrument?.id]);

  const assigned = active?.instrumentId === instrument?.id;
  const canAssign = Boolean(project && song && active);

  const usage = useMemo(() => {
    if (!instrument) return 0;
    return workspace.projects.reduce(
      (sum, p) => sum + p.songs.reduce((s, item) => s + item.tracks.filter((t) => t.instrumentId === instrument.id).length, 0),
      0,
    );
  }, [workspace.projects, instrument]);

  if (!instrument) return null;

  const changeSynth = (patch: Partial<SynthConfig>) => {
    if (!instrument.synth) return;
    const next = { ...synthDraft, ...patch };
    setSynthDraft(next);
    void dispatch({ type: 'instrument.update', instrumentId: instrument.id, patch: { synth: patch } });
  };

  const changeSample = (patch: Partial<SampleRef>) => {
    if (!instrument.sample || !sampleDraft) return;
    const next = { ...sampleDraft, ...patch };
    setSampleDraft(next);
    void dispatch({ type: 'instrument.update', instrumentId: instrument.id, patch: { sample: patch } });
  };

  const preview = async () => {
    if (previewing) return;
    setPreviewing(true);
    await studio.previewInstrument(instrument.id);
    window.setTimeout(() => setPreviewing(false), 350);
  };

  const assign = async () => {
    if (!project || !song || !active) return;
    const result = await dispatch({
      type: 'track.update',
      projectId: project.id,
      songId: song.id,
      trackId: active.id,
      patch: { instrumentId: instrument.id },
    });
    if (result.ok) toast(`«${instrument.name}» asignado a la pista ${active.name}.`, 'success');
  };

  const duplicate = async () => {
    const newId = uid('inst');
    const result = await dispatch({ type: 'instrument.duplicate', instrumentId: instrument.id, newId });
    if (result.ok) {
      onSelectInstrument(newId);
      toast(`Copia creada: «${instrument.name} · copia». Ya puedes esculpirla sin tocar el original.`, 'success');
    }
  };

  const remove = async () => {
    const result = await dispatch({ type: 'instrument.delete', instrumentId: instrument.id });
    if (result.ok) {
      const fallback = workspace.instruments.find((i) => i.id !== instrument.id);
      if (fallback) onSelectInstrument(fallback.id);
      toast(`«${instrument.name}» eliminado de tu biblioteca.`, 'success');
    }
  };

  const reset = async () => {
    const result = await dispatch({ type: 'instrument.reset', instrumentId: instrument.id });
    if (result.ok) toast('Sonido original restaurado.', 'success');
  };

  const waveSelect = (field: 'osc1' | 'osc2') => (
    <span className="select-wrap lab-wave-select">
      <select
        value={synthDraft[field]}
        aria-label={`Forma de onda del oscilador ${field === 'osc1' ? '1' : '2'}`}
        onChange={(event) => changeSynth({ [field]: event.target.value as Waveform })}
      >
        {WAVES.map((wave) => (
          <option key={wave.id} value={wave.id}>{wave.label}</option>
        ))}
      </select>
    </span>
  );

  return (
    <aside className="synth-lab" aria-label="Taller de sonido">
      <div className="lab-head">
        <div>
          <div className="eyebrow">TALLER DE SONIDO</div>
          <h2>{instrument.name}</h2>
          <div className="lab-badges">
            <span className="source-badge">{instrument.source === 'synth' ? 'Síntesis Aero' : instrument.source === 'sf2' ? 'SoundFont SF2' : 'Muestra'}</span>
            <span>{instrument.category}</span>
            {usage > 0 && <span>{usage} {usage === 1 ? 'uso' : 'usos'}</span>}
          </div>
        </div>
        <div className="lab-head-actions">
          <button
            type="button"
            className={`icon-btn ${instrument.favorite ? 'is-favorite' : ''}`}
            aria-label={instrument.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
            aria-pressed={instrument.favorite}
            title="Favorito"
            onClick={() => void dispatch({ type: 'instrument.update', instrumentId: instrument.id, patch: { favorite: !instrument.favorite } })}
          >
            <Heart size={16} fill={instrument.favorite ? 'currentColor' : 'none'} />
          </button>
          <button type="button" className="icon-btn" aria-label="Duplicar instrumento" title="Duplicar como sonido nuevo" onClick={() => void duplicate()}>
            <Copy size={16} />
          </button>
          {!instrument.builtin && (
            <button type="button" className="icon-btn icon-btn-danger" aria-label="Eliminar instrumento" title="Eliminar de la biblioteca" onClick={() => void remove()}>
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </div>

      <p className="lab-description">{instrument.description}</p>

      <div className="lab-cta-row">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void preview()} disabled={previewing}>
          <Play size={14} fill="currentColor" /> {previewing ? 'Cargando…' : 'Escuchar prueba'}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${assigned ? 'btn-success-soft' : 'btn-primary'}`}
          disabled={assigned || !canAssign}
          onClick={() => void assign()}
        >
          {assigned ? <><Check size={15} /> En uso en {active?.name}</> : <><SlidersHorizontal size={15} /> Usar en la pista activa</>}
        </button>
      </div>

      {!canAssign && <p className="lab-note">Abre una canción para poder asignar este instrumento a una pista.</p>}

      {instrument.source === 'synth' && instrument.synth && (
        <>
          <div className="lab-section">
            <div className="lab-section-title"><span>01</span><strong>Osciladores</strong><small>la materia del sonido</small></div>
            <div className="lab-wave-row">
              <label>
                <span>Onda 1</span>
                {waveSelect('osc1')}
              </label>
              <label>
                <span>Onda 2</span>
                {waveSelect('osc2')}
              </label>
            </div>
            <SliderRow label="Nivel oscilador 1" value={synthDraft.osc1Gain} min={SYNTH_LIMITS.osc1Gain.min} max={SYNTH_LIMITS.osc1Gain.max} step={SYNTH_LIMITS.osc1Gain.step} display={`${Math.round(synthDraft.osc1Gain * 100)}%`} onChange={(v) => changeSynth({ osc1Gain: v })} />
            <SliderRow label="Nivel oscilador 2" value={synthDraft.osc2Gain} min={SYNTH_LIMITS.osc2Gain.min} max={SYNTH_LIMITS.osc2Gain.max} step={SYNTH_LIMITS.osc2Gain.step} display={`${Math.round(synthDraft.osc2Gain * 100)}%`} onChange={(v) => changeSynth({ osc2Gain: v })} />
            <div className="lab-two-col">
              <SliderRow label="Octava 1" value={synthDraft.osc1Octave} min={-2} max={2} step={1} display={`${synthDraft.osc1Octave > 0 ? '+' : ''}${synthDraft.osc1Octave}`} onChange={(v) => changeSynth({ osc1Octave: Math.round(v) })} />
              <SliderRow label="Octava 2" value={synthDraft.osc2Octave} min={-2} max={2} step={1} display={`${synthDraft.osc2Octave > 0 ? '+' : ''}${synthDraft.osc2Octave}`} onChange={(v) => changeSynth({ osc2Octave: Math.round(v) })} />
            </div>
            <SliderRow label="Desafinado del osc 2" value={synthDraft.osc2Detune} min={SYNTH_LIMITS.osc2Detune.min} max={SYNTH_LIMITS.osc2Detune.max} step={1} display={`${Math.round(synthDraft.osc2Detune)} ct`} onChange={(v) => changeSynth({ osc2Detune: v })} />
            <div className="lab-two-col">
              <SliderRow label="FM · profundidad" value={synthDraft.fmIndex} min={0} max={SYNTH_LIMITS.fmIndex.max} step={0.05} display={synthDraft.fmIndex.toFixed(2)} onChange={(v) => changeSynth({ fmIndex: v })} title="Cantidad de modulación de frecuencia; 0 la desactiva" />
              <SliderRow label="FM · ratio" value={synthDraft.fmRatio} min={SYNTH_LIMITS.fmRatio.min} max={SYNTH_LIMITS.fmRatio.max} step={0.25} display={`${synthDraft.fmRatio.toFixed(2)}×`} onChange={(v) => changeSynth({ fmRatio: v })} />
            </div>
            <SliderRow label="Aire / ruido" value={synthDraft.noise} min={0} max={0.5} step={0.01} display={`${Math.round(synthDraft.noise * 100)}%`} onChange={(v) => changeSynth({ noise: v })} />
            <div className="lab-two-col">
              <SliderRow label="Voces" value={synthDraft.unison} min={1} max={4} step={1} display={`${synthDraft.unison}`} onChange={(v) => changeSynth({ unison: Math.round(v) })} />
              <SliderRow label="Dispersión" value={synthDraft.spread} min={0} max={40} step={0.5} display={`${Math.round(synthDraft.spread)} ct`} onChange={(v) => changeSynth({ spread: v })} />
            </div>
          </div>

          <div className="lab-section">
            <div className="lab-section-title"><span>02</span><strong>Envolvente</strong><small>cómo nace y muere la nota</small></div>
            <SliderRow label="Ataque" value={synthDraft.attack} min={0.001} max={3} step={0.005} display={fmtTime(synthDraft.attack)} onChange={(v) => changeSynth({ attack: v })} />
            <SliderRow label="Decaimiento" value={synthDraft.decay} min={0.01} max={4} step={0.01} display={fmtTime(synthDraft.decay)} onChange={(v) => changeSynth({ decay: v })} />
            <SliderRow label="Sostén" value={synthDraft.sustain} min={0} max={1} step={0.01} display={`${Math.round(synthDraft.sustain * 100)}%`} onChange={(v) => changeSynth({ sustain: v })} />
            <SliderRow label="Release" value={synthDraft.release} min={0.02} max={5} step={0.01} display={fmtTime(synthDraft.release)} onChange={(v) => changeSynth({ release: v })} />
          </div>

          <div className="lab-section">
            <div className="lab-section-title"><span>03</span><strong>Filtro y movimiento</strong><small>color, brillo y vida</small></div>
            <SliderRow label="Corte de filtro" value={synthDraft.cutoff} min={180} max={14000} step={10} display={fmtHz(synthDraft.cutoff)} onChange={(v) => changeSynth({ cutoff: v })} />
            <SliderRow label="Resonancia" value={synthDraft.resonance} min={0.1} max={18} step={0.1} display={synthDraft.resonance.toFixed(1)} onChange={(v) => changeSynth({ resonance: v })} />
            <SliderRow label="Envolvente de filtro" value={synthDraft.filterEnv} min={-2} max={5} step={0.05} display={`${synthDraft.filterEnv > 0 ? '+' : ''}${synthDraft.filterEnv.toFixed(2)} oct`} onChange={(v) => changeSynth({ filterEnv: v })} />
            <div className="lab-two-col">
              <SliderRow label="LFO · velocidad" value={synthDraft.lfoRate} min={0.1} max={12} step={0.1} display={`${synthDraft.lfoRate.toFixed(1)} Hz`} onChange={(v) => changeSynth({ lfoRate: v })} />
              <SliderRow label="LFO · vibrato" value={synthDraft.lfoDepth} min={0} max={40} step={0.5} display={`${Math.round(synthDraft.lfoDepth)} ct`} onChange={(v) => changeSynth({ lfoDepth: v })} />
            </div>
            <label className="field">
              <span>Formante vocal (coro)</span>
              <span className="select-wrap">
                <select
                  value={synthDraft.formant ?? 'none'}
                  aria-label="Formante vocal del coro"
                  onChange={(event) => changeSynth({ formant: event.target.value as VocalFormant })}
                >
                  {FORMANTS.map((f) => (
                    <option key={f.id} value={f.id}>{f.label}</option>
                  ))}
                </select>
              </span>
            </label>
          </div>

          <div className="lab-footer-actions">
            {instrument.builtin && (
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => void reset()}>
                <RefreshCcw size={14} /> Restaurar sonido original
              </button>
            )}
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => void duplicate()}>
              <Copy size={14} /> Duplicar como nuevo
            </button>
          </div>
          <p className="lab-note">Los cambios se guardan al instante en este equipo. Duplica el sonido si quieres conservar el original.</p>
        </>
      )}

      {instrument.source === 'sf2' && instrument.sf2 && (
        <div className="lab-section">
          <div className="lab-section-title"><span>SF2</span><strong>Ficha del preset</strong><small>muestreado nota a nota</small></div>
          <dl className="lab-facts">
            <div><dt>Archivo</dt><dd>{instrument.sf2.fileName}</dd></div>
            <div><dt>Preset</dt><dd>#{instrument.sf2.presetIndex + 1}</dd></div>
            <div><dt>Banco / programa</dt><dd>{instrument.sf2.bank} / {instrument.sf2.program}</dd></div>
            <div><dt>Origen</dt><dd>{instrument.sf2.origin === 'bundled' ? 'Incluido con PianoMan' : 'Importado por ti'}</dd></div>
          </dl>
          <p className="lab-note">
            Este sonido se reproduce directamente del SoundFont: PianoMan lee sus zonas, notas raíz, bucles y envolventes. El sintetizador Aero está disponible en los instrumentos de la categoría «Sintetizadores» y en los sonidos propios.
          </p>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => void duplicate()}>
            <Copy size={14} /> Duplicar ficha
          </button>
        </div>
      )}

      {instrument.source === 'sample' && instrument.sample && sampleDraft && (
        <div className="lab-section">
          <div className="lab-section-title"><span>SMP</span><strong>Muestra importada</strong><small>afina y moldea el audio</small></div>
          <dl className="lab-facts">
            <div><dt>Archivo</dt><dd>{instrument.sample.originalName}</dd></div>
          </dl>
          <label className="field">
            <span>Nota raíz · {midiToName(sampleDraft.rootKey)}</span>
            <input
              type="range"
              min={0}
              max={127}
              step={1}
              value={sampleDraft.rootKey}
              onChange={(event) => changeSample({ rootKey: Math.round(Number(event.target.value)) })}
              aria-label="Nota raíz de la muestra"
            />
          </label>
          <SliderRow label="Ganancia" value={sampleDraft.gain} min={0} max={2} step={0.01} display={`${Math.round(sampleDraft.gain * 100)}%`} onChange={(v) => changeSample({ gain: v })} />
          <SliderRow label="Ataque" value={sampleDraft.attack} min={0} max={3} step={0.005} display={fmtTime(Math.max(0.001, sampleDraft.attack))} onChange={(v) => changeSample({ attack: v })} />
          <SliderRow label="Release" value={sampleDraft.release} min={0.02} max={5} step={0.01} display={fmtTime(sampleDraft.release)} onChange={(v) => changeSample({ release: v })} />
          <label className="lab-checkbox">
            <input type="checkbox" checked={sampleDraft.loop} onChange={(event) => changeSample({ loop: event.target.checked })} />
            <span>Reproducir en bucle mientras se mantiene la nota</span>
          </label>
          <p className="lab-note">La muestra se afina cromáticamente desde la nota raíz: elige la nota que suena a altura real en C4 (o la que corresponda).</p>
        </div>
      )}

      <div className="lab-tip">
        <Volume2 size={15} />
        <span>Prueba con auriculares o tus altavoces. Cada cambio suena en la siguiente nota que toques.</span>
      </div>
    </aside>
  );
}
