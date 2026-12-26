# PianoMan · verificación de entrega

Fecha de la verificación 1.4.1: 26 de diciembre de 2026 (Europe/Madrid). Entorno: Windows x64, Node.js 26.15.0, Electron 38.2.0, TypeScript 5.9.2, Vite 7.1.3, Vitest 3.2.4, Playwright 1.55.0.

## Verificación 1.4.1 · 26 de diciembre de 2026 (motor de audio natural)

- **Motor SF2.01:** `parseSf2` extrae y aplica `filterFc`, `filterQ`, envolvente de filtro (`modEnvToFilterFc`), respuesta dinámica del filtro a la velocidad MIDI (`-2400 cents` a `pp`) y vibrato retardado nativo (`vibLfoToPitch`, `vibLfoDelay`, `vibLfoFreq`).
- **Acústica y Master:** nueva IR estéreo (`acoustics.ts`) con pre-delay 16 ms, reflexiones tempranas y amortiguación progresiva de agudos + ecualización tonal cálida de Master (cuerpo 150 Hz, suavizado nasal 3,1 kHz, aire 9,8 kHz y compresor transparente) compartida entre directo, preview y render offline WAV/MP3.
- **Pruebas 1.4.1:** TypeScript **0 errores**, Vitest **56/56** (incluye test de filtros y vibrato SF2.01 sobre `GeneralUserGSv1.471.sf2`), E2E principal **18/18** y controles/biblioteca **8/8**.

## Verificación 1.4.0 · 26 de diciembre de 2026

| Comprobación | Resultado |
|---|---|
| TypeScript estricto (`npm run typecheck`) | **0 errores** |
| Pruebas unitarias (`npm test`) | **10 archivos · 55/55** (incluye `tests/chords-mcp.test.ts`) |
| E2E principal (`node tests/e2e.mjs`) | **18/18**, 0 errores de consola/renderer |
| E2E controles y biblioteca (`scripts/e2e-controls.mjs`) | **8/8** |
| E2E Orquesta (`scripts/e2e-orchestra.mjs`) | **7/7** |
| Build de renderer, proceso principal y empaquetado 1.4.0 | **OK** (`PianoMan-Portable-1.4.0.exe` y `PianoMan-Setup-1.4.0.exe`) |

La versión 1.4.0 añade el flujo de **Libro en blanco** con botón **Start** (cuenta atrás de 3 pulsos con metrónomo y ampliación automática de compases mientras tocas hasta pulsar Parar), selección directa por **clic + arrastrar sobre los pentagramas**, panel lateral Aero simplificado y **23 herramientas MCP** (añadiendo `add_chords`, `delete_notes_range`, `create_song`, `apply_orchestra_template`, nombres de nota `"D4"`/`"Bb3"` y `harmonicOverview` compás a compás en `get_orchestra_brief`). El render WAV por MCP sobre una sesión con acordes y cuerdas generados por IA produjo señal verificada (`peak 0.7737`).

## Verificación 1.3.0 · 26 de diciembre de 2026

| Comprobación | Resultado |
|---|---|
| TypeScript estricto | **0 errores** |
| Pruebas unitarias | **9 archivos · 52/52** |
| E2E principal | **18/18**, sin errores no controlados |
| E2E de Orquesta en desarrollo | **7/7** |
| E2E de Orquesta sobre `release/win-unpacked` | **7/7** |
| App empaquetada (`scripts/e2e-packaged.mjs`) | **OK**, transporte y MCP activos |
| Controles, biblioteca y audio MIDI | **8/8** |
| Interfaz y fluidez | **OK**, frame medio/p95 ~7 ms |
| Migración, piano SF2 y muestra de audio | **OK** |
| Build de renderer y proceso principal | **OK** |

La versión 1.3.0 añade la vista Orquesta, la formación de la orquesta por atriles, Solo/Callar/Tutti, Marcar pulso, la selección de trozos en el Guion, la Partitura y el Estudio, y los remates de combo del golpe fuerte. La app empaquetada arrancó con recursos y banco incluidos, reprodujo la demo y respondió por MCP; la prueba de Orquesta empaquetada pasó sus siete casos. Los hashes de los artefactos 1.3.0 están en `artifacts/SHA256SUMS-1.3.0.txt` y en `ESTADO.md`. El instalador NSIS se construyó; no se ejecutó. Límite conocido: la exportación MIDI estándar admite 15 pistas melódicas; una orquesta mayor debe exportarse a WAV/MP3/PDF/JSON.

