import { ChevronDown, Download, Usb } from 'lucide-react';
import { keyShortName, timeSignatureName } from '../../shared/music';
import { useApp } from '../state/AppContext';
import { studio, useStudioSelector } from '../state/studio';
import { activeProject, activeSong, activeTrack } from '../lib/selectors';

export function TopBar() {
  const { workspace, dispatch, openModal, toast } = useApp();
  const midi = useStudioSelector(
    (snapshot) => ({ connected: snapshot.midiConnected, error: snapshot.midiError, name: snapshot.midiDeviceName }),
    (a, b) => a.connected === b.connected && a.error === b.error && a.name === b.name,
  );
  const project = activeProject(workspace);
  const song = activeSong(workspace);
  const track = activeTrack(workspace);
  if (!project || !song) return <header className="topbar" aria-label="Contexto actual" />;

  const switchSong = async (songId: string) => {
    if (songId === song.id) return;
    await studio.stop();
    try {
      const result = await dispatch({ type: 'ui.set', patch: { activeSongId: songId } });
      if (!result.ok) toast(result.error ?? 'No se pudo cambiar de canción.', 'error');
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const goHub = async () => {
    await studio.stop();
    await dispatch({ type: 'ui.set', patch: { view: 'hub' } });
  };

  return (
    <header className="topbar" aria-label="Contexto actual">
      <div className="topbar-context">
        <div className="topbar-project">
          <span className="dock-label">PROYECTO</span>
          <button
            type="button"
            className="topbar-project-name"
            title="Volver a la selección de proyectos"
            onClick={() => void goHub()}
          >
            {project.name}
          </button>
        </div>
        <span className="topbar-slash" aria-hidden="true">/</span>
        <label className="topbar-song-select">
          <span className="dock-label">CANCIÓN</span>
          <span className="topbar-select-wrap">
            <select
              aria-label="Canción activa"
              value={song.id}
              onChange={(event) => void switchSong(event.target.value)}
              data-testid="song-select"
            >
              {project.songs.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </span>
        </label>
        <div className="topbar-meta" aria-label="Datos de la canción">
          <span>{timeSignatureName(song.timeSignature)}</span>
          <i aria-hidden="true" />
          <span>{keyShortName(song.keySignature)}</span>
          <i aria-hidden="true" />
          <span>{song.bpm} BPM</span>
          {track && (
            <>
              <i aria-hidden="true" />
              <span className="topbar-track">
                <span className="color-dot" style={{ background: track.color }} />
                {track.name}
              </span>
            </>
          )}
        </div>
      </div>
      <div className="topbar-actions">
        <button
          type="button"
              className={`midi-chip ${midi.connected ? 'is-on' : midi.error ? 'is-error' : ''}`}
          onClick={() => openModal({ type: 'settings', tab: 'midi' })}
              title={midi.error ?? 'Gestionar teclado MIDI'}
        >
          <Usb size={15} />
                <span>{midi.connected ? midi.name ?? 'MIDI' : 'Conectar MIDI'}</span>
                <span className={`status-dot ${midi.connected ? 'ok' : midi.error ? 'err' : 'idle'}`} />
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openModal({ type: 'export' })}>
          <Download size={15} /> Exportar
        </button>
      </div>
    </header>
  );
}
