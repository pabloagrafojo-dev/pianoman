import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  CloudDownload,
  Database,
  Download,
  ExternalLink,
  HardDriveDownload,
  Link2,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CatalogItem } from '../../shared/types';
import { useApp } from '../state/AppContext';
import { Modal } from './Modal';

interface DownloadProgress {
  id: string;
  received: number;
  total: number;
  phase: 'download' | 'extract' | 'import' | 'done' | 'error';
}

function formatMB(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(bytes > 100_000_000 ? 0 : 0)} MB`;
}

function phaseLabel(phase: DownloadProgress['phase']): string {
  switch (phase) {
    case 'download': return 'Descargando SoundFont…';
    case 'extract': return 'Extrayendo el SF2 del ZIP…';
    case 'import': return 'Leyendo presets y añadiéndolos a tu biblioteca…';
    case 'done': return 'Importación completada';
    default: return 'La descarga no se pudo completar';
  }
}

export function CatalogModal({ onClose }: { onClose: () => void }) {
  const { boot, toast } = useApp();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [customUrl, setCustomUrl] = useState('');
  const [urlBusy, setUrlBusy] = useState(false);

  useEffect(() => {
    return window.pianoMan.onCatalogProgress((next) => {
      setProgress((current) => (current && current.id === next.id ? next : current ?? next));
    });
  }, []);

  const importBundledFull = async (item: CatalogItem) => {
    if (busyId) return;
    setBusyId(item.bundled ? 'bundled' : item.id);
    try {
      const result = await window.pianoMan.catalogDownload(item.id);
      if (!result.ok) {
        toast(result.error ?? 'No se pudo añadir el banco.', 'error');
      } else {
        const count = (result.data as { count?: number } | undefined)?.count ?? 0;
        toast(count > 0 ? `${count} presets nuevos añadidos a tu biblioteca.` : 'Ya tenías todos los presets de este banco.', count > 0 ? 'success' : 'info');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const startDownload = async (item: CatalogItem) => {
    if (busyId) return;
    setBusyId(item.id);
    setProgress({ id: item.id, received: 0, total: item.sizeBytes, phase: 'download' });
    try {
      const result = await window.pianoMan.catalogDownload(item.id);
      if (!result.ok) {
        toast(result.error ?? 'La descarga no se pudo completar.', 'error');
      } else {
        const count = (result.data as { count?: number } | undefined)?.count ?? 0;
        toast(count > 0 ? `${item.name}: ${count} instrumentos añadidos.` : `«${item.name}» ya estaba importado; no hay instrumentos nuevos.`, count > 0 ? 'success' : 'info');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusyId(null);
      window.setTimeout(() => setProgress((p) => (p?.id === item.id ? null : p)), 700);
    }
  };

  const cancelDownload = async (id: string) => {
    await window.pianoMan.catalogCancel(id);
    toast('Cancelando descarga…', 'info');
  };

  const submitUrl = async (event: FormEvent) => {
    event.preventDefault();
    if (busyId || urlBusy) return;
    let parsed: URL;
    try {
      parsed = new URL(customUrl.trim());
    } catch {
      toast('Escribe una URL completa que empiece por https:// o http://.', 'error');
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      toast('Solo se admiten enlaces http o https.', 'error');
      return;
    }
    const id = `url-${Date.now().toString(36)}`;
    setUrlBusy(true);
    setBusyId(id);
    setProgress({ id, received: 0, total: 0, phase: 'download' });
    try {
      const result = await window.pianoMan.catalogDownloadUrl(customUrl.trim(), id);
      if (result.ok) {
        const count = (result.data as { count?: number } | undefined)?.count ?? 0;
        toast(count > 0 ? `${count} instrumentos añadidos desde la URL.` : 'Ese SoundFont ya estaba en tu biblioteca.', 'success');
        setCustomUrl('');
      } else {
        toast(result.error ?? 'No se pudo importar desde esa URL.', 'error');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setUrlBusy(false);
      setBusyId(null);
      window.setTimeout(() => setProgress((p) => (p?.id === id ? null : p)), 700);
    }
  };

  const online = boot.catalog.filter((item) => !item.bundled);
  const bundled = boot.catalog.find((item) => item.bundled);

  const progressBlock = (id: string) => {
    if (!progress || progress.id !== id) return null;
    const pct = progress.total > 0 ? Math.min(100, Math.round((progress.received / progress.total) * 100)) : null;
    return (
      <div className="catalog-progress" role="status" aria-live="polite">
        <div className="catalog-progress-head">
          <span>{phaseLabel(progress.phase)}</span>
          <strong>{pct !== null ? `${pct}%` : ''}</strong>
        </div>
        <div className={`progress-track ${pct === null ? 'is-indeterminate' : ''}`}>
          <span style={{ width: pct !== null ? `${pct}%` : '40%' }} />
        </div>
        <div className="catalog-progress-foot">
          <span>
            {progress.total > 0 && progress.phase === 'download'
              ? `${formatMB(progress.received)} de ${formatMB(progress.total)}`
              : progress.phase === 'download'
                ? formatMB(progress.received)
                : progress.phase === 'done'
                  ? 'Los instrumentos ya están disponibles en tu biblioteca.'
                  : 'No cierres PianoMan mientras termina.'}
          </span>
          {(progress.phase === 'download' || progress.phase === 'extract') && (
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => void cancelDownload(id)}>
              <X size={14} /> Cancelar
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <Modal
      title="Más sonidos para tu estudio"
      eyebrow="CATÁLOGO DE INSTRUMENTOS"
      description="Bancos SoundFont públicos y verificados. Se descargan a tu equipo, se importan a la biblioteca y quedan disponibles sin conexión."
      size="lg"
      onClose={onClose}
      testId="catalog-modal"
    >
      <div className="catalog-stack">
        {bundled && (
          <article className="catalog-card catalog-card-bundled">
            <div className="catalog-card-icon"><Database size={24} /></div>
            <div className="catalog-card-copy">
              <div className="catalog-card-topline">
                <span className="catalog-badge"><ShieldCheck size={13} /> INCLUIDO EN PIANOMAN</span>
                <span>{formatMB(bundled.sizeBytes)}</span>
              </div>
              <h3>{bundled.name}</h3>
              <p>{bundled.description}</p>
              <div className="catalog-card-meta">
                <span>{bundled.license}</span>
                <span>{boot.bundledBank.presetCount} presets disponibles</span>
              </div>
              {busyId === bundled.id && !progress ? (
                <div className="catalog-working"><span className="spinner" /> Añadiendo presets…</div>
              ) : (
                <button type="button" className="btn btn-primary btn-sm" disabled={busyId !== null || !boot.bundledBank.available} onClick={() => void importBundledFull(bundled)}>
                  <HardDriveDownload size={15} /> Añadir los {boot.bundledBank.presetCount} presets del banco
                </button>
              )}
            </div>
          </article>
        )}

        {online.map((item) => {
          const active = busyId === item.id;
          return (
            <article key={item.id} className="catalog-card">
              <div className="catalog-card-icon"><CloudDownload size={24} /></div>
              <div className="catalog-card-copy">
                <div className="catalog-card-topline">
                  <span className="catalog-badge is-online"><Download size={13} /> {item.badge}</span>
                  <span>{formatMB(item.sizeBytes)}</span>
                </div>
                <h3>{item.name}</h3>
                <p>{item.description}</p>
                <div className="catalog-card-meta">
                  <span>{item.license}</span>
                  <span>Se guarda en tu carpeta de datos</span>
                </div>
                {active ? (
                  progressBlock(item.id)
                ) : (
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busyId !== null} onClick={() => void startDownload(item)}>
                    <Download size={15} /> Descargar e importar
                  </button>
                )}
              </div>
            </article>
          );
        })}

        <article className="catalog-card catalog-card-url">
          <div className="catalog-card-icon"><Link2 size={24} /></div>
          <div className="catalog-card-copy">
            <div className="catalog-card-topline">
              <span className="catalog-badge"><ExternalLink size={13} /> DESDE CUALQUIER URL</span>
            </div>
            <h3>¿Tienes otro SoundFont en la web?</h3>
            <p>Pega un enlace directo a un archivo <code>.sf2</code> o a un ZIP que lo contenga. Lo descargamos, validamos que sea un SoundFont real y añadimos sus presets.</p>
            {urlBusy && progressBlock(busyId ?? '')}
            <form className="url-import-form" onSubmit={(event) => void submitUrl(event)}>
              <label className="search-field">
                <Link2 size={16} aria-hidden="true" />
                <span className="sr-only">URL directa a un SoundFont</span>
                <input type="url" value={customUrl} placeholder="https://…/mi-banco.sf2" onChange={(event) => setCustomUrl(event.target.value)} disabled={urlBusy} />
              </label>
              <button type="submit" className="btn btn-secondary btn-sm" disabled={!customUrl.trim() || busyId !== null}>
                <Download size={15} /> {urlBusy ? 'Importando…' : 'Importar URL'}
              </button>
            </form>
          </div>
        </article>
      </div>

      <div className="catalog-note">
        <CheckCircle2 size={16} />
        <p>Las descargas se verifican por su cabecera y tamaño. Si algo falla, se eliminan los archivos temporales y tus proyectos no se tocan. Los enlaces pueden depender de servidores externos; si uno no responde, puedes importar el SoundFont manualmente desde la biblioteca.</p>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-quiet" onClick={onClose}>Cerrar</button>
      </div>
    </Modal>
  );
}
