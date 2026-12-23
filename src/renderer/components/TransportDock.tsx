import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  BellRing,
  ChevronUp,
  Circle,
  Pause,
  Play,
  Repeat2,
  Square,
  Volume2,
} from 'lucide-react';
import { barBeat, beatsPerBar, clamp, timeSignatureName, totalBeats } from '../../shared/music';
import { useApp } from '../state/AppContext';
import { studio } from '../state/studio';
import { activeSong } from '../lib/selectors';
import { Meter } from './Meter';

export function TransportDock() {
  const { workspace, dispatch, toast } = useApp();
  const snapshot = useSyncExternalStore(studio.subscribe, studio.getSnapshot);
  const song = activeSong(workspace);
  const [loopOpen, setLoopOpen] = useState(false);
  const [loopStart, setLoopStart] = useState(workspace.ui.loopStartBar);
  const [loopEnd, setLoopEnd] = useState(workspace.ui.loopEndBar);
  const settings = workspace.settings;

  useEffect(() => {
    setLoopStart(workspace.ui.loopStartBar);
    setLoopEnd(workspace.ui.loopEndBar);
  }, [workspace.ui.loopStartBar, workspace.ui.loopEndBar, workspace.ui.activeSongId]);

  if (!song) return null;
  const barLen = beatsPerBar(song.timeSignature);
  const totalBars = Math.max(1, Math.ceil(totalBeats(song) / barLen - 1e-6));
  const pos = barBeat(snapshot.currentBeat, song.timeSignature);
  const status = snapshot.preparing ? 'PREPARANDO' : snapshot.recording ? 'GRABANDO' : snapshot.playing ? 'REPRODUCIENDO' : 'EN ESPERA';

  const toggleMetronome = () => {
    void dispatch({ type: 'settings.update', patch: { metronome: !settings.metronome } });
  };
  const changeMaster = (value: number) => {
    void dispatch({ type: 'settings.update', patch: { masterVolume: clamp(value, 0, 1) } });
  };
  const applyLoopRange = async () => {
    const maxBar = Math.max(totalBars, workspace.ui.loopStartBar, workspace.ui.loopEndBar);
    const start = clamp(Math.round(loopStart), 1, maxBar);
    const end = clamp(Math.round(loopEnd), 1, maxBar);
    if (end < start) {
      toast('El final del bucle debe ser igual o posterior al compás inicial.', 'error');
      return;
    }
    const result = await dispatch({ type: 'ui.set', patch: { loopStartBar: start, loopEndBar: end } });
    if (result.ok) {
      setLoopOpen(false);
      if (!workspace.ui.loopEnabled) toast(`Bucle preparado: compases ${start}–${end}.`, 'success');
    }
  };

  return (
    <div className="transport-wrap">
      {loopOpen && (
        <div className="loop-popover" role="dialog" aria-label="Rango de bucle">
          <div className="loop-popover-head">
            <div>
              <div className="eyebrow">REPETICIÓN</div>
              <strong>Compases del bucle</strong>
            </div>
            <button type="button" className="icon-btn icon-btn-sm" aria-label="Cerrar rango de bucle" onClick={() => setLoopOpen(false)}>
              ×
            </button>
          </div>
          <div className="loop-range-fields">
            <label>
              <span>Desde</span>
              <input
                type="number"
                min={1}
                max={999}
                value={loopStart}
                onChange={(event) => setLoopStart(Number(event.target.value) || 1)}
                aria-label="Compás inicial del bucle"
              />
            </label>
            <span className="loop-dash" aria-hidden="true">—</span>
            <label>
              <span>Hasta</span>
              <input
                type="number"
                min={1}
                max={999}
                value={loopEnd}
                onChange={(event) => setLoopEnd(Number(event.target.value) || 1)}
                aria-label="Compás final del bucle"
              />
            </label>
          </div>
          <div className="loop-popover-foot">
            <small>
              {timeSignatureName(song.timeSignature)} · {totalBars} compases
            </small>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void applyLoopRange()}>
              Aplicar
            </button>
          </div>
        </div>
      )}

      <footer className="transport-dock glass" aria-label="Controles de transporte">
        <div className="transport-position" aria-live="off">
          <span className="dock-label">COMPÁS · TIEMPO</span>
          <div className="position-readout" data-testid="transport-position">
            <strong>{String(pos.bar).padStart(3, '0')}</strong>
            <span>/</span>
            <span>{String(pos.beat).padStart(2, '0')}</span>
          </div>
          <span className={`transport-state ${snapshot.recording ? 'is-recording' : snapshot.playing ? 'is-playing' : ''}`}>
            <i aria-hidden="true" /> {status}
          </span>
        </div>

        <div className="transport-controls" role="group" aria-label="Transporte">
          <button
            type="button"
            className={`transport-toggle ${settings.metronome ? 'is-active' : ''}`}
            aria-pressed={settings.metronome}
            aria-label="Metrónomo"
            title="Metrónomo"
            onClick={toggleMetronome}
          >
            <BellRing size={18} />
          </button>
          <button type="button" className="transport-btn" aria-label="Detener" title="Detener" onClick={() => void studio.stop()}>
            <Square size={16} fill="currentColor" />
          </button>
          <button
            type="button"
            className="transport-play"
            aria-label={snapshot.playing ? 'Pausar' : 'Reproducir'}
            title={snapshot.playing ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'}
            onClick={() => void studio.togglePlay()}
            disabled={snapshot.preparing}
            data-testid="transport-play"
          >
            {snapshot.preparing ? <span className="spinner" aria-hidden="true" /> : snapshot.playing ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}
          </button>
          <button
            type="button"
            className={`transport-record ${snapshot.recording ? 'is-recording' : ''}`}
            aria-label={snapshot.recording ? 'Dejar de grabar' : 'Grabar en la pista activa'}
            aria-pressed={snapshot.recording}
            title={snapshot.recording ? 'Dejar de grabar (R)' : 'Grabar (R)'}
            onClick={() => void studio.toggleRecord()}
            data-testid="transport-record"
          >
            <Circle size={17} fill="currentColor" />
          </button>
          <div className="transport-loop-group">
            <button
              type="button"
              className={`transport-toggle transport-loop-toggle ${workspace.ui.loopEnabled ? 'is-active' : ''}`}
              aria-pressed={workspace.ui.loopEnabled}
              aria-label="Activar bucle"
              title="Repetir rango de compases"
              onClick={() => void studio.toggleLoop()}
            >
              <Repeat2 size={18} />
              <span>Bucle</span>
            </button>
            <button
              type="button"
              className="transport-loop-more"
              aria-label="Configurar rango de bucle"
              aria-expanded={loopOpen}
              title="Rango del bucle"
              onClick={() => setLoopOpen((v) => !v)}
            >
              <ChevronUp size={13} />
            </button>
          </div>
        </div>

        <div className="transport-tempo">
          <span className="dock-label">TEMPO</span>
          <div>
            <strong>{song.bpm}</strong>
            <span>BPM</span>
          </div>
          <small>{timeSignatureName(song.timeSignature)} · Pulso de negra</small>
        </div>

        <div className="transport-meter-block">
          <span className="dock-label">SALIDA GENERAL</span>
          <Meter compact className="transport-meter" label="Nivel de salida general" />
          <small>{Math.round(settings.masterVolume * 100)}%</small>
        </div>

        <label className="transport-master">
          <Volume2 size={17} aria-hidden="true" />
          <span className="sr-only">Volumen general</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={settings.masterVolume}
            onChange={(event) => changeMaster(Number(event.target.value))}
            aria-label="Volumen general"
          />
        </label>
      </footer>
    </div>
  );
}
