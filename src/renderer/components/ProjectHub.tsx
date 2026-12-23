import { useMemo, useState, useSyncExternalStore } from 'react';
import {
  ArrowUpRight,
  Bot,
  Clock,
  FolderOpen,
  ListMusic,
  Music2,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  Usb,
  Volume2,
} from 'lucide-react';
import type { Project } from '../../shared/types';
import { keyShortName, timeSignatureName } from '../../shared/music';
import { useApp } from '../state/AppContext';
import { studio } from '../state/studio';
import { formatDuration, plural, songSummary } from '../lib/selectors';

const COVER_VARIANTS = ['tide', 'dune', 'aurora', 'slate'];

function ProjectCover({ project, index }: { project: Project; index: number }) {
  const variant = COVER_VARIANTS[index % COVER_VARIANTS.length];
  return (
    <div className={`project-cover cover-${variant}`} aria-hidden="true">
      <div className="cover-topline">
        <span className="cover-index">{String(index + 1).padStart(2, '0')}</span>
        <span className="cover-tag">PARTITURA · DIRECCIÓN</span>
      </div>
      <svg className="cover-art" viewBox="0 0 420 160" preserveAspectRatio="none">
        <path d="M-10 118 C60 62, 105 62, 160 104 S260 150, 320 86 S400 52, 440 74" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.55" />
        <path d="M-10 132 C66 86, 118 88, 174 120 S268 154, 332 106 S408 80, 444 92" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.35" />
        <path d="M-10 96 C48 54, 98 44, 146 72 S224 118, 286 74 S372 22, 444 54" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.3" />
        <g opacity="0.62">
          <line x1="0" y1="92" x2="420" y2="92" stroke="currentColor" strokeWidth="0.7" />
          <line x1="0" y1="100" x2="420" y2="100" stroke="currentColor" strokeWidth="0.7" />
          <line x1="0" y1="108" x2="420" y2="108" stroke="currentColor" strokeWidth="0.7" />
          <line x1="0" y1="116" x2="420" y2="116" stroke="currentColor" strokeWidth="0.7" />
        </g>
        <g fill="currentColor" opacity="0.9">
          <ellipse cx="92" cy="103" rx="7" ry="5" transform="rotate(-18 92 103)" />
          <ellipse cx="132" cy="93" rx="7" ry="5" transform="rotate(-18 132 93)" />
          <ellipse cx="236" cy="109" rx="7" ry="5" transform="rotate(-18 236 109)" />
          <ellipse cx="302" cy="96" rx="7" ry="5" transform="rotate(-18 302 96)" />
        </g>
        <g stroke="currentColor" strokeWidth="2.4" opacity="0.85">
          <line x1="98" y1="103" x2="98" y2="74" />
          <line x1="138" y1="93" x2="138" y2="64" />
          <line x1="242" y1="109" x2="242" y2="80" />
          <line x1="308" y1="96" x2="308" y2="67" />
        </g>
      </svg>
      <div className="cover-foot">
        <span>{keyShortName(project.songs[0]?.keySignature ?? { fifths: 0, mode: 'major' })}</span>
        <span>{project.songs.length === 1 ? project.songs[0]?.title : plural(project.songs.length, 'canción', 'canciones')}</span>
      </div>
    </div>
  );
}

