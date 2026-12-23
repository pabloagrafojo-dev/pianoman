import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let id = 0;
async function rpc(method, params = {}) {
  const response = await fetch(config.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
  });
  assert.equal(response.status, 200);
  const json = await response.json();
  if (json.error) throw new Error(json.error.message);
  return json.result;
}
const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'portable-check', version: '1' } });
assert.equal(init.serverInfo.name, 'piano-man');
const tools = await rpc('tools/list');
assert.equal(tools.tools.length, 19);
const call = async (name, args = {}) => {
  const result = await rpc('tools/call', { name, arguments: args });
  if (result.isError) throw new Error(result.content[0].text);
  return result.structuredContent;
};
const before = await call('get_live_state');
assert.equal(before.songTitle, 'Marea baja');
const play = await call('transport_control', { action: 'play' });
assert.equal(play.state.playing, true);
await new Promise((resolve) => setTimeout(resolve, 850));
const after = await call('get_live_state');
assert.ok(after.currentBeat > 0.2, 'la reproducción avanza en el portable');
await call('transport_control', { action: 'stop' });
console.log(JSON.stringify({ portable: true, song: before.songTitle, midi: before.midiConnected, beatAfterPlay: after.currentBeat, playing: play.state.playing }));