El resto de este documento conserva la verificación detallada de la versión 1.2.0.

## Resumen (verificación 1.2.0)

| Comprobación | Resultado | Evidencia |
|---|---|---|
| TypeScript estricto (`npx tsc --noEmit`) | **0 errores** | `docs/evidencia/typecheck.log` |
| Pruebas unitarias (`npm test`) | **8 archivos · 48/48** | `docs/evidencia/unit-test.log` |
| E2E principal (`node tests/e2e.mjs`) | **18/18**, 0 errores de consola | `docs/evidencia/e2e.log`, `e2e-report.json` |
| Controles y biblioteca (`scripts/e2e-controls.mjs`) | **8/8**, incluida nota C4 mantenida 2,3 s extra | `docs/evidencia/controls-e2e.log` |
| Migración desde 1.0.1 | **OK**, pista de piano migrada al Steinway D | `docs/evidencia/migration-e2e.log` |
| Piano Steinway aislado | **OK**, WAV con señal (10 038 764 bytes) | `docs/evidencia/sf2-audio-e2e.log` |
| Muestra + acompañamiento | **OK**, WAV con señal | `docs/evidencia/sample-e2e.log` |
| Catálogo online real | **OK**, 269 presets, 97 → 366 instrumentos | `docs/evidencia/catalog-e2e.log` |
| App empaquetada (`release/win-unpacked`) | **OK** | `docs/evidencia/packaged-e2e.log` |
| Portable 1.2.0 | **OK**, transporte y MCP activos | `docs/evidencia/portable-check.log` |
| Interfaz y fluidez (`scripts/e2e-ui-fluid.mjs`) | **OK**, ~7 ms frame medio/p95; Partitura 2560 px ocupa 2290 px | `docs/evidencia/ui-fluid.log` |
| Build y `npm run dist` | **OK** | `docs/evidencia/build.log`, `dist.log` |
| Estado de la versión | **1.2.0 estable para publicación** | este documento |

Las pruebas unitarias nuevas cubren: chunks MIDI impares sin padding, límite de 15 pistas y de importación, combinación SF2 de Marimba, `masterVolume=0`, mapeos MIDI vacíos explícitos, bucle limitado a compases reales, clips con ganancia 0 y límite de expansión, cuarentena de primario y backup corruptos, y contrato MCP (validación `-32602` y conservación de contexto activo).

## E2E principal

`tests/e2e.mjs` lanza Electron con un perfil temporal limpio y controla la UI real, el sistema de archivos y el servidor MCP por HTTP/stdio. Resultado final: **18/18**, con 97 instrumentos, 19 herramientas y 5 recursos MCP.

Cubre, entre otros: inicio y proyecto demo; `initialize`, autenticación 401 y `tools/list`; ajustes; creación de proyecto y persistencia; teclado del PC; grabación cuantizada; editor de partitura; pistas; MCP de edición, transporte, long-poll y bloques/SFX/render WAV; guion; biblioteca; mezcla; exportaciones MIDI, JSON, PDF de partitura/guion, WAV y MP3; importación MIDI; puente stdio; persistencia tras reiniciar; y ausencia de errores no controlados. El render por MCP generó WAV real con señal (`peak 0.615`).

## Controles y audio

- **Controles (8/8):** Piano Steinway D por defecto, selector por familias, tecla C4 con ratón (se mantuvo 2,3 s adicionales sin cortarse), nota E4 con Enter, pedal que sostiene/libera, volumen de pista persistente, pista nueva con Steinway por defecto, preview de instrumento y filtros de familias.
- **SF2 aislado:** WAV de 10 038 764 bytes, 2 canales, pico 9407, RMS 961.
- **Muestra + acompañamiento:** audio importado, decodificado, asignado a la pista y renderizado; pico 10634, RMS 2006.
- **Catálogo real:** descarga de GeneralUser GS por URL, 269 presets nuevos, 97 → 366 instrumentos, sin temporales y sin errores.

## Empaquetado 1.2.0

