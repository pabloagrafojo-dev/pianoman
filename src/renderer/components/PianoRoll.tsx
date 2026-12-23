import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type { KeySignature, Note, TimeSignature } from '../../shared/types';
import { beatsPerBar, clamp, midiToName, quantize } from '../../shared/music';
import { useStudioSelector } from '../state/studio';

export type ScoreTool = 'select' | 'pencil' | 'erase';

interface PianoRollProps {
  notes: Note[];
  color: string;
  timeSignature: TimeSignature;
  keySignature: KeySignature;
  measureCount: number;
  snapBeats: number;
  selectedNoteId: string | null;
  tool: ScoreTool;
  defaultDuration: number;
  playheadBeat?: number;
  livePlayhead?: boolean;
  onSelect(noteId: string | null): void;
  onAdd(pitch: number, beat: number): void;
  onDelete(noteId: string): void;
  onMove(noteId: string, patch: Partial<Omit<Note, 'id'>>): void;
  onPreviewPitch(pitch: number): void;
}

interface DragState {
  id: string;
  mode: 'move' | 'resize';
  startX: number;
  startY: number;
  origin: Note;
  deltaBeat: number;
  deltaPitch: number;
}

const MAX_PITCH = 96;
const MIN_PITCH = 36;
const ROW_H = 14;
const KEY_W = 56;
const ROLL_HEIGHT = 392;

function LiveRollPlayhead({ beats, pxPerBeat }: { beats: number; pxPerBeat: number }) {
  const beat = useStudioSelector((snapshot) => snapshot.currentBeat);
  if (beat < 0 || beat > beats) return null;
  return <div className="roll-playhead" style={{ left: beat * pxPerBeat }} aria-hidden="true" />;
}

