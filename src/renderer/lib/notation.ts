import type { Clef, KeySignature, Note, TimeSignature } from '../../shared/types';
import {
  beatsPerBar,
  keyLetterAlterations,
  spellPitch,
  type SpelledNote,
} from '../../shared/music';

export interface SheetLayoutOptions {
  notes: Note[];
  timeSignature: TimeSignature;
  keySignature: KeySignature;
  clef: Clef;
  measureCount: number;
  width: number;
  zoom: number;
  maxRows?: number;
  /** Fila inicial (0-index) para paginar líneas visibles de partitura. */
  startRow?: number;
}

export interface SheetMeasure {
  index: number;
  x: number;
  y: number;
  width: number;
  startBeat: number;
  endBeat: number;
  noteStartX: number;
  noteAreaWidth: number;
  rowIndex: number;
  isFirstOverall: boolean;
  isFinal: boolean;
}

export interface SheetRow {
  index: number;
  y: number;
  staffTop: number;
  staffBottom: number;
  lineGap: number;
  measures: SheetMeasure[];
}

export interface SheetSegment {
  key: string;
  noteId: string;
  pitch: number;
  x: number;
  y: number;
  low: number;
  high: number;
  color: string;
  spelled: SpelledNote;
  accidental: '♯' | '♭' | '♮' | null;
  filled: boolean;
  whole: boolean;
  stemUp: boolean;
  flags: number;
  dotted: boolean;
  rowIndex: number;
  measureIndex: number;
  segmentIndex: number;
  tiedFrom: boolean;
  tiedTo: boolean;
  ledgerLines: number[];
}

export interface SheetModel {
  width: number;
  height: number;
  zoom: number;
  lineGap: number;
  staffLineCount: number;
  marginX: number;
  rows: SheetRow[];
  measures: SheetMeasure[];
  segments: SheetSegment[];
  measuresPerRow: number;
  displayedMeasures: number;
  startMeasureIndex: number;
  endMeasureIndex: number;
  totalRows: number;
  startRow: number;
  totalMeasures: number;
  keySymbols: Array<{ glyph: '♯' | '♭'; stepIndex: number }>;
  emptyMeasures: number[];
  rowHeight: number;
}

const SHARP_OFFSETS_TREBLE = [10, 7, 11, 8, 5, 9, 6];
const FLAT_OFFSETS_TREBLE = [6, 9, 5, 8, 4, 7, 10];
const SHARP_OFFSETS_BASS = [3, 0, 4, 1, -2, 2, -1];
const FLAT_OFFSETS_BASS = [-1, 2, -2, 1, -3, 0, 3];

export function clefAnchorStep(clef: Clef): number {
  return clef === 'treble' ? 35 : 28;
}

export function keySymbolPositions(keySignature: KeySignature, clef: Clef): Array<{ glyph: '♯' | '♭'; stepIndex: number }> {
  const count = Math.abs(keySignature.fifths);
  const treble = clef === 'treble';
  const offsets = keySignature.fifths >= 0
    ? (treble ? SHARP_OFFSETS_TREBLE : SHARP_OFFSETS_BASS)
    : (treble ? FLAT_OFFSETS_TREBLE : FLAT_OFFSETS_BASS);
  const glyph: '♯' | '♭' = keySignature.fifths >= 0 ? '♯' : '♭';
  const anchor = clefAnchorStep(clef);
  return offsets.slice(0, count).map((offset) => ({ glyph, stepIndex: anchor + offset }));
}

export function stepToY(stepIndex: number, clef: Clef, staffBottom: number, lineGap: number): number {
  const base = clef === 'treble' ? 37 : 25;
  return staffBottom - (stepIndex - base) * (lineGap / 2);
}

function glyphForAccidental(accidental: number): '♯' | '♭' | '♮' {
  return accidental > 0 ? '♯' : accidental < 0 ? '♭' : '♮';
}

