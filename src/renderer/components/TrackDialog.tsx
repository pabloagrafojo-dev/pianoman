import { useState, type FormEvent } from 'react';
import { Layers, Plus } from 'lucide-react';
import type { Clef } from '../../shared/types';
import { defaultClefForInstrument, defaultTrackName, getDefaultInstrument, newTrackId } from '../../shared/factory';
import { useApp } from '../state/AppContext';
import { activeProject, activeSong } from '../lib/selectors';
import { Modal } from './Modal';
import { InstrumentOptions } from './InstrumentOptions';

export function TrackDialog({ onClose }: { onClose: () => void }) {
  const { workspace, dispatch, toast } = useApp();
  const project = activeProject(workspace);
  const song = activeSong(workspace);

  const initialInstrument = getDefaultInstrument(workspace)?.id ?? 'synth.gran-piano';

  const [name, setName] = useState('');
  const [instrumentId, setInstrumentId] = useState(initialInstrument);
  const [clef, setClef] = useState<Clef>(
    defaultClefForInstrument(workspace.instruments.find((i) => i.id === initialInstrument) ?? workspace.instruments[0]),
  );
  const [clefTouched, setClefTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!project || !song) {
    return (
      <Modal title="Sin canción activa" size="sm" onClose={onClose}>
        <p className="modal-note">Abre una canción antes de añadir una pista.</p>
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
    setBusy(true);
    try {
      const id = newTrackId();
      const result = await dispatch({
        type: 'track.create',
        projectId: project.id,
        songId: song.id,
        input: {
          id,
          name: name.trim() || defaultTrackName(workspace, song, instrumentId),
          instrumentId,
          clef,
        },
      });
      if (result.ok) {
        toast('Nueva pista lista para recibir notas.', 'success');
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Una pista nueva, otro color"
      eyebrow="AÑADIR PISTA"
      description={`Se añadirá a «${song.title}». Cada pista tiene su propio instrumento, clave, volumen y partitura.`}
      size="md"
      onClose={onClose}
      testId="track-dialog"
    >
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <div className="form-grid two-col">
          <label className="field">
            <span>Nombre de la pista <small>opcional</small></span>
            <input type="text" value={name} maxLength={80} placeholder="Ej. Cuerdas, Chelo, Coro…" onChange={(event) => setName(event.target.value)} />
          </label>
          <div className="field" role="group" aria-label="Clave">
            <span>Clave</span>
            <div className="segmented-field">
              <button type="button" aria-label="Clave de Sol" className={clef === 'treble' ? 'is-active' : ''} aria-pressed={clef === 'treble'} onClick={() => { setClef('treble'); setClefTouched(true); }}>𝄞 Sol</button>
              <button type="button" aria-label="Clave de Fa" className={clef === 'bass' ? 'is-active' : ''} aria-pressed={clef === 'bass'} onClick={() => { setClef('bass'); setClefTouched(true); }}>𝄢 Fa</button>
            </div>
          </div>
        </div>
        <label className="field">
          <span>Instrumento</span>
          <span className="select-wrap">
            <select value={instrumentId} onChange={(event) => chooseInstrument(event.target.value)}>
              <InstrumentOptions instruments={workspace.instruments} />
            </select>
          </span>
        </label>
        <div className="form-hint">
          <Layers size={15} />
          <span>El color de la pista se asigna automáticamente para distinguirla en la partitura, el mezclador y el guion. Podrás ajustar volumen, paneo y efectos en Mezcla.</span>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-quiet" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <Plus size={16} /> {busy ? 'Creando…' : 'Añadir pista'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
