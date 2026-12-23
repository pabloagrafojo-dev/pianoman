import { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';

export function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    return window.pianoMan.onWindowState((state) => setMaximized(state.maximized));
  }, []);

  return (
    <header className="titlebar" onDoubleClick={() => window.pianoMan.windowToggleMaximize()}>
      <div className="titlebar-mark" aria-hidden="true">
        <span className="titlebar-dot" />
        <span className="titlebar-app">PianoMan</span>
        <span className="titlebar-sub">Aero Studio</span>
      </div>
      <div className="titlebar-title">Estudio MIDI · partituras · dirección</div>
      <div className="window-controls">
        <button type="button" className="window-btn" aria-label="Minimizar" onClick={() => window.pianoMan.windowMinimize()}>
          <Minus size={15} />
        </button>
        <button
          type="button"
          className="window-btn"
          aria-label={maximized ? 'Restaurar ventana' : 'Maximizar'}
          onClick={() => window.pianoMan.windowToggleMaximize()}
        >
          {maximized ? <Copy size={13} /> : <Square size={12} />}
        </button>
        <button type="button" className="window-btn window-btn-close" aria-label="Cerrar" onClick={() => window.pianoMan.windowClose()}>
          <X size={16} />
        </button>
      </div>
    </header>
  );
}
