# PianoMan · MCP para agentes de IA

PianoMan expone un servidor **MCP (Model Context Protocol)** local para que Claude Code, Hermes, DeepSeek Harness o cualquier cliente compatible puedan leer y acompañar una sesión musical en tiempo real.

## Cómo funciona

- **Transporte:** Streamable HTTP con respuestas JSON. Endpoint: `http://127.0.0.1:8765/mcp` (si el puerto está ocupado, PianoMan usa el siguiente libre y lo indica en Ajustes → MCP).
- **Protocolo:** JSON-RPC 2.0. Versiones anunciadas: `2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`. El servidor responde con la versión solicitada si la conoce.
- **Autenticación:** cabecera `Authorization: Bearer <TOKEN>`. Sin token o con token incorrecto responde `401`. El token es aleatorio por instalación y vive en `workspace.json` y en `mcp.json`; no se registra en logs.
- **Red:** solo escucha en `127.0.0.1`; no abre puertos a la red local ni a internet. No envía cabeceras CORS permisivas.
- **Métodos:** `POST /mcp` para JSON-RPC; `DELETE /mcp` → `204`; `GET /mcp` → `405` (no hay stream SSE). Las notificaciones (`notifications/*`) se responden con `202` sin cuerpo.
- **Límites:** cuerpo de petición ≤ 1 MB; `wait_for_musical_events` espera como máximo 20 s; los eventos se guardan en un búfer circular de 800 entradas.
- **Arranque:** el servidor está activo por defecto en el puerto 8765. Se puede desactivar, cambiar de puerto y reiniciar en **Ajustes → MCP para IA**.

La configuración exacta con tu token se copia desde **Ajustes → MCP para IA**. PianoMan genera además `%APPDATA%\PianoMan\mcp.json`:

```json
{
  "name": "piano-man",
  "url": "http://127.0.0.1:8765/mcp",
  "token": "…",
  "port": 8765,
  "running": true
}
```

No compartas ese archivo: contiene tu token local.

## Conectar un cliente

### HTTP (recomendado si el cliente admite Streamable HTTP)

Formato estándar `mcpServers`:

```json
{
  "mcpServers": {
    "piano-man": {
      "type": "http",
      "url": "http://127.0.0.1:8765/mcp",
      "headers": {
        "Authorization": "Bearer TU_TOKEN"
      }
    }
  }
}
```

- **Claude Code:** guarda ese objeto en `.mcp.json` en la raíz de tu proyecto (o añádelo con `claude mcp add --transport http piano-man http://127.0.0.1:8765/mcp --header "Authorization: Bearer TU_TOKEN"`). Comprueba el estado con `/mcp`.
- **DeepSeek Harness / Hermes u otros clientes:** usa su sección de servidores MCP (`mcpServers` / `mcp_servers`) con la misma URL y cabecera. Si tu versión solo admite stdio, usa el puente de la sección siguiente.

PianoMan debe estar abierto para que el endpoint responda. Si el puerto cambia, copia de nuevo el bloque desde Ajustes: no lo escribas a mano.

### stdio mediante el puente incluido

Para clientes que solo hablan MCP por stdio, PianoMan incluye `resources/mcp-bridge.cjs`. El puente lee la URL y el token del archivo `mcp.json` y reenvía las líneas JSON-RPC por HTTP; no guarda secretos propios.

```json
{
  "mcpServers": {
    "piano-man": {
      "command": "node",
      "args": [
        "C:/ruta/a/PianoMan/resources/mcp-bridge.cjs",
        "%APPDATA%/PianoMan/mcp.json"
      ]
    }
  }
}
```

- Requiere Node.js 18 o superior en el cliente (el elenco de pruebas usa Node 26).
- Si omites el segundo argumento, el puente busca `%APPDATA%\PianoMan\mcp.json`; también acepta la variable `PIANO_MAN_MCP_CONFIG`.
- Si el servidor no está activo, el puente devuelve un error JSON-RPC legible por `stderr`/respuesta, sin cerrar el cliente MCP.
- En la instalación empaquetada, el puente está en `recursos/mcp-bridge.cjs` dentro de `resources` de la app (en `release/win-unpacked/resources/mcp-bridge.cjs` y también en la carpeta `resources/` de este repositorio).

