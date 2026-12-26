import { createContext, useContext } from 'react';
import type {
  BootstrapPayload,
  Command,
  CommandResult,
  McpStatus,
  Workspace,
} from '../../shared/types';
import type { SectionId } from '../../shared/ensemble';

export type ToastKind = 'info' | 'success' | 'error';
export type SettingsTab = 'appearance' | 'midi' | 'mcp' | 'data';

export type AppModal =
  | { type: 'new-project' }
  | { type: 'edit-project'; projectId: string }
  | { type: 'delete-project'; projectId: string }
  | { type: 'new-song' }
  | { type: 'song-settings'; songId: string }
  | { type: 'delete-song'; songId: string }
  | { type: 'new-track' }
  | { type: 'ensemble'; section?: SectionId }
  | { type: 'settings'; tab?: SettingsTab }
  | { type: 'catalog' }
  | { type: 'export' };

export interface AppContextValue {
  workspace: Workspace;
  boot: BootstrapPayload;
  mcpStatus: McpStatus;
  dispatch(command: Command): Promise<CommandResult>;
  toast(message: string, kind?: ToastKind): void;
  openModal(modal: AppModal): void;
  closeModal(): void;
  importMidiInto(projectId: string): Promise<void>;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp debe usarse dentro de AppContext.Provider.');
  return value;
}
