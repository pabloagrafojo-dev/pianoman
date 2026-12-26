import type { Instrument } from '../../shared/types';
import { audioQuality } from '../../shared/ensemble';

/** Nivel de calidad de audio de un sonido: cinco barras y su nombre. */
export function QualityBadge({ instrument, compact = false }: { instrument: Instrument | null | undefined; compact?: boolean }) {
  const quality = audioQuality(instrument);
  return (
    <span
      className={`q-badge q-${quality.tier}${compact ? ' is-compact' : ''}`}
      title={`Calidad de audio: ${quality.label} (${quality.level}/5). ${quality.detail}`}
      aria-label={`Calidad de audio ${quality.label}, nivel ${quality.level} de 5`}
    >
      <span className="q-bars" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <i key={n} className={n <= quality.level ? 'is-on' : ''} />
        ))}
      </span>
      {!compact && <span className="q-label">{quality.label}</span>}
    </span>
  );
}

/** Texto de nivel para usar dentro de un `<option>`. */
export function qualityMarks(instrument: Instrument): string {
  const level = audioQuality(instrument).level;
  return `${'●'.repeat(level)}${'○'.repeat(5 - level)}`;
}