export function PianoRoll({
  notes,
  color,
  timeSignature,
  keySignature,
  measureCount,
  snapBeats,
  selectedNoteId,
  tool,
  defaultDuration,
  playheadBeat,
  livePlayhead = false,
  onSelect,
  onAdd,
  onDelete,
  onMove,
  onPreviewPitch,
}: PianoRollProps) {
  const barLen = beatsPerBar(timeSignature);
  const beats = Math.max(1, measureCount) * barLen;
  const snap = snapBeats > 0 ? clamp(snapBeats, 0.125, 1) : 0.25;
  const [zoom, setZoom] = useState(1);
  const pxPerBeat = 52 * zoom;
  const gridWidth = Math.max(400, beats * pxPerBeat);
  const gridHeight = (MAX_PITCH - MIN_PITCH + 1) * ROW_H;
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [dragPreview, setDragPreview] = useState<DragState | null>(null);
  const [hoverTick, setHoverTick] = useState<number | null>(null);
  const preferFlats = keySignature.fifths < 0;
  const initialisedScroll = useRef(false);

  const sortedNotes = useMemo(() => [...notes].sort((a, b) => a.startBeat - b.startBeat), [notes]);

  useEffect(() => {
    if (initialisedScroll.current) return;
    const el = scrollRef.current;
    if (!el) return;
    initialisedScroll.current = true;
    el.scrollTop = Math.max(0, (MAX_PITCH - 70) * ROW_H - ROLL_HEIGHT * 0.42);
    el.scrollLeft = 0;
  }, []);

  useEffect(() => {
    if (!selectedNoteId) return;
    const note = notes.find((n) => n.id === selectedNoteId);
    const el = scrollRef.current;
    if (!note || !el) return;
    const top = (MAX_PITCH - note.pitch) * ROW_H;
    if (top < el.scrollTop + 30 || top + ROW_H > el.scrollTop + ROLL_HEIGHT - 40) {
      el.scrollTop = Math.max(0, top - ROLL_HEIGHT * 0.42);
    }
  }, [selectedNoteId, notes]);

  const setDrag = (next: DragState | null) => {
    dragRef.current = next;
    setDragPreview(next);
  };

  const handleNotePointerDown = (event: ReactPointerEvent<HTMLDivElement>, note: Note) => {
    event.stopPropagation();
    if (tool === 'erase') {
      event.preventDefault();
      onDelete(note.id);
      return;
    }
    onSelect(note.id);
    if (tool === 'pencil') return;
    if (event.button !== 0) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const mode: 'move' | 'resize' = rect.right - event.clientX <= 9 ? 'resize' : 'move';
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // El puntero puede haberse liberado antes de capturar.
    }
    setDrag({
      id: note.id,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      origin: { ...note },
      deltaBeat: 0,
      deltaPitch: 0,
    });
  };

  const handleNotePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rawBeatDelta = (event.clientX - drag.startX) / pxPerBeat;
    if (drag.mode === 'move') {
      const deltaBeat = quantize(rawBeatDelta, snap, 'round');
      const deltaPitch = -Math.round((event.clientY - drag.startY) / ROW_H);
      setDrag({
        ...drag,
        deltaBeat,
        deltaPitch: clamp(drag.origin.pitch + deltaPitch, MIN_PITCH, MAX_PITCH) - drag.origin.pitch,
      });
    } else {
      const rawDuration = drag.origin.durationBeats + rawBeatDelta;
      const snapped = Math.max(snap, quantize(rawDuration, snap, 'round'));
      setDrag({ ...drag, deltaBeat: snapped - drag.origin.durationBeats });
    }
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ya liberado
    }
    if (drag.mode === 'move') {
      const startBeat = Math.max(0, Math.round((drag.origin.startBeat + drag.deltaBeat) * 10000) / 10000);
      const pitch = clamp(drag.origin.pitch + drag.deltaPitch, MIN_PITCH, MAX_PITCH);
      if (startBeat !== drag.origin.startBeat || pitch !== drag.origin.pitch) {
        onMove(drag.id, { startBeat, pitch });
      }
    } else {
      const durationBeats = Math.max(snap, Math.round((drag.origin.durationBeats + drag.deltaBeat) * 10000) / 10000);
      if (durationBeats !== drag.origin.durationBeats) onMove(drag.id, { durationBeats });
    }
    setDrag(null);
  };

  const handleGridPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const grid = gridRef.current;
    if (!grid) return;
    if (event.button !== 0) return;
    const rect = grid.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, 0, rect.width - 1);
    const y = clamp(event.clientY - rect.top, 0, rect.height - 1);
    if (tool === 'pencil') {
      event.preventDefault();
      const beat = quantize((x / pxPerBeat) * 1, snap, 'floor');
      const pitch = clamp(MAX_PITCH - Math.floor(y / ROW_H), MIN_PITCH, MAX_PITCH);
      onAdd(pitch, clamp(beat, 0, beats - snap));
    } else if (tool === 'select') {
      onSelect(null);
    }
  };

  const handleGridMove = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (tool !== 'pencil') {
      if (hoverTick !== null) setHoverTick(null);
      return;
    }
    const grid = gridRef.current;
    if (!grid) return;
    const rect = grid.getBoundingClientRect();
    const beat = quantize(clamp((event.clientX - rect.left) / pxPerBeat, 0, beats - snap), snap, 'floor');
    if (beat !== hoverTick) setHoverTick(beat);
  };

  const draftNotes = sortedNotes.map((note) => {
    if (!dragPreview || dragPreview.id !== note.id) return note;
    if (dragPreview.mode === 'move') {
      return {
        ...note,
        startBeat: Math.max(0, note.startBeat + dragPreview.deltaBeat),
        pitch: clamp(note.pitch + dragPreview.deltaPitch, MIN_PITCH, MAX_PITCH),
      };
    }
    return { ...note, durationBeats: Math.max(snap, note.durationBeats + dragPreview.deltaBeat) };
  });

  return (
    <div className="piano-roll" data-testid="piano-roll">
      <div className="roll-topline">
        <span className="roll-hint">
          {tool === 'select'
            ? 'Arrastra una nota para moverla · tira del borde derecho para alargarla'
            : tool === 'pencil'
              ? `Haz clic en la rejilla para escribir una nota (${defaultDuration === 1 ? 'negra' : defaultDuration === 0.5 ? 'corchea' : defaultDuration === 0.25 ? 'semicorchea' : defaultDuration === 2 ? 'blanca' : 'redonda'})`
              : 'Haz clic en una nota para borrarla'}
        </span>
        <div className="roll-zoom" role="group" aria-label="Zoom del editor">
          <button type="button" className="icon-btn icon-btn-sm" aria-label="Alejar editor" onClick={() => setZoom((z) => Math.max(0.65, Math.round((z - 0.15) * 100) / 100))}>
            −
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" className="icon-btn icon-btn-sm" aria-label="Acercar editor" onClick={() => setZoom((z) => Math.min(1.75, Math.round((z + 0.15) * 100) / 100))}>
            +
          </button>
        </div>
      </div>
      <div className="roll-scroll" ref={scrollRef} style={{ height: ROLL_HEIGHT }}>
        <div className="roll-inner" style={{ width: KEY_W + Math.max(gridWidth, 400), minWidth: '100%' }}>
          <div className="roll-header">
            <div className="roll-corner" style={{ width: KEY_W }}>
              <span>NOTA</span>
            </div>
            <div className="roll-ruler" style={{ width: gridWidth }}>
              {Array.from({ length: Math.max(1, measureCount) }, (_, i) => (
                <div key={i} className="roll-measure" style={{ width: barLen * pxPerBeat }}>
                  <span>{i + 1}</span>
                  {Array.from({ length: timeSignature.numerator }, (_, t) => (
                    <i key={t} style={{ left: `${(t / timeSignature.numerator) * 100}%` }} />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="roll-body">
            <div className="roll-keys" style={{ width: KEY_W }}>
              {Array.from({ length: MAX_PITCH - MIN_PITCH + 1 }, (_, i) => {
                const pitch = MAX_PITCH - i;
                const isBlack = [1, 3, 6, 8, 10].includes(pitch % 12);
                const isC = pitch % 12 === 0;
                return (
                  <button
                    key={pitch}
                    type="button"
                    className={`roll-key ${isBlack ? 'is-black' : ''} ${isC ? 'is-c' : ''}`}
                    style={{ height: ROW_H }}
                    onClick={() => onPreviewPitch(pitch)}
                    aria-label={`Escuchar ${midiToName(pitch, preferFlats)}`}
                    title={`Escuchar ${midiToName(pitch, preferFlats)}`}
                  >
                    <span>{isC ? midiToName(pitch, preferFlats) : isBlack ? '·' : isC ? '' : ''}</span>
                  </button>
                );
              })}
            </div>
            <div
              className={`roll-grid tool-${tool}`}
              ref={gridRef}
              style={{ width: gridWidth, height: gridHeight, ['--px-beat' as string]: `${pxPerBeat}px`, ['--row-h' as string]: `${ROW_H}px`, ['--snap-w' as string]: `${snap * pxPerBeat}px` }}
              onPointerDown={handleGridPointerDown}
              onMouseMove={handleGridMove}
              onMouseLeave={() => setHoverTick(null)}
            >
              <div className="roll-rows" aria-hidden="true">
                {Array.from({ length: MAX_PITCH - MIN_PITCH + 1 }, (_, i) => {
                  const pitch = MAX_PITCH - i;
                  const isBlack = [1, 3, 6, 8, 10].includes(pitch % 12);
                  return (
                    <div
                      key={pitch}
                      className={`roll-row ${isBlack ? 'is-black' : ''} ${pitch % 12 === 0 ? 'is-c' : ''}`}
                      style={{ top: i * ROW_H, height: ROW_H }}
                    />
                  );
                })}
              </div>
              {Array.from({ length: Math.max(1, Math.floor(beats / barLen)) + 1 }, (_, i) => (
                <div key={i} className={`roll-barline ${i === 0 ? 'is-zero' : ''}`} style={{ left: i * barLen * pxPerBeat }} aria-hidden="true" />
              ))}
              {hoverTick !== null && tool === 'pencil' && (
                <div className="roll-hover-cell" style={{ left: hoverTick * pxPerBeat, width: snap * pxPerBeat }} aria-hidden="true" />
              )}
              {draftNotes.map((note) => {
                if (note.pitch < MIN_PITCH || note.pitch > MAX_PITCH) return null;
                const left = note.startBeat * pxPerBeat;
                const top = (MAX_PITCH - note.pitch) * ROW_H + 1;
                const width = Math.max(8, note.durationBeats * pxPerBeat - 2);
                const selected = note.id === selectedNoteId;
                const dragging = dragPreview?.id === note.id;
                const label = midiToName(note.pitch, preferFlats);
                return (
                  <div
                    key={note.id}
                    className={`roll-note ${selected ? 'is-selected' : ''} ${dragging ? 'is-dragging' : ''}`}
                    style={{
                      left,
                      top,
                      width,
                      height: ROW_H - 2,
                      backgroundColor: color,
                      ['--note-color' as string]: color,
                    }}
                    data-note-id={note.id}
                    data-testid={`roll-note-${note.id}`}
                    title={`${label} · ${Number(note.durationBeats.toFixed(3))} pulsos · velocity ${note.velocity}`}
                    onPointerDown={(event) => handleNotePointerDown(event, note)}
                    onPointerMove={handleNotePointerMove}
                    onPointerUp={finishDrag}
                    onPointerCancel={finishDrag}
                  >
                    {width > 36 && (
                      <span className="roll-note-label">
                        {label}
                        {width > 74 && <small>{Number(note.durationBeats.toFixed(3))}</small>}
                      </span>
                    )}
                    <span className="roll-note-velocity" style={{ opacity: 0.25 + (note.velocity / 127) * 0.55 }} aria-hidden="true" />
                    {selected && tool === 'select' && <span className="roll-note-resize" aria-hidden="true" />}
                  </div>
                );
              })}
              {livePlayhead ? (
                <LiveRollPlayhead beats={beats} pxPerBeat={pxPerBeat} />
              ) : playheadBeat !== undefined && playheadBeat >= 0 && playheadBeat <= beats ? (
                <div className="roll-playhead" style={{ left: playheadBeat * pxPerBeat }} aria-hidden="true" />
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
