import { useMemo, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { Clef, FxHitEvent, KeySignature, Note, TimeSignature } from '../../shared/types';
import { diatonicStepToMidi, beatsPerBar } from '../../shared/music';
import { getSfxDefinition } from '../../shared/sfxLibrary';
import { useStudioSelector } from '../state/studio';
import {
  buildSheetModel,
  stepToY,
  type SheetModel,
  type SheetSegment,
} from '../lib/notation';

export interface StaffClickInfo {
  beat: number;
  pitch: number;
  barNumber: number;
}

interface SheetViewProps {
  notes: Note[];
  timeSignature: TimeSignature;
  keySignature: KeySignature;
  clef: Clef;
  measureCount: number;
  width: number;
  zoom?: number;
  color?: string;
  maxRows?: number;
  startRow?: number;
  playheadBeat?: number;
  livePlayhead?: boolean;
  selectedNoteId?: string | null;
  selectedRange?: { startBar: number; endBar: number } | null;
  dropTargetMode?: 'paste' | 'move' | null;
  fxHits?: FxHitEvent[];
  interactive?: boolean;
  className?: string;
  ariaLabel?: string;
  onNotePointerDown?: (noteId: string, event: ReactPointerEvent<SVGGElement>) => void;
  onBackgroundClick?: (info: StaffClickInfo) => void;
  onMeasureClick?: (barNumber: number, shiftKey: boolean) => void;
  /** Arrastre con el ratón sobre la franja de compases o pentagramas: selecciona de un compás a otro. */
  onMeasureRange?: (fromBar: number, toBar: number) => void;
  /** Permite seleccionar compases y filas arrastrando directamente sobre el cuerpo del pentagrama. */
  dragSelectEnabled?: boolean;
}

function NoteGlyph({
  seg,
  zoom,
  selected,
  interactive,
  onPointerDown,
}: {
  seg: SheetSegment;
  zoom: number;
  selected: boolean;
  interactive: boolean;
  onPointerDown?: (noteId: string, event: ReactPointerEvent<SVGGElement>) => void;
}) {
  const stemX = seg.x + (seg.stemUp ? 5.1 : -5.1) * zoom;
  const stemEnd = seg.stemUp ? seg.y - 31 * zoom : seg.y + 31 * zoom;
  const headRx = (seg.whole ? 7.2 : 6.1) * zoom;
  const headRy = 4.3 * zoom;
  const fill = seg.filled ? seg.color : 'var(--paper)';
  const stroke = seg.color;
  const flags = seg.flags;
  const flagPaths: string[] = [];
  for (let i = 0; i < flags; i++) {
    if (seg.stemUp) {
      const startY = stemEnd + i * 5.2 * zoom;
      flagPaths.push(`M ${stemX} ${startY} Q ${stemX + 10 * zoom} ${startY + 4 * zoom} ${stemX + 7 * zoom} ${startY + 13 * zoom}`);
    } else {
      const startY = stemEnd - i * 5.2 * zoom;
      flagPaths.push(`M ${stemX} ${startY} Q ${stemX - 10 * zoom} ${startY - 4 * zoom} ${stemX - 7 * zoom} ${startY - 13 * zoom}`);
    }
  }

  return (
    <g
      className={`sheet-note-group ${interactive ? 'is-interactive' : ''} ${selected ? 'is-selected' : ''}`}
      data-note-id={interactive ? seg.noteId : undefined}
      onPointerDown={
        interactive && onPointerDown
          ? (event) => {
              event.stopPropagation();
              onPointerDown(seg.noteId, event);
            }
          : undefined
      }
    >
      {interactive && (
        <rect
          x={seg.x - 13 * zoom}
          y={seg.y - 13 * zoom}
          width={26 * zoom}
          height={26 * zoom + (seg.whole ? 0 : 0)}
          fill="transparent"
          aria-hidden="true"
        />
      )}
      {selected && <circle cx={seg.x} cy={seg.y} r={11.5 * zoom} fill="var(--accent-soft)" opacity="0.9" />}
      {seg.ledgerLines.map((ly, i) => (
        <line key={i} x1={seg.x - 10 * zoom} x2={seg.x + 10 * zoom} y1={ly} y2={ly} stroke="var(--ink-2)" strokeWidth={1 * zoom} />
      ))}
      {seg.accidental && (
        <text
          x={seg.x - 17.5 * zoom}
          y={seg.y + 4.5 * zoom}
          className="sheet-accidental"
          fontSize={18 * zoom}
          textAnchor="middle"
          fill={seg.color}
        >
          {seg.accidental}
        </text>
      )}
      {!seg.whole && (
        <>
          <line x1={stemX} y1={seg.y + (seg.stemUp ? 0.2 : -0.2) * zoom} x2={stemX} y2={stemEnd} stroke={stroke} strokeWidth={1.5 * zoom} strokeLinecap="round" />
          {flagPaths.map((d, i) => (
            <path key={i} d={d} fill="none" stroke={stroke} strokeWidth={2 * zoom} strokeLinecap="round" />
          ))}
        </>
      )}
      <ellipse
        cx={seg.x}
        cy={seg.y}
        rx={headRx}
        ry={headRy}
        fill={fill}
        stroke={stroke}
        strokeWidth={1.55 * zoom}
        transform={`rotate(-20 ${seg.x} ${seg.y})`}
      />
      {seg.dotted && (
        <circle
          cx={seg.x + (seg.stemUp ? 11.5 : -11.5) * zoom}
          cy={seg.y - 1.2 * zoom}
          r={1.7 * zoom}
          fill={stroke}
        />
      )}
    </g>
  );
}

/** Compás donde empezó el arrastre de selección (compartido entre las páginas del libro). */
let measureDragAnchor: number | null = null;
let measureDragMoved = false;
let suppressBackgroundClickUntil = 0;

function clearMeasureDrag(): void {
  if (measureDragMoved) {
    suppressBackgroundClickUntil = Date.now() + 140;
  }
  measureDragAnchor = null;
  measureDragMoved = false;
}

function StaffRowDecor({
  model,
  rowIndex,
  selectedRange,
  dropTargetMode,
  onMeasureClick,
  onMeasureRange,
}: {
  model: SheetModel;
  rowIndex: number;
  selectedRange?: { startBar: number; endBar: number } | null;
  dropTargetMode?: 'paste' | 'move' | null;
  onMeasureClick?: (barNumber: number, shiftKey: boolean) => void;
  /** Arrastre con el ratón sobre la franja de compases o pentagramas: selecciona de un compás a otro. */
  onMeasureRange?: (fromBar: number, toBar: number) => void;
  /** Permite seleccionar compases y filas arrastrando directamente sobre el cuerpo del pentagrama. */
  dragSelectEnabled?: boolean;
}) {
  const row = model.rows[rowIndex];
  const lastMeasure = row.measures[row.measures.length - 1];
  const z = model.zoom;
  const x0 = model.marginX;
  const x1 = lastMeasure ? lastMeasure.x + lastMeasure.width : x0;

  return (
    <g className="sheet-row-decor">
      {selectedRange &&
        row.measures.map((measure) => {
          const barNumber = measure.index + 1;
          if (barNumber < selectedRange.startBar || barNumber > selectedRange.endBar) return null;
          return (
            <g key={`sel-${measure.index}`} pointerEvents="none">
              <rect
                x={measure.x}
                y={row.staffTop - 16 * z}
                width={measure.width}
                height={row.staffBottom - row.staffTop + 30 * z}
                rx={4 * z}
                className="sheet-range-highlight"
              />
              <line
                x1={measure.x}
                x2={measure.x + measure.width}
                y1={row.staffTop - 16 * z}
                y2={row.staffTop - 16 * z}
                className="sheet-range-bar"
              />
            </g>
          );
        })}
      {Array.from({ length: 5 }, (_, i) => (
        <line
          key={i}
          x1={x0}
          x2={x1}
          y1={row.staffTop + i * row.lineGap}
          y2={row.staffTop + i * row.lineGap}
          className="staff-line"
        />
      ))}
      {row.measures.map((measure) => {
        const barNumber = measure.index + 1;
        const inRange = Boolean(selectedRange && barNumber >= selectedRange.startBar && barNumber <= selectedRange.endBar);
        const dragHandlers =
          onMeasureRange && !dropTargetMode
            ? {
                onPointerDown: (event: ReactPointerEvent<SVGElement>) => {
                  if (event.button !== 0 || event.shiftKey) return;
                  event.stopPropagation();
                  measureDragAnchor = barNumber;
                  measureDragMoved = false;
                  window.addEventListener('pointerup', clearMeasureDrag, { once: true });
                },
                onPointerEnter: (event: ReactPointerEvent<SVGElement>) => {
                  if (measureDragAnchor === null || event.buttons !== 1 || barNumber === measureDragAnchor) return;
                  measureDragMoved = true;
                  onMeasureRange(measureDragAnchor, barNumber);
                },
              }
            : {};
        return (
          <g key={measure.index}>
            <line x1={measure.x} x2={measure.x} y1={row.staffTop} y2={row.staffBottom} className="bar-line" />
            {measure.isFinal ? (
              <line x1={measure.x + measure.width - 3.2 * z} x2={measure.x + measure.width - 3.2 * z} y1={row.staffTop} y2={row.staffBottom} className="bar-line" />
            ) : null}
            <line x1={measure.x + measure.width} x2={measure.x + measure.width} y1={row.staffTop} y2={row.staffBottom} className="bar-line" />
            {onMeasureClick && (
              <rect
                x={measure.x}
                y={row.y + 1 * z}
                width={measure.width}
                height={20 * z}
                rx={4 * z}
                className={`sheet-measure-hit ${dropTargetMode ? 'is-drop-target' : ''} ${inRange ? 'is-in-range' : ''}`}
                {...dragHandlers}
                onClick={(event) => {
                  event.stopPropagation();
                  onMeasureClick(barNumber, event.shiftKey);
                }}
              />
            )}
            <text
              x={measure.x + 5 * z}
              y={row.y + 15 * z}
              className={`sheet-measure-number ${onMeasureClick ? 'is-clickable' : ''} ${inRange ? 'is-in-range' : ''} ${dropTargetMode ? 'is-drop-target' : ''}`}
              {...dragHandlers}
              onClick={
                onMeasureClick
                  ? (event) => {
                      event.stopPropagation();
                      onMeasureClick(barNumber, event.shiftKey);
                    }
                  : undefined
              }
            >
              {dropTargetMode ? `${barNumber} · ${dropTargetMode === 'move' ? 'Mover aquí' : 'Pegar aquí'}` : barNumber}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function SheetPlayheadMark({ x, row, zoom }: { x: number; row: SheetModel['rows'][number]; zoom: number }) {
  return (
    <g className="sheet-playhead" pointerEvents="none">
      <line x1={x} x2={x} y1={row.staffTop - 13 * zoom} y2={row.staffBottom + 14 * zoom} />
      <path d={`M ${x - 4 * zoom} ${row.staffTop - 16 * zoom} L ${x + 4 * zoom} ${row.staffTop - 16 * zoom} L ${x} ${row.staffTop - 10 * zoom} Z`} />
    </g>
  );
}

/**
 * Solo este cursor se suscribe al pulso en tiempo real. La partitura completa
 * (modelo, notas y páginas) no se vuelve a renderizar a cada frame.
 */
function LiveSheetPlayhead({ model, timeSignature }: { model: SheetModel; timeSignature: TimeSignature }) {
  const playheadBeat = useStudioSelector((snapshot) => snapshot.currentBeat);
  const playhead = useMemo(() => {
    if (playheadBeat < 0) return null;
    const barLen = beatsPerBar(timeSignature);
    const measureIndex = Math.floor((playheadBeat + 1e-7) / barLen);
    if (measureIndex >= model.displayedMeasures) return null;
    const measure = model.measures.find((m) => m.index === measureIndex);
    if (!measure) return null;
    const row = model.rows[measure.rowIndex];
    const local = Math.min(barLen, Math.max(0, playheadBeat - measure.startBeat));
    return { x: measure.noteStartX + (local / barLen) * measure.noteAreaWidth, row };
  }, [playheadBeat, timeSignature, model]);
  if (!playhead) return null;
  return <SheetPlayheadMark x={playhead.x} row={playhead.row} zoom={model.zoom} />;
}

/** Partitura SVG de una pista: clave, armadura, compás, notas, plicas, corcheas, silencios y cursor. */
export function SheetView({
  notes,
  timeSignature,
  keySignature,
  clef,
  measureCount,
  width,
  zoom = 1,
  color = 'var(--ink)',
  maxRows,
  startRow = 0,
  playheadBeat,
  livePlayhead = false,
  selectedNoteId,
  selectedRange,
  dropTargetMode = null,
  fxHits,
  interactive = false,
  className = '',
  ariaLabel = 'Partitura',
  onNotePointerDown,
  onBackgroundClick,
  onMeasureClick,
  onMeasureRange,
  dragSelectEnabled = false,
}: SheetViewProps) {
  const model = useMemo<SheetModel>(
    () =>
      buildSheetModel({
        notes: notes.map((note) => ({ ...note, color }) as Note),
        timeSignature,
        keySignature,
        clef,
        measureCount,
        width,
        zoom,
        maxRows,
        startRow,
      }),
    [notes, timeSignature, keySignature, clef, measureCount, width, zoom, color, maxRows, startRow],
  );

  const segmentsByKey = useMemo(() => new Map(model.segments.map((s) => [s.key, s])), [model]);

  const playhead = useMemo(() => {
    if (playheadBeat === undefined) return null;
    const barLen = beatsPerBar(timeSignature);
    if (playheadBeat < 0) return null;
    const measureIndex = Math.floor((playheadBeat + 1e-7) / barLen);
    if (measureIndex >= model.displayedMeasures) return null;
    const measure = model.measures.find((m) => m.index === measureIndex);
    if (!measure) return null;
    const row = model.rows[measure.rowIndex];
    const local = Math.min(barLen, Math.max(0, playheadBeat - measure.startBeat));
    const x = measure.noteStartX + (local / barLen) * measure.noteAreaWidth;
    return { x, row, rowIndex: measure.rowIndex };
  }, [playheadBeat, timeSignature, model]);

  const keyStartX = model.marginX + 44 * model.zoom;

  const fxMarkers = useMemo(() => {
    if (!fxHits || fxHits.length === 0) return [];
    const barLen = beatsPerBar(timeSignature);
    const out: Array<{ id: string; x: number; y: number; label: string; color: string }> = [];
    for (const hit of fxHits) {
      const mIdx = Math.floor((hit.startBeat + 1e-7) / barLen);
      const measure = model.measures.find((m) => m.index === mIdx);
      if (!measure) continue;
      const row = model.rows[measure.rowIndex];
      const local = Math.min(barLen, Math.max(0, hit.startBeat - measure.startBeat));
      const x = measure.noteStartX + (local / barLen) * measure.noteAreaWidth;
      const def = getSfxDefinition(hit.sfxId);
      out.push({
        id: hit.id,
        x,
        y: row.staffTop - 10 * model.zoom,
        label: hit.label || def?.shortName || 'FX',
        color: def?.color ?? '#b5482d',
      });
    }
    return out;
  }, [fxHits, timeSignature, model]);

  const hitTestPoint = (svg: SVGSVGElement, clientX: number, clientY: number) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const px = ((clientX - rect.left) / rect.width) * model.width;
    const py = ((clientY - rect.top) / rect.height) * model.height;
    const row = model.rows.find((r) => py >= r.y && py < r.y + model.rowHeight);
    if (!row) return null;
    const measure = row.measures.find((m) => px >= m.x && px <= m.x + m.width);
    if (!measure) return null;
    return { px, py, row, measure };
  };

  const handleSvgPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!interactive || !dragSelectEnabled || !onMeasureRange || dropTargetMode) return;
    if (event.button !== 0 || event.shiftKey) return;
    const hit = hitTestPoint(event.currentTarget, event.clientX, event.clientY);
    if (!hit) return;
    measureDragAnchor = hit.measure.index + 1;
    measureDragMoved = false;
    window.addEventListener('pointerup', clearMeasureDrag, { once: true });
  };

  const handleSvgPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!interactive || !onMeasureRange || dropTargetMode) return;
    if (measureDragAnchor === null || event.buttons !== 1) return;
    const hit = hitTestPoint(event.currentTarget, event.clientX, event.clientY);
    if (!hit) return;
    const barNumber = hit.measure.index + 1;
    if (barNumber !== measureDragAnchor || measureDragMoved) {
      measureDragMoved = true;
      onMeasureRange(measureDragAnchor, barNumber);
    }
  };

  const handleBackgroundClick = (event: ReactMouseEvent<SVGSVGElement>) => {
    if (!interactive || !onBackgroundClick) return;
    if (Date.now() < suppressBackgroundClickUntil) return;
    const hit = hitTestPoint(event.currentTarget, event.clientX, event.clientY);
    if (!hit) return;
    const { px, py, row, measure } = hit;
    const barLen = beatsPerBar(timeSignature);
    const localBeat = Math.min(barLen, Math.max(0, ((px - measure.noteStartX) / measure.noteAreaWidth) * barLen));
    const baseStep = clef === 'treble' ? 37 : 25;
    const rawStep = baseStep + (row.staffBottom - py) / (row.lineGap / 2);
    const stepIndex = Math.round(rawStep);
    const pitch = Math.max(0, Math.min(127, diatonicStepToMidi(stepIndex, keySignature)));
    onBackgroundClick({ beat: measure.startBeat + localBeat, pitch, barNumber: measure.index + 1 });
  };

  return (
    <svg
      className={`sheet-svg ${interactive ? 'sheet-interactive' : ''} ${dragSelectEnabled && !dropTargetMode ? 'is-drag-select' : ''} ${className}`}
      viewBox={`0 0 ${model.width} ${model.height}`}
      width="100%"
      height={model.height}
      role={interactive ? 'group' : 'img'}
      aria-label={ariaLabel}
      onPointerDown={interactive ? handleSvgPointerDown : undefined}
      onPointerMove={interactive ? handleSvgPointerMove : undefined}
      onClick={interactive ? handleBackgroundClick : undefined}
      data-testid="sheet-svg"
    >
      {model.rows.map((row) => {
        const firstMeasure = row.measures[0];
        if (!firstMeasure) return null;
        return (
          <g key={row.index}>
            <StaffRowDecor
              model={model}
              rowIndex={row.index}
              selectedRange={selectedRange}
              dropTargetMode={dropTargetMode}
              onMeasureClick={onMeasureClick}
              onMeasureRange={onMeasureRange}
            />
            {firstMeasure.isFirstOverall && (
              <>
                <text
                  x={firstMeasure.x + 6 * model.zoom}
                  y={row.staffBottom + 4 * model.zoom}
                  className="clef-glyph clef-glyph-treble"
                  fontSize={50 * model.zoom}
                >
                  {clef === 'treble' ? '𝄞' : '𝄢'}
                </text>
                {model.keySymbols.map((sym, i) => (
                  <text
                    key={i}
                    x={keyStartX + i * 11 * model.zoom}
                    y={stepToY(sym.stepIndex, clef, row.staffBottom, row.lineGap) + 4 * model.zoom}
                    className="key-symbol"
                    fontSize={17 * model.zoom}
                    textAnchor="middle"
                  >
                    {sym.glyph}
                  </text>
                ))}
                {firstMeasure.index === 0 && (
                  <>
                    <text
                      x={firstMeasure.x + 50 * model.zoom + model.keySymbols.length * 11 * model.zoom + 5 * model.zoom}
                      y={row.staffTop + 18 * model.zoom}
                      className="time-signature-glyph"
                      fontSize={21 * model.zoom}
                      textAnchor="middle"
                    >
                      {timeSignature.numerator}
                    </text>
                    <text
                      x={firstMeasure.x + 50 * model.zoom + model.keySymbols.length * 11 * model.zoom + 5 * model.zoom}
                      y={row.staffTop + 37 * model.zoom}
                      className="time-signature-glyph"
                      fontSize={21 * model.zoom}
                      textAnchor="middle"
                    >
                      {timeSignature.denominator}
                    </text>
                  </>
                )}
              </>
            )}
            {notes.length > 0 &&
              row.measures
                .filter((m) => model.emptyMeasures.includes(m.index))
                .map((measure) => (
                  <rect
                    key={`rest-${measure.index}`}
                    x={measure.noteStartX + measure.noteAreaWidth * 0.44}
                    y={row.staffTop + row.lineGap}
                    width={10 * model.zoom}
                    height={row.lineGap * 0.55}
                    rx={1}
                    fill="var(--ink-3)"
                  />
                ))}
          </g>
        );
      })}

      {model.segments.map((seg) => {
        if (!seg.tiedTo) return null;
        const next = segmentsByKey.get(`${seg.noteId}:${seg.segmentIndex + 1}`);
        if (!next || next.rowIndex !== seg.rowIndex) return null;
        const x1 = seg.x + 10 * model.zoom;
        const x2 = next.x - 10 * model.zoom;
        if (x2 <= x1 + 6) return null;
        const bend = (x2 - x1) * 0.5;
        return (
          <path
            key={`tie-${seg.key}`}
            d={`M ${x1} ${seg.y - 9 * model.zoom} Q ${(x1 + x2) / 2} ${seg.y - 9 * model.zoom - bend} ${x2} ${next.y - 9 * model.zoom}`}
            fill="none"
            stroke={color}
            strokeWidth={1.4 * model.zoom}
            opacity={0.8}
            pointerEvents="none"
          />
        );
      })}

      {model.segments.map((seg) => (
        <NoteGlyph
          key={seg.key}
          seg={seg}
          zoom={model.zoom}
          selected={Boolean(selectedNoteId && seg.noteId === selectedNoteId)}
          interactive={interactive}
          onPointerDown={onNotePointerDown}
        />
      ))}

      {fxMarkers.map((fx) => (
        <g key={`fx-${fx.id}`} className="sheet-fx-marker" pointerEvents="none">
          <rect
            x={fx.x - 16 * model.zoom}
            y={fx.y - 10 * model.zoom}
            width={Math.max(32, fx.label.length * 5.2 + 8) * model.zoom}
            height={13 * model.zoom}
            rx={3 * model.zoom}
            fill={fx.color}
            opacity={0.92}
          />
          <text
            x={fx.x - 12 * model.zoom}
            y={fx.y - 1 * model.zoom}
            fontSize={7.2 * model.zoom}
            fill="#ffffff"
            fontWeight={700}
            className="sheet-fx-label"
          >
            {fx.label}
          </text>
        </g>
      ))}

      {livePlayhead ? (
        <LiveSheetPlayhead model={model} timeSignature={timeSignature} />
      ) : playhead ? (
        <SheetPlayheadMark x={playhead.x} row={playhead.row} zoom={model.zoom} />
      ) : null}
    </svg>
  );
}
