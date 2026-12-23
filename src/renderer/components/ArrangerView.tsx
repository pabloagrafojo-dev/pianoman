import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Blocks,
  Copy,
  Download,
  FileMusic,
  Layers,
  Music2,
  Piano,
  Play,
  Plus,
  Repeat2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { FxHitEvent, ScorePattern, TrackClip } from '../../shared/types';
import { beatsPerBar, clamp, midiToName, totalBeats, uid } from '../../shared/music';
import { FX_LIBRARY, getFxPreset } from '../../shared/fxLibrary';
import { SFX_LIBRARY, getSfxDefinition } from '../../shared/sfxLibrary';
import { ORCHESTRA_TEMPLATES, resolveTemplateInstrument, type OrchestraTemplate } from '../../shared/orchestra';
import { newTrackId } from '../../shared/factory';
import { useApp } from '../state/AppContext';
import { studio, useStudioSelector } from '../state/studio';
import { activeProject, activeSong, activeTrack, findInstrument } from '../lib/selectors';

const BAR_WIDTH = 72;

interface ClipDrag {
  clipId: string;
  mode: 'move' | 'resize';
  startX: number;
  originStartBeat: number;
  originLengthBeats: number;
  deltaBeats: number;
}

function ArrangerPlayhead({ pxPerBeat }: { pxPerBeat: number }) {
  const beat = useStudioSelector((snapshot) => snapshot.currentBeat);
  return <div className="arranger-playhead" style={{ left: beat * pxPerBeat }} aria-hidden="true" />;
}