| Archivo | Bytes | SHA-256 |
|---|---:|---|
| `PianoMan.exe` (portable raíz) | 167 254 256 | `6B606C9EFBF3B9E8E044B369A587DDBE3C06E87F00CBE5F018A1601B69D8B558` |
| `release/PianoMan-Portable-1.2.0.exe` | 167 254 256 | `6B606C9EFBF3B9E8E044B369A587DDBE3C06E87F00CBE5F018A1601B69D8B558` |
| `release/PianoMan-Setup-1.2.0.exe` | 167 506 578 | `D3A07D6B2FA71CDC37D1012609C5E4A3EA0E69E6FFA7BBCC6C1F42C212544F32` |
| `release/win-unpacked/PianoMan.exe` | 211 147 264 | `36091BE3A21132A5C9F7CA758DD6AE47822A418EF6838FDC161AD72F0226C12C` |

El portable de la raíz es copia exacta del portable de `release`. La app empaquetada abrió con 97 instrumentos, cargó el piano desde `resources`, reprodujo la demo y respondió por MCP. El portable arrancó con su propio perfil, respondió `initialize`, `tools/list` (19) y reprodujo hasta `beatAfterPlay: 1.029`. El instalador NSIS se construyó; no se ejecutó su instalación en este entorno.

## Interfaz de bloques, pantalla grande y fluidez

- **Bloques tipo Logic Pro:** en `03c-bloques-loops.png` y `17-bloques-logic.png` se ve la estación oscura con barra superior, Inspector plegable, canal de pistas con M/S, regiones con repeticiones, canal de Golpes y Efectos y panel inferior con pestañas Editor de bloque / Golpes y SFX. El E2E verifica el piano roll con notas, las dos pestañas y el plegado del Inspector.
- **Partitura a pantalla grande:** en `16-partitura-pantalla-grande.png` (2560×1440) el contenedor mide 2290 px y el libro 2008 px (antes limitado a 1640 px). La notación crece manteniendo 2 compases por fila: SVG de 730 px de alto en cada una de las dos páginas, con 82 y 83 notas.
- **Fluidez:** `scripts/e2e-ui-fluid.mjs` calienta el AudioContext y reproduce 3,2 s en Partitura, Bloques y Estudio. Frame medio 7,1 / 7,2 / 7,0 ms; p95 7,1 / 7,1 / 7,0 ms; sin tirones sostenidos. Las vistas pesadas ya no se re-renderizan con cada tick del transporte: solo actualizan cursores/indicadores mediante selectores; el scheduler de audio dejó de emitir una actualización UI extra cada 24 ms.

## Seguridad y fiabilidad comprobadas

- MCP sin `Authorization` → `401`; token local y comparación en tiempo constante; bind a `127.0.0.1`; validación de `Origin` y versión de protocolo; cuerpo limitado a 1 MB con 413 sin reset.
- Los `ipcMain.handle` y canales de ventana verifican que el remitente sea la ventana principal.
- Guardado atómico, copia de seguridad, cuarentena de corruptos y aviso al usuario. Si primario y backup fallan no se destruye el backup.
- Importación SF2/SF2 de usuario atómica y sin huérfanos; nombres saneados y sin traversal; límites de tamaño.
- Los comandos son atómicos sobre una copia del workspace; los errores no mutan el estado original.
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, CSP restrictiva y navegación externa bloqueada.

## Limitaciones y cosas no verificadas

- **Steinway D, no Steinberg:** el piano incluido es un Steinway Model D «Splendid Grand» de dominio público editado por MuseScore (MIT). No se han copiado muestras de Steinberg The Grand/HALion, que son propietarias. PianoMan no es un host VST.
- **Escucha humana y pulsación física del Nektar SE61:** pendientes de confirmación manual. La lógica MIDI/MIDI Learn y el motor se han probado por código, UI y señal, no con una pulsación física automatizada.
- **Moduladores SF2.01:** se interpretan generadores, capas, bucles, envolventes, atenuación, paneo y afinación; no todos los moduladores del banco original.
- **Otros SF2:** no se admiten `.sf3`; los presets que dependen intensamente de moduladores pueden sonar algo distintos.
- **MIDI importado:** se toma el tempo inicial y el primer compás/tonalidad; si hay cambios de tempo se avisa y se usa un tempo único.
- **Instalador:** construido, no ejecutado. Sin certificado comercial, SmartScreen puede pedir confirmación.
- **UI de partitura:** las notas de Antigravity sobre paginación, entradas numéricas vacías, deshacer por lotes y geometría de notación no estaban verificadas antes del corte; quedan pendientes de revisión funcional.
- **Linter de diseño:** se revisaron accesibilidad y contraste de la interfaz; los avisos heurísticos de microtipografía y color están justificados.
