import { useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { midiToName } from '../../shared/music';
import { studio, useStudioSelector } from '../state/studio';
import { useApp } from '../state/AppContext';
import { activeSong } from '../lib/selectors';

const WHITE_PCS = new Set([0, 2, 4, 5, 7, 9, 11]);
const PC_LABELS: Record<number, string> = { 0: 'A', 1: 'W', 2: 'S', 3: 'E', 4: 'D', 5: 'F', 6: 'T', 7: 'G', 8: 'Y', 9: 'H', 10: 'U', 11: 'J' };

interface PianoKeyboardProps {
  minPitch?: number;
  maxPitch?: number;
  compact?: boolean;
  className?: string;
}

export function PianoKeyboard({ minPitch = 48, maxPitch = 84, compact = false, className = '' }: PianoKeyboardProps) {
  const { workspace } = useApp();
  const activeNotes = useStudioSelector((snapshot) => snapshot.activeNotes);
  const pointerPitches = useRef(new Map<number, number>());
  const keyboardPitches = useRef(new Set<number>());
  const active = useMemo(() => new Set(activeNotes.map((n) => n.pitch)), [activeNotes]);
  const settings = workspace.settings;

  const { whites, blacks, whiteCount } = useMemo(() => {
    const whiteList: number[] = [];
    const blackList: number[] = [];
    for (let p = minPitch; p <= maxPitch; p++) {
      if (WHITE_PCS.has(p % 12)) whiteList.push(p);
      else blackList.push(p);
    }
    return { whites: whiteList, blacks: blackList, whiteCount: whiteList.length };
  }, [minPitch, maxPitch]);

  const whiteIndex = useMemo(() => new Map(whites.map((p, i) => [p, i])), [whites]);
  const basePitch = (settings.inputOctave + 1) * 12;
  const whiteWidth = 100 / whiteCount;
  const blackWidth = whiteWidth * 0.62;

  useEffect(() => {
    return () => {
      pointerPitches.current.clear();
      studio.releaseMouseNotes();
      for (const pitch of keyboardPitches.current) studio.noteOff(pitch, 'pc');
      keyboardPitches.current.clear();
    };
  }, []);

  const preferFlats = (activeSong(workspace)?.keySignature.fifths ?? 0) < 0;

  const press = (event: ReactPointerEvent<HTMLButtonElement>, pitch: number) => {
    if (event.button !== 0) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // El puntero puede haberse liberado antes de capturar.
    }
    pointerPitches.current.set(event.pointerId, pitch);
    studio.noteOn(pitch, 96, 'mouse');
  };

  const release = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const pitch = pointerPitches.current.get(event.pointerId);
    if (pitch === undefined) return;
    pointerPitches.current.delete(event.pointerId);
    studio.noteOff(pitch, 'mouse');
  };

  // Las teclas del piano son botones reales: Enter y Espacio también hacen sonar la nota.
  const pressWithKeyboard = (event: ReactKeyboardEvent<HTMLButtonElement>, pitch: number) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || keyboardPitches.current.has(pitch)) return;
    keyboardPitches.current.add(pitch);
    studio.noteOn(pitch, 96, 'pc');
  };

  const releaseWithKeyboard = (event: ReactKeyboardEvent<HTMLButtonElement>, pitch: number) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (!keyboardPitches.current.delete(pitch)) return;
    studio.noteOff(pitch, 'pc');
  };

  const releaseKeyboardOnBlur = (pitch: number) => {
    if (!keyboardPitches.current.delete(pitch)) return;
    studio.noteOff(pitch, 'pc');
  };

  const midiLabel = (pitch: number) => midiToName(pitch, preferFlats);
  const pcLabel = (pitch: number): string | null => {
    if (!settings.computerKeyboard) return null;
    const rel = pitch - basePitch;
    if (rel < 0 || rel > 23) return null;
    return PC_LABELS[rel % 12] ?? null;
  };

  return (
    <div className={`piano-wrap ${compact ? 'piano-compact' : ''} ${className}`} role="group" aria-label="Teclado de piano interactivo">
      <div className="piano-keys" style={{ ['--white-count' as string]: whiteCount }}>
        {whites.map((pitch) => {
          const isC = pitch % 12 === 0;
          const label = pcLabel(pitch);
          const isActive = active.has(pitch);
          return (
            <button
              key={pitch}
              type="button"
              className={`piano-white ${isActive ? 'is-active' : ''}`}
              aria-label={`${midiLabel(pitch)}${isActive ? ', sonando' : ''}`}
              data-pitch={pitch}
              data-testid={`piano-key-${pitch}`}
              onPointerDown={(event) => press(event, pitch)}
              onPointerUp={release}
              onPointerCancel={release}
              onLostPointerCapture={release}
              onKeyDown={(event) => pressWithKeyboard(event, pitch)}
              onKeyUp={(event) => releaseWithKeyboard(event, pitch)}
              onBlur={() => releaseKeyboardOnBlur(pitch)}
              onContextMenu={(event) => event.preventDefault()}
            >
              {isC && <span className="piano-c-label">{midiLabel(pitch)}</span>}
              {label && <span className="piano-pc-label">{label}</span>}
            </button>
          );
        })}
        {blacks.map((pitch) => {
          const before = whiteIndex.get(pitch - 1);
          const boundary = before === undefined ? 0 : before + 1;
          const label = pcLabel(pitch);
          const isActive = active.has(pitch);
          return (
            <button
              key={pitch}
              type="button"
              className={`piano-black ${isActive ? 'is-active' : ''}`}
              style={{ left: `${boundary * whiteWidth}%`, width: `${blackWidth}%` }}
              aria-label={`${midiLabel(pitch)}${isActive ? ', sonando' : ''}`}
              data-pitch={pitch}
              data-testid={`piano-key-${pitch}`}
              onPointerDown={(event) => press(event, pitch)}
              onPointerUp={release}
              onPointerCancel={release}
              onLostPointerCapture={release}
              onKeyDown={(event) => pressWithKeyboard(event, pitch)}
              onKeyUp={(event) => releaseWithKeyboard(event, pitch)}
              onBlur={() => releaseKeyboardOnBlur(pitch)}
              onContextMenu={(event) => event.preventDefault()}
            >
              {label && <span className="piano-pc-label piano-pc-label-black">{label}</span>}
            </button>
          );
        })}
      </div>
      <div className="piano-footnote">
        <span>
          <i className="footnote-dot" /> Teclado del PC: <kbd>A</kbd> <kbd>W</kbd> <kbd>S</kbd> <kbd>E</kbd> <kbd>D</kbd> · octava C{settings.inputOctave}
        </span>
        <span>Ratón: mantén pulsada una tecla</span>
      </div>
    </div>
  );
}
