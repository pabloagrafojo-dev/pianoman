import { useEffect, useRef } from 'react';
import { studio } from '../state/studio';

interface MeterProps {
  vertical?: boolean;
  compact?: boolean;
  className?: string;
  label?: string;
}

/** Medidor funcional (rAF) que actualiza el DOM sin re-renderizar React. */
export function Meter({ vertical = false, compact = false, className = '', label = 'Nivel de salida' }: MeterProps) {
  const leftRef = useRef<HTMLSpanElement>(null);
  const rightRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let alive = true;
    let last = 0;
    const tick = (time: number) => {
      if (!alive) return;
      if (time - last > 34) {
        last = time;
        const [left, right] = studio.getMeters();
        if (leftRef.current) leftRef.current.style.transform = vertical ? `scaleY(${Math.max(0.015, left)})` : `scaleX(${Math.max(0.015, left)})`;
        if (rightRef.current) rightRef.current.style.transform = vertical ? `scaleY(${Math.max(0.015, right)})` : `scaleX(${Math.max(0.015, right)})`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, [vertical]);

  return (
    <span
      className={`meter ${vertical ? 'meter-vertical' : 'meter-horizontal'} ${compact ? 'meter-compact' : ''} ${className}`}
      role="img"
      aria-label={label}
    >
      <span className="meter-track">
        <span ref={leftRef} className="meter-fill meter-fill-l" />
      </span>
      <span className="meter-track">
        <span ref={rightRef} className="meter-fill meter-fill-r" />
      </span>
    </span>
  );
}