## Herramientas (23)

Todas las herramientas devuelven `content[0].text` con el JSON legible y `structuredContent` con el mismo objeto. Los errores de negocio se devuelven como `isError: true` con un texto claro. Los parámetros se validan contra su `inputSchema`: herramienta desconocida o argumentos inválidos devuelven un error JSON-RPC `-32602`. Los parámetros marcados como opcionales toman por defecto el proyecto/canción/pista activos. `select_context` sin ids conserva la canción y la pista activas; `render_audio_mix` exige compases enteros en orden y devuelve la ruta del WAV/MP3.

| Herramienta | Parámetros | Qué hace |
|---|---|---|
| `get_live_state` | — | Transporte, pulso actual, canción/pista/instrumento activos, notas que suenan ahora (MIDI/PC/ratón), pedal, expresión, pitch bend, cuenta atrás, dispositivos MIDI y error. |
| `get_active_context` | — | Resumen de proyecto, canción, pista, bucle y estado del transporte. |
| `list_projects` | — | Proyectos con número de canciones, notas, segundos, instrumentos y resumen de canciones. |
| `get_project` | `projectId?` | Ficha completa de un proyecto: canciones, tempo, compás, tonalidad, pistas (sin notas), bloques, golpes de efectos, cues y efectos. |
| `get_score` | `projectId?`, `songId?`, `trackId?`, `includeNotes?` | Partitura. Sin `trackId`, devuelve todas las pistas de la canción; incluye notas efectivas (directas + bloques/loops) por defecto. |
| `get_orchestra_brief` | `projectId?`, `songId?` | Dossier orquestal completo para IA: secciones instrumentales y corales, **resumen armónico compás a compás (`harmonicOverview`)**, bloques/loops, efectos de biblioteca, golpes FX, cues y plantillas disponibles. |
| `list_instruments` | `query?`, `category?`, `favoritesOnly?`, `limit?` | Busca en la biblioteca local (síntesis, SF2, muestras, orquesta cuerda por cuerda y coro SATB). Límite 1–300 (80 por defecto). |
| `select_context` | `projectId?`, `songId?`, `trackId?`, `view?` | Detiene el transporte y cambia la selección visible. Vistas: `hub`, `orchestra`, `studio`, `score`, `arranger`, `conductor`, `instruments`, `mix`. |
| `create_song` | `title`, `bpm?`, `numerator?`, `denominator?`, `fifths?`, `mode?`, `measures?`, `instrumentId?`, `clef?`, `activate?` | Crea un nuevo libro de partituras en blanco (por defecto 16 compases en 4/4 con Piano Steinway D) y lo activa. |
| `apply_orchestra_template` | `templateId` (`tpl.strings-section`, `tpl.choir-satb`, `tpl.piano-chords`, `tpl.full-symphonic`), ids opcionales | Añade en 1 paso una formación sinfónica o coral completa con paneo de auditorio, acústica y los mejores sonidos locales. |
| `create_track` | `name`, `instrumentId`, `clef?`, `pan?`, `volume?`, `fxPresetId?`, ids opcionales | Crea una pista nueva en la canción (útil para añadir acordes debajo, secciones de cuerda o voces corales). |
| `update_track` | `trackId?`, `name?`, `clef?`, `instrumentId?`, `volume?`, `pan?`, `muted?`, `solo?`, `fxPresetId?`, ids opcionales | Modifica nombre, clave, instrumento, mezcla o efecto DSP de una pista existente. |
| `add_note` | `noteId?`, `pitch?` o `note?` (`"D4"`, `"Bb3"`), `startBeat`, `durationBeats`, `velocity?`, ids opcionales | Añade una nota. Acepta altura MIDI 0–127 o nombre de nota. Idempotente si repites `noteId`. |
| `add_notes_batch` | `notes[]` (`pitch` o `note`), `replaceRange?`, ids opcionales | Inserta un lote de notas (acordes, líneas de cuerda o coro) y opcionalmente reemplaza antes un rango de pulsos. |
| `add_chords` | `chords[]` (`chord` p. ej. `"Dm7"`, `"Fmaj7"`, `"D/F#"` o `pitches`, `startBeat`, `durationBeats`, `octave?`, `voicing?`: `close`/`open`/`pad`/`arpeggio`), `replaceRange?`, ids opcionales | Escribe progresiones de acordes directamente por cifrado con voicing pianístico, orquestal abierto, pad o arpegio. |
| `delete_notes_range` | `startBeat`/`endBeat` o `startBar`/`endBar`, ids opcionales | Borra las notas de una pista dentro de un rango de pulsos o compases para rehacer un pasaje. |
| `update_note` | `noteId`, y al menos uno de `pitch`, `startBeat`, `durationBeats`, `velocity` | Edita una nota; la UI se actualiza al instante. |
| `delete_note` | `noteId` | Borra una nota. Idempotente: si ya no existe devuelve `deleted: false`. |
| `manage_clips` | `action` (`save_pattern`, `add_clip`, `update_clip`, `delete_clip`), campos del patrón/bloque | Crea patrones reutilizables y los coloca/edita en el arreglista de bloques con repeticiones, transposición y efecto de biblioteca propio. |
| `add_fx_hit` | `sfxId`, `startBeat`, `durationBeats?`, `velocity?`, `pan?`, `label?`, ids opcionales | Coloca un golpe o efecto sonoro (impacto orquestal, sub boom, timbal, riser, plato…) en el canal dedicado sobre la partitura. |
| `render_audio_mix` | `projectId?`, `songId?`, `format?`, `startBar?`, `endBar?` | Renderiza offline la mezcla completa (o un trozo de compases) a WAV/MP3 en `%APPDATA%\PianoMan\renders\` y devuelve ruta, duración y pico/RMS. |
| `transport_control` | `action`, `beat?` | `play`, `pause`, `stop`, `record`, `stop_record`, `seek` (requiere `beat`), `toggle_loop`. Devuelve el estado resultante. |
| `wait_for_musical_events` | `sinceSequence?`, `timeoutMs?`, `types?` | Long-poll: devuelve hasta 100 eventos nuevos en orden, `nextSequence` y `bufferGap`. Si se omite `sinceSequence`, espera al siguiente evento. Máximo 20 s. |

### Convenciones de tiempo y edición

- `startBeat` y `durationBeats` están en **pulsos de negra** (negra = 1). En 4/4 cada compás son 4 pulsos; en 6/8 son 3; en 3/4 son 3.
- `pitch` es MIDI (C4 = 60). Puedes traducirlo con `C4=60`, `A4=69`, etc. `get_score` devuelve además `name`.
- `velocity` va de 1 a 127.
- Si una nota empieza o termina más allá del último compás, la canción crece automáticamente (hasta 512 compases).
- `note.add`/`update`/`delete` y los cues generan eventos de partitura para quien esté esperando con `wait_for_musical_events`.

### Recursos MCP (5)

| URI | Contenido |
|---|---|
| `pianoman://live` | Igual que `get_live_state`. |
| `pianoman://context` | Igual que `get_active_context`. |
| `pianoman://projects` | Lista resumida de proyectos. |
| `pianoman://score/active` | Partitura completa de la canción activa. |
| `pianoman://orchestra/brief` | Dossier orquestal completo de la canción activa (partituras, bloques/loops, efectos y golpes FX). |

