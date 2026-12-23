import { useMemo, useState, type FormEvent } from 'react';
import { Music2, Plus } from 'lucide-react';
import type { Clef, KeySignature, TimeSignature } from '../../shared/types';
import { KEY_OPTIONS, TIME_SIGNATURE_OPTIONS, keyName, timeSignatureName } from '../../shared/music';
import { defaultClefForInstrument, getDefaultInstrument, newSongIds } from '../../shared/factory';
import { useApp } from '../state/AppContext';
import { activeProject, activeSong, activeTrack } from '../lib/selectors';
import { Modal } from './Modal';
import { InstrumentOptions } from './InstrumentOptions';

export function SongDialog({ mode, songId, onClose }: { mode: 'new' | 'edit'; songId?: string; onClose: () => void }) {
  const { workspace, dispatch, toast } = useApp();
  const project = activeProject(workspace);
  const contextSong = activeSong(workspace);
  const contextTrack = activeTrack(workspace);
  const target = songId ? project?.songs.find((s) => s.id === songId) : undefined;
  const source = target ?? contextSong;

  const initialInstrument = useMemo(() => {
    if (mode === 'edit') {
      const preferred = target?.tracks[0]?.instrumentId ?? contextTrack?.instrumentId;
      if (preferred && workspace.instruments.some((i) => i.id === preferred)) return preferred;
    }
    return getDefaultInstrument(workspace)?.id ?? 'synth.gran-piano';
  }, [contextTrack?.instrumentId, mode, target?.tracks, workspace.instruments]);

  const [title, setTitle] = useState(mode === 'edit' ? target?.title ?? '' : 'Nueva canción');
  const [composer, setComposer] = useState(mode === 'edit' ? target?.composer ?? '' : '');
  const [description, setDescription] = useState(mode === 'edit' ? target?.description ?? '' : '');
  const [bpm, setBpm] = useState(source?.bpm ?? 84);
  const [measureCount, setMeasureCount] = useState(mode === 'edit' ? target?.measures ?? 8 : 8);
  const [timeSignature, setTimeSignature] = useState<TimeSignature>(source ? { ...source.timeSignature } : { numerator: 4, denominator: 4 });
  const [keySignature, setKeySignature] = useState<KeySignature>(source ? { ...source.keySignature } : { fifths: 0, mode: 'major' });
  const [instrumentId, setInstrumentId] = useState(initialInstrument);
  const [clef, setClef] = useState<Clef>(target?.tracks[0]?.clef ?? defaultClefForInstrument(workspace.instruments.find((i) => i.id === initialInstrument) ?? workspace.instruments[0]));
  const [trackName, setTrackName] = useState('');
  const [clefTouched, setClefTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  if (!project || (mode === 'edit' && !target)) {
    return (
      <Modal title="Canción no encontrada" size="sm" onClose={onClose}>
        <p className="modal-note">La canción que intentas abrir ya no existe en este proyecto.</p>
        <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Cerrar</button></div>
      </Modal>
    );
  }

  const chooseInstrument = (id: string) => {
    setInstrumentId(id);
    if (!clefTouched) {
      const inst = workspace.instruments.find((i) => i.id === id);
      if (inst) setClef(defaultClefForInstrument(inst));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!title.trim()) {
      setLocalError('La canción necesita un título.');
      return;
    }
    setLocalError(null);
    setBusy(true);
    try {
      if (mode === 'edit' && target) {
        const result = await dispatch({
          type: 'song.update',
          projectId: project.id,
          songId: target.id,
          patch: {
            title: title.trim(),
            composer: composer.trim(),
            description: description.trim(),
            bpm,
            measures: Math.max(1, Math.min(512, measureCount)),
            timeSignature,
            keySignature,
          },
        });
        if (result.ok) {
          toast('Canción actualizada.', 'success');
          onClose();
        }
      } else {
        const ids = newSongIds();
        const instrumentName = workspace.instruments.find((i) => i.id === instrumentId)?.name.split(' · ')[0] ?? 'Instrumento';
        const result = await dispatch({
          type: 'song.create',
          projectId: project.id,
          input: {
            id: ids.songId,
            trackId: ids.trackId,
            title: title.trim(),
            composer: composer.trim(),
            description: description.trim(),
            bpm,
            timeSignature,
            keySignature,
            measures: Math.max(1, Math.min(256, measureCount)),
            clef,
            instrumentId,
            trackName: trackName.trim() || instrumentName,
          },
        });
        if (result.ok) {
          toast(`«${title.trim()}» añadida al proyecto.`, 'success');
          onClose();
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={mode === 'new' ? 'Una canción nueva' : `Configurar «${target?.title ?? ''}»`}
      eyebrow={mode === 'new' ? 'AÑADIR CANCIÓN' : 'FICHA DE CANCIÓN'}
      description={mode === 'new' ? 'Define el compás, la tonalidad y el tempo. La partitura empieza con la pista que elijas.' : 'Ajusta los datos de la obra. Cambiar el compás no transpone las notas existentes.'}
      size="lg"
      onClose={onClose}
      testId="song-dialog"
    >
      <form className="form-stack" onSubmit={(event) => void submit(event)} noValidate>
        {localError && <div className="form-error" role="alert">{localError}</div>}
        <div className="form-grid two-col">
          <label className="field">
            <span>Título</span>
            <input type="text" value={title} maxLength={120} required data-autofocus placeholder="Ej. Marea baja" onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="field">
            <span>Compositor/a <small>opcional</small></span>
            <input type="text" value={composer} maxLength={100} placeholder="Quien firma la obra" onChange={(event) => setComposer(event.target.value)} />
          </label>
        </div>
        <label className="field">
          <span>Descripción o nota de programa <small>opcional</small></span>
          <textarea rows={2} value={description} maxLength={600} placeholder="Una imagen, una intención, un recuerdo…" onChange={(event) => setDescription(event.target.value)} />
        </label>
        <div className="form-grid three-col">
          <label className="field">
            <span>Compás</span>
            <span className="select-wrap">
              <select
                value={`${timeSignature.numerator}/${timeSignature.denominator}`}
                onChange={(event) => {
                  const [n, d] = event.target.value.split('/').map(Number);
                  setTimeSignature({ numerator: n, denominator: d });
                }}
              >
                {TIME_SIGNATURE_OPTIONS.map((ts) => (
                  <option key={`${ts.numerator}/${ts.denominator}`} value={`${ts.numerator}/${ts.denominator}`}>{timeSignatureName(ts)}</option>
                ))}
              </select>
            </span>
          </label>
          <label className="field">
            <span>Tonalidad</span>
            <span className="select-wrap">
              <select
                value={`${keySignature.fifths}:${keySignature.mode}`}
                onChange={(event) => {
                  const [fifths, modeValue] = event.target.value.split(':');
                  setKeySignature({ fifths: Number(fifths), mode: modeValue === 'minor' ? 'minor' : 'major' });
                }}
              >
                {KEY_OPTIONS.map((key) => (
                  <option key={`${key.fifths}:${key.mode}`} value={`${key.fifths}:${key.mode}`}>{keyName(key)}</option>
                ))}
              </select>
            </span>
          </label>
          <label className="field">
            <span>Tempo (BPM)</span>
            <input type="number" min={30} max={300} step={1} value={bpm} onChange={(event) => setBpm(Math.max(30, Math.min(300, Math.round(Number(event.target.value) || 84))))} />
          </label>
        </div>
        <div className="form-grid three-col">
          <label className="field">
            <span>{mode === 'edit' ? 'Compases de la partitura' : 'Compases iniciales'}</span>
            <input type="number" min={1} max={mode === 'edit' ? 512 : 128} step={1} value={measureCount} onChange={(event) => setMeasureCount(Math.max(1, Math.min(mode === 'edit' ? 512 : 128, Math.round(Number(event.target.value) || 8))))} />
          </label>
          {mode === 'new' && (
            <>
              <label className="field">
                <span>Nombre de la primera pista</span>
                <input type="text" value={trackName} maxLength={80} placeholder="Ej. Piano principal" onChange={(event) => setTrackName(event.target.value)} />
              </label>
              <div className="field" role="group" aria-label="Clave">
                <span>Clave</span>
                <div className="segmented-field">
                  <button type="button" aria-label="Clave de Sol" className={clef === 'treble' ? 'is-active' : ''} aria-pressed={clef === 'treble'} onClick={() => { setClef('treble'); setClefTouched(true); }}>𝄞 Sol</button>
                  <button type="button" aria-label="Clave de Fa" className={clef === 'bass' ? 'is-active' : ''} aria-pressed={clef === 'bass'} onClick={() => { setClef('bass'); setClefTouched(true); }}>𝄢 Fa</button>
                </div>
              </div>
            </>
          )}
        </div>
        {mode === 'new' && (
          <label className="field">
            <span>Instrumento de la primera pista</span>
            <span className="select-wrap">
              <select value={instrumentId} onChange={(event) => chooseInstrument(event.target.value)}>
                <InstrumentOptions instruments={workspace.instruments} />
              </select>
            </span>
          </label>
        )}
        <div className="form-hint">
          <Music2 size={15} />
          <span>{mode === 'new' ? 'La pista se crea vacía y lista para grabar. Después puedes añadir cuerdas, vientos, sintetizadores…' : 'Los cambios de compás, tempo o tonalidad se aplican a toda la canción y a todas sus pistas.'}</span>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-quiet" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {mode === 'new' ? <Plus size={16} /> : <Music2 size={16} />} {busy ? 'Guardando…' : mode === 'new' ? 'Añadir canción' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
