import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Blocks,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Eraser,
  FilePlus2,
  FileText,
  Layers,
  MousePointer2,
  MoveRight,
  Music,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Repeat2,
  Scissors,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Command, Note, ScorePattern, TrackPatch } from '../../shared/types';
import {
  beatsPerBar,
  clamp,
  durationLabel,
  formatBarBeat,
  midiToName,
  quantize,
  totalBeats,
  uid,
} from '../../shared/music';
import { effectiveTrackNotes } from '../../shared/clips';
import { FX_LIBRARY } from '../../shared/fxLibrary';
import { getDefaultInstrument, newSongIds, newTrackId } from '../../shared/factory';
import { useApp } from '../state/AppContext';
import { studio, useStudioSelector } from '../state/studio';
import { activeProject, activeSong, activeTrack, findInstrument, plural } from '../lib/selectors';
import { useElementWidth } from '../hooks/useElementWidth';
import { SheetView, type StaffClickInfo } from './SheetView';
import { PianoRoll } from './PianoRoll';

type ScoreTool = 'select' | 'pencil' | 'erase';
type BookLayout = 'spread' | 'single';
type EditSnap = '1/4' | '1/8' | '1/16' | '1/32';
type DropMode = 'paste' | 'move' | null;

interface HistoryEntry {
  undo: Command[];
  redo: Command[];
  label?: string;
}

interface FragmentClipboard {
  bars: number;
  lengthBeats: number;
  sourceLabel: string;
  notes: Array<{
    pitch: number;
    offsetBeat: number;
    durationBeats: number;
    velocity: number;
  }>;
}

const DURATION_OPTIONS = [
  { beats: 4, label: 'Redonda', short: '1' },
  { beats: 2, label: 'Blanca', short: '1/2' },
  { beats: 1, label: 'Negra', short: '1/4' },
  { beats: 0.5, label: 'Corchea', short: '1/8' },
  { beats: 0.25, label: 'Semicorchea', short: '1/16' },
  { beats: 0.125, label: 'Fusa', short: '1/32' },
];

const SNAP_OPTIONS: Array<{ id: EditSnap; label: string; beats: number }> = [
  { id: '1/4', label: '1/4 · negra', beats: 1 },
  { id: '1/8', label: '1/8 · corchea', beats: 0.5 },
  { id: '1/16', label: '1/16 · semicor.', beats: 0.25 },
  { id: '1/32', label: '1/32 · fusa', beats: 0.125 },
];

const LINE_OPTIONS = [
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4' },
  { value: 6, label: '6' },
  { value: 0, label: 'Todas' },
];

function InspectorNumber({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(Math.round(value * 1000) / 1000));
  }, [value]);

  const commit = () => {
    const parsed = Number(draft.replace(',', '.'));
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const next = clamp(parsed, min, max);
    if (Math.abs(next - value) > 1e-5) onCommit(next);
    else setDraft(String(Math.round(value * 1000) / 1000));
  };

  return (
    <label className="field">
      <span>{label}</span>
      <div className="number-input-wrap">
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              setDraft(String(value));
              event.currentTarget.blur();
            }
          }}
        />
        {suffix && <span className="input-suffix">{suffix}</span>}
      </div>
    </label>
  );
}

