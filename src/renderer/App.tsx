import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type {
  BootstrapPayload,
  Command,
  CommandResult,
  McpStatus,
  Workspace,
} from '../shared/types';
import { uid } from '../shared/music';
import { AppContext, type AppModal, type AppContextValue, type ToastKind } from './state/AppContext';
import { studio } from './state/studio';
import { TitleBar } from './components/TitleBar';
import { Toasts, type ToastItem } from './components/Toasts';
import { ProjectHub } from './components/ProjectHub';
import { Rail } from './components/Rail';
import { TopBar } from './components/TopBar';
import { TransportDock } from './components/TransportDock';
import { StudioView } from './components/StudioView';
import { OrchestraView } from './components/OrchestraView';
import { EnsembleDialog } from './components/EnsembleDialog';
import { ScoreView } from './components/ScoreView';
import { ArrangerView } from './components/ArrangerView';
import { ConductorView } from './components/ConductorView';
import { InstrumentsView } from './components/InstrumentsView';
import { MixerView } from './components/MixerView';
import { ProjectDialog } from './components/ProjectDialog';
import { SongDialog } from './components/SongDialog';
import { TrackDialog } from './components/TrackDialog';
import { ConfirmDialog } from './components/ConfirmDialog';
import { SettingsModal } from './components/SettingsModal';
import { CatalogModal } from './components/CatalogModal';
import { ExportModal } from './components/ExportModal';

interface FatalState {
  message: string;
}