Métodos soportados: `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, `resources/templates/list`, `prompts/list`, `logging/setLevel`. No se anuncian prompts ni suscripciones.

## Eventos en tiempo real

Cada evento tiene `sequence` creciente, `timestamp` (ms) y `type`. Los tipos principales:

- `noteOn`, `noteOff`: `pitch`, `name`, `velocity`, `source` (`midi`/`pc`/`mouse`), `beat`; en `noteOff`, `heldByPedal`.
- `recording.start`, `recording.stop`: contexto de grabación y razón.
- `transport.play`, `transport.pause`, `transport.stop`, `transport.seek`, `transport.loop`, `loop.toggle`.
- `control.sustain`: pedal de sostén.
- `score.noteAdded`, `score.noteUpdated`, `score.noteDeleted`, `score.cueAdded`, `score.cueUpdated`, `score.cueDeleted`.
- `library.imported`, `library.midiImported`, `midi.connected`.

`wait_for_musical_events` **se resuelve con el primer evento que coincide** (no espera a llenar una ventana). Devuelve como máximo los **100 eventos más antiguos pendientes** y `nextSequence` es la secuencia del último evento entregado; si había más, la siguiente llamada con ese cursor los drena. Patrón correcto:

1. Llama con `{ "timeoutMs": 3000 }` (sin `sinceSequence`).
2. Procesa `events`.
3. Vuelve a llamar con `{ "sinceSequence": nextSequence, "timeoutMs": 3000 }`.

Así un `noteOn` puede llegar en una respuesta y su `noteOff` en la siguiente. Si quieres solo ciertos tipos, pasa `types`, por ejemplo `["noteOn","noteOff"]`.

El búfer conserva los últimos 800 eventos. Si el cursor `sinceSequence` ya quedó por detrás del más antiguo disponible, la respuesta incluye `bufferGap: true`: se han perdido eventos por ir demasiado despacio y conviene resincronizar con `get_live_state` y `get_score` antes de seguir. `bufferGap: false` indica que no hubo hueco en el búfer.

`get_live_state` se actualiza de forma casi inmediata (como máximo ~180 ms de latencia por el limitador de publicación); los eventos se emiten al instante. El servidor mantiene el último estado en memoria aunque la IA consulte mientras la ventana está minimizada.

## Ejemplo de sesión con una IA

Prompt sugerido:

> Eres mi asistente musical. Llama a `get_active_context` y a `get_score`. Después usa `wait_for_musical_events` con `types: ["noteOn","noteOff"]` para seguir lo que toco. Si detectas notas fuera de la tonalidad de la canción, propón una corrección y, si te lo confirmo, edítala con `update_note` o añade una nota con `add_note`. No cambies de contexto ni controles el transporte sin avisarme.

Consultas útiles:

- «¿Qué estoy tocando ahora mismo?» → `get_live_state` / `pianoman://live`.
- «Pásame las notas de todas las pistas de esta canción» → `get_score`.
- «Añade un Re4 negra en el pulso 8 de la pista activa» → `add_note` con `pitch: 62`, `startBeat: 8`, `durationBeats: 1`, `velocity: 96`.
- «Corrige la última nota a Mi♭4 manteniendo la duración» → localizar el id con `get_score`, luego `update_note` con `pitch: 63`.
- «Pon el cursor en el compás 9 y reproduce» → `transport_control { action: "seek", beat: 32 }` y `transport_control { action: "play" }`.

## Seguridad y diagnóstico

- Solo se aceptan peticiones HTTP con `Authorization: Bearer` correcto. Si un cliente devuelve 401, copia de nuevo el bloque desde Ajustes → MCP.
- Si el puerto 8765 está ocupado, el estado MCP de Ajustes muestra el puerto real. El `mcp.json` se reescribe automáticamente con la URL vigente.
- El puente stdio no debe apuntar a un `mcp.json` de otra instalación o usuario.
- Para pruebas automatizadas, `tests/e2e.mjs` verifica `initialize`, `tools/list`, `resources/list`, 401 sin token, edición idempotente, transporte, long-poll, el puente stdio y la persistencia.
