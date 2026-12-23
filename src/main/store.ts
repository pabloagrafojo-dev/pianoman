import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { Command, CommandResult, Workspace } from '../shared/types';
import { applyCommand, asCommandResult, IMMEDIATE_COMMAND_TYPES } from '../shared/commands';
import { normalizeWorkspace } from '../shared/factory';

export interface StorePaths {
  dataDir: string;
  workspace: string;
  backup: string;
}

type ChangeListener = (workspace: Workspace) => void;
type WriteErrorListener = (message: string | null) => void;

export class WorkspaceStore {
  private state: Workspace;
  private readonly paths: StorePaths;
  private readonly listeners = new Set<ChangeListener>();
  private readonly writeErrorListeners = new Set<WriteErrorListener>();
  private saveTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private pendingSave = false;
  private lastWriteError: string | null = null;
  readonly loadNotice: string | null;
  readonly recoveredFromBackup: boolean;

  constructor(dataDir: string, fallbackFactory: () => Workspace) {
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(path.join(dataDir, 'soundfonts'), { recursive: true });
    mkdirSync(path.join(dataDir, 'samples'), { recursive: true });
    mkdirSync(path.join(dataDir, 'audio'), { recursive: true });
    mkdirSync(path.join(dataDir, 'downloads'), { recursive: true });
    this.paths = {
      dataDir,
      workspace: path.join(dataDir, 'workspace.json'),
      backup: path.join(dataDir, 'workspace.backup.json'),
    };
    const loaded = this.load(fallbackFactory);
    this.state = loaded.workspace;
    this.loadNotice = loaded.notice;
    this.recoveredFromBackup = loaded.recovered;
    if (loaded.shouldPersist) {
      // Si venimos de una copia válida, no rotamos el backup con el primario corrupto.
      this.persistNow(loaded.skipBackupRotation);
    }
  }

  private load(fallbackFactory: () => Workspace): {
    workspace: Workspace;
    notice: string | null;
    shouldPersist: boolean;
    recovered: boolean;
    skipBackupRotation: boolean;
  } {
    const tryFile = (file: string): Workspace | null => {
      if (!existsSync(file)) return null;
      try {
        const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
        return normalizeWorkspace(raw);
      } catch (error) {
        console.error(`[store] No se pudo leer ${path.basename(file)}:`, error);
        return null;
      }
    };
    const primary = tryFile(this.paths.workspace);
    if (primary) return { workspace: primary, notice: null, shouldPersist: false, recovered: false, skipBackupRotation: false };
    const backup = tryFile(this.paths.backup);
    if (backup) {
      return {
        workspace: backup,
        notice: 'Se recuperó la copia de seguridad de tus datos.',
        shouldPersist: true,
        recovered: true,
        skipBackupRotation: true,
      };
    }
    const stamp = Date.now();
    let quarantined = false;
    if (existsSync(this.paths.workspace)) {
      try {
        const quarantine = `${this.paths.workspace}.corrupt-${stamp}`;
        copyFileSync(this.paths.workspace, quarantine);
        quarantined = true;
      } catch {
        // La cuarentena es best-effort; nunca debe impedir arrancar con datos nuevos.
      }
    }
    if (existsSync(this.paths.backup)) {
      try {
        copyFileSync(this.paths.backup, `${this.paths.backup}.corrupt-${stamp}`);
        quarantined = true;
      } catch {
        // La cuarentena es best-effort; nunca debe impedir arrancar con datos nuevos.
      }
    }
    return {
      workspace: fallbackFactory(),
      notice: quarantined
        ? 'No se pudo recuperar el espacio de trabajo ni la copia de seguridad. Se guardaron copias en cuarentena junto a los datos y se inició un espacio nuevo.'
        : 'No se pudo recuperar el espacio de trabajo ni la copia de seguridad. Se inició un espacio nuevo.',
      shouldPersist: true,
      recovered: false,
      skipBackupRotation: true,
    };
  }

  getState(): Workspace {
    return this.state;
  }

  onChange(listener: ChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Avisa cuando el guardado falla o se recupera; el renderer muestra un aviso persistente. */
  onWriteError(listener: WriteErrorListener): () => void {
    this.writeErrorListeners.add(listener);
    listener(this.lastWriteError);
    return () => {
      this.writeErrorListeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (error) {
        console.error('[store] listener error', error);
      }
    }
  }

  private setWriteError(message: string | null): void {
    if (this.lastWriteError === message) return;
    this.lastWriteError = message;
    for (const listener of this.writeErrorListeners) {
      try {
        listener(message);
      } catch (error) {
        console.error('[store] write-error listener error', error);
      }
    }
  }

  apply(command: Command): CommandResult {
    const result = applyCommand(this.state, command);
    if (!result.ok) return asCommandResult(result);
    this.state = result.workspace;
    const immediate = IMMEDIATE_COMMAND_TYPES.has(command.type);
    this.scheduleSave(immediate);
    this.emit();
    if (immediate && this.lastWriteError) {
      return {
        ok: false,
        error: `El cambio se aplicó en memoria, pero no se pudo guardar en disco: ${this.lastWriteError}. Se reintentará automáticamente.`,
      };
    }
    return asCommandResult(result);
  }

  /** Mutación confiable para operaciones del proceso principal (importación de bancos, etc.). */
  commit(mutator: (draft: Workspace) => void, immediate = true): Workspace {
    const draft = structuredClone(this.state);
    mutator(draft);
    this.state = draft;
    this.scheduleSave(immediate);
    this.emit();
    return this.state;
  }

  private scheduleSave(immediate: boolean): void {
    this.pendingSave = true;
    if (immediate) {
      this.persistNow();
      return;
    }
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persistNow();
    }, 140);
    this.saveTimer.unref?.();
  }

  flush(): boolean {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.pendingSave) return this.persistNow();
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    return this.lastWriteError === null;
  }

  private persistNow(skipBackupRotation = false): boolean {
    try {
      if (this.saveTimer) {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
      }
      if (this.retryTimer) {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
      }
      if (!skipBackupRotation && existsSync(this.paths.workspace)) {
        copyFileSync(this.paths.workspace, this.paths.backup);
      }
      const tmp = `${this.paths.workspace}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      renameSync(tmp, this.paths.workspace);
      this.pendingSave = false;
      this.setWriteError(null);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setWriteError(message);
      console.error('[store] Error guardando workspace:', error);
      // Reintento acotado mientras la app siga abierta; el aviso al usuario permanece visible.
      if (!this.retryTimer) {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          if (this.pendingSave) this.persistNow();
        }, 3000);
        this.retryTimer.unref?.();
      }
      return false;
    }
  }

  getLastWriteError(): string | null {
    return this.lastWriteError;
  }

  getPaths(): StorePaths {
    return this.paths;
  }
}