/** Modelo geométrico puro de una partitura de una sola voz por pista (con acordes). */
export function buildSheetModel(options: SheetLayoutOptions): SheetModel {
  const zoom = Math.max(0.45, Math.min(1.6, options.zoom));
  const width = Math.max(300, options.width);
  const barLen = beatsPerBar(options.timeSignature);
  const marginX = 22 * zoom;
  const contentWidth = Math.max(120, width - marginX * 2);
  const idealMeasure = 186 * zoom;
  const gap = 14 * zoom;
  const measuresPerRow = Math.max(1, Math.min(4, Math.floor((contentWidth + gap) / (idealMeasure + gap))));
  const measureW = (contentWidth - gap * (measuresPerRow - 1)) / measuresPerRow;
  const rowHeight = 112 * zoom;
  const topPad = 8 * zoom;
  const lineGap = 9 * zoom;
  const staffLinesHeight = lineGap * 4;
  const staffTopOffset = 34 * zoom;
  const staffBottomOffset = staffTopOffset + staffLinesHeight;

  const totalMeasures = Math.max(1, options.measureCount);
  const totalRows = Math.ceil(totalMeasures / measuresPerRow);
  const startRow = Math.max(0, Math.min(totalRows - 1, Math.floor(options.startRow ?? 0)));
  const remainingRows = Math.max(1, totalRows - startRow);
  const rowsToDraw = options.maxRows !== undefined && options.maxRows > 0
    ? Math.min(remainingRows, Math.max(1, options.maxRows))
    : remainingRows;
  const startMeasureIndex = startRow * measuresPerRow;
  const endMeasureIndex = Math.min(totalMeasures, startMeasureIndex + rowsToDraw * measuresPerRow);
  const displayedMeasures = endMeasureIndex;
  const height = Math.max(rowHeight, topPad + rowsToDraw * rowHeight + topPad);

  const keySymbols = keySymbolPositions(options.keySignature, options.clef);
  const keyCount = keySymbols.length;
  const firstMeasureNotePad = 70 * zoom + keyCount * 11 * zoom + 4 * zoom;
  const normalNotePad = 22 * zoom;
  const rightPad = 16 * zoom;

  const rows: SheetRow[] = [];
  const measures: SheetMeasure[] = [];
  const measureByIndex: SheetMeasure[] = [];

  for (let localRow = 0; localRow < rowsToDraw; localRow++) {
    const rowY = topPad + localRow * rowHeight;
    const staffTop = rowY + staffTopOffset;
    const staffBottom = rowY + staffBottomOffset;
    const row: SheetRow = { index: localRow, y: rowY, staffTop, staffBottom, lineGap, measures: [] };
    for (let col = 0; col < measuresPerRow; col++) {
      const index = startMeasureIndex + localRow * measuresPerRow + col;
      if (index >= endMeasureIndex) break;
      const x = marginX + col * (measureW + gap);
      const isFirstOverall = index === startMeasureIndex;
      const notePad = isFirstOverall ? firstMeasureNotePad : normalNotePad;
      const measure: SheetMeasure = {
        index,
        x,
        y: rowY,
        width: measureW,
        startBeat: index * barLen,
        endBeat: (index + 1) * barLen,
        noteStartX: x + notePad,
        noteAreaWidth: Math.max(16 * zoom, measureW - notePad - rightPad),
        rowIndex: localRow,
        isFirstOverall,
        isFinal: index === totalMeasures - 1,
      };
      row.measures.push(measure);
      measures.push(measure);
      measureByIndex[index] = measure;
    }
    rows.push(row);
  }

  const segments: SheetSegment[] = [];
  const filledMeasures = new Set<number>();
  const keyAlts = keyLetterAlterations(options.keySignature);

  const sorted = [...options.notes].sort((a, b) => a.startBeat - b.startBeat || b.pitch - a.pitch);
  for (const note of sorted) {
    const color = (note as Note & { color?: string }).color ?? '#1b2c34';
    let beat = Math.max(0, note.startBeat);
    let remaining = Math.max(0.01, note.durationBeats);
    let segmentIndex = 0;
    while (remaining > 1e-4) {
      const measureIndex = Math.floor((beat + 1e-7) / barLen);
      if (measureIndex >= endMeasureIndex) break;
      const measure = measureByIndex[measureIndex];
      if (!measure) {
        const nextBarBeat = (measureIndex + 1) * barLen;
        const skip = Math.min(remaining, Math.max(0.0001, nextBarBeat - beat));
        beat += skip;
        remaining -= skip;
        segmentIndex += 1;
        continue;
      }
      const localBeat = Math.max(0, beat - measure.startBeat);
      const localAvailable = Math.max(0.0001, barLen - localBeat);
      const segmentDuration = Math.min(remaining, localAvailable);
      const row = rows[measure.rowIndex];
      const spelled = spellPitch(note.pitch, options.keySignature);
      const y = stepToY(spelled.stepIndex, options.clef, row.staffBottom, lineGap);
      const x = measure.noteStartX + (localBeat / barLen) * measure.noteAreaWidth;
      const expectedAlter = keyAlts[spelled.letterIndex];
      const accidental = spelled.accidental === expectedAlter ? null : glyphForAccidental(spelled.accidental);
      const styleDuration = note.durationBeats;
      const baseDurations = [4, 2, 1, 0.5, 0.25, 0.125];
      const exactBase = baseDurations.find((value) => Math.abs(value - styleDuration) < 1e-4);
      const dottedBase = baseDurations.find((value) => Math.abs(value * 1.5 - styleDuration) < 1e-4);
      const rhythmBase = exactBase ?? dottedBase ?? styleDuration;
      const dotted = exactBase === undefined && dottedBase !== undefined;
      const whole = rhythmBase >= 4 && segmentIndex === 0;
      const filled = rhythmBase < 2;
      const base = options.clef === 'treble' ? 37 : 25;
      const topStep = base + 8;
      const ledgerLines: number[] = [];
      if (spelled.stepIndex > topStep) {
        for (let s = topStep + 2; s <= spelled.stepIndex; s += 2) ledgerLines.push(stepToY(s, options.clef, row.staffBottom, lineGap));
      } else if (spelled.stepIndex < base) {
        for (let s = base - 2; s >= spelled.stepIndex; s -= 2) ledgerLines.push(stepToY(s, options.clef, row.staffBottom, lineGap));
      }
      let flags = 0;
      if (rhythmBase <= 0.125) flags = 3;
      else if (rhythmBase <= 0.25) flags = 2;
      else if (rhythmBase <= 0.5) flags = 1;
      const stemUp = spelled.stepIndex < base + 4;
      segments.push({
        key: `${note.id}:${segmentIndex}`,
        noteId: note.id,
        pitch: note.pitch,
        x,
        y,
        low: y - 5,
        high: y + 5,
        color,
        spelled,
        accidental,
        filled,
        whole,
        stemUp,
        flags,
        dotted,
        rowIndex: measure.rowIndex,
        measureIndex,
        segmentIndex,
        tiedFrom: segmentIndex > 0,
        tiedTo: false,
        ledgerLines,
      });
      filledMeasures.add(measureIndex);
      beat += segmentDuration;
      remaining -= segmentDuration;
      segmentIndex += 1;
    }
  }

  // Marcar ligaduras de prolongación cuando el segmento siguiente sigue dibujado.
  const byNote = new Map<string, SheetSegment[]>();
  for (const seg of segments) {
    const list = byNote.get(seg.noteId) ?? [];
    list.push(seg);
    byNote.set(seg.noteId, list);
  }
  for (const list of byNote.values()) {
    for (let i = 0; i < list.length; i++) {
      list[i].tiedTo = i < list.length - 1;
    }
  }

  const emptyMeasures = measures.filter((m) => !filledMeasures.has(m.index)).map((m) => m.index);

  return {
    width,
    height,
    zoom,
    lineGap,
    staffLineCount: 5,
    marginX,
    rows,
    measures,
    segments,
    measuresPerRow,
    displayedMeasures,
    startMeasureIndex,
    endMeasureIndex,
    totalRows,
    startRow,
    totalMeasures,
    keySymbols,
    emptyMeasures,
    rowHeight,
  };
}
