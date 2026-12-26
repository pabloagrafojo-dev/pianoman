# PianoMan · Aero Studio

**Un DAW diferente para músicos que quieren volver a tocar.**  
Windows x64 · Electron · React · Web Audio · Web MIDI · MCP · MIT

[Descargar la última versión](https://github.com/pabloagrafojo-dev/pianoman/releases/latest) · [Verificación](docs/VERIFICACION.md) · [MCP](docs/MCP.md)

---

## Por qué hice PianoMan

Soy músico. No estoy diciendo que sepa de todo, pero sí que llevo buena parte de mi vida sentado al piano, pensando en canciones y buscando la manera de que una idea no se pierda antes de que el ordenador me pida decidir qué soy: compositor, técnico de sonido, programador o instalador de plugins.

Con los años he abierto muchas herramientas potentes. Y también me he encontrado muchas veces delante de una pantalla llena de opciones que parecía pensada para otra persona. Yo solo quería tocar, escuchar lo que hacía, corregir ese trozo que no me convencía y poder mirarlo escrito en una partitura. Quería que mi teclado MIDI fuera el centro, no un periférico más dentro de un menú.

**PianoMan nace de esa frustración, pero sobre todo de las ganas de volver a hacer música con ganas.**

He construido un sitio donde puedo encender el Nektar, tocar y ver cómo las notas se van escribiendo. Donde puedo parar, seleccionar un trozo, volver a tocar solo eso y conservar el resto. Donde un motivo puede convertirse en un bloque, colocarse como un loop y sostener una idea mientras pruebo otra. Donde hay un piano que suena de verdad, una orquesta que puedo ir levantando por familias, un guion para ordenar la sesión y un archivador de ideas que no me obliga a empezar de cero.

No pretendo que PianoMan sea «el Logic Pro de los pobres» ni una copia de una aplicación de Apple. He querido construir **una herramienta diferente**, inspirada en la forma de trabajar de los DAW profesionales: una estación de bloques clara, pistas con sus regiones, un piano roll para entender un patrón, un canal de golpes y efectos, un editor de partitura que se lee de verdad. Pero con el foco puesto en algo más sencillo: que la música esté delante y que la interfaz no se interponga.

También he añadido un **servidor MCP local** para que una IA pueda ayudarme a leer el estado de la sesión, editar notas o hacerme preguntas sobre lo que suena, sin salir de la sesión ni subir mis ideas a ninguna nube. La IA es una herramienta más; la decisión y la música siguen siendo mías.

No sé si PianoMan será el DAW que alguien estaba buscando, pero sé para quién lo he hecho: para quien alguna vez fue músico y se cansó de que hacer música en un ordenador pareciera un examen. Si estás en ese punto, abre el programa, conecta un teclado —o usa el del ordenador— y prueba.

**Que lo disfrute todo el mundo que lo quiera. De corazón.**

— Pablo Agrafojo

> *English readers:* PianoMan is a local-first Windows DAW for people who come from music, not from engineering. The interface is in Spanish. It combines live MIDI performance, a developing score, editable blocks and loops, an arranger, a mixer, an SFX channel, a synthesized instrument library with bundled SoundFonts, local MCP automation, and export to MIDI, WAV, MP3, PDF and JSON. Download the latest portable or installer from [Releases](https://github.com/pabloagrafojo-dev/pianoman/releases/latest).

---

## Descargar y empezar

La última release publicada es **1.2.0**. El repositorio ya contiene el código de la **1.3.0** (podio del director); sus instaladores están preparados en la carpeta local `release/` y todavía no se han adjuntado a una release de GitHub.

Los instaladores publicados para **Windows 10/11 x64** son:

- **PianoMan-Portable-1.2.0.exe** — no se instala; se abre y ya está.
- **PianoMan-Setup-1.2.0.exe** — instalador para usuario, con acceso directo.

El ejecutable no tiene firma comercial, así que Windows SmartScreen puede mostrar un aviso de editor desconocido. Es normal en una build independiente: «Más información → Ejecutar de todas formas».

1. Abre **PianoMan** y entra en el proyecto de ejemplo **Cuaderno de invierno** o crea uno nuevo.
2. Conecta un teclado MIDI compatible por USB. Si es un **Nektar SE61 / SE49**, PianoMan lo reconoce por su nombre y lo selecciona automáticamente; si hay varios, elígelo en **Ajustes → MIDI y teclado**.
3. Si no tienes teclado a mano, usa el piano de pantalla o las teclas del ordenador (`A W S E D F T G Y H U J K…`).
4. Toca, pulsa **Grabar** (`R`) y mira cómo aparece la partitura. En **Partitura** puedes corregir nota a nota; en **Bloques** puedes convertir un trozo en un loop.
5. Cuando tengas una idea, en **Exportar** tienes MIDI, WAV, MP3, PDF de la partitura, PDF del guion y JSON del proyecto.

Necesita Windows 10 u 11 de 64 bits. Los SoundFonts y el piano principal van incluidos: no hay que descargar nada para empezar.

## Qué lleva dentro

### Tocar y grabar

- Entrada **Web MIDI** sin drivers propietarios: notas, velocity, pedal de sostén (CC64), pitch bend, controladores, Program Change, perfiles para Nektar y **MIDI Learn**.
- Teclado del ordenador y piano en pantalla con ratón o teclado. El pedal visual sostiene también las notas tocadas con ratón u ordenador.
- Grabación con cuantización a 1/4, 1/8, 1/16, 1/32 o sin cuantizar; al soltar la tecla se fija la duración.
- **Punch-in / retoma por compases** para volver a tocar solo un trozo.
- Transporte con reproducción, pausa, stop, bucle por compases, metrónomo con acento y volumen general.

### Inteligencia musical

- **Piano Steinway D** de sonido inicial: muestras «Splendid Grand» de AKAI, en dominio público, editadas por S. Christian Collins para MuseScore General HQ (MIT). El SF2 incluido conserva sus 612 zonas, 144 muestras, capas de velocidad y bucles.
- **GeneralUser GS v1.471** incluido (269 presets, licencia GeneralUser GS v2.0): una selección curada de 43 sonidos está lista al arrancar y los 269 presets se pueden añadir desde la biblioteca.
- **97 instrumentos locales**: 25 sintetizadores propios, cuerdas por secciones, vientos, coro SATB con formantes, percusión sinfónica y presets de GeneralUser GS.
- Importador **SoundFont SF2** propio, sin dependencias nativas, y soporte para muestras de audio como instrumentos cromáticos.
- Biblioteca organizada por familias, favoritos, taller de sonido y catálogo online para descargar bancos con permiso de uso. 

### Orquesta · novedad 1.3.0

- **Orquesta (podio del director):** escenario por familias (cuerdas, maderas, metales, percusión, coro y teclados, arpa y solistas). Un clic en un atril lo pone «en tus manos»; doble clic abre su partitura. Cada familia y cada atril tienen **Solo** y **Callar**; **Tutti** hace sonar a todos.
- **Formar tu orquesta:** contadores por atril y formaciones que se suman (cuarteto, orquesta de cuerda, de cámara, filarmónica, coro SATB). Cada atril recibe automáticamente el sonido mejor valorado de la biblioteca, con su sitio en la sala.
- **Calidad de audio orientativa:** cada sonido muestra un nivel de 1 a 5 (Concierto, Muestreado HQ, Muestreado, Muestra única, Síntesis) y la biblioteca se ordena dentro de cada familia según esa estimación. La valoración es una heurística por origen y metadatos del banco, no un análisis de la señal.
- **Guion del director:** todas las partes compás a compás; arrastrar sobre los compases marca un trozo, con **Tocar trozo** y **Bucle**. En Partitura y Estudio también se puede seleccionar un trozo arrastrando y repetirlo en bucle.

### Partitura, bloques y sesión

- **Partitura editable** en un libro abierto a dos páginas, con piano roll opcional, herramientas de elegir/lápiz/borrar, figuras, rejilla, inspector de nota y pista, copiar/cortar/pegar/mover por compases, transposición, deshacer y rehacer.
- En pantallas grandes la partitura aprovecha el ancho: crece la notación y las dos páginas se reparten el contenido. No hay un tope fijo de 1640 px que deje media pantalla vacía.
- **Arreglista de bloques y loops con interfaz de estación DAW**: pistas con M/S, cabeceras de pista, rejilla de compases y pulsos, regiones con repeticiones, paneo/volumen y efecto de pista. El **Inspector** se puede plegar; el panel inferior alterna entre **Editor de bloque** (piano roll del patrón) y **Golpes y SFX**.
- **Canal de golpes y efectos**: 16 impactos, transiciones y efectos foley sintetizados proceduralmente, para colocar en la línea de tiempo y renderizar en la mezcla.
- **14 efectos DSP de biblioteca** (sala, catedral, cámara, cinta, eco, lo-fi, etc.) por pista o por bloque.
- **Guion del director** para ordenar canciones e indicaciones, mezclador, envíos de reverb/delay/chorus, master, medidores y automatización básica de la mezcla.

### MCP: la IA como asistente, no como dueña

PianoMan incluye un servidor **MCP local** (Streamable HTTP + JSON-RPC), autenticado con token y escuchando solo en `127.0.0.1`. Una IA conectada puede leer el estado en directo, escuchar eventos musicales, editar notas, colocar bloques, golpes SFX o pistas de orquesta, controlar el transporte y renderizar una mezcla para analizarla. Son **19 herramientas y 5 recursos**; la guía completa está en [docs/MCP.md](docs/MCP.md). El puente stdio incluido permite usarlo desde clientes que solo hablan stdio.

Todo está pensado para que la IA ayude a quitar trabajo repetitivo o a proponer variaciones; **ninguna idea sale de tu ordenador** y ninguna herramienta decide por ti.

## Capturas

| | |
|---|---|
| ![Estudio en directo](docs/screenshots/02-estudio.png) **Estudio en directo** | ![Partitura](docs/screenshots/03d-libro-abierto.png) **Partitura en libro abierto** |
| ![Bloques](docs/screenshots/03c-bloques-loops.png) **Editor de bloques tipo estación DAW** | ![Partitura a pantalla grande](docs/screenshots/16-partitura-pantalla-grande.png) **Partitura a 2560 px** |
| ![Instrumentos](docs/screenshots/05-instrumentos.png) **Biblioteca de instrumentos** | ![Mezcla](docs/screenshots/06-mezcla.png) **Mezclador y efectos** |

También hay capturas de [Guion](docs/screenshots/04-guion.png), [Ajustes](docs/screenshots/07-ajustes-apariencia.png), [Nektar](docs/screenshots/07b-ajustes-nektar.png) y [Nuevo proyecto](docs/screenshots/13-nuevo-proyecto-piano.png).

## Datos y privacidad

- **Todo es local.** No hay cuentas, nube, telemetría ni recogida de datos. El catálogo online solo se usa si tú decides descargar un SoundFont.
- Tus proyectos se guardan en `%APPDATA%/PianoMan/workspace.json`, con escritura atómica y copia de seguridad automática. Si se corrompe, la app avisa y conserva los archivos en cuarentena; no sobrescribe el backup bueno.
- Tus SoundFonts, muestras y audios importados van a `%APPDATA%/PianoMan/soundfonts`, `samples` y `audio`. Puedes abrir esa carpeta o exportar el proyecto desde la app.
- El servidor MCP genera un token local aleatorio y solo escucha en `127.0.0.1`. No lo compartas: está en `%APPDATA%/PianoMan/mcp.json`.
- En este repositorio no se incluyen tokens, perfiles de usuario, `workspace.json`, historiales de sesión ni rutas de tu ordenador.

## Para desarrollar

Requisitos: Windows 10/11 x64, Node.js 22 o superior (probado con Node 26) y npm.

```powershell
npm install
npm run dev                              # Vite + Electron en desarrollo
npm run build                            # renderer + proceso principal
npm start                                # ejecutar la app compilada
npm run typecheck                        # TypeScript estricto
npm test                                 # 48 pruebas unitarias
npm run build; npm run test:e2e          # 18 comprobaciones E2E
node scripts/e2e-controls.mjs            # controles, audio, pedal y biblioteca
node scripts/e2e-ui-fluid.mjs            # fluidez y partitura a pantalla grande
npm run pack                             # release/win-unpacked
npm run dist                             # instalador NSIS + portable
```

Estructura:

```text
src/
  shared/      dominio, comandos validados, teoría musical, SF2, MIDI, GM
  main/        Electron principal, store atómico, biblioteca, MCP, preload
  renderer/    React + TypeScript, vistas, editor, Web Audio, estilos
resources/
  soundfonts/  GeneralUser GS v1.471 y SteinwayD-Splendid.sf2
  licenses/    licencias y créditos de los bancos
  mcp-bridge.cjs
scripts/       build principal, dev, icono, verificaciones E2E
tests/         unitarias (Vitest) y E2E (Playwright + Electron)
docs/          MCP, verificación, capturas y ejemplos exportados
build/         iconos de la aplicación
```

Notas útiles:

- `PianoMan-Setup-*.exe` es el instalador; el portable de la raíz y `release/PianoMan-Portable-*.exe` son la misma build. `release/`, `dist/`, `node_modules/`, `artifacts/` y los `.exe` no se versionan: se publican como assets de GitHub Releases.
- Si tu terminal tiene `ELECTRON_RUN_AS_NODE=1`, bórrala antes de `npm start`, `npm run dev` o `npm run dist`; Electron arrancaría como Node y fallaría al buscar `app`.
- En npm 11+ los scripts de instalación pueden quedar bloqueados; si Electron no arranca tras `npm install`, ejecuta `npm install-scripts approve electron` o `node node_modules/electron/install.js`.
- El instalador se construye en este proyecto, pero no se ejecuta durante las pruebas para no modificar el sistema. Sin certificado comercial, SmartScreen puede pedir confirmación.

### Verificación

La versión 1.3.0 se ha comprobado con TypeScript (0 errores), **52 pruebas unitarias**, **18 comprobaciones E2E** del flujo principal, **7 comprobaciones E2E de Orquesta** (en desarrollo y sobre la build empaquetada), controles de audio/MIDI, migración de datos, audio SF2, muestra de audio, app empaquetada y una prueba específica de fluidez. En la prueba de reproducción, el frame medio y el p95 quedan en torno a **7 ms** en Partitura, Bloques y Estudio. La Partitura ocupa **2290 px** de ancho en una ventana de 2560 px, con las dos páginas llenas. El detalle y las evidencias están en [docs/VERIFICACION.md](docs/VERIFICACION.md).

## Licencias y créditos

- **Código de PianoMan:** MIT. Ver [LICENSE](LICENSE).
- **GeneralUser GS v1.471:** licencia GeneralUser GS v2.0 de S. Christian Collins. Incluida en [resources/licenses/GeneralUserGS-LICENSE.txt](resources/licenses/GeneralUserGS-LICENSE.txt) y [GeneralUserGS-README.txt](resources/licenses/GeneralUserGS-README.txt).
- **Piano Steinway D / «Splendid Grand»:** muestras originales de AKAI en dominio público, editadas por S. Christian Collins; el banco MuseScore General HQ es MIT. Créditos, fuentes de las muestras y licencia en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) y [resources/licenses/MuseScoreGeneralHQ-LICENSE.txt](resources/licenses/MuseScoreGeneralHQ-LICENSE.txt). El SF2 original completo no se incluye: solo el preset Grand Piano extraído.
- **Electron, React, ReactDOM, Lucide, adm-zip, LAMEjs:** cada uno conserva su licencia en [resources/licenses](resources/licenses/). LAMEjs va como módulo separado (LGPL-3.0).
- **Ninguna afiliación con Apple, Logic Pro, Steinberg, MuseScore, AKAI, Nektar ni MuseScore General.** Los nombres se usan solo para describir compatibilidad o procedencia.

He puesto especial cuidado en que los bancos incluidos tengan permiso de redistribución. La licencia original de GeneralUser reconoce que algunas de sus muestras provienen de bancos libres antiguos y que su autor no puede garantizar al 100 % su procedencia; ese aviso se conserva íntegro junto al banco para que cualquiera pueda leerlo antes de usarlo o redistribuirlo.

## Estado y límites

- PianoMan es una aplicación **Windows**; no está probada en macOS ni Linux.
- La interfaz está en **español**. La música y las exportaciones no tienen idioma.
- La escucha subjetiva y la pulsación física de un Nektar real dependen del usuario. La detección MIDI, el modo Learn y el motor están probados por software y los controles por teclado del PC y ratón.
- No es un host VST ni un editor de audio destructivo: importa MIDI y audio, pero no transcribe audio a partitura.
- **MIDI y orquestas grandes:** el formato MIDI estándar admite 15 pistas melódicas. Una orquesta formada con más atriles puede exportarse a WAV, MP3, PDF o JSON, pero la exportación MIDI avisará y pedirá reducir pistas.
- No es un clon de Logic Pro ni está afiliado a Apple. El editor de bloques es una estación DAW propia inspirada en ese flujo de trabajo.

Gracias por pasar. Si te sirve para volver a sentarte a tocar, ya ha merecido la pena.

— **Pablo Agrafojo**
