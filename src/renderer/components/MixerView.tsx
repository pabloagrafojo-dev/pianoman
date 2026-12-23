import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  AudioWaveform,
  Music2,
  Radio,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type { SongFx, SongTrack } from '../../shared/types';
import { DEFAULT_FX, clamp, midiToName } from '../../shared/music';
import { FX_LIBRARY } from '../../shared/fxLibrary';
import { useApp } from '../state/AppContext';
import { activeProject, activeSong, activeTrack, findInstrument } from '../lib/selectors';
import { Meter } from './Meter';

function FxSlider({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}) {
  const pct = clamp(((value - min) / (max - min)) * 100, 0, 100);
  return (
    <label className="fx-slider">
      <span className="fx-slider-head">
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

function ChannelStrip({
  track,
  instrumentName,
  active,
  onSelect,
  onPatch,
}: {
  track: SongTrack;
  instrumentName: string;
  active: boolean;
  onSelect: () => void;
  onPatch: (patch: Partial<SongTrack>) => void;
}) {
  const panLabel = Math.abs(track.pan) < 0.02 ? 'C' : track.pan < 0 ? `I${Math.round(Math.abs(track.pan) * 100)}` : `D${Math.round(track.pan * 100)}`;
  return (
    <section className={`channel-strip ${active ? 'is-active' : ''}`} style={{ ['--channel-color' as string]: track.color }} aria-label={`Canal ${track.name}`}>
      <button type="button" className="channel-head" onClick={onSelect} title="Seleccionar esta pista como activa">
        <span className="channel-color-bar" aria-hidden="true" />
        <strong>{track.name}</strong>
        <small>{instrumentName}</small>
      </button>

      <div className="channel-pan">
        <div className="channel-row-head">
          <span>PANEo</span>
          <strong>{panLabel}</strong>
        </div>
        <input
          type="range"
          min={-1}
          max={1}
          step={0.01}
          value={track.pan}
          onChange={(event) => onPatch({ pan: Number(event.target.value) })}
          aria-label={`Paneo de ${track.name}`}
        />
      </div>

      <div className="channel-fader-wrap">
        <input
          type="range"
          className="channel-fader"
          min={0}
          max={1.2}
          step={0.01}
          value={track.volume}
          onChange={(event) => onPatch({ volume: Number(event.target.value) })}
          aria-label={`Volumen de ${track.name}`}
        />
        <div className="channel-db">
          <strong>{Math.round(track.volume * 100)}</strong>
          <small>nivel</small>
        </div>
      </div>

      <div className="channel-ms" role="group" aria-label={`Mute y solo de ${track.name}`}>
        <button type="button" className={track.muted ? 'is-muted' : ''} aria-pressed={track.muted} onClick={() => onPatch({ muted: !track.muted })} title="Silenciar pista">
          M
        </button>
        <button type="button" className={track.solo ? 'is-solo' : ''} aria-pressed={track.solo} onClick={() => onPatch({ solo: !track.solo })} title="Escuchar solo esta pista">
          S
        </button>
      </div>

      <div className="channel-sends">
        <div className="channel-sends-title">EFECTO Y ENVÍOS</div>
        <select
          className="channel-fx-select"
          value={track.fxPresetId ?? ''}
          onChange={(event) => onPatch({ fxPresetId: event.target.value || null })}
          aria-label={`Efecto de biblioteca de ${track.name}`}
        >
          <option value="">Directo</option>
          {FX_LIBRARY.map((fx) => (
            <option key={fx.id} value={fx.id}>{fx.name}</option>
          ))}
        </select>
        <label>
          <span><i style={{ background: '#0b6f79' }} /> Reverb</span>
          <input type="range" min={0} max={1} step={0.01} value={track.reverbSend} onChange={(event) => onPatch({ reverbSend: Number(event.target.value) })} aria-label={`Envío de ${track.name} a reverb`} />
        </label>
        <label>
          <span><i style={{ background: '#c05633' }} /> Delay</span>
          <input type="range" min={0} max={1} step={0.01} value={track.delaySend} onChange={(event) => onPatch({ delaySend: Number(event.target.value) })} aria-label={`Envío de ${track.name} a delay`} />
        </label>
        <label>
          <span><i style={{ background: '#4a67b1' }} /> Chorus</span>
          <input type="range" min={0} max={1} step={0.01} value={track.chorusSend} onChange={(event) => onPatch({ chorusSend: Number(event.target.value) })} aria-label={`Envío de ${track.name} a chorus`} />
        </label>
      </div>

      <div className="channel-foot">
        <span className="color-dot" style={{ background: track.color }} />
        <span>{track.notes.length} notas</span>
        {track.notes.length > 0 && <span>· {midiToName(Math.min(...track.notes.map((n) => n.pitch)))}–{midiToName(Math.max(...track.notes.map((n) => n.pitch)))}</span>}
      </div>
    </section>
  );
}

export function MixerView() {
  const { workspace, dispatch, toast } = useApp();
  const project = activeProject(workspace);
  const song = activeSong(workspace);
  const active = activeTrack(workspace);
  const [fxDraft, setFxDraft] = useState<SongFx>(song?.fx ?? DEFAULT_FX);
  const [audioBusy, setAudioBusy] = useState(false);

  useEffect(() => {
    if (song) setFxDraft(song.fx);
  }, [song?.id]);

  if (!project || !song) {
    return (
      <div className="view-pad">
        <div className="empty-state">
          <SlidersHorizontal size={30} />
          <h2>No hay una mezcla abierta</h2>
          <p>Elige un proyecto y una canción para ajustar sus canales y efectos.</p>
          <button type="button" className="btn btn-primary" onClick={() => void dispatch({ type: 'ui.set', patch: { view: 'hub' } })}>
            Ir a proyectos
          </button>
        </div>
      </div>
    );
  }

  const updateTrack = async (trackId: string, patch: Partial<SongTrack>) => {
    await dispatch({ type: 'track.update', projectId: project.id, songId: song.id, trackId, patch });
  };

  const updateFx = (patch: Partial<SongFx>) => {
    const next = { ...fxDraft, ...patch };
    setFxDraft(next);
    void dispatch({ type: 'fx.update', projectId: project.id, songId: song.id, patch });
  };

  const resetFx = async () => {
    const result = await dispatch({ type: 'fx.update', projectId: project.id, songId: song.id, patch: { ...DEFAULT_FX } });
    if (result.ok) {
      setFxDraft({ ...DEFAULT_FX });
      toast('Efectos devueltos a su ajuste de partida.', 'success');
    }
  };

  const clearSolo = async () => {
    const soloTracks = song.tracks.filter((t) => t.solo);
    for (const track of soloTracks) await updateTrack(track.id, { solo: false });
  };

  const hasSolo = song.tracks.some((t) => t.solo);

  const importBackingAudio = async () => {
    if (audioBusy) return;
    setAudioBusy(true);
    try {
      const imported = await window.pianoMan.importAudioFile(project.id, song.id);
      if (imported.canceled) return;
      if (imported.error || !imported.fileName || !imported.originalName) {
        toast(imported.error ?? 'No se pudo importar el audio.', 'error');
        return;
      }
      const result = await dispatch({
        type: 'audio.set',
        projectId: project.id,
        songId: song.id,
        audioTrack: { fileName: imported.fileName, originalName: imported.originalName, gain: 0.7, muted: false },
      });
      if (result.ok) toast('Audio de acompañamiento añadido a la canción.', 'success');
    } catch (error) {
      toast(`No se pudo importar el audio: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setAudioBusy(false);
    }
  };

  const patchAudio = (patch: Partial<NonNullable<typeof song.audioTrack>>) => {
    if (!song.audioTrack) return;
    void dispatch({ type: 'audio.set', projectId: project.id, songId: song.id, audioTrack: { ...song.audioTrack, ...patch } });
  };

  return (
    <div className="view-pad mixer-view">
      <header className="view-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> MEZCLA Y ESPACIO · {song.title.toUpperCase()}
          </div>
          <h1>Mezcla <em>a tu manera</em></h1>
          <p>Equilibra los canales, decide cuánto espacio necesita cada instrumento y dale a la sala su propio aire.</p>
        </div>
        <div className="view-heading-actions">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => void dispatch({ type: 'ui.set', patch: { view: 'studio' } })}>
            <ArrowLeft size={15} /> Volver al estudio
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void resetFx()}>
            <RotateCcw size={15} /> Restaurar efectos
          </button>
        </div>
      </header>

      <div className="mix-layout">
        <section className="mixer-board glass" aria-labelledby="mixer-heading">
          <div className="mixer-board-head">
            <div>
              <div className="eyebrow">CONSOLA</div>
              <h2 id="mixer-heading">Canales <span>{song.tracks.length}</span></h2>
            </div>
            <div className="mixer-head-actions">
              {hasSolo && (
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => void clearSolo()}>
                  Quitar solo
                </button>
              )}
              <span className="mixer-hint">M silencia · S aísla · clic en el nombre para activar la pista</span>
            </div>
          </div>

          <div className="mixer-scroll">
            <div className="mixer-strips">
              {song.tracks.map((track) => (
                <ChannelStrip
                  key={track.id}
                  track={track}
                  instrumentName={findInstrument(workspace, track.instrumentId).name}
                  active={active?.id === track.id}
                  onSelect={() => void dispatch({ type: 'ui.set', patch: { activeTrackId: track.id } })}
                  onPatch={(patch) => void updateTrack(track.id, patch)}
                />
              ))}
              <div className="mixer-master-strip">
                <div className="channel-head">
                  <span className="channel-color-bar is-master" aria-hidden="true" />
                  <strong>Salida</strong>
                  <small>Master</small>
                </div>
                <div className="master-meter-large">
                  <Meter vertical label="Medidor de salida maestro" />
                </div>
                <div className="master-meta">
                  <span>Volumen general</span>
                  <strong>{Math.round(workspace.settings.masterVolume * 100)}%</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={workspace.settings.masterVolume}
                  onChange={(event) => void dispatch({ type: 'settings.update', patch: { masterVolume: Number(event.target.value) } })}
                  aria-label="Volumen general"
                />
                <p className="master-note">La salida pasa por un compresor suave para evitar saturación cuando tocas acordes amplios.</p>
              </div>
            </div>
          </div>
          <div className="mixer-audio-bed">
            <span className="audio-bed-icon"><Music2 size={18} /></span>
            {song.audioTrack ? (
              <>
                <div className="audio-bed-copy">
                  <span className="eyebrow">ACOMPAÑAMIENTO</span>
                  <strong>{song.audioTrack.originalName}</strong>
                  <small>Suena con el transporte, se mezcla con los efectos y entra en la exportación de audio.</small>
                </div>
                <label className="audio-bed-gain">
                  <span>Volumen <strong>{Math.round(song.audioTrack.gain * 100)}%</strong></span>
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.01}
                    value={song.audioTrack.gain}
                    onChange={(event) => patchAudio({ gain: Number(event.target.value) })}
                    aria-label="Volumen del audio de acompañamiento"
                  />
                </label>
                <button
                  type="button"
                  className={`btn btn-sm ${song.audioTrack.muted ? 'btn-primary' : 'btn-secondary'}`}
                  aria-pressed={song.audioTrack.muted}
                  onClick={() => patchAudio({ muted: !song.audioTrack!.muted })}
                >
                  {song.audioTrack.muted ? 'Reactivar' : 'Silenciar'}
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn-danger"
                  aria-label="Quitar audio de acompañamiento"
                  title="Quitar audio de acompañamiento"
                  onClick={() => void dispatch({ type: 'audio.set', projectId: project.id, songId: song.id, audioTrack: null })}
                >
                  <Trash2 size={16} />
                </button>
              </>
            ) : (
              <>
                <div className="audio-bed-copy">
                  <span className="eyebrow">ACOMPAÑAMIENTO</span>
                  <strong>¿Tienes una base o una maqueta?</strong>
                  <small>Importa un MP3, WAV, OGG, FLAC, M4A, AAC u OPUS y toca encima. También se incluye en la mezcla exportada.</small>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void importBackingAudio()} disabled={audioBusy}>
                  <Upload size={15} /> {audioBusy ? 'Importando…' : 'Añadir audio'}
                </button>
              </>
            )}
          </div>
        </section>

        <aside className="fx-panel" aria-labelledby="fx-heading">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">ESPACIO GLOBAL</div>
              <h2 id="fx-heading">Efectos <span>3</span></h2>
            </div>
            <span className="panel-icon"><Sparkles size={18} /></span>
          </div>

          <section className="fx-module">
            <div className="fx-module-head">
              <span className="fx-icon"><AudioWaveform size={17} /></span>
              <div><strong>Reverb de sala</strong><small>Una sala que crece contigo</small></div>
            </div>
            <FxSlider label="Duración de la cola" value={fxDraft.reverbTime} min={0.2} max={8} step={0.1} display={`${fxDraft.reverbTime.toFixed(1)} s`} onChange={(v) => updateFx({ reverbTime: v })} />
            <FxSlider label="Cantidad de sala" value={fxDraft.reverbMix} min={0} max={1} step={0.01} display={`${Math.round(fxDraft.reverbMix * 100)}%`} onChange={(v) => updateFx({ reverbMix: v })} />
          </section>

          <section className="fx-module">
            <div className="fx-module-head">
              <span className="fx-icon"><Radio size={17} /></span>
              <div><strong>Eco de marea</strong><small>Repeticiones que se alejan</small></div>
            </div>
            <FxSlider label="Tiempo del eco" value={fxDraft.delayTime} min={0.04} max={1.6} step={0.01} display={`${Math.round(fxDraft.delayTime * 1000)} ms`} onChange={(v) => updateFx({ delayTime: v })} />
            <FxSlider label="Realimentación" value={fxDraft.delayFeedback} min={0} max={0.85} step={0.01} display={`${Math.round(fxDraft.delayFeedback * 100)}%`} onChange={(v) => updateFx({ delayFeedback: v })} />
            <FxSlider label="Mezcla del eco" value={fxDraft.delayMix} min={0} max={1} step={0.01} display={`${Math.round(fxDraft.delayMix * 100)}%`} onChange={(v) => updateFx({ delayMix: v })} />
          </section>

          <section className="fx-module">
            <div className="fx-module-head">
              <span className="fx-icon"><SlidersHorizontal size={17} /></span>
              <div><strong>Chorus de cristal</strong><small>Ensancha y da movimiento</small></div>
            </div>
            <FxSlider label="Velocidad" value={fxDraft.chorusRate} min={0.05} max={5} step={0.05} display={`${fxDraft.chorusRate.toFixed(2)} Hz`} onChange={(v) => updateFx({ chorusRate: v })} />
            <FxSlider label="Profundidad" value={fxDraft.chorusDepth} min={0} max={1} step={0.01} display={`${Math.round(fxDraft.chorusDepth * 100)}%`} onChange={(v) => updateFx({ chorusDepth: v })} />
            <FxSlider label="Mezcla del chorus" value={fxDraft.chorusMix} min={0} max={1} step={0.01} display={`${Math.round(fxDraft.chorusMix * 100)}%`} onChange={(v) => updateFx({ chorusMix: v })} />
          </section>

          <div className="fx-tip">
            <Volume2 size={16} />
            <p>Los <strong>envíos</strong> de cada canal alimentan estos tres efectos. Baja una mezcla al 0 % para apagar ese efecto en toda la canción.</p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm btn-block" onClick={() => void dispatch({ type: 'ui.set', patch: { view: 'instruments' } })}>
            <Sparkles size={15} /> Abrir taller de instrumentos
          </button>
        </aside>
      </div>
    </div>
  );
}
