import { useMemo, useState } from 'react';
import { Download, Minus, Plus, Users } from 'lucide-react';
import {
  CHAIR_ROLES,
  ENSEMBLE_PRESETS,
  SECTIONS,
  bestInstrumentForRole,
  chairTrackName,
  existingChairCount,
  type SectionId,
} from '../../shared/ensemble';
import { newTrackId } from '../../shared/factory';
import { useApp } from '../state/AppContext';
import { activeProject, activeSong, plural } from '../lib/selectors';
import { Modal } from './Modal';
import { QualityBadge } from './QualityBadge';

const MAX_PER_CHAIR = 4;

/** Formar la orquesta: el director dice qué instrumentos necesita en cada familia. */
export function EnsembleDialog({ focusSection, onClose }: { focusSection?: SectionId; onClose: () => void }) {
  const { workspace, dispatch, toast, openModal } = useApp();
  const project = activeProject(workspace);
  const song = activeSong(workspace);

  const existing = useMemo(() => {
    const map: Record<string, number> = {};
    for (const role of CHAIR_ROLES) map[role.id] = song ? existingChairCount(song, role) : 0;
    return map;
  }, [song]);

  const best = useMemo(() => {
    const map = new Map<string, ReturnType<typeof bestInstrumentForRole>>();
    for (const role of CHAIR_ROLES) map.set(role.id, bestInstrumentForRole(workspace, role));
    return map;
  }, [workspace]);

  const [counts, setCounts] = useState<Record<string, number>>(existing);
  const [busy, setBusy] = useState(false);

  if (!project || !song) {
    return (
      <Modal title="Sin canción activa" size="sm" onClose={onClose}>
        <p className="modal-note">Abre una canción antes de formar la orquesta.</p>
        <div className="modal-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Cerrar</button></div>
      </Modal>
    );
  }

  const toAdd = CHAIR_ROLES.reduce((sum, role) => sum + Math.max(0, (counts[role.id] ?? 0) - existing[role.id]), 0);

  const setCount = (roleId: string, value: number) => {
    setCounts((current) => ({
      ...current,
      [roleId]: Math.max(existing[roleId] ?? 0, Math.min(MAX_PER_CHAIR, value)),
    }));
  };

  const applyPreset = (chairs: Record<string, number>) => {
    // Las formaciones se suman: «Filarmónica» + «Coro SATB» da orquesta con coro.
    setCounts((current) => {
      const next: Record<string, number> = { ...current };
      for (const [roleId, n] of Object.entries(chairs)) {
        if (!best.get(roleId)) continue;
        next[roleId] = Math.max(current[roleId] ?? 0, n);
      }
      return next;
    });
  };

  const submit = async () => {
    if (busy || toAdd === 0) return;
    setBusy(true);
    try {
      let added = 0;
      for (const role of CHAIR_ROLES) {
        const instrument = best.get(role.id);
        if (!instrument) continue;
        const want = counts[role.id] ?? 0;
        for (let index = existing[role.id]; index < want; index += 1) {
          const result = await dispatch({
            type: 'track.create',
            projectId: project.id,
            songId: song.id,
            input: {
              id: newTrackId(),
              name: chairTrackName(role, index),
              instrumentId: instrument.id,
              clef: role.clef,
              color: role.color,
              // Las copias de un mismo atril se abren un poco en la sala.
              pan: Math.max(-1, Math.min(1, role.pan + index * 0.06)),
              volume: role.volume,
              fxPresetId: role.fxPresetId,
            },
          });
          if (result.ok) added += 1;
        }
      }
      if (added > 0) {
        toast(`${plural(added, 'atril añadido', 'atriles añadidos')} a «${song.title}», cada uno con el mejor sonido disponible.`, 'success');
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };

  const sections = focusSection
    ? [...SECTIONS].sort((a, b) => Number(b.id === focusSection) - Number(a.id === focusSection))
    : SECTIONS;

  return (
    <Modal
      title="Forma tu orquesta"
      eyebrow="PLANTILLA DEL DIRECTOR"
      description={`Di cuántos atriles necesitas en cada familia para «${song.title}». Cada uno recibe el sonido de mayor calidad de tu biblioteca y su sitio en la sala.`}
      size="xl"
      onClose={onClose}
      testId="ensemble-dialog"
    >
      <div className="ens-presets" role="group" aria-label="Formaciones habituales">
        <span className="ens-presets-label">Formaciones</span>
        {ENSEMBLE_PRESETS.map((preset) => (
          <button key={preset.id} type="button" className="ens-preset-btn" title={preset.description} onClick={() => applyPreset(preset.chairs)}>
            {preset.name}
          </button>
        ))}
        <button type="button" className="ens-preset-btn is-clear" onClick={() => setCounts(existing)}>
          Deshacer selección
        </button>
      </div>

      <div className="ens-sections">
        {sections.map((section) => {
          const roles = CHAIR_ROLES.filter((r) => r.section === section.id);
          return (
            <section key={section.id} className="ens-section" style={{ ['--sec' as string]: section.color }}>
              <header>
                <strong>{section.name}</strong>
                <small>{section.hint}</small>
              </header>
              <ul>
                {roles.map((role) => {
                  const instrument = best.get(role.id) ?? null;
                  const count = counts[role.id] ?? 0;
                  const already = existing[role.id];
                  return (
                    <li key={role.id} className={`ens-role ${count > 0 ? 'is-picked' : ''} ${instrument ? '' : 'is-missing'}`}>
                      <div className="ens-role-text">
                        <strong>{role.name}</strong>
                        {instrument ? (
                          <span className="ens-role-sound">
                            <QualityBadge instrument={instrument} compact />
                            <span>{instrument.name}</span>
                          </span>
                        ) : (
                          <span className="ens-role-sound">Sin sonido en la biblioteca</span>
                        )}
                      </div>
                      <div className="ens-stepper" role="group" aria-label={`Cantidad de ${role.name}`}>
                        <button type="button" disabled={!instrument || count <= already} onClick={() => setCount(role.id, count - 1)} aria-label={`Menos ${role.name}`}>
                          <Minus size={13} />
                        </button>
                        <output aria-live="polite">{count}</output>
                        <button type="button" disabled={!instrument || count >= MAX_PER_CHAIR} onClick={() => setCount(role.id, count + 1)} aria-label={`Más ${role.name}`}>
                          <Plus size={13} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <div className="ens-footer">
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => openModal({ type: 'catalog' })} title="Descarga bancos muestreados más grandes; los atriles nuevos los usarán automáticamente">
          <Download size={14} /> Conseguir sonidos de más calidad
        </button>
        <span className="ens-footer-spacer" />
        <button type="button" className="btn btn-quiet" onClick={onClose}>Cancelar</button>
        <button type="button" className="btn btn-primary" disabled={busy || toAdd === 0} onClick={() => void submit()} data-testid="ensemble-submit">
          <Users size={16} /> {busy ? 'Formando…' : toAdd === 0 ? 'Elige atriles' : `Añadir ${plural(toAdd, 'atril', 'atriles')}`}
        </button>
      </div>
    </Modal>
  );
}