function InlineText({
  value,
  onCommit,
  ariaLabel,
  placeholder,
}: {
  value: string;
  onCommit: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className="inline-text-input"
      value={draft}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const clean = draft.trim();
        if (clean && clean !== value) onCommit(clean);
        else if (!clean) setDraft(value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          setDraft(value);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function measureCountPerRow(width: number, zoom: number): number {
  const marginX = 22 * zoom;
  const contentWidth = Math.max(120, width - marginX * 2);
  const idealMeasure = 186 * zoom;
  const gap = 14 * zoom;
  return Math.max(1, Math.min(4, Math.floor((contentWidth + gap) / (idealMeasure + gap))));
}

export function ScoreView() {
  const { workspace, dispatch, openModal, toast } = useApp();
  const project = activeProject(workspace);
  const song = activeSong(workspace);
  const track = activeTrack(workspace);
  const instrument = findInstrument(workspace, track?.instrumentId);

  const [tool, setTool] = useState<ScoreTool>('select');
  const [durationBeats, setDurationBeats] = useState(1);
  const [editSnap, setEditSnap] = useState<EditSnap>('1/16');
  const [bookLayout, setBookLayout] = useState<BookLayout>('spread');
  const [showRoll, setShowRoll] = useState(false);
  const [sheetZoom, setSheetZoom] = useState(0.92);
  const [showSideMenu, setShowSideMenu] = useState(true);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [selStartBar, setSelStartBar] = useState(workspace.ui.loopStartBar);
  const [selEndBar, setSelEndBar] = useState(Math.min(workspace.ui.loopEndBar, Math.max(workspace.ui.loopStartBar, 2)));
  const [punchReplace, setPunchReplace] = useState(true);
  const [pasteReplace, setPasteReplace] = useState(true);
  const [clipboard, setClipboard] = useState<FragmentClipboard | null>(null);
  const [dropMode, setDropMode] = useState<DropMode>(null);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [pageRow, setPageRow] = useState(0);
  const [historyTick, setHistoryTick] = useState(0);
  const historyRef = useRef<{ undo: HistoryEntry[]; redo: HistoryEntry[] }>({ undo: [], redo: [] });
  const [bookRef, bookStageWidth] = useElementWidth<HTMLDivElement>(980);

  const isRecording = useStudioSelector((live) => live.recording);
  const countInBeat = useStudioSelector((live) => live.countInBeat ?? null);
  const isPreparing = useStudioSelector((live) => live.preparing);

  const visibleLines = workspace.ui.scoreVisibleLines ?? 4;
  const multiTrack = Boolean(workspace.ui.scoreMultiTrack);

  const barLen = song ? beatsPerBar(song.timeSignature) : 4;
  const snapBeats = SNAP_OPTIONS.find((s) => s.id === editSnap)?.beats ?? 0.25;
  const measureCount = song ? Math.max(song.measures, Math.ceil(totalBeats(song) / barLen - 1e-6)) : 1;

  // En modo libro abierto (2 páginas enfrentadas) se divide el ancho en dos hojas editoriales.
  const canSpread = bookLayout === 'spread' && !multiTrack && bookStageWidth >= 780;
  const pageSheetWidth = canSpread
    ? Math.max(320, Math.floor((bookStageWidth - 68) / 2))
    : Math.max(360, bookStageWidth - 40);

  // La partitura crece con la ventana: en pantallas grandes mantiene 2 compases
  // por fila y aumenta el tamaño de la notación en lugar de dejar media hoja vacía.
  const renderZoom = clamp(sheetZoom * (pageSheetWidth / 400), 0.65, 2.6);
  const measuresPerRow = measureCountPerRow(pageSheetWidth, renderZoom);
  const totalRows = Math.max(1, Math.ceil(measureCount / measuresPerRow));
  const rowsPerPage = visibleLines > 0 ? visibleLines : Math.max(4, Math.ceil(totalRows / 2));
  const rowsPerSpread = canSpread ? rowsPerPage * 2 : (visibleLines > 0 ? visibleLines : totalRows);
  const totalPages = Math.max(1, Math.ceil(totalRows / rowsPerPage));
  const leftPageNum = Math.floor(pageRow / rowsPerPage) + 1;
  const rightPageNum = leftPageNum + 1;

  const selectedNote = useMemo(
    () => track?.notes.find((n) => n.id === selectedNoteId) ?? null,
    [track, selectedNoteId],
  );
  const preferFlats = (song?.keySignature.fifths ?? 0) < 0;

  const contextIds = useMemo(
    () =>
      project && song && track
        ? { projectId: project.id, songId: song.id, trackId: track.id }
        : null,
    [project, song, track],
  );

  useEffect(() => {
    historyRef.current = { undo: [], redo: [] };
    setHistoryTick((x) => x + 1);
    setSelectedNoteId(null);
    setDropMode(null);
  }, [workspace.ui.activeSongId, workspace.ui.activeTrackId]);

  useEffect(() => {
    setSelStartBar(workspace.ui.loopStartBar);
    setSelEndBar(workspace.ui.loopEndBar);
  }, [workspace.ui.loopStartBar, workspace.ui.loopEndBar, workspace.ui.activeSongId]);

  // Solo se suscribe al valor derivado que importa (página), no a cada pulso.
  const autoPageRow = useStudioSelector((live) => {
    if (!(live.playing || live.recording)) return -1;
    const barIdx = Math.floor((live.currentBeat + 1e-6) / barLen);
    const currentRow = Math.floor(barIdx / measuresPerRow);
    const pageStep = Math.max(1, rowsPerSpread);
    return Math.floor(currentRow / pageStep) * pageStep;
  });
  useEffect(() => {
    if (!canSpread && visibleLines <= 0) {
      setPageRow(0);
      return;
    }
    if (autoPageRow >= 0) setPageRow(Math.min(Math.max(0, totalRows - 1), autoPageRow));
  }, [autoPageRow, canSpread, visibleLines, totalRows]);

  const pushHistory = (undo: Command[], redo: Command[], label?: string) => {
    historyRef.current.undo.push({ undo, redo, label });
    if (historyRef.current.undo.length > 120) historyRef.current.undo.shift();
    historyRef.current.redo = [];
    setHistoryTick((x) => x + 1);
  };

  const applyBatchEdit = useCallback(
    async (redo: Command[], undo: Command[], label?: string, selectAfter?: string | null): Promise<boolean> => {
      for (const cmd of redo) {
        const result = await dispatch(cmd);
        if (!result.ok) return false;
      }
      pushHistory(undo, redo, label);
      if (selectAfter !== undefined) setSelectedNoteId(selectAfter);
      return true;
    },
    [dispatch],
  );

  const applyEdit = useCallback(
    async (redo: Command, undo: Command, selectAfter?: string | null): Promise<boolean> =>
      applyBatchEdit([redo], [undo], undefined, selectAfter),
    [applyBatchEdit],
  );

  const undo = useCallback(async () => {
    const entry = historyRef.current.undo.pop();
    if (!entry) return;
    for (const cmd of entry.undo) {
      const res = await dispatch(cmd);
      if (!res.ok) {
        historyRef.current.undo.push(entry);
        return;
      }
    }
    historyRef.current.redo.push(entry);
    setHistoryTick((x) => x + 1);
  }, [dispatch]);

  const redo = useCallback(async () => {
    const entry = historyRef.current.redo.pop();
    if (!entry) return;
    for (const cmd of entry.redo) {
      const res = await dispatch(cmd);
      if (!res.ok) {
        historyRef.current.redo.push(entry);
        return;
      }
    }
    historyRef.current.undo.push(entry);
    setHistoryTick((x) => x + 1);
  }, [dispatch]);

  const addNoteAt = useCallback(
    async (pitch: number, beat: number, duration = durationBeats, velocity = 96) => {
      if (!contextIds || !track) return;
      const startBeat = Math.max(0, quantize(beat, snapBeats, 'round'));
      const note: Note = {
        id: uid('note'),
        pitch: clamp(Math.round(pitch), 0, 127),
        startBeat,
        durationBeats: Math.max(0.125, duration),
        velocity: clamp(Math.round(velocity), 1, 127),
      };
      await studio.previewPitch(track.instrumentId, note.pitch);
      await applyEdit(
        { type: 'note.add', ...contextIds, note },
        { type: 'note.delete', ...contextIds, noteId: note.id },
        note.id,
      );
    },
    [contextIds, track, durationBeats, snapBeats, applyEdit],
  );

  const deleteNoteById = useCallback(
    async (noteId: string) => {
      if (!contextIds || !track) return;
      const existing = track.notes.find((n) => n.id === noteId);
      if (!existing) return;
      await applyEdit(
        { type: 'note.delete', ...contextIds, noteId },
        { type: 'note.add', ...contextIds, note: { ...existing } },
        selectedNoteId === noteId ? null : undefined,
      );
    },
    [contextIds, track, selectedNoteId, applyEdit],
  );

  const updateNote = useCallback(
    async (noteId: string, patch: Partial<Omit<Note, 'id'>>) => {
      if (!contextIds || !track) return;
      const existing = track.notes.find((n) => n.id === noteId);
      if (!existing) return;
      const previous: Partial<Omit<Note, 'id'>> = {
        pitch: existing.pitch,
        startBeat: existing.startBeat,
        durationBeats: existing.durationBeats,
        velocity: existing.velocity,
      };
      if (patch.pitch !== undefined && patch.pitch !== existing.pitch) {
        void studio.previewPitch(track.instrumentId, patch.pitch);
      }
      await applyEdit(
        { type: 'note.update', ...contextIds, noteId, patch },
        { type: 'note.update', ...contextIds, noteId, patch: previous },
      );
    },
    [contextIds, track, applyEdit],
  );

  const safeStartBar = clamp(selStartBar, 1, measureCount);
  const safeEndBar = clamp(Math.max(selStartBar, selEndBar), safeStartBar, measureCount);
  const selectedBarsCount = safeEndBar - safeStartBar + 1;
  const rangeStartBeat = (safeStartBar - 1) * barLen;
  const rangeEndBeat = safeEndBar * barLen;

  const selectedRangeNotes = useMemo(() => {
    if (!track) return [];
    return track.notes
      .filter((n) => n.startBeat >= rangeStartBeat - 1e-5 && n.startBeat < rangeEndBeat - 1e-5)
      .sort((a, b) => a.startBeat - b.startBeat || a.pitch - b.pitch);
  }, [track, rangeStartBeat, rangeEndBeat]);

  // --- Operaciones de trozos: Copiar, Cortar, Pegar en destino, Mover, Duplicar, Transponer ---
  const buildClipboardFromSelection = useCallback((): FragmentClipboard | null => {
    if (!track) return null;
    if (selectedRangeNotes.length === 0) {
      toast(`No hay notas en Comp. ${safeStartBar}–${safeEndBar}.`, 'info');
      return null;
    }
    return {
      bars: selectedBarsCount,
      lengthBeats: selectedBarsCount * barLen,
      sourceLabel: `Comp. ${safeStartBar}${safeEndBar > safeStartBar ? `–${safeEndBar}` : ''}`,
      notes: selectedRangeNotes.map((n) => ({
        pitch: n.pitch,
        offsetBeat: Math.round((n.startBeat - rangeStartBeat) * 10000) / 10000,
        durationBeats: n.durationBeats,
        velocity: n.velocity,
      })),
    };
  }, [track, selectedRangeNotes, safeStartBar, safeEndBar, selectedBarsCount, barLen, rangeStartBeat, toast]);

  const copySelectedRange = useCallback(() => {
    const clip = buildClipboardFromSelection();
    if (!clip) return;
    setClipboard(clip);
    toast(`Trozo copiado (${clip.sourceLabel} · ${plural(clip.notes.length, 'nota', 'notas')}). Pulsa «Pegar en…» y haz clic en cualquier compás.`, 'success');
  }, [buildClipboardFromSelection, toast]);

  const cutSelectedRange = useCallback(async () => {
    if (!contextIds || !track) return;
    const clip = buildClipboardFromSelection();
    if (!clip) return;
    const backup = selectedRangeNotes.map((n) => ({ ...n }));
    setClipboard(clip);
    const ok = await applyBatchEdit(
      [{ type: 'note.deleteRange', ...contextIds, startBeat: rangeStartBeat, endBeat: rangeEndBeat }],
      [{ type: 'note.addBatch', ...contextIds, notes: backup }],
      'Cortar trozo',
      null,
    );
    if (ok) {
      setDropMode('paste');
      toast(`Trozo cortado (${clip.sourceLabel}). Haz clic en el compás destino para pegarlo.`, 'info');
    }
  }, [contextIds, track, buildClipboardFromSelection, selectedRangeNotes, applyBatchEdit, rangeStartBeat, rangeEndBeat, toast]);

  const pasteClipboardAtBar = useCallback(
    async (targetBar: number, clipOverride?: FragmentClipboard | null) => {
      if (!contextIds || !track) return;
      const clip = clipOverride ?? clipboard;
      if (!clip || clip.notes.length === 0) {
        toast('Primero copia o corta un trozo de partitura.', 'info');
        return;
      }
      const cleanBar = Math.max(1, Math.round(targetBar));
      const destStart = (cleanBar - 1) * barLen;
      const destEnd = destStart + clip.lengthBeats;
      const newNotes: Note[] = clip.notes.map((n) => ({
        id: uid('note'),
        pitch: n.pitch,
        startBeat: Math.round((destStart + n.offsetBeat) * 10000) / 10000,
        durationBeats: n.durationBeats,
        velocity: n.velocity,
      }));
      const displaced = pasteReplace
        ? track.notes.filter((n) => n.startBeat >= destStart - 1e-5 && n.startBeat < destEnd - 1e-5).map((n) => ({ ...n }))
        : [];
      const redoCmds: Command[] = [];
      if (pasteReplace) {
        redoCmds.push({ type: 'note.deleteRange', ...contextIds, startBeat: destStart, endBeat: destEnd });
      }
      redoCmds.push({ type: 'note.addBatch', ...contextIds, notes: newNotes });

      const undoCmds: Command[] = newNotes.map((n) => ({ type: 'note.delete', ...contextIds, noteId: n.id }));
      if (displaced.length > 0) {
        undoCmds.push({ type: 'note.addBatch', ...contextIds, notes: displaced });
      }
      const ok = await applyBatchEdit(redoCmds, undoCmds, 'Pegar trozo', null);
      if (ok) {
        const endBar = cleanBar + clip.bars - 1;
        setSelStartBar(cleanBar);
        setSelEndBar(endBar);
        setDropMode(null);
        void dispatch({ type: 'ui.set', patch: { loopStartBar: cleanBar, loopEndBar: endBar } });
        toast(`Trozo pegado en Comp. ${cleanBar}${endBar > cleanBar ? `–${endBar}` : ''} (${plural(newNotes.length, 'nota', 'notas')}).`, 'success');
      }
    },
    [contextIds, track, clipboard, barLen, pasteReplace, applyBatchEdit, dispatch, toast],
  );

  const moveSelectedRangeToBar = useCallback(
    async (targetBar: number) => {
      if (!contextIds || !track) return;
      const cleanBar = Math.max(1, Math.round(targetBar));
      if (cleanBar === safeStartBar) {
        setDropMode(null);
        return;
      }
      if (selectedRangeNotes.length === 0) {
        setDropMode(null);
        toast(`No hay notas en Comp. ${safeStartBar}–${safeEndBar} para mover.`, 'info');
        return;
      }
      const deltaBeats = (cleanBar - safeStartBar) * barLen;
      const destStart = (cleanBar - 1) * barLen;
      const destEnd = destStart + selectedBarsCount * barLen;

      const sourceBackup = selectedRangeNotes.map((n) => ({ ...n }));
      const sourceIds = new Set(sourceBackup.map((n) => n.id));
      const displaced = pasteReplace
        ? track.notes
            .filter((n) => !sourceIds.has(n.id) && n.startBeat >= destStart - 1e-5 && n.startBeat < destEnd - 1e-5)
            .map((n) => ({ ...n }))
        : [];
      const movedNotes: Note[] = sourceBackup.map((n) => ({
        ...n,
        id: uid('note'),
        startBeat: Math.max(0, Math.round((n.startBeat + deltaBeats) * 10000) / 10000),
      }));

      const redoCmds: Command[] = [
        { type: 'note.deleteRange', ...contextIds, startBeat: rangeStartBeat, endBeat: rangeEndBeat },
      ];
      if (pasteReplace) {
        redoCmds.push({ type: 'note.deleteRange', ...contextIds, startBeat: destStart, endBeat: destEnd });
      }
      redoCmds.push({ type: 'note.addBatch', ...contextIds, notes: movedNotes });

      const undoCmds: Command[] = [
        ...movedNotes.map((n): Command => ({ type: 'note.delete', ...contextIds, noteId: n.id })),
        { type: 'note.addBatch', ...contextIds, notes: [...sourceBackup, ...displaced] },
      ];

      const ok = await applyBatchEdit(redoCmds, undoCmds, 'Mover trozo', null);
      if (ok) {
        const nextEnd = cleanBar + selectedBarsCount - 1;
        setSelStartBar(cleanBar);
        setSelEndBar(nextEnd);
        setDropMode(null);
        void dispatch({ type: 'ui.set', patch: { loopStartBar: cleanBar, loopEndBar: nextEnd } });
        toast(`Trozo movido a Comp. ${cleanBar}${nextEnd > cleanBar ? `–${nextEnd}` : ''}.`, 'success');
      }
    },
    [contextIds, track, safeStartBar, safeEndBar, selectedRangeNotes, barLen, selectedBarsCount, pasteReplace, rangeStartBeat, rangeEndBeat, applyBatchEdit, dispatch, toast],
  );

  const duplicateSelectedRange = useCallback(async () => {
    const clip = buildClipboardFromSelection();
    if (!clip) return;
    setClipboard(clip);
    await pasteClipboardAtBar(safeEndBar + 1, clip);
  }, [buildClipboardFromSelection, pasteClipboardAtBar, safeEndBar]);

  const transposeSelectedRange = useCallback(
    async (semitones: number) => {
      if (!contextIds || !track) return;
      if (selectedRangeNotes.length === 0) {
        toast(`No hay notas en Comp. ${safeStartBar}–${safeEndBar} para transponer.`, 'info');
        return;
      }
      const redoCmds: Command[] = selectedRangeNotes.map((n) => ({
        type: 'note.update',
        ...contextIds,
        noteId: n.id,
        patch: { pitch: clamp(n.pitch + semitones, 0, 127) },
      }));
      const undoCmds: Command[] = selectedRangeNotes.map((n) => ({
        type: 'note.update',
        ...contextIds,
        noteId: n.id,
        patch: { pitch: n.pitch },
      }));
      const ok = await applyBatchEdit(redoCmds, undoCmds, 'Transponer trozo');
      if (ok) {
        toast(`Trozo transpuesto ${semitones > 0 ? `+${semitones}` : semitones} semitonos.`, 'info');
      }
    },
    [contextIds, track, selectedRangeNotes, safeStartBar, safeEndBar, applyBatchEdit, toast],
  );

  const clearSelectedRange = useCallback(async () => {
    if (!contextIds || !track) return;
    if (selectedRangeNotes.length === 0) {
      toast(`No había notas en Comp. ${safeStartBar}–${safeEndBar}.`, 'info');
      return;
    }
    const backup = selectedRangeNotes.map((n) => ({ ...n }));
    const ok = await applyBatchEdit(
      [{ type: 'note.deleteRange', ...contextIds, startBeat: rangeStartBeat, endBeat: rangeEndBeat }],
      [{ type: 'note.addBatch', ...contextIds, notes: backup }],
      'Vaciar trozo',
      null,
    );
    if (ok) {
      toast(`Vaciadas ${plural(backup.length, 'nota', 'notas')} de Comp. ${safeStartBar}–${safeEndBar}.`, 'info');
    }
  }, [contextIds, track, selectedRangeNotes, safeStartBar, safeEndBar, rangeStartBeat, rangeEndBeat, applyBatchEdit, toast]);

  const addMeasuresToSong = async (extra = 4) => {
    if (!project || !song) return;
    const next = clamp(song.measures + extra, 1, 512);
    const res = await dispatch({
      type: 'song.update',
      projectId: project.id,
      songId: song.id,
      patch: { measures: next },
    });
    if (res.ok) toast(`Libro ampliado a ${next} compases.`, 'info');
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (event.key === 'Escape') {
        if (dropMode) {
          event.preventDefault();
          setDropMode(null);
          return;
        }
        if (selectedNoteId) {
          event.preventDefault();
          setSelectedNoteId(null);
          return;
        }
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        event.preventDefault();
        void undo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === 'y' || (event.key.toLowerCase() === 'z' && event.shiftKey))) {
        event.preventDefault();
        void redo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        copySelectedRange();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'x') {
        event.preventDefault();
        void cutSelectedRange();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
        event.preventDefault();
        void pasteClipboardAtBar(safeStartBar);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        void duplicateSelectedRange();
        return;
      }
      if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        void moveSelectedRangeToBar(Math.max(1, safeStartBar - 1));
        return;
      }
      if (event.altKey && event.key === 'ArrowRight') {
        event.preventDefault();
        void moveSelectedRangeToBar(safeStartBar + 1);
        return;
      }
      if (event.key === 'PageDown') {
        event.preventDefault();
        setPageRow((r) => Math.min(Math.max(0, totalRows - rowsPerPage), r + Math.max(1, rowsPerSpread)));
        return;
      }
      if (event.key === 'PageUp') {
        event.preventDefault();
        setPageRow((r) => Math.max(0, r - Math.max(1, rowsPerSpread)));
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selectedNoteId) {
          event.preventDefault();
          void deleteNoteById(selectedNoteId);
          return;
        }
        if (selectedRangeNotes.length > 0) {
          event.preventDefault();
          void clearSelectedRange();
          return;
        }
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const lower = event.key.toLowerCase();
        if (lower === 'v') setTool('select');
        else if (lower === 'b') setTool('pencil');
        else if (lower === 'e') setTool('erase');
        else if (lower >= '1' && lower <= '6') {
          const opt = DURATION_OPTIONS[Number(lower) - 1];
          if (opt) setDurationBeats(opt.beats);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    undo,
    redo,
    copySelectedRange,
    cutSelectedRange,
    pasteClipboardAtBar,
    duplicateSelectedRange,
    moveSelectedRangeToBar,
    safeStartBar,
    dropMode,
    selectedNoteId,
    deleteNoteById,
    selectedRangeNotes.length,
    clearSelectedRange,
    totalRows,
    rowsPerPage,
    rowsPerSpread,
  ]);

  if (!project || !song || !track || !instrument) {
    return (
      <div className="view-pad">
        <div className="empty-state">
          <h2>Ninguna canción activa</h2>
          <p>Elige un proyecto en el inicio para abrir su libro de partituras.</p>
        </div>
      </div>
    );
  }

  const updateTrack = async (patch: TrackPatch) => {
    await dispatch({ type: 'track.update', projectId: project.id, songId: song.id, trackId: track.id, patch });
  };

  const createBlankBook = async () => {
    studio.stop();
    const defaultInst = getDefaultInstrument(workspace) ?? instrument;
    const count = project.songs.length + 1;
    const { songId: id, trackId } = newSongIds();
    const res = await dispatch({
      type: 'song.create',
      projectId: project.id,
      input: {
        id,
        trackId,
        title: `Partitura ${count}`,
        composer: '',
        description: 'Libro en blanco listo para tocar y grabar en directo.',
        bpm: 90,
        timeSignature: { numerator: 4, denominator: 4 },
        keySignature: { fifths: 0, mode: 'major' },
        measures: 16,
        clef: 'treble',
        instrumentId: defaultInst.id,
      },
    });
    if (res.ok) {
      await dispatch({
        type: 'ui.set',
        patch: { activeSongId: id, loopEnabled: false, loopStartBar: 1, loopEndBar: 16, scoreVisibleLines: 4, scoreMultiTrack: false },
      });
      setBookLayout('spread');
      setPageRow(0);
      setSelStartBar(1);
      setSelEndBar(1);
      toast('Libro en blanco abierto (16 compases). Pulsa Start para cuenta de 3 y empieza a tocar.', 'success');
    }
  };

  const handleStartOrStop = async () => {
    if (isRecording || countInBeat !== null || isPreparing) {
      await studio.stop();
      return;
    }
    const startAt = (safeStartBar - 1) * barLen;
    await studio.startRecordingWithCountIn({
      countInBeats: 3,
      startBeat: track.notes.length === 0 ? 0 : startAt,
      enableMetronome: true,
    });
  };

  const toggleMetronome = async () => {
    await dispatch({ type: 'settings.update', patch: { metronome: !workspace.settings.metronome } });
  };

  const switchTrack = async (trackId: string) => {
    studio.stop();
    await dispatch({ type: 'ui.set', patch: { activeTrackId: trackId } });
  };

  const addChordLayerBelow = async () => {
    const palette = ['#2556a6', '#7a4da0', '#0b6f79', '#a86a16', '#b04b6c'];
    const color = palette[song.tracks.length % palette.length];
    const id = newTrackId();
    const res = await dispatch({
      type: 'track.create',
      projectId: project.id,
      songId: song.id,
      input: {
        id,
        name: song.tracks.some((t) => /acorde/i.test(t.name)) ? `Capa ${song.tracks.length + 1}` : 'Acordes debajo',
        instrumentId: track.instrumentId,
        clef: 'bass',
        color,
      },
    });
    if (res.ok) {
      await dispatch({ type: 'ui.set', patch: { activeTrackId: id, scoreMultiTrack: true } });
      setBookLayout('single');
      toast('Capa de acordes añadida debajo y activada en vista multipista.', 'success');
    }
  };

  const saveRangeAsLoopBlock = async () => {
    if (selectedRangeNotes.length === 0) {
      toast(`No hay notas en los compases ${safeStartBar}–${safeEndBar} para guardar como bloque.`, 'info');
      return;
    }
    const pattern: ScorePattern = {
      id: uid('pat'),
      name: `${track.name} · Comp. ${safeStartBar}${safeEndBar > safeStartBar ? `–${safeEndBar}` : ''}`,
      color: track.color,
      clef: track.clef,
      lengthBeats: selectedBarsCount * barLen,
      fxPresetId: track.fxPresetId ?? null,
      createdAt: new Date().toISOString(),
      notes: selectedRangeNotes.map((n) => ({
        id: uid('pn'),
        pitch: n.pitch,
        startBeat: Math.round((n.startBeat - rangeStartBeat) * 10000) / 10000,
        durationBeats: n.durationBeats,
        velocity: n.velocity,
      })),
    };
    const res = await dispatch({ type: 'pattern.save', projectId: project.id, songId: song.id, pattern });
    if (res.ok) {
      toast(`Bloque «${pattern.name}» guardado para usarlo en loops.`, 'success');
    }
  };

  const handleMeasureClick = (barNumber: number, shiftKey: boolean) => {
    if (dropMode === 'paste') {
      void pasteClipboardAtBar(barNumber);
      return;
    }
    if (dropMode === 'move') {
      void moveSelectedRangeToBar(barNumber);
      return;
    }
    if (shiftKey) {
      const a = Math.min(safeStartBar, barNumber);
      const b = Math.max(safeEndBar, barNumber);
      setSelStartBar(a);
      setSelEndBar(b);
      void dispatch({ type: 'ui.set', patch: { loopStartBar: a, loopEndBar: b } });
    } else {
      setSelStartBar(barNumber);
      setSelEndBar(barNumber);
      void dispatch({ type: 'ui.set', patch: { loopStartBar: barNumber, loopEndBar: barNumber } });
      studio.seek((barNumber - 1) * barLen);
    }
  };

  const handleMeasureRange = (fromBar: number, toBar: number) => {
    const a = clamp(Math.min(fromBar, toBar), 1, measureCount);
    const b = clamp(Math.max(fromBar, toBar), a, measureCount);
    if (a === safeStartBar && b === safeEndBar) return;
    setSelStartBar(a);
    setSelEndBar(b);
    void dispatch({ type: 'ui.set', patch: { loopStartBar: a, loopEndBar: b } });
  };

  const handleSheetNote = (noteId: string) => {
    if (tool === 'erase') {
      void deleteNoteById(noteId);
    } else {
      setSelectedNoteId(noteId);
      const note = track.notes.find((n) => n.id === noteId);
      if (note) void studio.previewPitch(track.instrumentId, note.pitch);
    }
  };

  const handleSheetBackground = (info: StaffClickInfo) => {
    if (dropMode === 'paste') {
      void pasteClipboardAtBar(info.barNumber);
      return;
    }
    if (dropMode === 'move') {
      void moveSelectedRangeToBar(info.barNumber);
      return;
    }
    if (tool === 'pencil') {
      void addNoteAt(info.pitch, info.beat);
    } else {
      setSelectedNoteId(null);
      studio.seek(quantize(info.beat, snapBeats, 'round'));
    }
  };

  const canUndo = historyTick >= 0 && historyRef.current.undo.length > 0;
  const canRedo = historyTick >= 0 && historyRef.current.redo.length > 0;
  const isPencil = tool === 'pencil';
  const activeRange = { startBar: safeStartBar, endBar: safeEndBar };
  const displayTracks = multiTrack ? song.tracks : [track];
  const stepSize = Math.max(1, rowsPerSpread);
  const canPrevPage = pageRow > 0;
  const canNextPage = pageRow + rowsPerSpread < totalRows;

  const spreadRemainingRows = canSpread ? Math.max(0, Math.min(rowsPerSpread, totalRows - pageRow)) : 0;
  const leftRowsInSpread = canSpread ? Math.max(1, Math.ceil(spreadRemainingRows / 2)) : rowsPerPage;
  const rightStartRow = pageRow + leftRowsInSpread;
  const rightRowsInSpread = canSpread ? Math.max(0, spreadRemainingRows - leftRowsInSpread) : 0;
  const hasRightPageNotes = rightRowsInSpread > 0;
  const keyCount = Math.abs(song.keySignature.fifths);
  const keyText =
    keyCount === 0
      ? 'Do mayor / La menor'
      : `${keyCount} ${song.keySignature.fifths > 0 ? (keyCount === 1 ? 'sostenido' : 'sostenidos') : (keyCount === 1 ? 'bemol' : 'bemoles')}`;

  return (
    <div className="view-pad score-view score-book-workspace">
      {/* Franja superior Aero minimalista: Start (cuenta de 3), Libro en blanco, pistas y lectura */}
      <header className="score-aero-bar glass" aria-label="Barra de lectura y grabación">
        <div className="score-aero-left">
          <button
            type="button"
            className={`score-start-btn ${isRecording || countInBeat !== null ? 'is-live' : ''}`}
            onClick={() => void handleStartOrStop()}
            title={
              isRecording || countInBeat !== null
                ? 'Detener la grabación'
                : 'Cuenta atrás 3, 2, 1 con metrónomo y empieza a escribir en directo hasta que pares'
            }
            data-testid="score-start-btn"
          >
            {isRecording || countInBeat !== null ? (
              <>
                <Square size={13} fill="currentColor" />
                <span>{countInBeat !== null ? `Cuenta ${countInBeat}…` : 'Parar'}</span>
              </>
            ) : (
              <>
                <Circle size={12} fill="currentColor" />
                <span>Start</span>
              </>
            )}
          </button>

          <button
            type="button"
            className="aero-pill-btn"
            onClick={() => void createBlankBook()}
            title="Abrir un libro de partituras en blanco con varias filas de pentagramas listas para tocar"
            data-testid="score-blank-book"
          >
            <FilePlus2 size={13} /> Libro en blanco
          </button>

          <span className="aero-bar-sep" aria-hidden="true" />

          <div className="track-tabs" role="tablist" aria-label="Pistas de la canción">
            {song.tracks.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={item.id === track.id}
                className={`track-tab ${item.id === track.id ? 'is-active' : ''}`}
                onClick={() => void switchTrack(item.id)}
              >
                <span className="color-dot" style={{ background: item.color }} />
                <span>{item.name}</span>
                <small>{item.notes.length}</small>
              </button>
            ))}
            <button
              type="button"
              className="track-tab track-tab-add"
              onClick={() => openModal({ type: 'new-track' })}
              title="Añadir una pista con otro instrumento (acordes, cuerdas, coro…)"
            >
              <Plus size={14} /> Pista
            </button>
          </div>
        </div>

        <div className="score-aero-right">
          <button
            type="button"
            className={`aero-pill-btn ${workspace.settings.metronome ? 'is-active' : ''}`}
            aria-pressed={workspace.settings.metronome}
            onClick={() => void toggleMetronome()}
            title="Activar o desactivar el metrónomo"
          >
            <Bell size={13} /> {song.bpm} BPM
          </button>

          <div className="aero-seg" role="group" aria-label="Formato del libro">
            <button
              type="button"
              className={bookLayout === 'spread' && !multiTrack ? 'is-active' : ''}
              disabled={multiTrack}
              onClick={() => setBookLayout('spread')}
              title="Libro abierto (2 páginas enfrentadas)"
            >
              <BookOpen size={13} /> Libro
            </button>
            <button
              type="button"
              className={bookLayout === 'single' || multiTrack ? 'is-active' : ''}
              onClick={() => setBookLayout('single')}
              title="Hoja continua de ancho completo"
            >
              <FileText size={13} /> Hoja
            </button>
          </div>

          <div className="aero-zoom" role="group" aria-label="Zoom del libro">
            <button type="button" className="icon-btn icon-btn-sm" aria-label="Reducir partitura" onClick={() => setSheetZoom((z) => Math.max(0.65, Math.round((z - 0.1) * 100) / 100))}>
              <ZoomOut size={14} />
            </button>
            <span>{Math.round(renderZoom * 100)}%</span>
            <button type="button" className="icon-btn icon-btn-sm" aria-label="Ampliar partitura" onClick={() => setSheetZoom((z) => Math.min(1.45, Math.round((z + 0.1) * 100) / 100))}>
              <ZoomIn size={14} />
            </button>
          </div>

          <div className="aero-seg" role="group" aria-label="Historial">
            <button type="button" aria-label="Deshacer" title="Deshacer (Ctrl+Z)" disabled={!canUndo} onClick={() => void undo()}>
              <Undo2 size={14} />
            </button>
            <button type="button" aria-label="Rehacer" title="Rehacer (Ctrl+Y)" disabled={!canRedo} onClick={() => void redo()}>
              <Redo2 size={14} />
            </button>
          </div>

          <button
            type="button"
            className={`aero-pill-btn ${showRoll ? 'is-active' : ''}`}
            aria-pressed={showRoll}
            onClick={() => setShowRoll((v) => !v)}
            title="Mostrar u ocultar el Piano roll debajo del libro"
          >
            <Music size={13} /> Roll
          </button>

          <button
            type="button"
            className={`icon-btn icon-btn-sm ${showSideMenu ? 'is-active' : ''}`}
            aria-label={showSideMenu ? 'Ocultar menú lateral de edición' : 'Mostrar menú lateral de edición'}
            title={showSideMenu ? 'Plegar menú lateral (todo partitura)' : 'Abrir menú lateral de edición'}
            onClick={() => setShowSideMenu((v) => !v)}
          >
            {showSideMenu ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </button>
        </div>
      </header>

      {/* Escenario principal: Libro de partituras abierto + Menú lateral Aero */}
      <div className={`score-book-layout ${showSideMenu ? '' : 'is-side-hidden'}`}>
        <div className="score-book-main">
          {isRecording && countInBeat === null && (
            <div className="score-live-rec-banner glass" role="status">
              <span className="score-live-rec-dot" aria-hidden="true" />
              <span>Escribiendo en directo en «{track.name}» · toca tu teclado y pulsa Parar cuando termines</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void studio.stop()}>
                <Square size={12} fill="currentColor" /> Parar
              </button>
            </div>
          )}

          {dropMode && (
            <div className="score-drop-banner glass" role="status">
              <span>
                {dropMode === 'move'
                  ? `Mover trozo (Comp. ${safeStartBar}${safeEndBar > safeStartBar ? `–${safeEndBar}` : ''}) · Haz clic en cualquier compás destino del libro`
                  : `Pegar trozo (${clipboard?.sourceLabel ?? 'portapapeles'} · ${clipboard?.notes.length ?? 0} notas) · Haz clic en el compás destino del libro`}
              </span>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setDropMode(null)}>
                <X size={13} /> Cancelar
              </button>
            </div>
          )}

          {/* El Libro de Partituras abierto */}
          <section className={`score-book-frame ${canSpread ? 'is-spread' : 'is-single'}`} ref={bookRef} aria-label="Libro de partituras abierto">
            {countInBeat !== null && (
              <div className="score-countin-overlay" role="status" aria-live="assertive" data-testid="score-countin-overlay">
                <div className="score-countin-card glass">
                  <span className="eyebrow">METRÓNOMO · PREPÁRATE</span>
                  <strong className="score-countin-num">{countInBeat}</strong>
                  <p>Al terminar la cuenta de 3, empieza a tocar</p>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => void studio.stop()}>
                    <X size={13} /> Cancelar
                  </button>
                </div>
              </div>
            )}
            {canSpread ? (
              <div className="score-book-spread">
                {/* PÁGINA IZQUIERDA */}
                <div className={`score-book-page is-left ${isPencil ? 'is-pencil' : ''} ${dropMode ? 'is-drop-active' : ''}`}>
                  {pageRow === 0 ? (
                    <header className="book-page-title">
                      <span className="book-kicker">{track.name.toUpperCase()} · {instrument.name}</span>
                      <h1>{song.title}</h1>
                      <p className="sheet-subtitle">
                        {song.composer ? `${song.composer} · ` : ''}Clave de {track.clef === 'treble' ? 'Sol' : 'Fa'} · {keyText} · ♩ = {song.bpm}
                      </p>
                    </header>
                  ) : (
                    <div className="book-running-head">
                      <span>{song.title}</span>
                      <span className="sheet-subtitle">{track.name} · Clave de {track.clef === 'treble' ? 'Sol' : 'Fa'}</span>
                    </div>
                  )}

                  <div className="book-page-body">
                    {pageSheetWidth > 120 && (
                      <SheetView
                        notes={track.notes}
                        timeSignature={song.timeSignature}
                        keySignature={song.keySignature}
                        clef={track.clef}
                        measureCount={measureCount}
                        width={pageSheetWidth}
                        zoom={renderZoom}
                        color={track.color}
                        maxRows={leftRowsInSpread}
                        startRow={pageRow}
                        livePlayhead
                        selectedNoteId={selectedNoteId}
                        selectedRange={activeRange}
                        dropTargetMode={dropMode}
                        fxHits={song.fxHits}
                        interactive
                        ariaLabel={`Página izquierda de ${song.title}`}
                        dragSelectEnabled={tool === 'select' && !dropMode}
                        onMeasureClick={handleMeasureClick}
                        onMeasureRange={handleMeasureRange}
                        onNotePointerDown={(noteId, event) => {
                          event.preventDefault();
                          handleSheetNote(noteId);
                        }}
                        onBackgroundClick={handleSheetBackground}
                      />
                    )}
                  </div>

                  <footer className="book-page-foot">
                    <span>{labelForTool(tool)}</span>
                    <span className="book-page-num">pág. {leftPageNum}</span>
                  </footer>
                </div>

                {/* LOMO CENTRAL DEL LIBRO */}
                <div className="score-book-spine" aria-hidden="true" />

                {/* PÁGINA DERECHA */}
                <div className={`score-book-page is-right ${isPencil ? 'is-pencil' : ''} ${dropMode ? 'is-drop-active' : ''}`}>
                  <div className="book-running-head">
                    <span>{song.title}</span>
                    <span>{project.name}</span>
                  </div>

                  <div className="book-page-body">
                    {hasRightPageNotes && pageSheetWidth > 120 ? (
                      <SheetView
                        notes={track.notes}
                        timeSignature={song.timeSignature}
                        keySignature={song.keySignature}
                        clef={track.clef}
                        measureCount={measureCount}
                        width={pageSheetWidth}
                        zoom={renderZoom}
                        color={track.color}
                        maxRows={rightRowsInSpread}
                        startRow={rightStartRow}
                        livePlayhead
                        selectedNoteId={selectedNoteId}
                        selectedRange={activeRange}
                        dropTargetMode={dropMode}
                        fxHits={song.fxHits}
                        interactive
                        ariaLabel={`Página derecha de ${song.title}`}
                        dragSelectEnabled={tool === 'select' && !dropMode}
                        onMeasureClick={handleMeasureClick}
                        onMeasureRange={handleMeasureRange}
                        onNotePointerDown={(noteId, event) => {
                          event.preventDefault();
                          handleSheetNote(noteId);
                        }}
                        onBackgroundClick={handleSheetBackground}
                      />
                    ) : (
                      <div className="book-blank-page">
                        <div className="book-blank-staves" aria-hidden="true">
                          {[0, 1, 2].map((i) => (
                            <div key={i} className="book-blank-staff">
                              <span /><span /><span /><span /><span />
                            </div>
                          ))}
                        </div>
                        <div className="book-blank-cta">
                          <p>Página lista para continuar tu obra</p>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void addMeasuresToSong(4)}>
                            <Plus size={14} /> Añadir 4 compases
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <footer className="book-page-foot">
                    <span className="book-page-num">pág. {rightPageNum}</span>
                    <span>{plural(track.notes.length, 'nota', 'notas')} · {measureCount} comp.</span>
                  </footer>
                </div>
              </div>
            ) : (
              /* MODO HOJA CONTINUA / MULTIPISTA APILADA */
              <div className={`score-book-page is-single-sheet ${isPencil ? 'is-pencil' : ''} ${dropMode ? 'is-drop-active' : ''}`}>
                <header className="book-page-title is-compact">
                  <span className="book-kicker">
                    {multiTrack ? `PARTITURA GENERAL · ${song.tracks.length} CAPAS` : `${track.name.toUpperCase()} · ${instrument.name}`}
                  </span>
                  <h1>{song.title}</h1>
                  <p className="sheet-subtitle">
                    {song.composer ? `${song.composer} · ` : ''}Clave de {track.clef === 'treble' ? 'Sol' : 'Fa'} · {keyText} · ♩ = {song.bpm}
                  </p>
                </header>

                <div className="book-page-body">
                  {pageSheetWidth > 120 &&
                    displayTracks.map((item) => {
                      const isCurrent = item.id === track.id;
                      const laneNotes = isCurrent ? track.notes : effectiveTrackNotes(song, item.id);
                      return (
                        <div
                          key={item.id}
                          className={`score-staff-lane ${isCurrent ? 'is-active' : 'is-companion'}`}
                          onClick={() => {
                            if (!isCurrent) void switchTrack(item.id);
                          }}
                        >
                          {displayTracks.length > 1 && (
                            <div className="studio-staff-lane-head">
                              <span className="color-dot" style={{ background: item.color }} />
                              <strong>{item.name}</strong>
                              <small>{findInstrument(workspace, item.instrumentId).name} · Clave de {item.clef === 'treble' ? 'Sol' : 'Fa'}</small>
                              {isCurrent && <span className="source-badge">Editando</span>}
                            </div>
                          )}
                          <SheetView
                            notes={laneNotes}
                            timeSignature={song.timeSignature}
                            keySignature={song.keySignature}
                            clef={item.clef}
                            measureCount={measureCount}
                            width={pageSheetWidth - (displayTracks.length > 1 ? 16 : 0)}
                            zoom={renderZoom}
                            color={item.color}
                            maxRows={visibleLines > 0 ? visibleLines : undefined}
                            startRow={visibleLines > 0 ? pageRow : 0}
                            livePlayhead
                            selectedNoteId={isCurrent ? selectedNoteId : null}
                            selectedRange={activeRange}
                            dropTargetMode={isCurrent ? dropMode : null}
                            fxHits={item.id === displayTracks[0].id ? song.fxHits : undefined}
                            interactive={isCurrent}
                            ariaLabel={`Partitura editable de ${item.name}`}
                            dragSelectEnabled={isCurrent && tool === 'select' && !dropMode}
                            onMeasureClick={handleMeasureClick}
                        onMeasureRange={handleMeasureRange}
                            onNotePointerDown={(noteId, event) => {
                              event.preventDefault();
                              handleSheetNote(noteId);
                            }}
                            onBackgroundClick={handleSheetBackground}
                          />
                        </div>
                      );
                    })}
                </div>

                <footer className="book-page-foot">
                  <span>{labelForTool(tool)} · Clic en nº de compás para seleccionar trozo (Shift+clic amplía)</span>
                  <span>{plural(track.notes.length, 'nota', 'notas')} · {measureCount} comp.</span>
                </footer>
              </div>
            )}

            {/* Controles suaves de paso de página del libro */}
            <div className="book-pager" role="navigation" aria-label="Páginas del libro">
              <button
                type="button"
                className="btn btn-quiet btn-sm"
                disabled={!canPrevPage}
                onClick={() => setPageRow((r) => Math.max(0, r - stepSize))}
              >
                <ChevronLeft size={14} /> Anterior
              </button>
              <span className="book-pager-info">
                {canSpread
                  ? `Págs. ${leftPageNum}–${Math.min(Math.max(2, totalPages), rightPageNum)} de ${Math.max(2, totalPages)}`
                  : visibleLines > 0
                    ? `Líneas ${pageRow + 1}–${Math.min(totalRows, pageRow + visibleLines)} de ${totalRows}`
                    : `Todas las líneas (${totalRows})`}
                {' · '}Trozo: Comp. {safeStartBar}{safeEndBar > safeStartBar ? `–${safeEndBar}` : ''}
              </span>
              <div className="book-pager-right">
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => void addMeasuresToSong(4)} title="Añadir 4 compases más al final">
                  <Plus size={13} /> 4 comp.
                </button>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  disabled={!canNextPage}
                  onClick={() => setPageRow((r) => Math.min(Math.max(0, totalRows - 1), r + stepSize))}
                >
                  Siguiente <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </section>

          {/* Piano Roll opcional bajo demanda */}
          {showRoll && (
            <section className="roll-card" aria-labelledby="roll-heading">
              <div className="roll-card-head">
                <div>
                  <div className="eyebrow">EDITOR DETALLADO · {track.name.toUpperCase()}</div>
                  <h2 id="roll-heading">Piano roll</h2>
                </div>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setShowRoll(false)}>
                  <X size={13} /> Cerrar
                </button>
              </div>
              <PianoRoll
                notes={track.notes}
                color={track.color}
                timeSignature={song.timeSignature}
                keySignature={song.keySignature}
                measureCount={measureCount}
                snapBeats={snapBeats}
                selectedNoteId={selectedNoteId}
                tool={tool}
                defaultDuration={durationBeats}
                livePlayhead
                onSelect={setSelectedNoteId}
                onAdd={(pitch, beat) => void addNoteAt(pitch, beat)}
                onDelete={(noteId) => void deleteNoteById(noteId)}
                onMove={(noteId, patch) => void updateNote(noteId, patch)}
                onPreviewPitch={(pitch) => void studio.previewPitch(track.instrumentId, pitch)}
              />
            </section>
          )}
        </div>

        {/* MENÚ LATERAL AERO DE EDICIÓN (limpio, sencillo y claro) */}
        {showSideMenu && (
          <aside className="score-side-dock glass" aria-label="Menú lateral de edición">
            {/* 1. Selección de fragmentos: clic y arrastrar sobre el pentagrama */}
            <section className="side-section" aria-label="Edición de trozos">
              <div className="side-section-head">
                <span className="eyebrow">SELECCIÓN</span>
                <span className="side-badge">
                  Comp. {safeStartBar}{safeEndBar > safeStartBar ? `–${safeEndBar}` : ''} · {plural(selectedRangeNotes.length, 'nota', 'notas')}
                </span>
              </div>
              <p className="side-micro-tip">Arrastra con el ratón sobre cualquier pentagrama para seleccionar un fragmento.</p>

              <div className="side-primary-pair">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void studio.playRange(safeStartBar, safeEndBar)}>
                  <Play size={13} fill="currentColor" /> Escuchar
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void studio.punchInRecord(safeStartBar, safeEndBar, punchReplace, 3)}
                  title="Cuenta atrás de 3 con metrónomo y vuelve a grabar solo este fragmento"
                >
                  <RotateCcw size={13} /> Regrabar
                </button>
              </div>

              <div className="side-action-grid" role="group" aria-label="Copiar, cortar, pegar y borrar">
                <button type="button" className="side-act-btn" onClick={copySelectedRange} title="Copiar fragmento (Ctrl+C)">
                  <Copy size={13} /> Copiar
                </button>
                <button type="button" className="side-act-btn" onClick={() => void cutSelectedRange()} title="Cortar fragmento (Ctrl+X)">
                  <Scissors size={13} /> Cortar
                </button>
                <button
                  type="button"
                  className={`side-act-btn ${dropMode === 'paste' ? 'is-active' : ''}`}
                  disabled={!clipboard}
                  onClick={() => setDropMode((m) => (m === 'paste' ? null : 'paste'))}
                  title="Pulsa y haz clic en el compás donde quieras pegar"
                >
                  <ClipboardPaste size={13} /> Pegar en…
                </button>
                <button
                  type="button"
                  className="side-act-btn is-danger"
                  disabled={selectedRangeNotes.length === 0}
                  onClick={() => void clearSelectedRange()}
                  title="Borrar las notas del fragmento seleccionado (Supr)"
                >
                  <Trash2 size={13} /> Borrar
                </button>
              </div>

              {clipboard && (
                <div className="side-clipboard-box">
                  <div className="side-clipboard-top">
                    <span>Copiado · {clipboard.sourceLabel}</span>
                    <small>{clipboard.notes.length} n.</small>
                  </div>
                  <div className="side-clipboard-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pasteClipboardAtBar(safeStartBar)}>
                      Pegar en comp. {safeStartBar}
                    </button>
                    <label className="side-check-mini" title="Si está marcado reemplaza las notas existentes en destino">
                      <input type="checkbox" checked={pasteReplace} onChange={(e) => setPasteReplace(e.target.checked)} />
                      <span>Reempl.</span>
                    </label>
                  </div>
                </div>
              )}

              <button
                type="button"
                className={`btn btn-sm btn-block ${workspace.ui.loopEnabled ? 'btn-primary' : 'btn-quiet'}`}
                aria-pressed={workspace.ui.loopEnabled}
                onClick={() => void studio.toggleLoop()}
                title="Repetir el fragmento seleccionado en bucle"
                data-testid="score-loop-range"
              >
                <Repeat2 size={13} /> {workspace.ui.loopEnabled ? `Bucle activo · comp. ${safeStartBar}–${safeEndBar}` : 'Repetir este trozo en bucle'}
              </button>

              <button
                type="button"
                className="side-more-toggle"
                aria-expanded={showMoreTools}
                onClick={() => setShowMoreTools((v) => !v)}
              >
                <span>Más opciones</span>
                <ChevronDown size={13} className={showMoreTools ? 'is-open' : ''} />
              </button>

              {showMoreTools && (
                <div className="side-more-panel">
                  <div className="side-range-row">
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
                    <span className="side-range-dash">—</span>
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
                  </div>

                  <label className="side-check-row">
                    <input type="checkbox" checked={punchReplace} onChange={(e) => setPunchReplace(e.target.checked)} />
                    <span>Reemplazar notas al regrabar</span>
                  </label>

                  <div className="side-action-grid">
                    <button
                      type="button"
                      className={`side-act-btn ${dropMode === 'move' ? 'is-active' : ''}`}
                      disabled={selectedRangeNotes.length === 0}
                      onClick={() => setDropMode((m) => (m === 'move' ? null : 'move'))}
                    >
                      <MoveRight size={13} /> Mover a…
                    </button>
                    <button type="button" className="side-act-btn" onClick={() => void duplicateSelectedRange()}>
                      <CopyPlus size={13} /> Duplicar
                    </button>
                    <button
                      type="button"
                      className="side-act-btn"
                      disabled={safeStartBar <= 1 || selectedRangeNotes.length === 0}
                      onClick={() => void moveSelectedRangeToBar(safeStartBar - 1)}
                    >
                      <ArrowLeft size={13} /> −1 comp.
                    </button>
                    <button
                      type="button"
                      className="side-act-btn"
                      disabled={selectedRangeNotes.length === 0}
                      onClick={() => void moveSelectedRangeToBar(safeStartBar + 1)}
                    >
                      +1 comp. <ArrowRight size={13} />
                    </button>
                  </div>

                  <div className="side-transpose-row" role="group" aria-label="Transponer trozo">
                    <button type="button" className="side-mini-btn" onClick={() => void transposeSelectedRange(-12)}>−8va</button>
                    <button type="button" className="side-mini-btn" onClick={() => void transposeSelectedRange(-1)}>−1</button>
                    <button type="button" className="side-mini-btn" onClick={() => void transposeSelectedRange(1)}>+1</button>
                    <button type="button" className="side-mini-btn" onClick={() => void transposeSelectedRange(12)}>+8va</button>
                  </div>

                  <div className="side-lines-bar" role="group" aria-label="Líneas por página">
                    <span>Líneas</span>
                    <div>
                      {LINE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          className={visibleLines === opt.value ? 'is-active' : ''}
                          onClick={() => {
                            setPageRow(0);
                            void dispatch({ type: 'ui.set', patch: { scoreVisibleLines: opt.value } });
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="side-action-grid">
                    <button
                      type="button"
                      className={`side-act-btn ${multiTrack ? 'is-active' : ''}`}
                      onClick={() => void dispatch({ type: 'ui.set', patch: { scoreMultiTrack: !multiTrack } })}
                    >
                      <Layers size={13} /> {multiTrack ? `Capas (${song.tracks.length})` : 'Ver capas'}
                    </button>
                    <button type="button" className="side-act-btn" onClick={() => void saveRangeAsLoopBlock()}>
                      <Blocks size={13} /> Guardar bloque
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* 2. Editar a mano */}
            <section className="side-section">
              <div className="side-section-head">
                <span className="eyebrow">EDITAR A MANO</span>
                <span className="side-hint">V · B · E</span>
              </div>
              <div className="side-tool-grid" role="group" aria-label="Herramienta de edición">
                <button type="button" className={`side-tool-btn ${tool === 'select' ? 'is-active' : ''}`} aria-pressed={tool === 'select'} onClick={() => setTool('select')}>
                  <MousePointer2 size={15} />
                  <span>Elegir</span>
                </button>
                <button type="button" className={`side-tool-btn ${tool === 'pencil' ? 'is-active' : ''}`} aria-pressed={tool === 'pencil'} onClick={() => setTool('pencil')}>
                  <Pencil size={15} />
                  <span>Lápiz</span>
                </button>
                <button type="button" className={`side-tool-btn ${tool === 'erase' ? 'is-active' : ''}`} aria-pressed={tool === 'erase'} onClick={() => setTool('erase')}>
                  <Eraser size={15} />
                  <span>Borrar</span>
                </button>
              </div>

              {tool === 'pencil' && (
                <>
                  <div className="side-dur-row" role="group" aria-label="Figura de nota">
                    {DURATION_OPTIONS.map((option, i) => (
                      <button
                        key={option.beats}
                        type="button"
                        className={`side-dur-btn ${durationBeats === option.beats ? 'is-active' : ''}`}
                        aria-pressed={durationBeats === option.beats}
                        aria-label={`${option.label} (${option.short})`}
                        title={`${option.label} · tecla ${i + 1}`}
                        onClick={() => setDurationBeats(option.beats)}
                      >
                        {option.short}
                      </button>
                    ))}
                  </div>
                  <label className="side-inline-select">
                    <span>Rejilla</span>
                    <span className="select-wrap">
                      <select value={editSnap} onChange={(e) => setEditSnap(e.target.value as EditSnap)} aria-label="Rejilla de edición">
                        {SNAP_OPTIONS.map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                      <ChevronDown size={12} aria-hidden="true" />
                    </span>
                  </label>
                </>
              )}
            </section>

            {/* 3. Nota seleccionada o Pista y sonido */}
            {selectedNote ? (
              <section className="side-section inspector-note">
                <div className="inspector-head">
                  <div>
                    <div className="eyebrow">NOTA SELECCIONADA</div>
                    <div className="inspector-note-name">{midiToName(selectedNote.pitch, preferFlats)}</div>
                  </div>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm icon-btn-danger"
                    aria-label="Eliminar nota seleccionada"
                    title="Eliminar nota (Supr)"
                    onClick={() => void deleteNoteById(selectedNote.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                <div className="inspector-pitch-row">
                  <button type="button" className="btn btn-secondary btn-sm" aria-label="Bajar un semitono" onClick={() => void updateNote(selectedNote.id, { pitch: clamp(selectedNote.pitch - 1, 0, 127) })}>
                    −1
                  </button>
                  <span className="inspector-pitch-midi">MIDI {selectedNote.pitch}</span>
                  <button type="button" className="btn btn-secondary btn-sm" aria-label="Subir un semitono" onClick={() => void updateNote(selectedNote.id, { pitch: clamp(selectedNote.pitch + 1, 0, 127) })}>
                    +1
                  </button>
                </div>
                <div className="inspector-fields">
                  <div className="field">
                    <span>Intensidad</span>
                    <div className="velocity-row">
                      <input
                        type="range"
                        min={1}
                        max={127}
                        step={1}
                        value={selectedNote.velocity}
                        onChange={(event) => void updateNote(selectedNote.id, { velocity: Number(event.target.value) })}
                        aria-label="Velocity de la nota"
                      />
                      <strong>{selectedNote.velocity}</strong>
                    </div>
                  </div>
                  <div className="inspector-pos">
                    <div>
                      <span>POSICIÓN</span>
                      <strong>{formatBarBeat(selectedNote.startBeat, song.timeSignature)}</strong>
                    </div>
                    <div>
                      <span>DURACIÓN</span>
                      <strong>{durationLabel(selectedNote.durationBeats)}</strong>
                    </div>
                  </div>
                  <div className="side-num-pair">
                    <InspectorNumber
                      label="Inicio"
                      value={selectedNote.startBeat}
                      min={0}
                      max={16384}
                      step={snapBeats}
                      onCommit={(value) => void updateNote(selectedNote.id, { startBeat: quantize(value, snapBeats, 'round') })}
                    />
                    <InspectorNumber
                      label="Duración"
                      value={selectedNote.durationBeats}
                      min={snapBeats}
                      max={1024}
                      step={snapBeats}
                      onCommit={(value) => void updateNote(selectedNote.id, { durationBeats: quantize(value, snapBeats, 'round') || snapBeats })}
                    />
                  </div>
                </div>
              </section>
            ) : (
              <section className="side-section inspector-track">
                <div className="inspector-head">
                  <div>
                    <div className="eyebrow">PISTA Y SONIDO</div>
                    <InlineText value={track.name} ariaLabel="Nombre de la pista" onCommit={(name) => void updateTrack({ name })} />
                  </div>
                  <span className="color-dot color-dot-large" style={{ background: track.color }} />
                </div>
                <div className="side-instrument-pill">
                  <div>
                    <strong>{instrument.name}</strong>
                    <small>{instrument.section ?? instrument.category}</small>
                  </div>
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={() => void dispatch({ type: 'ui.set', patch: { view: 'instruments' } })}
                    title="Cambiar instrumento o esculpir timbre"
                  >
                    <SlidersHorizontal size={13} />
                  </button>
                </div>
                <div className="clef-switch" role="group" aria-label="Clave de la pista">
                  <button type="button" aria-label="Clave de Sol" className={track.clef === 'treble' ? 'is-active' : ''} aria-pressed={track.clef === 'treble'} onClick={() => void updateTrack({ clef: 'treble' })}>
                    𝄞 Sol
                  </button>
                  <button type="button" aria-label="Clave de Fa" className={track.clef === 'bass' ? 'is-active' : ''} aria-pressed={track.clef === 'bass'} onClick={() => void updateTrack({ clef: 'bass' })}>
                    𝄢 Fa
                  </button>
                </div>
                <button type="button" className="btn btn-secondary btn-sm btn-block" onClick={() => void addChordLayerBelow()}>
                  <Plus size={13} /> Añadir acordes debajo
                </button>
                <label className="field">
                  <span>Efecto</span>
                  <span className="select-wrap">
                    <select
                      value={track.fxPresetId ?? ''}
                      onChange={(e) => void updateTrack({ fxPresetId: e.target.value || null })}
                      aria-label="Efecto de biblioteca para la pista"
                    >
                      <option value="">Sin efecto (directo)</option>
                      {FX_LIBRARY.map((fx) => (
                        <option key={fx.id} value={fx.id}>
                          {fx.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={13} aria-hidden="true" />
                  </span>
                </label>
                <button
                  type="button"
                  className="btn btn-quiet btn-sm btn-block"
                  onClick={() => openModal({ type: 'song-settings', songId: song.id })}
                >
                  Compás {song.timeSignature.numerator}/{song.timeSignature.denominator} · {song.bpm} BPM
                </button>
              </section>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function labelForTool(tool: ScoreTool): string {
  return tool === 'pencil' ? 'Lápiz · clic en pentagrama para escribir' : tool === 'erase' ? 'Borrador · clic en nota para borrar' : 'Selección · haz clic y arrastra sobre los pentagramas';
}
