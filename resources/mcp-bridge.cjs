#!/usr/bin/env node
/*
 * PianoMan · puente MCP stdio → Streamable HTTP local.
 * Uso: node mcp-bridge.cjs [ruta-al-mcp.json]
 * Requiere Node 18+ (fetch global). No imprime nada en stdout salvo respuestas JSON-RPC.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

if (typeof fetch !== 'function') {
  process.stderr.write('PianoMan MCP: se necesita Node 18 o superior (fetch global no disponible).\n');
  process.exit(1);
}

const configPath =
  process.argv[2] ||
  process.env.PIANO_MAN_MCP_CONFIG ||
  path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'PianoMan', 'mcp.json');

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (error) {
    throw new Error(`No se pudo leer ${configPath}. Abre PianoMan una vez para generar la configuración. (${error.message})`);
  }
}

function rpcError(id, message) {
  return JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message } });
}

async function forward(line) {
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch {
    process.stdout.write(rpcError(null, 'PianoMan MCP bridge: línea JSON no válida.') + '\n');
    return;
  }
  const hasId = parsed && parsed.id !== undefined && parsed.id !== null;
  let config;
  try {
    config = readConfig();
  } catch (error) {
    if (hasId) process.stdout.write(rpcError(parsed.id, error.message) + '\n');
    return;
  }
  if (!config || !config.url || !config.token) {
    if (hasId) process.stdout.write(rpcError(parsed.id, 'El servidor MCP de PianoMan no está activo. Abre la aplicación y comprueba Ajustes → MCP.') + '\n');
    return;
  }
  try {
    const response = await fetch(config.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${config.token}`,
      },
      body: line,
      // El render MCP del servidor espera hasta 45 s; el puente debe dar margen.
      signal: AbortSignal.timeout(60000),
    });
    const body = await response.text();
    if (body.trim().length === 0) return;
    if (response.ok) {
      process.stdout.write(body.trim() + '\n');
    } else if (hasId) {
      let message = `PianoMan MCP respondió ${response.status}.`;
      try {
        const parsedError = JSON.parse(body);
        if (parsedError && parsedError.error) message = typeof parsedError.error === 'string' ? parsedError.error : JSON.stringify(parsedError.error);
      } catch {
        // se conserva el mensaje con el código HTTP
      }
      process.stdout.write(rpcError(parsed.id, message) + '\n');
    }
  } catch (error) {
    if (hasId) {
      process.stdout.write(
        rpcError(parsed.id, `No se pudo conectar con PianoMan en ${config.url}. ¿Está abierta la aplicación? (${error.message})`) + '\n',
      );
    }
  }
}

let pending = 0;
let inputClosed = false;
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  pending += 1;
  void forward(trimmed)
    .catch((error) => {
      process.stderr.write(`PianoMan MCP bridge: ${error.message}\n`);
    })
    .finally(() => {
      pending -= 1;
      if (inputClosed && pending === 0) process.exit(0);
    });
});
rl.on('close', () => {
  inputClosed = true;
  if (pending === 0) process.exit(0);
});
process.stdout.on('error', (error) => {
  if (error.code === 'EPIPE') process.exit(0);
});
process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
