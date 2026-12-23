import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronRight,
  Download,
  FileMusic,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Cue, Project, Song } from '../../shared/types';
import {
  TRACK_COLORS,
  barBeat,
  beatFromBar,
  beatsPerBar,
  formatBarBeat,
  formatSeconds,
  keyName,
  timeSignatureName,
  totalBeats,
} from '../../shared/music';
import { uid } from '../../shared/music';
import { useApp } from '../state/AppContext';
import { studio, useStudioSelector } from '../state/studio';
import { activeProject, activeSong, findInstrument, formatDuration, plural, songSummary } from '../lib/selectors';
import { useElementWidth } from '../hooks/useElementWidth';
import { SheetView } from './SheetView';

function SequenceCard({
  project,
  song,
  index,
  active,
  onOpen,
  onReorder,
  onEdit,
  onDelete,
}: {
  project: Project;
  song: Song;
  index: number;
  active: boolean;
  onOpen: () => void;
  onReorder: (direction: -1 | 1) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const summary = songSummary(song);
  return (
    <article className={`sequence-card ${active ? 'is-active' : ''}`}>
      <button type="button" className="sequence-main" onClick={onOpen} aria-current={active ? 'true' : undefined} aria-label={`Abrir la canción ${song.title}`}>
        <div className="sequence-number">{String(index + 1).padStart(2, '0')}</div>
        <div className="sequence-copy">
          <h3>{song.title}</h3>
          <div className="sequence-meta">
            <span>{timeSignatureName(song.timeSignature)}</span>
            <i />
            <span>{keyName(song.keySignature)}</span>
          </div>
          <div className="sequence-foot">
            <span>{formatDuration(summary.seconds)}</span>
            <span>{song.bpm} BPM</span>
            <span>{plural(song.tracks.length, 'pista', 'pistas')}</span>
          </div>
        </div>
        <span className="sequence-arrow"><ChevronRight size={17} /></span>
      </button>
      <div className="sequence-track-dots" aria-hidden="true">
        {song.tracks.slice(0, 6).map((track) => (
          <span key={track.id} style={{ background: track.color }} title={track.name} />
        ))}
      </div>
      <div className="sequence-actions">
        <button type="button" className="icon-btn icon-btn-sm" aria-label={`Subir ${song.title}`} title="Mover antes" disabled={index === 0} onClick={() => onReorder(-1)}>
          <ArrowUp size={14} />
        </button>
        <button type="button" className="icon-btn icon-btn-sm" aria-label={`Bajar ${song.title}`} title="Mover después" disabled={index === project.songs.length - 1} onClick={() => onReorder(1)}>
          <ArrowDown size={14} />
        </button>
        <span className="sequence-actions-spacer" />
        <button type="button" className="icon-btn icon-btn-sm" aria-label={`Configurar ${song.title}`} title="Configurar canción" onClick={onEdit}>
          <Pencil size={14} />
        </button>
        <button type="button" className="icon-btn icon-btn-sm icon-btn-danger" aria-label={`Eliminar ${song.title}`} title="Eliminar canción" onClick={onDelete} disabled={project.songs.length <= 1}>
          <Trash2 size={14} />
        </button>
      </div>
    </article>
  );
}

function CueMapProgress({ total }: { total: number }) {
  const beat = useStudioSelector((snapshot) => snapshot.currentBeat);
  const pct = Math.max(0, Math.min(100, (beat / total) * 100));
  return (
    <>
      <span className="cue-map-fill" style={{ width: `${Math.max(1, pct)}%` }} />
      <span className="cue-map-cursor" style={{ left: `${pct}%` }} aria-hidden="true" />
    </>
  );
}

export function ConductorView() {
  const { workspace, dispatch, openModal, importMidiInto, toast } = useApp();
  const project = activeProject(workspace);
  const song = activeSong(workspace);
  const [sheetRef, sheetWidth] = useElementWidth<HTMLDivElement>(560);
  const [label, setLabel] = useState('');
  const [bar, setBar] = useState(1);
  const [note, setNote] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editBar, setEditBar] = useState(1);
  const [editNote, setEditNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setEditingId(null);
    setLabel('');
    setNote('');
    setBar(1);
  }, [song?.id]);

  const cues = useMemo(() => (song ? [...song.cues].sort((a, b) => a.beat - b.beat) : []), [song]);
  const stats = useMemo(() => (song ? songSummary(song) : null), [song]);

  if (!project || !song || !stats) {
    return (
      <div className="view-pad">
        <div className="empty-state">
          <BookOpen size={30} />
          <h2>No hay guion que mostrar</h2>
          <p>Elige un proyecto y una canción para construir su guion.</p>
          <button type="button" className="btn btn-primary" onClick={() => void dispatch({ type: 'ui.set', patch: { view: 'hub' } })}>
            Ir a proyectos
          </button>
        </div>
      </div>
    );
  }

  const barLen = beatsPerBar(song.timeSignature);
  const total = Math.max(0.001, totalBeats(song));
  const measureCount = Math.max(song.measures, Math.ceil(total / barLen - 1e-6));
  const track = song.tracks.find((t) => t.id === workspace.ui.activeTrackId) ?? song.tracks[0];
  const instrument = findInstrument(workspace, track.instrumentId);

  const switchSong = async (songId: string) => {
    if (songId === song.id) return;
    await studio.stop();
    await dispatch({ type: 'ui.set', patch: { activeSongId: songId } });
  };

  const reorder = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= project.songs.length) return;
    const ids = project.songs.map((s) => s.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    await dispatch({ type: 'song.reorder', projectId: project.id, ids });
  };

  const addCue = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (!label.trim()) {
      toast('Ponle un nombre a la indicación (por ejemplo, «Entra la cuerda»).', 'error');
      return;
    }
    const targetBar = Math.max(1, Math.min(512, Math.round(bar) || 1));
    const cue: Cue = {
      id: uid('cue'),
      beat: beatFromBar(targetBar, song.timeSignature),
      label: label.trim(),
      note: note.trim(),
      color: TRACK_COLORS[(cues.length + 1) % TRACK_COLORS.length],
    };
    setSubmitting(true);
    const result = await dispatch({ type: 'cue.add', projectId: project.id, songId: song.id, cue });
    setSubmitting(false);
    if (result.ok) {
      setLabel('');
      setNote('');
      toast(`Indicación añadida en el compás ${targetBar}.`, 'success');
    }
  };

  const beginEdit = (cue: Cue) => {
    setEditingId(cue.id);
    setEditLabel(cue.label);
    setEditNote(cue.note);
    setEditBar(barBeat(cue.beat, song.timeSignature).bar);
  };

  const saveEdit = async (cue: Cue) => {
    if (!editLabel.trim()) {
      toast('La indicación necesita un título.', 'error');
      return;
    }
    const result = await dispatch({
      type: 'cue.update',
      projectId: project.id,
      songId: song.id,
      cueId: cue.id,
      patch: {
        label: editLabel.trim(),
        note: editNote.trim(),
        beat: beatFromBar(Math.max(1, Math.min(512, Math.round(editBar) || 1)), song.timeSignature),
      },
    });
    if (result.ok) setEditingId(null);
  };

  const scrollToScore = () => void dispatch({ type: 'ui.set', patch: { view: 'score' } });
  const jumpToCue = (cue: Cue) => {
    if (editingId === cue.id) return;
    studio.seek(cue.beat);
    toast(`Cursor en «${cue.label}» · compás ${barBeat(cue.beat, song.timeSignature).bar}.`, 'info');
  };

  return (
    <div className="view-pad conductor-view">
      <header className="view-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> GUION DEL DIRECTOR · {project.name.toUpperCase()}
          </div>
          <h1>La obra, <em>de un vistazo</em></h1>
          <p>Ordena las canciones, anota lo que hay que escuchar en cada momento y salta a cualquier indicación con un clic.</p>
        </div>
        <div className="view-heading-actions">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => void importMidiInto(project.id)}>
            <Upload size={15} /> Importar MIDI
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => openModal({ type: 'export' })}>
            <Download size={15} /> Exportar
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openModal({ type: 'new-song' })}>
            <Plus size={16} /> Añadir canción
          </button>
        </div>
      </header>

      <section className="conductor-sequence" aria-labelledby="sequence-heading">
        <div className="section-heading compact-heading">
          <div>
            <div className="eyebrow">PROGRAMA</div>
            <h2 id="sequence-heading">Orden de la sesión</h2>
          </div>
          <span className="heading-note">
            {plural(project.songs.length, 'canción', 'canciones')} · {formatSeconds(project.songs.reduce((sum, item) => sum + songSummary(item).seconds, 0))}
          </span>
        </div>
        <div className="sequence-strip">
          {project.songs.map((item, index) => (
            <SequenceCard
              key={item.id}
              project={project}
              song={item}
              index={index}
              active={item.id === song.id}
              onOpen={() => void switchSong(item.id)}
              onReorder={(direction) => void reorder(index, direction)}
              onEdit={() => openModal({ type: 'song-settings', songId: item.id })}
              onDelete={() => openModal({ type: 'delete-song', songId: item.id })}
            />
          ))}
          <button type="button" className="sequence-add" onClick={() => openModal({ type: 'new-song' })}>
            <span><Plus size={20} /></span>
            <strong>Nueva canción</strong>
            <small>Compás, clave y tempo a tu medida</small>
          </button>
        </div>
      </section>

      <div className="conductor-grid">
        <div className="conductor-main">
          <section className="conductor-script-card" aria-labelledby="script-heading">
            <div className="conductor-script-head">
              <div>
                <div className="eyebrow">CANCIÓN ACTIVA · GUION</div>
                <h2 id="script-heading">{song.title}</h2>
                <p>{song.description || 'Sin notas de programa. Añade una descripción en Configurar canción.'}</p>
              </div>
              <div className="script-head-actions">
                <button type="button" className="btn btn-secondary btn-sm" onClick={scrollToScore}>
                  <FileMusic size={15} /> Abrir partitura
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => openModal({ type: 'song-settings', songId: song.id })}>
                  <Pencil size={15} /> Ficha
                </button>
              </div>
            </div>

            <div className="script-facts">
              <div>
                <span>COMPÁS</span>
                <strong>{timeSignatureName(song.timeSignature)}</strong>
              </div>
              <div>
                <span>TONALIDAD</span>
                <strong>{keyName(song.keySignature)}</strong>
              </div>
              <div>
                <span>TEMPO</span>
                <strong>{song.bpm} BPM</strong>
              </div>
              <div>
                <span>DURACIÓN</span>
                <strong>{formatDuration(stats.seconds)}</strong>
              </div>
              <div>
                <span>INSTRUMENTO GUÍA</span>
                <strong>{track.name} · {instrument.name}</strong>
              </div>
            </div>

            <div className="cue-map" aria-label="Mapa temporal de indicaciones">
              <div className="cue-map-track">
                <CueMapProgress total={total} />
                {cues.map((cue) => {
                  const pct = Math.max(0, Math.min(100, (cue.beat / total) * 100));
                  return (
                    <button
                      key={cue.id}
                      type="button"
                      className="cue-map-marker"
                      style={{ left: `${pct}%`, ['--cue-color' as string]: cue.color ?? 'var(--accent)' }}
                      title={`${cue.label} · compás ${barBeat(cue.beat, song.timeSignature).bar}`}
                      aria-label={`Ir a ${cue.label}, compás ${barBeat(cue.beat, song.timeSignature).bar}`}
                      onClick={() => jumpToCue(cue)}
                    >
                      <i />
                    </button>
                  );
                })}
              </div>
              <div className="cue-map-labels" aria-hidden="true">
                <span>Compás 1</span>
                <span>Compás {measureCount}</span>
              </div>
            </div>

            <div className="conductor-sheet">
              <div className="conductor-sheet-head">
                <div>
                  <div className="eyebrow">PARTITURA · {track.name.toUpperCase()}</div>
                  <strong>{song.title}</strong>
                </div>
                <span className="tiny-chip">Vista de director</span>
              </div>
              <div className="conductor-sheet-paper" ref={sheetRef}>
                {sheetWidth > 100 && (
                  <SheetView
                    notes={track.notes}
                    timeSignature={song.timeSignature}
                    keySignature={song.keySignature}
                    clef={track.clef}
                    measureCount={measureCount}
                    width={sheetWidth}
                    zoom={0.82}
                    color={track.color}
                    maxRows={3}
                    livePlayhead
                    ariaLabel={`Partitura de ${song.title} para el director`}
                  />
                )}
              </div>
            </div>
          </section>
        </div>

        <aside className="conductor-cues-panel" aria-labelledby="cues-heading">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">PUNTOS DE ESCUCHA</div>
              <h2 id="cues-heading">Indicaciones <span>{cues.length}</span></h2>
            </div>
            <span className="panel-icon"><BookOpen size={18} /></span>
          </div>

          <form className="cue-form" onSubmit={(event) => void addCue(event)}>
            <div className="cue-form-row">
              <label className="field cue-label-field">
                <span>Título de la indicación</span>
                <input
                  type="text"
                  value={label}
                  placeholder="Ej. Entra la cuerda"
                  maxLength={80}
                  onChange={(event) => setLabel(event.target.value)}
                />
              </label>
              <label className="field cue-bar-field">
                <span>Compás</span>
                <input
                  type="number"
                  min={1}
                  max={512}
                  value={bar}
                  onChange={(event) => setBar(Number(event.target.value) || 1)}
                />
              </label>
            </div>
            <label className="field">
              <span>Nota para el director</span>
              <textarea
                value={note}
                placeholder="Qué debe escuchar o hacer la orquesta en este punto…"
                rows={2}
                maxLength={600}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <button type="submit" className="btn btn-primary btn-sm btn-block" disabled={submitting}>
              <Plus size={15} /> Añadir indicación
            </button>
          </form>

          <div className="cue-list-head">
            <span>EN ORDEN DE APARICIÓN</span>
            <span>{plural(cues.length, 'punto', 'puntos')}</span>
          </div>

          {cues.length === 0 ? (
            <div className="cue-empty-panel">
              <BookOpen size={24} />
              <strong>Aún no hay indicaciones</strong>
              <p>Empieza por el principio: «Umbral», «Entra la cuerda», «Clímax»… Lo que tú necesites para no perderte.</p>
            </div>
          ) : (
            <ol className="cue-list">
              {cues.map((cue) => {
                const pos = barBeat(cue.beat, song.timeSignature);
                const editing = editingId === cue.id;
                return (
                  <li key={cue.id} className={`cue-item ${editing ? 'is-editing' : ''}`} style={{ ['--cue-color' as string]: cue.color ?? 'var(--accent)' }}>
                    <span className="cue-item-rail" aria-hidden="true" />
                    {editing ? (
                      <div className="cue-edit">
                        <div className="cue-edit-row">
                          <label className="field">
                            <span>Título</span>
                            <input value={editLabel} maxLength={80} onChange={(event) => setEditLabel(event.target.value)} />
                          </label>
                          <label className="field cue-bar-field">
                            <span>Compás</span>
                            <input type="number" min={1} max={512} value={editBar} onChange={(event) => setEditBar(Number(event.target.value) || 1)} />
                          </label>
                        </div>
                        <label className="field">
                          <span>Nota del director</span>
                          <textarea rows={2} value={editNote} maxLength={600} onChange={(event) => setEditNote(event.target.value)} />
                        </label>
                        <div className="cue-edit-actions">
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveEdit(cue)}>
                            <Check size={14} /> Guardar
                          </button>
                          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEditingId(null)}>
                            <X size={14} /> Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button type="button" className="cue-item-main" onClick={() => jumpToCue(cue)} title="Mover el cursor a esta indicación">
                          <span className="cue-item-pos">
                            <strong>{String(pos.bar).padStart(2, '0')}</strong>
                            <small>compás</small>
                          </span>
                          <span className="cue-item-copy">
                            <strong>{cue.label}</strong>
                            <span>{cue.note || 'Sin nota del director'}</span>
                            <small>{formatBarBeat(cue.beat, song.timeSignature)} · pulso {Number(cue.beat.toFixed(2))}</small>
                          </span>
                        </button>
                        <div className="cue-item-actions">
                          <button type="button" className="icon-btn icon-btn-sm" aria-label={`Editar ${cue.label}`} title="Editar indicación" onClick={() => beginEdit(cue)}>
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-sm icon-btn-danger"
                            aria-label={`Eliminar ${cue.label}`}
                            title="Eliminar indicación"
                            onClick={() => void dispatch({ type: 'cue.delete', projectId: project.id, songId: song.id, cueId: cue.id })}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          <div className="conductor-tip">
            <span className="tip-mark">i</span>
            <p>Las indicaciones se guardan dentro de la canción. Tu IA también puede leerlas con la herramienta <code>get_project</code>.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
