import { describe, expect, it } from 'vitest';
import { PianoManMcp } from '../src/main/mcp';
import { applyCommand, asCommandResult } from '../src/shared/commands';
import { buildInitialWorkspace } from '../src/shared/factory';
import type { Command, LiveSnapshot, Workspace } from '../src/shared/types';

function makeMcp() {
  let state: Workspace = buildInitialWorkspace(null);
  const host = {
    getWorkspace: () => state,
    applyCommand: (command: Command) => {
      const result = applyCommand(state, command);
      if (result.ok) state = result.workspace;
      return asCommandResult(result);
    },
    getLiveState: () => ({}) as LiveSnapshot,
    requestTransport: async () => ({ ok: true }),
    getEventSequence: () => 0,
    waitForEvents: async () => ({ events: [], nextSequence: 0, timedOut: true, bufferGap: false }),
    getVersion: () => '1.1.1',
  };
  const mcp = new PianoManMcp({
    host,
    getToken: () => 'token',
    dataDir: process.cwd(),
    getBridgePath: () => 'mcp-bridge.cjs',
    initialPort: 65123,
  });
  return { mcp, getState: () => state };
}

async function call(mcp: PianoManMcp, params: unknown): Promise<Record<string, unknown>> {
  return (mcp as unknown as { callTool(input: unknown): Promise<Record<string, unknown>> }).callTool(params);
}

describe('contrato MCP · validación y contexto', () => {
  it('rechaza parámetros inválidos o desconocidos como error JSON-RPC -32602', async () => {
    const { mcp } = makeMcp();
    await expect(call(mcp, {})).rejects.toMatchObject({ code: -32602 });
    await expect(call(mcp, { name: 'herramienta_inexistente', arguments: {} })).rejects.toMatchObject({ code: -32602 });
    await expect(call(mcp, { name: 'add_note', arguments: { pitch: 60.5, startBeat: 0, durationBeats: 1 } })).rejects.toMatchObject({ code: -32602 });
    await expect(call(mcp, { name: 'get_live_state', arguments: { extra: true } })).rejects.toMatchObject({ code: -32602 });
    await expect(call(mcp, { name: 'manage_clips', arguments: { action: 'add_clip' } })).rejects.toMatchObject({ code: -32602 });
  });

  it('acepta una llamada válida y conserva canción y pista activas al cambiar solo la vista', async () => {
    const { mcp, getState } = makeMcp();
    const base = getState();
    const project = base.projects[0];
    const first = project.songs[0];
    const second = {
      ...first,
      id: 'song_second',
      title: 'Segunda canción',
      tracks: first.tracks.map((track, index) => ({
        ...track,
        id: `second_track_${index}`,
        notes: [],
      })),
    };
    project.songs.push(second);
    const activeTrack = second.tracks[1] ?? second.tracks[0];
    base.ui.activeProjectId = project.id;
    base.ui.activeSongId = second.id;
    base.ui.activeTrackId = activeTrack.id;

    const result = await call(mcp, { name: 'select_context', arguments: { view: 'mix' } });
    expect(result.isError).toBe(false);
    expect(getState().ui.view).toBe('mix');
    expect(getState().ui.activeSongId).toBe(second.id);
    expect(getState().ui.activeTrackId).toBe(activeTrack.id);

    const live = await call(mcp, { name: 'get_live_state', arguments: {} });
    expect(live.isError).toBe(false);
  });
});
