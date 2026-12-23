import { useState, type FormEvent } from 'react';
import { FolderPlus, Sparkles } from 'lucide-react';
import type { Clef, KeySignature, TimeSignature } from '../../shared/types';
import {
  KEY_OPTIONS,
  TIME_SIGNATURE_OPTIONS,
  keyName,
  timeSignatureName,
} from '../../shared/music';
import {
  DEFAULT_INSTRUMENT_ID,
  LEGACY_DEFAULT_INSTRUMENT_ID,
  defaultClefForInstrument,
  getDefaultInstrument,
  newProjectIds,
} from '../../shared/factory';
import { useApp } from '../state/AppContext';
import { Modal } from './Modal';
import { InstrumentOptions } from './InstrumentOptions';

export function ProjectDialog({ mode, projectId, onClose }: { mode: 'new' | 'edit'; projectId?: string; onClose: () => void }) {
  const { workspace, dispatch, toast } = useApp();
  const project = projectId ? workspace.projects.find((p) => p.id === projectId) : undefined;

  const initialInstrument = getDefaultInstrument(workspace)?.id ?? 'synth.gran-piano';
  const recommendedIds = [DEFAULT_INSTRUMENT_ID, LEGACY_DEFAULT_INSTRUMENT_ID, 'synth.gran-piano'];
  const recommended = recommendedIds
    .map((id) => workspace.instruments.find((i) => i.id === id))
    .filter((i): i is NonNullable<typeof i> => Boolean(i));

  const [name, setName] = useState(project?.name ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const [songTitle, setSongTitle] = useState('Primera canción');
  const [composer, setComposer] = useState('');
  const [bpm, setBpm] = useState(84);
  const [measureCount, setMeasureCount] = useState(8);
  const [timeSignature, setTimeSignature] = useState<TimeSignature>({ numerator: 4, denominator: 4 });
  const [keySignature, setKeySignature] = useState<KeySignature>({ fifths: 0, mode: 'major' });
  const [instrumentId, setInstrumentId] = useState(initialInstrument);
  const [clef, setClef] = useState<Clef>(defaultClefForInstrument(workspace.instruments.find((i) => i.id === initialInstrument) ?? workspace.instruments[0]));
  const [clefTouched, setClefTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  if (mode === 'edit' && !project) {
    return (
      <Modal title="Proyecto no encontrado" size="sm" onClose={onClose}>
        <p className="modal-note">El proyecto que intentas editar ya no existe.</p>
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
    if (!name.trim()) {
      setLocalError('Ponle un nombre al proyecto.');
      return;
    }
    setLocalError(null);
    setBusy(true);
    try {
      if (mode === 'edit' && project) {
        const result = await dispatch({ type: 'project.update', id: project.id, patch: { name: name.trim(), description: description.trim() } });
        if (result.ok) {
          toast('Proyecto actualizado.', 'success');
          onClose();
        }
      } else {
        if (!songTitle.trim()) {
          setLocalError('La primera canción necesita un título.');
          return;
        }
        const ids = newProjectIds();
        const result = await dispatch({
          type: 'project.create',
          input: {
            id: ids.projectId,
            name: name.trim(),
            description: description.trim(),
            song: {
              id: ids.songId,
              trackId: ids.trackId,
              title: songTitle.trim(),
              composer: composer.trim(),
              description: '',
              bpm,
              timeSignature,
              keySignature,
              measures: measureCount,
              clef,
              instrumentId,
              trackName: workspace.instruments.find((i) => i.id === instrumentId)?.name.split(' · ')[0] ?? 'Instrumento',
            },
          },
        });
        if (result.ok) {
          toast(`Proyecto «${name.trim()}» creado. Ya estás dentro del estudio.`, 'success');
          onClose();
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={mode === 'new' ? 'Un proyecto nuevo, un lienzo en blanco' : 'Editar proyecto'}
      eyebrow={mode === 'new' ? 'NUEVO PROYECTO' : 'FICHA DEL PROYECTO'}
      description={mode === 'new' ? 'Elige el nombre y la primera canción. El compás, la tonalidad y el instrumento quedan guardados desde el principio.' : 'Cambia el nombre o la descripción del proyecto.'}
      size="lg"
      onClose={onClose}
      testId="project-dialog"
    >
      <form className="form-stack" onSubmit={(event) => void submit(event)} noValidate>
        {localError && <div className="form-error" role="alert">{localError}</div>}
        <div className="form-grid two-col">
          <label className="field">
            <span>Nombre del proyecto</span>
            <input
              type="text"
              value={name}
              maxLength={90}
              required
              autoFocus={mode === 'new'}
              data-autofocus
              placeholder="Ej. Cuaderno de invierno"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="field">
            <span>Descripción <small>opcional</small></span>
            <input type="text" value={description} maxLength={600} placeholder="Para qué momento es este proyecto" onChange={(event) => setDescription(event.target.value)} />
          </label>
        </div>

        {mode === 'new' && (
          <>
            <div className="form-divider"><span>PRIMERA CANCIÓN</span></div>
            <div className="form-grid two-col">
              <label className="field">
                <span>Título de la canción</span>
                <input type="text" value={songTitle} maxLength={120} placeholder="Ej. Marea baja" onChange={(event) => setSongTitle(event.target.value)} />
              </label>
              <label className="field">
                <span>Compositor/a <small>opcional</small></span>
                <input type="text" value={composer} maxLength={100} placeholder="Tu nombre o el de quien firma" onChange={(event) => setComposer(event.target.value)} />
              </label>
            </div>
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
                      const [fifths, mode] = event.target.value.split(':');
                      setKeySignature({ fifths: Number(fifths), mode: mode === 'minor' ? 'minor' : 'major' });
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
                <span>Compases iniciales</span>
                <input type="number" min={1} max={128} step={1} value={measureCount} onChange={(event) => setMeasureCount(Math.max(1, Math.min(128, Math.round(Number(event.target.value) || 8))))} />
              </label>
              <div className="field" role="group" aria-label="Clave">
                <span>Clave</span>
                <div className="segmented-field">
                  <button type="button" aria-label="Clave de Sol" className={clef === 'treble' ? 'is-active' : ''} aria-pressed={clef === 'treble'} onClick={() => { setClef('treble'); setClefTouched(true); }}>𝄞 Sol</button>
                  <button type="button" aria-label="Clave de Fa" className={clef === 'bass' ? 'is-active' : ''} aria-pressed={clef === 'bass'} onClick={() => { setClef('bass'); setClefTouched(true); }}>𝄢 Fa</button>
                </div>
              </div>
              <label className="field">
                <span>Instrumento de la primera pista</span>
                <span className="select-wrap">
                  <select value={instrumentId} onChange={(event) => chooseInstrument(event.target.value)}>
                    {recommended.map((inst) => (
                      <option key={inst.id} value={inst.id}>{inst.name} · recomendado</option>
                    ))}
                    <InstrumentOptions instruments={workspace.instruments} excludeIds={recommendedIds} />
                  </select>
                </span>
              </label>
            </div>
            <div className="form-hint">
              <Sparkles size={15} />
              <span>Podrás añadir más canciones, pistas e instrumentos cuando quieras. Todo se puede cambiar después.</span>
            </div>
          </>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-quiet" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <FolderPlus size={16} /> {busy ? 'Guardando…' : mode === 'new' ? 'Crear y abrir el estudio' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