export function ArrangerView() {
  const { workspace, dispatch, openModal, toast } = useApp();
  const project = activeProject(workspace);
  const song = activeSong(workspace);
  const track = activeTrack(workspace);

  const [selectedPatternId, setSelectedPatternId] = useState<string | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedHitId, setSelectedHitId] = useState<string | null>(null);
  const [activeSfxId, setActiveSfxId] = useState<string>(SFX_LIBRARY[0].id);
  const [captureFromBar, setCaptureFromBar] = useState(1);
  const [captureToBar, setCaptureToBar] = useState(2);
  const [sfxFilter, setSfxFilter] = useState<string>('Todos');
  const [dragState, setDragState] = useState<ClipDrag | null>(null);
  const [drawerTab, setDrawerTab] = useState<'editor' | 'sfx'>('editor');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const dragRef = useRef<ClipDrag | null>(null);

  const patterns = song?.patterns ?? [];
  const clips = song?.clips ?? [];
  const fxHits = song?.fxHits ?? [];

  const patternMap = useMemo(() => new Map(patterns.map((p) => [p.id, p])), [patterns]);
  const selectedClip = useMemo(() => clips.find((c) => c.id === selectedClipId) ?? null, [clips, selectedClipId]);
  const selectedHit = useMemo(() => fxHits.find((h) => h.id === selectedHitId) ?? null, [fxHits, selectedHitId]);

  if (!project || !song || !track) {
    return (
      <div className="view-pad">
        <div className="empty-state">
          <Blocks size={30} />
          <h2>No hay una canción abierta</h2>
          <p>Elige un proyecto y una canción para acomodar bloques de loops y efectos.</p>
          <button type="button" className="btn btn-primary" onClick={() => void dispatch({ type: 'ui.set', patch: { view: 'hub' } })}>
            Ir a proyectos
          </button>
        </div>
      </div>
    );
  }

  const barLen = beatsPerBar(song.timeSignature);
  const totalBars = Math.max(16, song.measures, Math.ceil(totalBeats(song) / barLen - 1e-6) + 2);
  const timelineWidth = totalBars * BAR_WIDTH;
  const pxPerBeat = BAR_WIDTH / barLen;
  const activePattern: ScorePattern | null =
    (selectedPatternId ? patternMap.get(selectedPatternId) : null) ?? patterns[0] ?? null;
  const rollPattern = selectedClip ? patternMap.get(selectedClip.patternId) : activePattern;
  const rollNotes = rollPattern?.notes ?? [];
  const rollBeats = Math.max(barLen, rollPattern?.lengthBeats ?? barLen * 2);
  let rollMinPitch = 127;
  let rollMaxPitch = 0;
  for (const note of rollNotes) {
    rollMinPitch = Math.min(rollMinPitch, note.pitch);
    rollMaxPitch = Math.max(rollMaxPitch, note.pitch);
  }
  if (rollNotes.length === 0) {
    rollMinPitch = 52;
    rollMaxPitch = 76;
  } else {
    rollMinPitch = Math.max(0, rollMinPitch - 2);
    rollMaxPitch = Math.min(127, rollMaxPitch + 2);
  }
  const visibleRollNotes = rollNotes.slice(0, 800);
  const rollTitle = rollPattern?.name ?? 'Sin bloque seleccionado';

  const captureSliceAsPattern = async () => {
    const s = clamp(Math.round(captureFromBar), 1, Math.max(1, song.measures));
    const e = clamp(Math.round(captureToBar), s, Math.max(1, song.measures));
    const startBeat = (s - 1) * barLen;
    const endBeat = e * barLen;
    const sliceNotes = track.notes
      .filter((n) => n.startBeat >= startBeat - 1e-5 && n.startBeat < endBeat - 1e-5)
      .map((n) => ({
        id: uid('pn'),
        pitch: n.pitch,
        startBeat: Math.round((n.startBeat - startBeat) * 10000) / 10000,
        durationBeats: Math.min(n.durationBeats, endBeat - n.startBeat),
        velocity: n.velocity,
      }));
    const pattern: ScorePattern = {
      id: uid('pat'),
      name: `${track.name} · c.${s}–${e}`,
      color: track.color,
      lengthBeats: Math.max(barLen, endBeat - startBeat),
      clef: track.clef,
      instrumentId: track.instrumentId,
      notes: sliceNotes,
      fxPresetId: track.fxPresetId ?? null,
      createdAt: new Date().toISOString(),
    };
    const res = await dispatch({ type: 'pattern.save', projectId: project.id, songId: song.id, pattern });
    if (res.ok) {
      setSelectedPatternId(pattern.id);
      toast(`Bloque «${pattern.name}» creado (${sliceNotes.length} notas). Haz clic en cualquier pista para colocarlo.`, 'success');
    }
  };

  const placeClipAt = async (trackId: string, barIndex: number, pattern: ScorePattern) => {
    const clip: TrackClip = {
      id: uid('clip'),
      trackId,
      patternId: pattern.id,
      name: pattern.name,
      startBeat: barIndex * barLen,
      lengthBeats: pattern.lengthBeats,
      loop: true,
      transpose: 0,
      gain: 1,
      muted: false,
      fxPresetId: pattern.fxPresetId ?? null,
      color: pattern.color,
    };
    const res = await dispatch({ type: 'clip.add', projectId: project.id, songId: song.id, clip });
    if (res.ok) {
      setSelectedClipId(clip.id);
      setSelectedHitId(null);
      setDrawerTab('editor');
    }
  };

  const updateClip = async (clipId: string, patch: Partial<Omit<TrackClip, 'id'>>) => {
    await dispatch({ type: 'clip.update', projectId: project.id, songId: song.id, clipId, patch });
  };

  const duplicateClip = async (clip: TrackClip) => {
    const next: TrackClip = {
      ...clip,
      id: uid('clip'),
      startBeat: clip.startBeat + clip.lengthBeats,
    };
    const res = await dispatch({ type: 'clip.add', projectId: project.id, songId: song.id, clip: next });
    if (res.ok) setSelectedClipId(next.id);
  };

  const deleteClip = async (clipId: string) => {
    const res = await dispatch({ type: 'clip.delete', projectId: project.id, songId: song.id, clipId });
    if (res.ok && selectedClipId === clipId) setSelectedClipId(null);
  };

  const deletePattern = async (patternId: string) => {
    const res = await dispatch({ type: 'pattern.delete', projectId: project.id, songId: song.id, patternId });
    if (!res.ok) return;
    if (selectedPatternId === patternId) setSelectedPatternId(null);
    if (selectedClipId && clips.some((clip) => clip.id === selectedClipId && clip.patternId === patternId)) {
      setSelectedClipId(null);
    }
  };

  const addFxHitAt = async (startBeat: number, sfxId = activeSfxId) => {
    const def = getSfxDefinition(sfxId) ?? SFX_LIBRARY[0];
    const hit: FxHitEvent = {
      id: uid('fxh'),
      sfxId: def.id,
      startBeat: Math.max(0, Math.round(startBeat * 4) / 4),
      durationBeats: def.defaultDurationBeats,
      velocity: 108,
      pan: 0,
      fxPresetId: null,
    };
    const res = await dispatch({ type: 'fxhit.add', projectId: project.id, songId: song.id, hit });
    if (res.ok) {
      setSelectedHitId(hit.id);
      setSelectedClipId(null);
      setDrawerTab('sfx');
      void studio.previewSfxHit(def.id);
    }
  };

  const updateFxHit = async (hitId: string, patch: Partial<Omit<FxHitEvent, 'id'>>) => {
    await dispatch({ type: 'fxhit.update', projectId: project.id, songId: song.id, hitId, patch });
  };

  const deleteFxHit = async (hitId: string) => {
    const res = await dispatch({ type: 'fxhit.delete', projectId: project.id, songId: song.id, hitId });
    if (res.ok && selectedHitId === hitId) setSelectedHitId(null);
  };

  const applyTemplate = async (template: OrchestraTemplate) => {
    let added = 0;
    for (const seed of template.tracks) {
      if (song.tracks.some((t) => t.name.toLowerCase() === seed.name.toLowerCase())) continue;
      const inst = resolveTemplateInstrument(workspace, seed.preferredInstrumentIds);
      const res = await dispatch({
        type: 'track.create',
        projectId: project.id,
        songId: song.id,
        input: {
          id: newTrackId(),
          name: seed.name,
          instrumentId: inst.id,
          clef: seed.clef,
          color: seed.color,
          pan: seed.pan,
          volume: seed.volume,
          fxPresetId: seed.fxPresetId,
        },
      });
      if (res.ok) added += 1;
    }
    if (added > 0) toast(`${template.name}: ${added} pistas añadidas al arreglista.`, 'success');
    else toast('Esas secciones orquestales ya están en esta canción.', 'info');
  };

  const startClipDrag = (event: ReactPointerEvent<HTMLElement>, clip: TrackClip, mode: 'move' | 'resize') => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    setSelectedClipId(clip.id);
    setSelectedHitId(null);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    const next: ClipDrag = {
      clipId: clip.id,
      mode,
      startX: event.clientX,
      originStartBeat: clip.startBeat,
      originLengthBeats: clip.lengthBeats,
      deltaBeats: 0,
    };
    dragRef.current = next;
    setDragState(next);
  };

  const moveClipDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const cur = dragRef.current;
    if (!cur) return;
    event.stopPropagation();
    const rawBeats = (event.clientX - cur.startX) / pxPerBeat;
    const snapped = Math.round(rawBeats / barLen) * barLen;
    if (snapped !== cur.deltaBeats) {
      const updated = { ...cur, deltaBeats: snapped };
      dragRef.current = updated;
      setDragState(updated);
    }
  };

  const endClipDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const cur = dragRef.current;
    if (!cur) return;
    event.stopPropagation();
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    dragRef.current = null;
    setDragState(null);
    if (cur.deltaBeats === 0) return;
    if (cur.mode === 'move') {
      const startBeat = Math.max(0, cur.originStartBeat + cur.deltaBeats);
      void updateClip(cur.clipId, { startBeat });
    } else {
      const lengthBeats = Math.max(barLen, cur.originLengthBeats + cur.deltaBeats);
      void updateClip(cur.clipId, { lengthBeats, loop: true });
    }
  };

  const sfxCategories = ['Todos', 'Impactos', 'Percusión sinfónica', 'Transiciones', 'Acentos y foley'];
  const visibleSfx = sfxFilter === 'Todos' ? SFX_LIBRARY : SFX_LIBRARY.filter((s) => s.category === sfxFilter);

  return (
    <div className="view-pad arranger-view">
      <header className="logic-topbar">
        <div className="logic-title">
          <span className="logic-app-mark" aria-hidden="true"><Music2 size={15} /></span>
          <div>
            <div className="logic-kicker">PISTAS · {project.name.toUpperCase()}</div>
            <h1>
              {song.title}
              <span className="logic-title-meta">
                {song.bpm} BPM · {song.timeSignature.numerator}/{song.timeSignature.denominator} · {song.tracks.length} pistas · {song.measures} compases
              </span>
            </h1>
          </div>
        </div>
        <div className="logic-top-actions">
          <button
            type="button"
            className={`logic-toolbutton ${sidebarOpen ? 'is-active' : ''}`}
            onClick={() => setSidebarOpen((open) => !open)}
            aria-pressed={sidebarOpen}
            title="Mostrar u ocultar el inspector"
          >
            <SlidersHorizontal size={13} /> Inspector
          </button>
          <button type="button" className="logic-toolbutton" onClick={() => void dispatch({ type: 'ui.set', patch: { view: 'score' } })}>
            <FileMusic size={13} /> Partitura
          </button>
          <button type="button" className="logic-toolbutton" onClick={() => openModal({ type: 'new-track' })}>
            <Plus size={13} /> Nueva pista
          </button>
          <button type="button" className="logic-toolbutton is-primary" onClick={() => openModal({ type: 'export' })}>
            <Download size={13} /> Exportar
          </button>
        </div>
      </header>

      <div className={`arranger-shell ${sidebarOpen ? '' : 'is-sidebar-hidden'}`}>
        {/* Columna izquierda: Biblioteca de Bloques / Trozos + Plantillas */}
        <aside className="arranger-palette" aria-label="Biblioteca de bloques y patrones">
          <div className="logic-side-heading">
            <div>
              <span>INSPECTOR</span>
              <strong>{track.name}</strong>
            </div>
            <small>{findInstrument(workspace, track.instrumentId).name}</small>
          </div>
          <section className="arranger-card">
            <div className="logic-section-title"><span>Captura de partitura</span><small>Crear loop</small></div>
            <h3>Nuevo bloque desde «{track.name}»</h3>
            <div className="capture-range-row">
              <label>
                <span>Comp.</span>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, song.measures)}
                  value={captureFromBar}
                  onChange={(e) => {
                    const v = clamp(Number(e.target.value) || 1, 1, Math.max(1, song.measures));
                    setCaptureFromBar(v);
                    if (v > captureToBar) setCaptureToBar(v);
                  }}
                />
              </label>
              <span>a</span>
              <label>
                <span>Comp.</span>
                <input
                  type="number"
                  min={captureFromBar}
                  max={Math.max(1, song.measures)}
                  value={captureToBar}
                  onChange={(e) => setCaptureToBar(clamp(Number(e.target.value) || captureFromBar, captureFromBar, Math.max(1, song.measures)))}
                />
              </label>
            </div>
            <button type="button" className="btn btn-primary btn-sm btn-block" onClick={() => void captureSliceAsPattern()}>
              <Plus size={14} /> Extraer como bloque / loop
            </button>
          </section>

          <section className="arranger-card">
            <div className="arranger-card-head">
              <div>
                <div className="logic-section-title"><span>Bloques de la canción</span><small>{patterns.length}</small></div>
                <h3>Patrones</h3>
              </div>
            </div>
            {patterns.length === 0 ? (
              <p className="arranger-empty-copy">
                Toca algo en el Estudio o extrae unos compases arriba. Luego haz clic en cualquier compás de una pista para pintar bloques y repetirlos en bucle.
              </p>
            ) : (
              <div className="pattern-list">
                {patterns.map((pat) => {
                  const selected = activePattern?.id === pat.id;
                  const bars = Math.max(1, Math.round((pat.lengthBeats / barLen) * 10) / 10);
                  return (
                    <div key={pat.id} className={`pattern-chip ${selected ? 'is-selected' : ''}`}>
                      <button
                        type="button"
                        className="pattern-chip-main"
                        onClick={() => {
                          setSelectedPatternId(pat.id);
                          setDrawerTab('editor');
                        }}
                      >
                        <span className="color-dot" style={{ background: pat.color }} />
                        <div>
                          <strong>{pat.name}</strong>
                          <small>{bars} comp. · {pat.notes.length} notas</small>
                        </div>
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title="Colocar al principio de la pista activa"
                        aria-label={`Colocar ${pat.name} en la pista activa`}
                        onClick={() => void placeClipAt(track.id, 0, pat)}
                      >
                        <Plus size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm icon-btn-danger"
                        title="Eliminar patrón y sus bloques"
                        aria-label={`Eliminar ${pat.name}`}
                        onClick={() => void deletePattern(pat.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="arranger-card">
            <div className="logic-section-title"><span>Orquesta y coro</span><small>1 clic</small></div>
            <h3>Añadir secciones</h3>
            <div className="arranger-tpl-list">
              {ORCHESTRA_TEMPLATES.map((tpl) => (
                <button key={tpl.id} type="button" className="btn btn-quiet btn-sm arranger-tpl-btn" onClick={() => void applyTemplate(tpl)}>
                  <Layers size={13} />
                  <span>{tpl.name}</span>
                </button>
              ))}
            </div>
          </section>
        </aside>

        {/* Área principal: Línea temporal tipo Logic Pro / FL Studio + Canal FX */}
        <div className="arranger-main">
          <section className="arranger-timeline-card" aria-label="Línea temporal de bloques y efectos">
            <div className="arranger-timeline-head">
              <div>
                <div className="eyebrow">LÍNEA TEMPORAL · {song.title.toUpperCase()}</div>
                <strong>
                  {activePattern
                    ? `Bloque activo: «${activePattern.name}» — haz clic en un compás para colocarlo`
                    : 'Crea o selecciona un bloque a la izquierda · haz clic en el canal inferior para poner golpes SFX'}
                </strong>
              </div>
              <div className="arranger-timeline-actions">
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => void dispatch({ type: 'song.update', projectId: project.id, songId: song.id, patch: { measures: Math.min(512, song.measures + 4) } })}>
                  <Plus size={13} /> +4 compases
                </button>
              </div>
            </div>

            <div className="arranger-scroll">
              <div className="arranger-grid-inner" style={{ width: 224 + timelineWidth }}>
                {/* Regla superior de compases */}
                <div className="arranger-ruler-row">
                  <div className="arranger-lane-header is-ruler">PISTA · INSTRUMENTO</div>
                  <div className="arranger-ruler" style={{ width: timelineWidth, ['--beat-w' as string]: `${BAR_WIDTH / barLen}px` }}>
                    {Array.from({ length: totalBars }, (_, i) => {
                      const inLoop = workspace.ui.loopEnabled && i + 1 >= workspace.ui.loopStartBar && i + 1 <= workspace.ui.loopEndBar;
                      return (
                        <button
                          key={i}
                          type="button"
                          className={`arranger-bar-head ${inLoop ? 'is-loop' : ''}`}
                          style={{ width: BAR_WIDTH }}
                          onClick={() => studio.seek(i * barLen)}
                          title={`Ir al compás ${i + 1}`}
                        >
                          {i + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Carriles de pistas de instrumentos */}
                {song.tracks.map((lane) => {
                  const inst = findInstrument(workspace, lane.instrumentId);
                  const laneClips = clips.filter((c) => c.trackId === lane.id);
                  const fx = getFxPreset(lane.fxPresetId);
                  const isActive = lane.id === track.id;
                  return (
                    <div key={lane.id} className={`arranger-lane-row ${isActive ? 'is-active' : ''}`}>
                      <div
                        className="arranger-lane-header"
                        onClick={() => void dispatch({ type: 'ui.set', patch: { activeTrackId: lane.id } })}
                      >
                        <div className="arranger-lane-top">
                          <span className="color-dot" style={{ background: lane.color }} />
                          <strong>{lane.name}</strong>
                          <div className="arranger-lane-ms">
                            <button
                              type="button"
                              className={lane.muted ? 'is-muted' : ''}
                              title="Silenciar"
                              onClick={(e) => {
                                e.stopPropagation();
                                void dispatch({ type: 'track.update', projectId: project.id, songId: song.id, trackId: lane.id, patch: { muted: !lane.muted } });
                              }}
                            >
                              M
                            </button>
                            <button
                              type="button"
                              className={lane.solo ? 'is-solo' : ''}
                              title="Solo"
                              onClick={(e) => {
                                e.stopPropagation();
                                void dispatch({ type: 'track.update', projectId: project.id, songId: song.id, trackId: lane.id, patch: { solo: !lane.solo } });
                              }}
                            >
                              S
                            </button>
                          </div>
                        </div>
                        <small>{inst.name}</small>
                        {fx && fx.id !== 'fx.clean' && (
                          <span className="arranger-fx-pill" style={{ borderColor: fx.color, color: fx.color }}>
                            <Sparkles size={10} /> {fx.name}
                          </span>
                        )}
                      </div>

                      <div
                        className="arranger-lane-track"
                        style={{ width: timelineWidth, ['--bar-w' as string]: `${BAR_WIDTH}px`, ['--beat-w' as string]: `${BAR_WIDTH / barLen}px` }}
                        onClick={(e) => {
                          if (!activePattern) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const barIdx = Math.max(0, Math.floor((e.clientX - rect.left) / BAR_WIDTH));
                          void placeClipAt(lane.id, barIdx, activePattern);
                        }}
                      >
                        {/* Notas directas de la partitura (vista fantasma de referencia) */}
                        {lane.notes.map((n) => (
                          <span
                            key={`ghost-${n.id}`}
                            className="arranger-ghost-note"
                            style={{
                              left: n.startBeat * pxPerBeat,
                              width: Math.max(3, n.durationBeats * pxPerBeat),
                              top: `${clamp(100 - ((n.pitch - 36) / 60) * 84, 8, 88)}%`,
                              backgroundColor: lane.color,
                            }}
                            aria-hidden="true"
                          />
                        ))}

                        {/* Bloques / Loops colocados */}
                        {laneClips.map((clip) => {
                          const pat = patternMap.get(clip.patternId);
                          const dragging = dragState?.clipId === clip.id ? dragState : null;
                          const startBeat = dragging?.mode === 'move' ? Math.max(0, clip.startBeat + dragging.deltaBeats) : clip.startBeat;
                          const lengthBeats = dragging?.mode === 'resize' ? Math.max(barLen, clip.lengthBeats + dragging.deltaBeats) : clip.lengthBeats;
                          const clipFx = getFxPreset(clip.fxPresetId);
                          const patWidthPx = pat ? Math.max(24, pat.lengthBeats * pxPerBeat) : 0;
                          const reps = pat && clip.loop ? Math.max(1, Math.round((lengthBeats / Math.max(0.25, pat.lengthBeats)) * 10) / 10) : 1;
                          const selected = clip.id === selectedClipId;
                          return (
                            <div
                              key={clip.id}
                              className={`arranger-clip ${selected ? 'is-selected' : ''} ${clip.muted ? 'is-muted' : ''} ${reps > 1 ? 'is-looped' : ''}`}
                              style={{
                                left: startBeat * pxPerBeat + 2,
                                width: Math.max(24, lengthBeats * pxPerBeat - 4),
                                ['--clip-color' as string]: clip.color ?? pat?.color ?? lane.color,
                                ['--pat-w' as string]: `${patWidthPx}px`,
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedClipId(clip.id);
                                setSelectedHitId(null);
                                setDrawerTab('editor');
                              }}
                              onPointerDown={(e) => startClipDrag(e, clip, 'move')}
                              onPointerMove={moveClipDrag}
                              onPointerUp={endClipDrag}
                              onPointerCancel={endClipDrag}
                              title="Arrastra para mover de compás · tira del borde derecho para repetir en bucle"
                            >
                              <div className="arranger-clip-head">
                                <strong>{clip.name || pat?.name || 'Bloque'}</strong>
                                {reps > 1 && (
                                  <span className="clip-badge">
                                    <Repeat2 size={10} /> ×{reps}
                                  </span>
                                )}
                                {clip.transpose !== 0 && (
                                  <span className="clip-badge">{clip.transpose > 0 ? `+${clip.transpose}` : clip.transpose} st</span>
                                )}
                              </div>
                              <div className="arranger-clip-meta">
                                {clipFx && clipFx.id !== 'fx.clean' && (
                                  <span className="clip-fx-tag">
                                    <Sparkles size={10} /> {clipFx.name}
                                  </span>
                                )}
                              </div>
                              <span
                                className="arranger-clip-resize"
                                onPointerDown={(e) => startClipDrag(e, clip, 'resize')}
                                onPointerMove={moveClipDrag}
                                onPointerUp={endClipDrag}
                                onPointerCancel={endClipDrag}
                                title="Estirar para repetir el loop"
                              />
                            </div>
                          );
                        })}

                        {/* Cursor de reproducción */}
                        <ArrangerPlayhead pxPerBeat={pxPerBeat} />
                      </div>
                    </div>
                  );
                })}

                {/* CANAL APARTE DE GOLPES Y EFECTOS SONOROS (SFX / FOLEY) */}
                <div className="arranger-lane-row arranger-fx-lane">
                  <div className="arranger-lane-header is-fx">
                    <div className="arranger-lane-top">
                      <Zap size={14} />
                      <strong>Golpes y Efectos</strong>
                    </div>
                    <small>Canal aparte · {fxHits.length} eventos</small>
                    <span className="arranger-fx-pill is-hit">
                      Activo: {getSfxDefinition(activeSfxId)?.shortName ?? 'SFX'}
                    </span>
                  </div>

                  <div
                    className="arranger-lane-track is-fx-track"
                    style={{ width: timelineWidth, ['--bar-w' as string]: `${BAR_WIDTH}px`, ['--beat-w' as string]: `${BAR_WIDTH / barLen}px` }}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const rawBeat = Math.max(0, (e.clientX - rect.left) / pxPerBeat);
                      const snappedBeat = Math.floor(rawBeat * 2) / 2;
                      void addFxHitAt(snappedBeat, activeSfxId);
                    }}
                    title="Haz clic en cualquier punto para colocar el golpe o efecto activo"
                  >
                    {fxHits.map((hit) => {
                      const def = getSfxDefinition(hit.sfxId);
                      const selected = hit.id === selectedHitId;
                      return (
                        <button
                          key={hit.id}
                          type="button"
                          className={`arranger-hit-pill ${selected ? 'is-selected' : ''}`}
                          style={{
                            left: hit.startBeat * pxPerBeat,
                            width: Math.max(54, hit.durationBeats * pxPerBeat - 2),
                            background: def?.color ?? '#b5482d',
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedHitId(hit.id);
                            setSelectedClipId(null);
                            setDrawerTab('sfx');
                            void studio.previewSfxHit(hit.sfxId, hit.fxPresetId);
                          }}
                          title={`${def?.name ?? hit.sfxId} · pulsa para escuchar y editar`}
                        >
                          <Zap size={11} />
                          <span>{hit.label || def?.shortName || 'FX'}</span>
                        </button>
                      );
                    })}
                    <ArrangerPlayhead pxPerBeat={pxPerBeat} />
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="logic-bottom">
          {/* Inspector contextual del bloque o golpe seleccionado */}
          {selectedClip && (
            <section className="arranger-inspector-bar" aria-label="Inspector del bloque seleccionado">
              <div className="arranger-insp-title">
                <span className="eyebrow">BLOQUE SELECCIONADO</span>
                <strong>{selectedClip.name || patternMap.get(selectedClip.patternId)?.name}</strong>
              </div>
              <label className="arranger-insp-field">
                <span>Efecto de biblioteca</span>
                <select
                  value={selectedClip.fxPresetId ?? ''}
                  onChange={(e) => void updateClip(selectedClip.id, { fxPresetId: e.target.value || null })}
                >
                  <option value="">Heredar efecto de la pista</option>
                  {FX_LIBRARY.map((fx) => (
                    <option key={fx.id} value={fx.id}>
                      {fx.name} ({fx.category})
                    </option>
                  ))}
                </select>
              </label>
              <label className="arranger-insp-field is-narrow">
                <span>Compases</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={Math.max(1, Math.round(selectedClip.lengthBeats / barLen))}
                  onChange={(e) => void updateClip(selectedClip.id, { lengthBeats: Math.max(1, Number(e.target.value) || 1) * barLen })}
                />
              </label>
              <label className="arranger-insp-field is-narrow">
                <span>Transponer (st)</span>
                <input
                  type="number"
                  min={-24}
                  max={24}
                  value={selectedClip.transpose}
                  onChange={(e) => void updateClip(selectedClip.id, { transpose: clamp(Math.round(Number(e.target.value) || 0), -24, 24) })}
                />
              </label>
              <label className="arranger-insp-field is-narrow">
                <span>Volumen</span>
                <input
                  type="range"
                  min={0.1}
                  max={1.5}
                  step={0.05}
                  value={selectedClip.gain}
                  onChange={(e) => void updateClip(selectedClip.id, { gain: Number(e.target.value) })}
                />
              </label>
              <div className="arranger-insp-actions">
                <button
                  type="button"
                  className={`btn btn-sm ${selectedClip.loop ? 'btn-primary' : 'btn-quiet'}`}
                  onClick={() => void updateClip(selectedClip.id, { loop: !selectedClip.loop })}
                  title="Repetir el patrón automáticamente hasta cubrir la longitud del bloque"
                >
                  <Repeat2 size={13} /> Loop
                </button>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => void updateClip(selectedClip.id, { muted: !selectedClip.muted })}>
                  {selectedClip.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void duplicateClip(selectedClip)}>
                  <Copy size={13} /> Duplicar
                </button>
                <button type="button" className="icon-btn icon-btn-danger" aria-label="Eliminar bloque" onClick={() => void deleteClip(selectedClip.id)}>
                  <Trash2 size={15} />
                </button>
              </div>
            </section>
          )}

          {selectedHit && (
            <section className="arranger-inspector-bar" aria-label="Inspector del golpe o efecto seleccionado">
              <div className="arranger-insp-title">
                <span className="eyebrow">GOLPE / EFECTO SFX</span>
                <strong>{getSfxDefinition(selectedHit.sfxId)?.name ?? selectedHit.sfxId}</strong>
              </div>
              <label className="arranger-insp-field">
                <span>Sonido</span>
                <select
                  value={selectedHit.sfxId}
                  onChange={(e) => {
                    void updateFxHit(selectedHit.id, { sfxId: e.target.value });
                    void studio.previewSfxHit(e.target.value, selectedHit.fxPresetId);
                  }}
                >
                  {SFX_LIBRARY.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.category})
                    </option>
                  ))}
                </select>
              </label>
              <label className="arranger-insp-field">
                <span>Efecto extra</span>
                <select
                  value={selectedHit.fxPresetId ?? ''}
                  onChange={(e) => void updateFxHit(selectedHit.id, { fxPresetId: e.target.value || null })}
                >
                  <option value="">Directo</option>
                  {FX_LIBRARY.map((fx) => (
                    <option key={fx.id} value={fx.id}>{fx.name}</option>
                  ))}
                </select>
              </label>
              <label className="arranger-insp-field is-narrow">
                <span>Intensidad</span>
                <input
                  type="range"
                  min={20}
                  max={127}
                  value={selectedHit.velocity}
                  onChange={(e) => void updateFxHit(selectedHit.id, { velocity: Number(e.target.value) })}
                />
              </label>
              <label className="arranger-insp-field is-narrow">
                <span>Duración (pulsos)</span>
                <input
                  type="number"
                  min={0.25}
                  max={16}
                  step={0.25}
                  value={selectedHit.durationBeats}
                  onChange={(e) => void updateFxHit(selectedHit.id, { durationBeats: clamp(Number(e.target.value) || 1, 0.25, 16) })}
                />
              </label>
              <div className="arranger-insp-actions">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void studio.previewSfxHit(selectedHit.sfxId, selectedHit.fxPresetId)}>
                  <Play size={13} fill="currentColor" /> Probar
                </button>
                <button type="button" className="icon-btn icon-btn-danger" aria-label="Eliminar efecto" onClick={() => void deleteFxHit(selectedHit.id)}>
                  <Trash2 size={15} />
                </button>
              </div>
            </section>
          )}

          <div className="logic-bottom-tabs" aria-label="Editor inferior">
            <button
              type="button"
              className={`logic-bottom-tab ${drawerTab === 'editor' ? 'is-active' : ''}`}
              aria-pressed={drawerTab === 'editor'}
              onClick={() => setDrawerTab('editor')}
            >
              <Piano size={13} /> Editor de bloque
            </button>
            <button
              type="button"
              className={`logic-bottom-tab ${drawerTab === 'sfx' ? 'is-active' : ''}`}
              aria-pressed={drawerTab === 'sfx'}
              onClick={() => setDrawerTab('sfx')}
            >
              <Zap size={13} /> Golpes y SFX
            </button>
            <span className="logic-bottom-info">
              {rollPattern ? `${rollTitle} · ${rollNotes.length} notas` : 'Sin patrón seleccionado'}
            </span>
          </div>

          <div className="logic-bottom-body">
          {drawerTab === 'editor' && (
            <div className="logic-editor-pane">
              {rollPattern ? (
                <>
                  <div className="logic-editor-meta">
                    <div>
                      <span className="logic-editor-kicker">PIANO ROLL</span>
                      <strong>{rollTitle}</strong>
                      <small>
                        {Math.max(1, Math.round((rollPattern.lengthBeats / barLen) * 100) / 100)} compases · {rollNotes.length} notas
                        {selectedClip ? ` · clip en compás ${Math.floor(selectedClip.startBeat / barLen) + 1}` : ' · patrón base'}
                      </small>
                    </div>
                    <button type="button" className="logic-smallbutton" onClick={() => void dispatch({ type: 'ui.set', patch: { view: 'score' } })}>
                      <FileMusic size={12} /> Abrir en partitura
                    </button>
                  </div>
                  <div className="logic-roll">
                    <div
                      className="logic-roll-canvas"
                      aria-label={`Notas de ${rollTitle}`}
                      style={{
                        ['--roll-step' as string]: `${100 / rollBeats}%`,
                        ['--roll-color' as string]: rollPattern.color,
                      }}
                    >
                      {visibleRollNotes.map((note, index) => (
                        <span
                          key={`${note.id}-${index}`}
                          className="logic-roll-note"
                          style={{
                            left: `${clamp((note.startBeat / rollBeats) * 100, 0, 100)}%`,
                            width: `${Math.max(1.1, (note.durationBeats / rollBeats) * 100)}%`,
                            bottom: `${clamp(((note.pitch - rollMinPitch) / (rollMaxPitch - rollMinPitch)) * 100, 0, 96)}%`,
                            opacity: 0.55 + 0.45 * clamp(note.velocity / 127, 0, 1),
                          }}
                          title={`${midiToName(note.pitch)} · inicio ${note.startBeat.toFixed(2)} · ${note.durationBeats.toFixed(2)} pulsos`}
                        />
                      ))}
                      {rollNotes.length === 0 && (
                        <span className="logic-roll-empty">Este bloque aún no tiene notas. Captura un trozo de la partitura para crear uno.</span>
                      )}
                    </div>
                  </div>
                  {rollNotes.length > visibleRollNotes.length && (
                    <small className="logic-roll-limit">Vista previa: primeras {visibleRollNotes.length} de {rollNotes.length} notas.</small>
                  )}
                </>
              ) : (
                <div className="logic-editor-empty">
                  <Piano size={20} />
                  <span>Selecciona un bloque de la lista o coloca uno en la línea de tiempo para ver su editor.</span>
                </div>
              )}
            </div>
          )}

          {drawerTab === 'sfx' && (
          <section className="sfx-pad-deck" aria-label="Biblioteca de golpes e impactos">
            <div className="sfx-deck-head">
              <div>
                <div className="eyebrow">BIBLIOTECA DE GOLPES, IMPACTOS Y FOLEY</div>
                <h3>Elige un sonido y haz clic en el canal «Golpes y Efectos»</h3>
              </div>
              <div className="filter-chips">
                {sfxCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`filter-chip ${sfxFilter === cat ? 'is-active' : ''}`}
                    onClick={() => setSfxFilter(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
            <div className="sfx-pad-grid">
              {visibleSfx.map((sfx) => {
                const isSelected = activeSfxId === sfx.id;
                return (
                  <div key={sfx.id} className={`sfx-pad ${isSelected ? 'is-active' : ''}`} style={{ ['--sfx-color' as string]: sfx.color }}>
                    <button
                      type="button"
                      className="sfx-pad-main"
                      onClick={() => {
                        setActiveSfxId(sfx.id);
                        void studio.previewSfxHit(sfx.id);
                      }}
                      title={sfx.description}
                    >
                      <span className="sfx-pad-dot" />
                      <div>
                        <strong>{sfx.name}</strong>
                        <small>{sfx.category}</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm"
                      title="Colocar en la posición actual del cursor"
                      aria-label={`Colocar ${sfx.name} en el cursor`}
                      onClick={() => void addFxHitAt(studio.getSnapshot().currentBeat, sfx.id)}
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
          )}
          </div>
          </section>
        </div>
      </div>
    </div>
  );
}
