import {
  AudioLines,
  Blocks,
  BookOpen,
  Bot,
  FileMusic,
  Library,
  Settings,
  Users,
  SlidersVertical,
} from 'lucide-react';
import type { ViewId } from '../../shared/types';
import { useApp } from '../state/AppContext';
import { studio, useStudioSelector } from '../state/studio';
import { activeProject } from '../lib/selectors';

const NAV: Array<{ view: Exclude<ViewId, 'hub'>; label: string; hint: string; Icon: typeof AudioLines }> = [
  { view: 'orchestra', label: 'Orquesta', hint: 'Forma y dirige tu conjunto', Icon: Users },
  { view: 'studio', label: 'Estudio', hint: 'Toca y graba en directo', Icon: AudioLines },
  { view: 'score', label: 'Partitura', hint: 'Lee y edita las notas', Icon: FileMusic },
  { view: 'arranger', label: 'Bloques', hint: 'Loops, efectos y golpes', Icon: Blocks },
  { view: 'conductor', label: 'Guion', hint: 'Canciones e indicaciones', Icon: BookOpen },
  { view: 'instruments', label: 'Instrumentos', hint: 'Biblioteca y taller de sonido', Icon: Library },
  { view: 'mix', label: 'Mezcla', hint: 'Volúmenes y efectos', Icon: SlidersVertical },
];

export function Rail() {
  const { workspace, boot, dispatch, mcpStatus, openModal } = useApp();
  const midi = useStudioSelector(
    (snapshot) => ({ connected: snapshot.midiConnected, error: snapshot.midiError, name: snapshot.midiDeviceName }),
    (a, b) => a.connected === b.connected && a.error === b.error && a.name === b.name,
  );
  const project = activeProject(workspace);
  const view = workspace.ui.view;

  const go = (next: ViewId) => {
    if (next === view) return;
    void dispatch({ type: 'ui.set', patch: { view: next } });
  };

  const goHub = async () => {
    await studio.stop();
    await dispatch({ type: 'ui.set', patch: { view: 'hub' } });
  };

  return (
    <aside className="rail" aria-label="Navegación principal">
      <div className="rail-brand-wrap">
        <button type="button" className="brand-button rail-brand" onClick={() => void goHub()} aria-label="Volver a proyectos">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </span>
          <span className="brand-words">
            <strong>PianoMan</strong>
            <small>AERO STUDIO</small>
          </span>
        </button>
      </div>

      <button type="button" className="rail-project" onClick={() => void goHub()} title="Cambiar de proyecto">
        <span className="rail-project-label">PROYECTO ABIERTO</span>
        <strong>{project?.name ?? 'Sin proyecto'}</strong>
        <span className="rail-project-meta">
          {project ? `${project.songs.length} ${project.songs.length === 1 ? 'canción' : 'canciones'}` : 'Elige uno'}
          <span className="rail-change">Cambiar</span>
        </span>
      </button>

      <nav className="rail-nav">
        <div className="rail-section-label">SESIÓN</div>
        {NAV.map(({ view: id, label, hint, Icon }) => (
          <button
            key={id}
            type="button"
            className={`rail-nav-item ${view === id ? 'is-active' : ''}`}
            aria-current={view === id ? 'page' : undefined}
            title={hint}
            onClick={() => go(id)}
          >
            <Icon size={19} strokeWidth={1.8} />
            <span className="rail-nav-text">
              <strong>{label}</strong>
              <small>{hint}</small>
            </span>
            {view === id && <span className="rail-active-notch" aria-hidden="true" />}
          </button>
        ))}
      </nav>

      <div className="rail-spacer" />

      <div className="rail-status-card">
        <div className="rail-status-row">
              <span className={`status-dot ${midi.connected ? 'ok' : midi.error ? 'err' : 'idle'}`} />
          <div>
              <strong>{midi.connected ? 'MIDI conectado' : 'MIDI en espera'}</strong>
              <small>{midi.connected ? midi.name : 'Usa el teclado del PC'}</small>
          </div>
        </div>
        <div className="rail-status-row">
          <Bot size={15} />
          <div>
            <strong>MCP {mcpStatus.running ? 'activo' : 'inactivo'}</strong>
            <small>{mcpStatus.running ? `127.0.0.1:${mcpStatus.port}` : 'Actívalo en Ajustes'}</small>
          </div>
        </div>
      </div>

      <button type="button" className="rail-settings-btn" onClick={() => openModal({ type: 'settings' })}>
        <Settings size={17} />
        <span>Ajustes</span>
        <kbd>v{boot.version.split('.')[0]}</kbd>
      </button>
    </aside>
  );
}
