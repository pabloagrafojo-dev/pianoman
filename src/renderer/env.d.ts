import type { PianoManBridge } from '../shared/types';

declare global {
  interface Window {
    pianoMan: PianoManBridge;
  }
}

export {};
