import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceStore } from '../src/main/store';
import { buildInitialWorkspace } from '../src/shared/factory';

describe('WorkspaceStore · persistencia y recuperación', () => {
  it('recupera la copia de seguridad sin sobrescribirla con el primario corrupto', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'pianoman-store-'));
    try {
      const original = buildInitialWorkspace(null);
      const primaryPath = path.join(dataDir, 'workspace.json');
      const backupPath = path.join(dataDir, 'workspace.backup.json');
      writeFileSync(primaryPath, '{ archivo corrupto', 'utf8');
      writeFileSync(backupPath, JSON.stringify(original), 'utf8');

      const store = new WorkspaceStore(dataDir, () => buildInitialWorkspace(null));
      expect(store.recoveredFromBackup).toBe(true);
      expect(store.loadNotice).toMatch(/copia de seguridad/i);
      expect(store.getState().projects[0].id).toBe(original.projects[0].id);

      // La copia buena debe seguir siendo JSON válido tras recuperar.
      const backupAfterRecovery = JSON.parse(readFileSync(backupPath, 'utf8')) as { projects: Array<{ id: string }> };
      expect(backupAfterRecovery.projects[0].id).toBe(original.projects[0].id);
      const primaryAfterRecovery = JSON.parse(readFileSync(primaryPath, 'utf8')) as { projects: Array<{ id: string }> };
      expect(primaryAfterRecovery.projects[0].id).toBe(original.projects[0].id);

      const applied = store.apply({ type: 'settings.update', patch: { masterVolume: 0.5 } });
      expect(applied.ok).toBe(true);
      expect(store.flush()).toBe(true);
      const reloaded = new WorkspaceStore(dataDir, () => buildInitialWorkspace(null));
      expect(reloaded.getState().settings.masterVolume).toBe(0.5);
      expect(reloaded.recoveredFromBackup).toBe(false);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('persiste los cambios y el canal de errores permanece limpio cuando la escritura va bien', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'pianoman-store-fail-'));
    const warnings: Array<string | null> = [];
    try {
      const store = new WorkspaceStore(dataDir, () => buildInitialWorkspace(null));
      store.onWriteError((message) => warnings.push(message));
      const ok = store.apply({
        type: 'settings.update',
        patch: { accent: 'cobalt' },
      });
      expect(ok.ok).toBe(true);
      expect(store.flush()).toBe(true);
      expect(warnings.filter(Boolean)).toEqual([]);
      const saved = JSON.parse(readFileSync(path.join(dataDir, 'workspace.json'), 'utf8')) as { settings: { accent: string } };
      expect(saved.settings.accent).toBe('cobalt');
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('si primario y backup están corruptos avisa y conserva ambos en cuarentena', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'pianoman-store-both-bad-'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const primaryPath = path.join(dataDir, 'workspace.json');
      const backupPath = path.join(dataDir, 'workspace.backup.json');
      writeFileSync(primaryPath, '{ primario corrupto', 'utf8');
      writeFileSync(backupPath, '{ backup corrupto', 'utf8');
      const store = new WorkspaceStore(dataDir, () => buildInitialWorkspace(null));
      expect(store.loadNotice).toMatch(/cuarentena|No se pudo recuperar/i);
      expect(store.getState().projects.length).toBeGreaterThan(0);
      const files = readdirSync(dataDir);
      expect(files.some((name) => name.startsWith('workspace.json.corrupt-'))).toBe(true);
      expect(files.some((name) => name.startsWith('workspace.backup.json.corrupt-'))).toBe(true);
      // El backup corrupto se conserva: el nuevo estado no debe rotarlo ni destruirlo.
      expect(readFileSync(backupPath, 'utf8')).toBe('{ backup corrupto');
      expect(existsSync(primaryPath)).toBe(true);
    } finally {
      errorSpy.mockRestore();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('propaga el fallo de guardado al resultado del comando y a los oyentes', () => {
    const dataDir = mkdtempSync(path.join(os.tmpdir(), 'pianoman-store-error-'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      // Un directorio con el nombre del workspace fuerza el fallo de renameSync.
      mkdirSync(path.join(dataDir, 'workspace.json'));
      const initial = buildInitialWorkspace(null);
      const store = new WorkspaceStore(dataDir, () => initial);
      const warnings: Array<string | null> = [];
      const unsubscribe = store.onWriteError((message) => warnings.push(message));
      expect(store.getLastWriteError()).toBeTruthy();
      expect(warnings.some(Boolean)).toBe(true);
      const project = initial.projects[0];
      const song = project.songs[0];
      const track = song.tracks[0];
      const result = store.apply({
        type: 'note.add',
        projectId: project.id,
        songId: song.id,
        trackId: track.id,
        note: { id: 'n_fallo_guardado', pitch: 60, startBeat: 0, durationBeats: 1, velocity: 96 },
      });
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/no se pudo guardar/i);
      expect(store.getLastWriteError()).toBeTruthy();
      unsubscribe();
      const internals = store as unknown as {
        retryTimer: NodeJS.Timeout | null;
        saveTimer: NodeJS.Timeout | null;
        pendingSave: boolean;
      };
      if (internals.retryTimer) clearTimeout(internals.retryTimer);
      internals.retryTimer = null;
      if (internals.saveTimer) clearTimeout(internals.saveTimer);
      internals.saveTimer = null;
      internals.pendingSave = false;
    } finally {
      errorSpy.mockRestore();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
