# PianoMan 1.3.0 · auditoría de la versión del podio

Fecha: 26 de diciembre de 2026. Base: `566165d` (`feat/podio-director`) más el trabajo sin confirmar de la versión 1.3.0. Este informe se guarda con la versión auditada.

## Veredicto

**APROBADO CON RIESGOS** para actualizar el repositorio con la versión 1.3.0. No se recomienda publicarla como release sin resolver antes los dos defectos P1 de abajo. No hay bloqueantes de compilación, pruebas o seguridad que impidan guardar la versión en Git.

## Lo que se ha comprobado

| Comprobación | Resultado |
|---|---|
| `npm run typecheck` | 0 errores |
| `npm test` | 9 archivos · 52/52 |
| `npm run test:e2e` | 18/18; sin errores no controlados |
| `node scripts/e2e-orchestra.mjs` en desarrollo | 7/7 |
| `node scripts/e2e-orchestra.mjs` sobre `release/win-unpacked` | 7/7 |
| `node scripts/e2e-packaged.mjs` | OK; recursos, transporte y MCP |
| `node scripts/e2e-controls.mjs` | 8/8; audio, teclado y biblioteca |
| `node scripts/e2e-ui-fluid.mjs` | OK; frame medio y p95 ≈ 7 ms |
| Migración 1.0.1 → actual, piano SF2 y muestra de audio | OK |
| `npm run build` | OK; renderer y proceso principal |
| Hashes de `PianoMan.exe`, portable y setup 1.3.0 | Coinciden con `artifacts/SHA256SUMS-1.3.0.txt` |

La app empaquetada de `release/win-unpacked` abrió el inicio, cargó el piano incluido, reprodujo la demo y respondió por MCP. La vista Orquesta, la formación de una orquesta, Solo/Callar/Tutti, Marcar pulso, la selección de trozos y el bucle se probaron en desarrollo y sobre el paquete. El instalador NSIS se construyó; no se ejecutó. No se ha escuchado el audio con oído humano ni se ha probado un mando MIDI físico en esta ronda.

## Defectos abiertos

### P1 · Aviso falso de pérdida de datos en el primer arranque

- **Dónde:** `src/main/store.ts:104-112` (`WorkspaceStore.load`).
- **Qué:** cuando no existe ni `workspace.json` ni `workspace.backup.json` —una instalación nueva—, el método devuelve el mismo aviso que cuando ambos existen pero están corruptos: «No se pudo recuperar el espacio de trabajo ni la copia de seguridad. Se inició un espacio nuevo.»
- **Evidencia:** sonda propia con un directorio vacío: `FRESH_LOAD_NOTICE="No se pudo recuperar el espacio de trabajo ni la copia de seguridad. Se inició un espacio nuevo."`. El aviso se ve en las capturas de primer arranque `docs/screenshots/18-orquesta-inicial.png` y `19-formar-orquesta.png`.
- **Impacto:** todo usuario nuevo ve un mensaje alarmante antes de tocar nada. No perderá datos —el espacio se crea bien—, pero puede creer que la app falla o que ha perdido algo.
- **Arreglo propuesto:** comprobar primero si ambos archivos faltan y devolver `notice: null` con `shouldPersist: true`; mantener el aviso solo cuando exista al menos un archivo corrupto. Añadir una prueba unitaria de directorio vacío sin `console.error`. Regenerar las capturas 18 y 19.
- **Estado:** **abierto**. No se tocó el código funcional en esta pasada para no dejar los binarios empaquetados desalineados con el código.

### P1 · La orquesta formada puede superar el límite de exportación MIDI

- **Dónde:** `src/shared/midiFile.ts:409-412`.
- **Qué:** `writeMidiFile` rechaza canciones con más de 15 pistas, aunque estén vacías. Los presets nuevos permiten formar «Filarmónica» + «Coro SATB», que añaden atriles hasta dejar la canción por encima de 15 pistas.
- **Evidencia:** sonda propia con 22 pistas: `MIDI_EXPORT=ERROR: El MIDI estándar admite 15 pistas melódicas; reduce las pistas para exportar a MIDI.` El límite se dispara por `song.tracks.length`, sin contar solo las pistas con notas.
- **Impacto:** un usuario que acaba de crear la orquesta y pulsa Exportar → MIDI recibe un error y no sabe si el fallo es suyo. WAV, MP3, PDF y JSON siguen disponibles.
- **Mitigación aplicada:** el límite se documenta en `README.md` y en `docs/VERIFICACION.md`. La interfaz ya muestra el error al intentar exportar.
- **Mejora recomendada:** contar solo pistas con notas efectivas al menos, explicar el límite al formar más de 15 atriles y ofrecer WAV/MP3 como alternativa. Un MIDI multipista real para orquestas mayores necesita asignar canales con cuidado.
- **Estado:** **mitigado documentalmente; abierto como limitación conocida**.

## Deuda de seguridad preexistente

`npm audit` (26 dic 2026) informa de 23 avisos en el árbol de dependencias: 4 críticos, 14 altos y 5 moderados. No los introduce el podio: `package.json` solo cambiaba la versión.

- **Producción:** 1 aviso alto directo, `adm-zip` 0.5.16 (extracción de ZIP del catálogo; hay 0.6.1). Los avisos críticos son de herramientas de desarrollo (`vite` 7.1.3 y `vitest` 3.2.4). Electron 38.2.0 acumula avisos altos y moderados; actualizarlo a una rama soportada exige probar y reempaquetar.
- **Riesgo real:** el servidor de desarrollo no se usa en la app empaquetada; el riesgo de `adm-zip` requiere descargar un ZIP manipulado desde el catálogo. No es un bloqueante para actualizar el repositorio, pero sí deuda que debe entrarse en la siguiente ronda y antes de una release pública.
- **Siguiente paso:** actualizar `adm-zip`, `vite`, `vitest`, `electron-builder` y Electron de forma controlada, ejecutar toda la batería y regenerar instaladores.

## Cambios de esta auditoría

- `scripts/e2e-controls.mjs`: recortar el espacio que deja el nuevo distintivo de calidad en `.instrument-cat` antes de comparar la categoría.
- `scripts/e2e-packaged.mjs`: usar el puerto real de `mcp.json` (la app puede subir de 8765 a 8766 si otra instancia ocupa el puerto) en vez de exigir 8765.
- `README.md`, `docs/MCP.md`, `docs/VERIFICACION.md`: reflejar la versión 1.3.0, la vista `orchestra`, el límite MIDI y la verificación real de esta ronda. Se evita anunciar como publicada una release 1.3.0 que todavía no está adjunta en GitHub.
- `ESTADO.md` (excluido de Git por `.git/info/exclude`): actualizado localmente con los artefactos 1.3.0 y sus hashes.

## Nota de producto

El nivel de calidad de audio que muestra la biblioteca (`QualityBadge` / `audioQuality`) es una estimación por origen y nombre del banco, no una medida de la señal. La interfaz y el README lo presentan como orientativo; conviene no usarlo como criterio único cuando dos sonidos estén cerca.
