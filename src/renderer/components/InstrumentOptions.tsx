import type { Instrument } from '../../shared/types';
import { instrumentsByFamily } from '../../shared/factory';

/**
 * Opciones de instrumento agrupadas por familia en `<optgroup>`.
 * Se usa en los diálogos de proyecto, canción y pista para que la lista sea navegable.
 */
export function InstrumentOptions({
  instruments,
  excludeIds = [],
}: {
  instruments: Instrument[];
  excludeIds?: string[];
}) {
  const groups = instrumentsByFamily(instruments)
    .map((group) => ({
      ...group,
      instruments: group.instruments.filter((instrument) => !excludeIds.includes(instrument.id)),
    }))
    .filter((group) => group.instruments.length > 0);

  return (
    <>
      {groups.map((group) => (
        <optgroup key={group.category} label={group.category}>
          {group.instruments.map((instrument) => (
            <option key={instrument.id} value={instrument.id}>
              {instrument.name}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}
