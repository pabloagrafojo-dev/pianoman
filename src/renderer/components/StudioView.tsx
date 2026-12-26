import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  AudioWaveform,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Layers,
  Music2,
  NotebookPen,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { barBeat, beatsPerBar, clamp, keyName, timeSignatureName, totalBeats, uid } from '../../shared/music';
import { effectiveTrackNotes } from '../../shared/clips';
import { newTrackId } from '../../shared/factory';
import { useApp } from '../state/AppContext';
import { studio, useStudioSelector } from '../state/studio';
import { activeProject, activeSong, activeTrack, findInstrument, formatDuration, plural, songSummary } from '../lib/selectors';
import { useElementWidth } from '../hooks/useElementWidth';
import { PianoKeyboard } from './PianoKeyboard';
import { SheetView } from './SheetView';

const SOURCE_LABEL: Record<string, string> = {
  synth: 'Síntesis Aero',
  sf2: 'SoundFont SF2',
  sample: 'Muestra',
};

const LINE_OPTIONS = [
  { value: 1, label: '1 línea' },
  { value: 2, label: '2 líneas' },
  { value: 3, label: '3 líneas' },
  { value: 4, label: '4 líneas' },
  { value: 0, label: 'Todas' },
];

export function StudioView() {
  const { workspace, dispatch, openModal, toast } = useApp();
  const live = useStudioSelector(
    (state) => ({
      playing: state.playing,
      recording: state.recording,
      preparing: state.preparing,
      activeNotes: state.activeNotes,
      lastMidiEvent: state.lastMidiEvent,
      sustain: state.sustain,
      punchIn: state.punchIn,
    }),
    (a, b) =>
      a.playing === b.playing &&
      a.recording === b.recording &&
      a.preparing === b.preparing &&
      a.activeNotes === b.activeNotes &&
      a.lastMidiEvent === b.lastMidiEvent &&
      a.sustain === b.sustain &&
      a.punchIn === b.punchIn,
  );
  const project = activeProject(workspace);
  const song = activeSong(workspace);
  const track = activeTrack(workspace);
  const instrument = findInstrument(workspace, track?.instrumentId);
  const [sheetRef, sheetWidth] = useElementWidth<HTMLDivElement>(860);
  const [sheetZoom, setSheetZoom] = useState(0.95);
  const [pageRow, setPageRow] = useState(0);
  const [selStartBar, setSelStartBar] = useState(workspace.ui.loopStartBar);
  const [selEndBar, setSelEndBar] = useState(Math.min(workspace.ui.loopEndBar, Math.max(2, workspace.ui.loopStartBar + 1)));
  const [punchReplace, setPunchReplace] = useState(true);

  const visibleLines = workspace.ui.scoreVisibleLines ?? 2;
  const multiTrack = Boolean(workspace.ui.scoreMultiTrack);

  useEffect(() => {
    setSelStartBar(workspace.ui.loopStartBar);
    setSelEndBar(workspace.ui.loopEndBar);
  }, [workspace.ui.loopStartBar, workspace.ui.loopEndBar, workspace.ui.activeSongId]);

  const sortedCues = useMemo(() => (song ? [...song.cues].sort((a, b) => a.beat - b.beat) : []), [song]);
  const cueIndex = useStudioSelector((state) => {
    const index = sortedCues.findIndex((cue) => cue.beat >= state.currentBeat - 0.05);
    return index < 0 ? 0 : index;
  });
  const cues = useMemo(() => {
    if (sortedCues.length === 0) return [];
    return [...sortedCues.slice(cueIndex), ...sortedCues.slice(0, cueIndex)].slice(0, 3);
  }, [sortedCues, cueIndex]);

  const barLen = song ? beatsPerBar(song.timeSignature) : 4;
  const measureCount = song ? Math.max(song.measures, Math.ceil(totalBeats(song) / barLen - 1e-6)) : 1;
  const measuresPerRow = Math.max(1, Math.min(4, Math.floor((Math.max(300, sheetWidth) - 44 * sheetZoom + 14 * sheetZoom) / (232 * sheetZoom))));
  const totalRows = Math.max(1, Math.ceil(measureCount / measuresPerRow));

  const autoPageRow = useStudioSelector((state) => {
    if (!(state.playing || state.recording)) return -1;
    const barIdx = Math.floor((state.currentBeat + 1e-6) / barLen);
    const currentRow = Math.floor(barIdx / measuresPerRow);
    return Math.floor(currentRow / visibleLines) * visibleLines;
  });
  const liveBar = useStudioSelector((state) => Math.floor((state.currentBeat + 1e-6) / barLen) + 1);
  useEffect(() => {
    if (visibleLines <= 0) {
      setPageRow(0);
      return;
    }
    if (autoPageRow >= 0) setPageRow(Math.min(Math.max(0, totalRows - 1), autoPageRow));
  }, [autoPageRow, visibleLines, totalRows]);

  if (!project || !song || !track) {
    return (
      <div className="view-pad">
        <div className="empty-state">
          <Music2 size={30} />
          <h2>No hay una sesión abierta</h2>
          <p>Vuelve al inicio y elige un proyecto para empezar a tocar.</p>
          <button type="button" className="btn btn-primary" onClick={() => void dispatch({ type: 'ui.set', patch: { view: 'hub' } })}>
            Ir a proyectos
          </button>
        </div>
      </div>
    );
  }

  const summary = songSummary(song);
  const active = [...live.activeNotes].sort((a, b) => b.pitch - a.pitch);
  const setOctave = (delta: number) => {
    const next = Math.max(1, Math.min(7, workspace.settings.inputOctave + delta));
    void dispatch({ type: 'settings.update', patch: { inputOctave: next } });
  };
  const go = (view: 'score' | 'arranger' | 'conductor' | 'instruments') => {
    void dispatch({ type: 'ui.set', patch: { view } });
  };
  const setTrackVolume = (value: number) => {
    void dispatch({
      type: 'track.update',
      projectId: project.id,
      songId: song.id,
      trackId: track.id,
      patch: { volume: Math.max(0, Math.min(1.2, value)) },
    });
  };
  const setVisibleLines = (lines: number) => {
    setPageRow(0);
    void dispatch({ type: 'ui.set', patch: { scoreVisibleLines: lines } });
  };
  const toggleMultiTrack = () => {
    void dispatch({ type: 'ui.set', patch: { scoreMultiTrack: !multiTrack } });
  };

  const addChordLayerBelow = async () => {
    const res = await dispatch({
      type: 'track.create',
      projectId: project.id,
      songId: song.id,
      input: {
        id: newTrackId(),
        name: `Acordes · ${track.name}`.slice(0, 40),
        instrumentId: track.instrumentId,
        clef: 'bass',
        volume: 0.78,
        pan: -0.08,
      },
    });
    if (res.ok) {
      await dispatch({ type: 'ui.set', patch: { scoreMultiTrack: true } });
      toast('Capa de acordes creada debajo. Toca o graba: ambas sonarán a la vez.', 'success');
    }
  };

  const handleMeasureClick = (barNumber: number, shiftKey: boolean) => {
    if (shiftKey) {
      const s = Math.min(selStartBar, barNumber);
      const e = Math.max(selStartBar, barNumber);
      setSelStartBar(s);
      setSelEndBar(e);
      void dispatch({ type: 'ui.set', patch: { loopStartBar: s, loopEndBar: e } });
    } else {
      setSelStartBar(barNumber);
      setSelEndBar(barNumber);
      studio.seek((barNumber - 1) * barLen);
      void dispatch({ type: 'ui.set', patch: { loopStartBar: barNumber, loopEndBar: barNumber } });
    }
  };

  const handleMeasureRange = (fromBar: number, toBar: number) => {
    const s = Math.min(fromBar, toBar);
    const e = Math.max(fromBar, toBar);
    setSelStartBar(s);
    setSelEndBar(e);
    void dispatch({ type: 'ui.set', patch: { loopStartBar: s, loopEndBar: e } });
  };

  const saveSelectionAsLoop = async () => {
    const s = clamp(selStartBar, 1, measureCount);
    const e = clamp(selEndBar, s, measureCount);
    const startBeat = (s - 1) * barLen;
    const endBeat = e * barLen;
    const notesInSlice = effectiveTrackNotes(song, track.id)
      .filter((n) => n.startBeat >= startBeat - 1e-5 && n.startBeat < endBeat - 1e-5)
      .map((n) => ({
        id: uid('pn'),
        pitch: n.pitch,
        startBeat: Math.round((n.startBeat - startBeat) * 10000) / 10000,
        durationBeats: Math.min(n.durationBeats, endBeat - n.startBeat),
        velocity: n.velocity,
      }));
    const patternId = uid('pat');
    const saved = await dispatch({
      type: 'pattern.save',
      projectId: project.id,
      songId: song.id,
      pattern: {
        id: patternId,
        name: `${track.name} · c.${s}–${e}`,
        color: track.color,
        lengthBeats: Math.max(barLen, endBeat - startBeat),
        clef: track.clef,
        instrumentId: track.instrumentId,
        notes: notesInSlice,
        fxPresetId: track.fxPresetId ?? null,
        createdAt: new Date().toISOString(),
      },
    });
    if (saved.ok) {
      toast(`Bloque «${track.name} · c.${s}–${e}» guardado (${notesInSlice.length} notas). Acomódalo en Bloques/Loops.`, 'success');
    }
  };

  const displayTracks = multiTrack ? song.tracks : [track];
  const nextCue = cues[0];
  const safeStartBar = clamp(selStartBar, 1, measureCount);
  const safeEndBar = clamp(selEndBar, safeStartBar, measureCount);
  const activeRange = { startBar: safeStartBar, endBar: safeEndBar };
  const stepSize = visibleLines > 0 ? visibleLines : totalRows;

  return (
    <div className="view-pad studio-view">
      <header className="view-heading studio-compact-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> EN DIRECTO · {project.name.toUpperCase()}
          </div>
          <h1>Estudio <em>en vivo</em></h1>
        </div>
        <div className="view-heading-meta">
          <div className="meta-tile">
            <span>Canción</span>
            <strong>{song.title}</strong>
          </div>
          <div className="meta-tile">
            <span>Compás</span>
            <strong>{timeSignatureName(song.timeSignature)}</strong>
          </div>
          <div className="meta-tile">
            <span>Tonalidad</span>
            <strong>{keyName(song.keySignature)}</strong>
          </div>
        </div>
      </header>

      {live.recording && (
        <div className="recording-banner" role="status">
          <span className="rec-dot" aria-hidden="true" />
          <div>
            <strong>
              {live.punchIn
                ? `Retoma en «${track.name}» · compases ${live.punchIn.startBar}–${live.punchIn.endBar}`
                : `Grabando en «${track.name}»`}
            </strong>
            <span>
              Las notas se guardan al soltar cada tecla y se cuantizan a {workspace.settings.recordQuantize === 'off' ? 'tiempo real' : `figura de ${workspace.settings.recordQuantize}`}.
              {live.punchIn ? ' Se detendrá automáticamente al terminar el trozo.' : ` Bucle ${workspace.ui.loopEnabled ? 'activo' : 'desactivado'}.`}
            </span>
          </div>
          <button type="button" className="btn btn-dark btn-sm" onClick={() => studio.stopRecordingOnly()}>
            Terminar toma
          </button>
        </div>
      )}

      {/* Escenario protagonista: PARTITURA GRANDE EN DIRECTO */}
      <section className="studio-score-stage" aria-labelledby="live-score-heading">
        <div className="studio-score-head">
          <div className="studio-score-title">
            <div className="eyebrow">
              PARTITURA EN DIRECTO · {track.name.toUpperCase()}
              <span className={`live-badge ${live.recording ? 'is-recording' : live.playing ? 'is-playing' : ''}`}>
                <i aria-hidden="true" />
                {live.recording ? 'REC' : live.playing ? 'LIVE' : 'LISTA'}
              </span>
            </div>
            <h2 id="live-score-heading">{song.title}</h2>
          </div>

          <div className="studio-score-controls">
            <div className="tool-group" role="group" aria-label="Número de líneas visibles">
              {LINE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`tool-btn ${visibleLines === opt.value ? 'is-active' : ''}`}
                  aria-pressed={visibleLines === opt.value}
                  onClick={() => setVisibleLines(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {visibleLines > 0 && totalRows > visibleLines && (
              <div className="sheet-zoom" role="group" aria-label="Página de líneas">
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  aria-label="Líneas anteriores"
                  disabled={pageRow <= 0}
                  onClick={() => setPageRow((r) => Math.max(0, r - stepSize))}
                >
                  <ChevronLeft size={14} />
                </button>
                <span>
                  L.{pageRow + 1}–{Math.min(totalRows, pageRow + visibleLines)}/{totalRows}
                </span>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  aria-label="Siguientes líneas"
                  disabled={pageRow + visibleLines >= totalRows}
                  onClick={() => setPageRow((r) => Math.min(Math.max(0, totalRows - visibleLines), r + stepSize))}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            )}

            <button
              type="button"
              className={`btn btn-sm ${multiTrack ? 'btn-primary' : 'btn-quiet'}`}
              aria-pressed={multiTrack}
              onClick={toggleMultiTrack}
              title="Ver todas las pistas apiladas (melodía + acordes debajo)"
            >
              <Layers size={14} /> {multiTrack ? `Multipista (${song.tracks.length})` : 'Capas debajo'}
            </button>

            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={() => void addChordLayerBelow()}
              title="Añade una pista sincronizada en clave de Fa debajo para tocar acordes encima"
            >
              <Plus size={14} /> Acordes debajo
            </button>

            <div className="sheet-zoom" role="group" aria-label="Zoom de la partitura">
              <button type="button" className="icon-btn icon-btn-sm" aria-label="Reducir partitura" onClick={() => setSheetZoom((z) => Math.max(0.65, Math.round((z - 0.1) * 100) / 100))}>
                <ZoomOut size={14} />
              </button>
              <span>{Math.round(sheetZoom * 100)}%</span>
              <button type="button" className="icon-btn icon-btn-sm" aria-label="Ampliar partitura" onClick={() => setSheetZoom((z) => Math.min(1.4, Math.round((z + 0.1) * 100) / 100))}>
                <ZoomIn size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Barra rápida de trozo: seleccionar, reproducir o regrabar sólo ese trozo */}
        <div className="fragment-bar" role="region" aria-label="Corrección por trozos">
          <div className="fragment-bar-range">
            <span className="dock-label">TROZO</span>
            <label className="fragment-num">
              <span>Comp.</span>
              <input
                type="number"
                min={1}
                max={measureCount}
                value={safeStartBar}
                onChange={(e) => {
                  const v = clamp(Number(e.target.value) || 1, 1, measureCount);
                  setSelStartBar(v);
                  if (v > selEndBar) setSelEndBar(v);
                }}
                aria-label="Compás inicial del trozo"
              />
            </label>
            <span>—</span>
            <label className="fragment-num">
              <input
                type="number"
                min={safeStartBar}
                max={measureCount}
                value={safeEndBar}
                onChange={(e) => setSelEndBar(clamp(Number(e.target.value) || safeStartBar, safeStartBar, measureCount))}
                aria-label="Compás final del trozo"
              />
            </label>
            <small className="fragment-tip">Clic o arrastra sobre los números de compás</small>
          </div>
          <div className="fragment-bar-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void studio.playRange(safeStartBar, safeEndBar)}>
              <Play size={13} fill="currentColor" /> Tocar trozo
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void studio.punchInRecord(safeStartBar, safeEndBar, punchReplace)}
              title="Vuelve a tocar y grabar únicamente los compases seleccionados"
            >
              <RotateCcw size={13} /> Corregir trozo
            </button>
            <label className="fragment-check" title="Si está marcado borra las notas previas de ese trozo antes de grabar">
              <input type="checkbox" checked={punchReplace} onChange={(e) => setPunchReplace(e.target.checked)} />
              <span>Reemplazar</span>
            </label>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => void saveSelectionAsLoop()}>
              Guardar bloque
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => go('score')}>
              Abrir partitura <ArrowRight size={13} />
            </button>
          </div>
        </div>

        <div className="studio-big-sheet" ref={sheetRef}>
          {sheetWidth > 100 &&
            displayTracks.map((item) => {
              const isCurrent = item.id === track.id;
              const notes = effectiveTrackNotes(song, item.id);
              const instName = findInstrument(workspace, item.instrumentId).name;
              return (
                <div
                  key={item.id}
                  className={`studio-staff-lane ${isCurrent ? 'is-active' : ''}`}
                  onClick={() => {
                    if (!isCurrent) void dispatch({ type: 'ui.set', patch: { activeTrackId: item.id } });
                  }}
                >
                  {displayTracks.length > 1 && (
                    <div className="studio-staff-lane-head">
                      <span className="color-dot" style={{ background: item.color }} />
                      <strong>{item.name}</strong>
                      <small>{instName} · Clave de {item.clef === 'treble' ? 'Sol' : 'Fa'}</small>
                      {isCurrent && <span className="source-badge">Activa para grabar</span>}
                    </div>
                  )}
                  <SheetView
                    notes={notes}
                    timeSignature={song.timeSignature}
                    keySignature={song.keySignature}
                    clef={item.clef}
                    measureCount={measureCount}
                    width={sheetWidth - 28}
                    zoom={sheetZoom}
                    color={item.color}
                    maxRows={visibleLines > 0 ? visibleLines : undefined}
                    startRow={visibleLines > 0 ? pageRow : 0}
                    livePlayhead
                    selectedRange={activeRange}
                    fxHits={item.id === displayTracks[0].id ? song.fxHits : undefined}
                    interactive
                    ariaLabel={`Partitura en directo de ${item.name}`}
                    onMeasureClick={handleMeasureClick}
                    onMeasureRange={handleMeasureRange}
                    onBackgroundClick={(info) => studio.seek(info.beat)}
                  />
                </div>
              );
            })}
        </div>

        <div className="studio-score-foot">
          <span>
            <NotebookPen size={14} /> {plural(track.notes.length, 'nota', 'notas')} en {track.name} · compás {String(liveBar).padStart(2, '0')} · {formatDuration(summary.seconds)}
          </span>
          <div className="mini-score-actions">
            {song.tracks.length > 1 && (
              <div className="studio-track-pills" role="tablist" aria-label="Cambiar pista activa">
                {song.tracks.map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    role="tab"
                    aria-selected={tr.id === track.id}
                    className={`tiny-chip ${tr.id === track.id ? 'is-on' : ''}`}
                    onClick={() => void dispatch({ type: 'ui.set', patch: { activeTrackId: tr.id } })}
                  >
                    <span className="color-dot" style={{ background: tr.color }} />
                    {tr.name}
                  </button>
                ))}
              </div>
            )}
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => studio.seek(0)}>
              Inicio
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => go('arranger')}>
              Bloques / Loops <ArrowRight size={13} />
            </button>
          </div>
        </div>
      </section>

      {/* Fila inferior: Instrumento + Teclado + Indicaciones */}
      <div className="studio-lower-grid">
        <div className="studio-lower-main">
          <section className={`studio-hero studio-hero-compact ${active.length > 0 ? 'is-live' : ''}`} aria-labelledby="instrument-heading">
            <div className="studio-hero-copy">
              <div className="instrument-kicker">
                <span className="source-badge">{SOURCE_LABEL[instrument.source]}</span>
                <span>{instrument.section ?? instrument.category}</span>
                {instrument.favorite && <Sparkles size={13} aria-label="Favorito" />}
              </div>
              <h2 id="instrument-heading">{instrument.name}</h2>
              <p>{instrument.description}</p>
              <div className="studio-hero-actions">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => go('instruments')}>
                  <SlidersHorizontal size={15} /> Cambiar o esculpir sonido
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => openModal({ type: 'song-settings', songId: song.id })}>
                  Ajustar canción
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => openModal({ type: 'settings', tab: 'midi' })}>
                  Personalizar Nektar
                </button>
              </div>
              <div className="hero-signal">
                <span className="dock-label">NOTAS ACTIVAS</span>
                <div className="active-note-list" aria-live="polite">
                  {active.length === 0 ? (
                    <span className="active-note-empty">Silencio. Toca tu Nektar SE61 o el teclado del PC.</span>
                  ) : (
                    active.slice(0, 6).map((note) => (
                      <span key={`${note.source}-${note.pitch}`} className={`active-note-token ${note.source}`}>
                        {note.name}
                        <small>{Math.round((note.velocity / 127) * 100)}</small>
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
            <div className="studio-hero-visual" aria-hidden="true">
              <div className="live-orb live-orb-compact">
                <span className="orb-ring orb-ring-1" />
                <span className="orb-ring orb-ring-2" />
                <span className="orb-ring orb-ring-3" />
                <span className="orb-core">
                  {active.length > 0 ? (
                    <>
                      <strong>{active[0].name}</strong>
                      <small>{active.length > 1 ? `+${active.length - 1} voces` : active[0].source === 'midi' ? 'MIDI' : active[0].source === 'pc' ? 'TECLADO PC' : 'RATÓN'}</small>
                    </>
                  ) : (
                    <>
                      <Music2 size={28} strokeWidth={1.5} />
                      <small>esperando notas</small>
                    </>
                  )}
                </span>
              </div>
              <div className="hero-volume">
                <div className="hero-volume-head">
                  <span className="dock-label">VOLUMEN · PISTA</span>
                  <strong>{track.muted ? 'Silenciada' : `${Math.round(track.volume * 100)}%`}</strong>
                </div>
                <div className="hero-volume-line">
                  <Volume2 size={15} aria-hidden="true" />
                  <input
                    type="range"
                    min={0}
                    max={1.2}
                    step={0.01}
                    value={track.volume}
                    onChange={(event) => setTrackVolume(Number(event.target.value))}
                    aria-label={`Volumen de la pista ${track.name}`}
                    title="Volumen del instrumento en la pista activa"
                    data-testid="hero-volume"
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="studio-keyboard-card" aria-labelledby="keyboard-heading">
            <div className="card-heading-row">
              <div>
                <div className="eyebrow">INTERPRETACIÓN</div>
                <h2 id="keyboard-heading">Teclado</h2>
              </div>
              <div className="keyboard-tools">
                {live.lastMidiEvent && (
                  <span className="tiny-chip" title="Último control MIDI recibido">
                    {live.lastMidiEvent.summary}
                  </span>
                )}
                <div className="octave-stepper" role="group" aria-label="Octava del teclado del ordenador">
                  <span>PC</span>
                  <button type="button" aria-label="Bajar una octava del teclado del PC" onClick={() => setOctave(-1)} disabled={workspace.settings.inputOctave <= 1}>
                    <ChevronLeft size={14} />
                  </button>
                  <strong>C{workspace.settings.inputOctave}</strong>
                  <button type="button" aria-label="Subir una octava del teclado del PC" onClick={() => setOctave(1)} disabled={workspace.settings.inputOctave >= 7}>
                    <ChevronRight size={14} />
                  </button>
                </div>
                <button
                  type="button"
                  className={`tiny-chip pedal-toggle ${live.sustain ? 'is-on' : ''}`}
                  aria-pressed={live.sustain}
                  title="Pedal de sostén: las notas siguen sonando al soltar las teclas"
                  onClick={() => studio.setSustain(!live.sustain)}
                >
                  <CircleDot size={12} /> Pedal {live.sustain ? 'sostenido' : 'libre'}
                </button>
              </div>
            </div>
            <PianoKeyboard minPitch={48} maxPitch={84} />
          </section>
        </div>

        <aside className="studio-aside">
          <section className="studio-cues" aria-labelledby="cues-heading">
            <div className="card-heading-row">
              <div>
                <div className="eyebrow">GUION DEL DIRECTOR</div>
                <h2 id="cues-heading">Próximas indicaciones</h2>
              </div>
              <button type="button" className="icon-btn icon-btn-sm" aria-label="Abrir guion del director" title="Abrir guion" onClick={() => go('conductor')}>
                <BookOpen size={16} />
              </button>
            </div>
            {song.cues.length === 0 ? (
              <div className="cues-empty">
                <p>Esta canción aún no tiene indicaciones. Añade un punto de escucha en el guion para dirigir la orquesta.</p>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => go('conductor')}>
                  Abrir guion <ArrowRight size={14} />
                </button>
              </div>
            ) : (
              <ol className="cue-preview-list">
                {cues.map((cue, i) => {
                  const pos = barBeat(cue.beat, song.timeSignature);
                  return (
                    <li key={cue.id} className={i === 0 ? 'is-next' : ''}>
                      <button type="button" onClick={() => studio.seek(cue.beat)} title="Ir a esta indicación">
                        <span className="cue-number" style={{ borderColor: cue.color ?? 'var(--accent)' }}>
                          {i === 0 ? <AudioWaveform size={14} /> : String(pos.bar).padStart(2, '0')}
                        </span>
                        <span className="cue-copy">
                          <strong>{cue.label}</strong>
                          <small>
                            Compás {pos.bar} · {cue.note || 'Sin nota del director'}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
            {nextCue && (
              <div className="next-cue-foot">
                <span>Próxima parada</span>
                <strong>
                  {nextCue.label} · comp. {barBeat(nextCue.beat, song.timeSignature).bar}
                </strong>
              </div>
            )}
            <div className="mini-score-stats">
              <div>
                <span>Pistas</span>
                <strong>{song.tracks.length}</strong>
              </div>
              <div>
                <span>Bloques</span>
                <strong>{(song.clips ?? []).length}</strong>
              </div>
              <div>
                <span>Golpes</span>
                <strong>{(song.fxHits ?? []).length}</strong>
              </div>
              <div>
                <span>Notas</span>
                <strong>{summary.noteCount.toLocaleString('es-ES')}</strong>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