export function ProjectHub() {
  const { workspace, boot, mcpStatus, dispatch, toast, openModal, importMidiInto } = useApp();
  const snapshot = useSyncExternalStore(studio.subscribe, studio.getSnapshot);
  const [busyId, setBusyId] = useState<string | null>(null);
  const projects = workspace.projects;
  const totalNotes = useMemo(
    () => projects.reduce((sum, p) => sum + p.songs.reduce((s, song) => s + songSummary(song).noteCount, 0), 0),
    [projects],
  );

  const openProject = async (projectId: string) => {
    if (busyId) return;
    setBusyId(projectId);
    try {
      await studio.stop();
      const result = await dispatch({ type: 'ui.set', patch: { activeProjectId: projectId, view: 'studio' } });
      if (!result.ok) toast(result.error ?? 'No se pudo abrir el proyecto.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleImportMidi = async (project: Project) => {
    await importMidiInto(project.id);
  };

  return (
    <div className="hub">
      <div className="hub-ambient" aria-hidden="true">
        <span className="orb orb-a" />
        <span className="orb orb-b" />
        <span className="orb orb-c" />
      </div>
      <div className="hub-inner">
        <header className="hub-topline">
          <button
            type="button"
            className="brand-button"
            aria-label="PianoMan, inicio"
            onClick={() => document.querySelector<HTMLElement>('.hub')?.scrollTo({ top: 0 })}
          >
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
          <div className="hub-top-actions">
            <span className={`status-pill ${mcpStatus.running ? 'is-on' : 'is-off'}`} title="Servidor MCP local">
              <Bot size={14} />
              MCP {mcpStatus.running ? `· ${mcpStatus.port}` : '· inactivo'}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => openModal({ type: 'settings', tab: 'midi' })}
            >
              <Settings size={16} /> Ajustes
            </button>
          </div>
        </header>

        <section className="hub-hero" aria-labelledby="hub-title">
          <div className="hub-hero-copy">
            <div className="eyebrow">
              <span className="eyebrow-line" /> SESIÓN DE ESTUDIO · {boot.platform === 'win32' ? 'WINDOWS' : boot.platform.toUpperCase()}
            </div>
            <h1 id="hub-title">
              Elige un proyecto.
              <br />
              <em>Empieza a sonar.</em>
            </h1>
            <p>
              Conecta tu Nektar, abre una canción y toca. PianoMan escucha tu teclado, viste cada nota en la partitura
              y mantiene el guion del director siempre a mano.
            </p>
            <div className="hub-cta-row">
              <button type="button" className="btn btn-primary btn-lg" onClick={() => openModal({ type: 'new-project' })}>
                <Plus size={18} /> Nuevo proyecto
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={() => openModal({ type: 'catalog' })}
              >
                <Sparkles size={17} /> Explorar instrumentos
              </button>
            </div>
            <div className="hub-stats" aria-label="Resumen de la biblioteca">
              <div>
                <strong>{String(projects.length).padStart(2, '0')}</strong>
                <span>{projects.length === 1 ? 'proyecto' : 'proyectos'}</span>
              </div>
              <div>
                <strong>{String(workspace.instruments.length).padStart(2, '0')}</strong>
                <span>instrumentos</span>
              </div>
              <div>
                <strong>{totalNotes.toLocaleString('es-ES')}</strong>
                <span>notas guardadas</span>
              </div>
            </div>
          </div>

          <aside className="hub-connection" aria-label="Estado de conexiones">
            <div className="connection-head">
              <div>
                <div className="eyebrow">TU MESA DE SONIDO</div>
                <h2>Todo listo para tocar</h2>
              </div>
              <span className="connection-signal" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </div>

            <div className="connection-rows">
              <div className="connection-row">
                <span className={`conn-icon ${snapshot.midiConnected ? 'ok' : 'warn'}`}>
                  <Usb size={18} />
                </span>
                <div className="conn-text">
                  <span className="conn-label">Teclado MIDI</span>
                  <strong>
                    {snapshot.midiConnected
                      ? snapshot.midiDeviceName ?? 'Controlador conectado'
                      : snapshot.midiError
                        ? 'Requiere atención'
                        : 'Sin teclado detectado'}
                  </strong>
                  <small>
                    {snapshot.midiConnected
                      ? 'Notas, velocity y pedal listos.'
                      : snapshot.midiError ?? 'Conecta el USB o usa el teclado del ordenador.'}
                  </small>
                </div>
                <span className={`status-dot ${snapshot.midiConnected ? 'ok' : snapshot.midiError ? 'err' : 'idle'}`} />
              </div>
              <div className="connection-row">
                <span className={`conn-icon ${snapshot.audioReady ? 'ok' : 'idle'}`}>
                  <Volume2 size={18} />
                </span>
                <div className="conn-text">
                  <span className="conn-label">Motor de audio</span>
                  <strong>{snapshot.audioReady ? 'Aero Synth preparado' : 'Se activa con la primera nota'}</strong>
                  <small>Tiempo real · efectos, síntesis y SoundFont.</small>
                </div>
                <span className={`status-dot ${snapshot.audioReady ? 'ok' : 'idle'}`} />
              </div>
              <div className="connection-row">
                <span className={`conn-icon ${mcpStatus.running ? 'ok' : 'idle'}`}>
                  <Bot size={18} />
                </span>
                <div className="conn-text">
                  <span className="conn-label">Puente para IA · MCP</span>
                  <strong>{mcpStatus.running ? `Activo en 127.0.0.1:${mcpStatus.port}` : mcpStatus.lastError ?? 'Servidor desactivado'}</strong>
                  <small>{mcpStatus.running ? 'Claude Code, Hermes o DSH pueden leer y editar.' : 'Actívalo en Ajustes → MCP.'}</small>
                </div>
                <span className={`status-dot ${mcpStatus.running ? 'ok' : 'idle'}`} />
              </div>
            </div>

            <button
              type="button"
              className="btn btn-quiet btn-block"
              onClick={() => openModal({ type: 'settings', tab: 'midi' })}
            >
              Gestionar conexiones
              <ArrowUpRight size={15} />
            </button>
          </aside>
        </section>

        <section className="hub-projects" aria-labelledby="projects-heading">
          <div className="section-heading">
            <div>
              <div className="eyebrow">BIBLIOTECA LOCAL</div>
              <h2 id="projects-heading">Tus proyectos</h2>
            </div>
            <span className="heading-note">
              <FolderOpen size={14} /> Se guardan en este equipo
            </span>
          </div>

          {projects.length === 0 ? (
            <div className="hub-empty">
              <div className="empty-icon">
                <Music2 size={26} />
              </div>
              <h3>Aún no hay proyectos</h3>
              <p>Crea tu primer proyecto, elige compás y tonalidad, y empieza a escribir música con tu teclado.</p>
              <button type="button" className="btn btn-primary" onClick={() => openModal({ type: 'new-project' })}>
                <Plus size={17} /> Crear el primer proyecto
              </button>
            </div>
          ) : (
            <div className="project-grid">
              {projects.map((project, index) => {
                const noteCount = project.songs.reduce((sum, song) => sum + songSummary(song).noteCount, 0);
                const seconds = project.songs.reduce((sum, song) => sum + songSummary(song).seconds, 0);
                const firstSong = project.songs[0];
                return (
                  <article key={project.id} className="project-card">
                    <button
                      type="button"
                      className="project-main"
                      onClick={() => void openProject(project.id)}
                      disabled={busyId === project.id}
                      aria-label={`Abrir el proyecto ${project.name}`}
                    >
                      <ProjectCover project={project} index={index} />
                      <div className="project-content">
                        <div className="project-title-row">
                          <h3>{project.name}</h3>
                          <span className="project-open-arrow">
                            <ArrowUpRight size={17} />
                          </span>
                        </div>
                        <p className="project-description">
                          {project.description || 'Un cuaderno abierto para tu próxima sesión.'}
                        </p>
                        <div className="project-meta">
                          <span>
                            <ListMusic size={14} /> {plural(project.songs.length, 'canción', 'canciones')}
                          </span>
                          <span>
                            <Clock size={14} /> {formatDuration(seconds)}
                          </span>
                          <span>
                            <Music2 size={14} /> {noteCount.toLocaleString('es-ES')} notas
                          </span>
                        </div>
                        {firstSong && (
                          <div className="project-first-song">
                            <span className="mini-key">{keyShortName(firstSong.keySignature)}</span>
                            <span>{timeSignatureName(firstSong.timeSignature)}</span>
                            <span>{firstSong.bpm} BPM</span>
                            {project.songs.length > 1 && <span>+{project.songs.length - 1}</span>}
                          </div>
                        )}
                      </div>
                    </button>
                    <footer className="project-actions">
                      <span className="project-edit-date">Editado {new Date(project.updatedAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</span>
                      <div className="project-action-buttons">
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm"
                          aria-label={`Importar MIDI en ${project.name}`}
                          title="Importar MIDI en este proyecto"
                          onClick={() => void handleImportMidi(project)}
                        >
                          <Upload size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm"
                          aria-label={`Editar ${project.name}`}
                          title="Editar proyecto"
                          onClick={() => openModal({ type: 'edit-project', projectId: project.id })}
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-sm icon-btn-danger"
                          aria-label={`Eliminar ${project.name}`}
                          title="Eliminar proyecto"
                          onClick={() => openModal({ type: 'delete-project', projectId: project.id })}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </footer>
                  </article>
                );
              })}
              <button type="button" className="project-card project-card-new" onClick={() => openModal({ type: 'new-project' })}>
                <span className="new-plus">
                  <Plus size={24} />
                </span>
                <strong>Nuevo proyecto</strong>
                <span>Compás, tonalidad, primera canción e instrumento. Todo en un solo paso.</span>
                <em>
                  Empezar <ArrowUpRight size={14} />
                </em>
              </button>
            </div>
          )}
        </section>

        <footer className="hub-footer">
          <span>PianoMan {boot.version} · Aero Studio</span>
          <span>Audio local, sin cuentas ni nube. Tus partituras son tuyas.</span>
        </footer>
      </div>
    </div>
  );
}