export function App() {
  const [boot, setBoot] = useState<BootstrapPayload | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [mcpStatus, setMcpStatus] = useState<McpStatus | null>(null);
  const [modal, setModal] = useState<AppModal | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [fatal, setFatal] = useState<FatalState | null>(null);
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const workspaceRef = useRef<Workspace | null>(null);
  const toastTimers = useRef(new Map<string, number>());

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id));
    const timer = toastTimers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimers.current.delete(id);
    }
  }, []);

  const toast = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      const id = uid('toast');
      setToasts((current) => [...current.slice(-3), { id, message, kind }]);
      const timer = window.setTimeout(() => {
        setToasts((current) => current.filter((t) => t.id !== id));
        toastTimers.current.delete(id);
      }, kind === 'error' ? 7000 : 4400);
      toastTimers.current.set(id, timer);
    },
    [],
  );

  useEffect(() => {
    let alive = true;
    const unsubs: Array<() => void> = [];

    unsubs.push(
      window.pianoMan.onWorkspaceChanged((next) => {
        if (!alive) return;
        workspaceRef.current = next;
        setWorkspace(next);
        studio.attachWorkspace(next);
      }),
    );
    unsubs.push(
      window.pianoMan.onMcpStatus((status) => {
        if (!alive) return;
        setMcpStatus(status);
      }),
    );
    unsubs.push(
      studio.onError((message) => {
        if (!alive) return;
        toast(message, 'error');
      }),
    );
    unsubs.push(
      window.pianoMan.onPersistenceError((message) => {
        if (!alive) return;
        setPersistenceError(message);
        if (message) toast(`No se pudieron guardar los últimos cambios: ${message}. Se reintentará automáticamente.`, 'error');
      }),
    );

    window.pianoMan
      .bootstrap()
      .then((payload) => {
        if (!alive) return;
        const current = workspaceRef.current ?? payload.workspace;
        workspaceRef.current = current;
        setBoot(payload);
        setWorkspace(current);
        setMcpStatus(payload.mcp);
        if (payload.persistenceError) setPersistenceError(payload.persistenceError);
        studio.attachWorkspace(current, true);
        void studio.warmup();
        void studio.initMidi(current.settings.midiInputId, current.settings.autoConnectMidi);
        if (payload.notice) toast(payload.notice, 'info');
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setFatal({ message: error instanceof Error ? error.message : String(error) });
      });

    return () => {
      alive = false;
      for (const unsubscribe of unsubs) unsubscribe();
    };
  }, [toast]);

  useEffect(() => {
    return () => {
      for (const timer of toastTimers.current.values()) window.clearTimeout(timer);
      toastTimers.current.clear();
    };
  }, []);

  const settings = workspace?.settings;
  useEffect(() => {
    if (!settings) return;
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      root.dataset.theme = settings.theme === 'system' ? (media.matches ? 'dark' : 'light') : settings.theme;
      root.dataset.accent = settings.accent;
      root.dataset.glass = String(settings.glass);
      root.dataset.reduceMotion = String(settings.reducedMotion);
    };
    apply();
    if (settings.theme === 'system') {
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
    return undefined;
  }, [settings?.theme, settings?.accent, settings?.glass, settings?.reducedMotion]);

  const view = workspace?.ui.view ?? 'hub';
  useEffect(() => {
    studio.setShortcutsEnabled(!modal && view !== 'hub');
  }, [modal, view]);

  useEffect(() => {
    document.querySelector('.view-scroll')?.scrollTo({ top: 0 });
  }, [view]);

  const dispatch = useCallback(
    async (command: Command): Promise<CommandResult> => {
      try {
        const result = await window.pianoMan.command(command);
        if (!result.ok) toast(result.error ?? 'La operación no se pudo completar.', 'error');
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        toast(message, 'error');
        return { ok: false, error: message };
      }
    },
    [toast],
  );

  const importMidiInto = useCallback(
    async (projectId: string) => {
      try {
        const result = await window.pianoMan.importMidiFile(projectId);
        if (result.canceled) return;
        if (result.error) {
          toast(result.error, 'error');
          return;
        }
        if (result.warnings?.[0]) toast(result.warnings[0], 'info');
        toast(
          `«${result.title ?? 'MIDI'}» importada · ${result.trackCount ?? 0} pistas · ${result.noteCount ?? 0} notas.`,
          'success',
        );
      } catch (error) {
        toast(`No se pudo importar el MIDI: ${error instanceof Error ? error.message : String(error)}`, 'error');
      }
    },
    [toast],
  );

  const openModal = useCallback((next: AppModal) => setModal(next), []);
  const closeModal = useCallback(() => setModal(null), []);

  const contextValue = useMemo<AppContextValue | null>(() => {
    if (!workspace || !boot || !mcpStatus) return null;
    return {
      workspace,
      boot,
      mcpStatus,
      dispatch,
      toast,
      openModal,
      closeModal,
      importMidiInto,
    };
  }, [workspace, boot, mcpStatus, dispatch, toast, openModal, closeModal, importMidiInto]);

  if (fatal) {
    return (
      <div className="app-frame">
        <TitleBar />
        <div className="splash splash-error">
          <div className="brand-mark brand-mark-large" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <h1>No se pudo abrir PianoMan</h1>
          <p>{fatal.message}</p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  if (!contextValue) {
    return (
      <div className="app-frame">
        <TitleBar />
        <div className="splash">
          <div className="brand-mark brand-mark-large" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
          <div className="splash-word">PianoMan</div>
          <div className="splash-caption">Afinando el estudio…</div>
          <div className="splash-line" />
        </div>
      </div>
    );
  }

  const renderModal = () => {
    if (!modal) return null;
    switch (modal.type) {
      case 'new-project':
        return <ProjectDialog mode="new" onClose={closeModal} />;
      case 'edit-project':
        return <ProjectDialog mode="edit" projectId={modal.projectId} onClose={closeModal} />;
      case 'delete-project':
        return (
          <ConfirmDialog
            title="¿Eliminar este proyecto?"
            description="Se borrarán todas sus canciones, pistas, partituras y el guion. Esta acción no se puede deshacer."
            confirmLabel="Eliminar proyecto"
            onClose={closeModal}
            onConfirm={async () => {
              await dispatch({ type: 'project.delete', id: modal.projectId });
            }}
          />
        );
      case 'new-song':
        return <SongDialog mode="new" onClose={closeModal} />;
      case 'song-settings':
        return <SongDialog mode="edit" songId={modal.songId} onClose={closeModal} />;
      case 'delete-song':
        return (
          <ConfirmDialog
            title="¿Eliminar esta canción?"
            description="La canción, sus pistas y sus notas desaparecerán del proyecto. El resto de canciones se conservará."
            confirmLabel="Eliminar canción"
            onClose={closeModal}
            onConfirm={async () => {
              await dispatch({ type: 'song.delete', projectId: contextValue.workspace.ui.activeProjectId ?? '', songId: modal.songId });
            }}
          />
        );
      case 'new-track':
        return <TrackDialog onClose={closeModal} />;
      case 'ensemble':
        return <EnsembleDialog focusSection={modal.section} onClose={closeModal} />;
      case 'settings':
        return <SettingsModal initialTab={modal.tab} onClose={closeModal} />;
      case 'catalog':
        return <CatalogModal onClose={closeModal} />;
      case 'export':
        return <ExportModal onClose={closeModal} />;
      default:
        return null;
    }
  };

  return (
    <AppContext.Provider value={contextValue}>
      <div className="app-frame" data-view={view}>
        <TitleBar />
        {persistenceError && (
          <div className="persistence-banner" role="alert">
            <TriangleAlert size={16} aria-hidden="true" />
            <span>
              <strong>No se pudieron guardar los últimos cambios:</strong> {persistenceError}. Se reintentará automáticamente; no cierres PianoMan hasta que desaparezca este aviso.
            </span>
          </div>
        )}
        <div className="app-body">
          {view === 'hub' ? (
            <ProjectHub />
          ) : (
            <div className="workspace-shell">
              <Rail />
              <div className="workspace-column">
                <TopBar />
                <main className={`view-scroll${view === 'arranger' ? ' view-scroll--arranger' : ''}`} id="main-content" tabIndex={-1}>
                  {view === 'orchestra' && <OrchestraView />}
                  {view === 'studio' && <StudioView />}
                  {view === 'score' && <ScoreView />}
                  {view === 'arranger' && <ArrangerView />}
                  {view === 'conductor' && <ConductorView />}
                  {view === 'instruments' && <InstrumentsView />}
                  {view === 'mix' && <MixerView />}
                </main>
                <TransportDock />
              </div>
            </div>
          )}
        </div>
        {renderModal()}
        <Toasts toasts={toasts} onDismiss={dismissToast} />
      </div>
    </AppContext.Provider>
  );
}
