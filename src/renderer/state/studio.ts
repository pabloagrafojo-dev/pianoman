import { StudioController } from '../audio/StudioController';
import { useRef, useSyncExternalStore } from 'react';
import type { LiveSnapshot } from '../../shared/types';

export const studio = new StudioController(window.pianoMan);

/**
 * Suscripción selectiva al snapshot del transporte. Evita que una vista pesada
 * se vuelva a renderizar cuando solo cambia un campo que no utiliza.
 */
export function useStudioSelector<T>(
  selector: (snapshot: LiveSnapshot) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const cache = useRef<{ snapshot: LiveSnapshot; value: T } | null>(null);
  const getSelected = (): T => {
    const current = studio.getSnapshot();
    const cached = cache.current;
    const next = selector(current);
    if (cached && isEqual(cached.value, next)) {
      cached.snapshot = current;
      return cached.value;
    }
    cache.current = { snapshot: current, value: next };
    return next;
  };
  return useSyncExternalStore(studio.subscribe, getSelected, getSelected);
}
