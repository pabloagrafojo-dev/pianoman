# Avisos de terceros · PianoMan 1.2.0

PianoMan es software original escrito para este proyecto (MIT, ver [`LICENSE`](LICENSE)). Se apoya en las siguientes piezas; las licencias completas de las bibliotecas incluidas viajan en [`resources/licenses/`](resources/licenses/).

| Componente | Uso | Licencia | Autor / enlace |
|---|---|---|---|
| **GeneralUser GS v1.471** | Banco SoundFont incluido (31 281 186 bytes) y selección curada de presets | GeneralUser GS License v2.0 | S. Christian Collins · <https://www.schristiancollins.com/generaluser.php> |
| **MuseScore General HQ 0.2.1 · Grand Piano** | Piano Steinway Model D incluido y predeterminado (`SteinwayD-Splendid.sf2`, 100 413 952 bytes) | MIT; muestras «Splendid Grand» de AKAI en dominio público | Muestras: AKAI · edición: S. Christian Collins · <https://musescore.org> |
| **Electron 38.2.0** | Contenedor de escritorio (Chromium + Node) | MIT | OpenJS Foundation / Electron · <https://www.electronjs.org> |
| **React 19.1.1 / ReactDOM** | Interfaz de usuario | MIT | Meta Platforms · <https://react.dev> |
| **Lucide React** | Iconografía lineal | ISC | Lucide Contributors · <https://lucide.dev> |
| **@breezystack/lamejs 1.2.7** | Codificador MP3 (LAME port) | LGPL-3.0 | Alex Zhukov / breezystack · <https://github.com/shijinyu/lamejs> |
| **adm-zip 0.5.16** | Extracción de ZIP con SoundFonts | MIT | bwl21 / adm-zip · <https://github.com/cthackers/adm-zip> |
| **Vite, TypeScript, esbuild, Vitest, Playwright** | Herramientas de compilación y pruebas (no se distribuyen como parte de la app) | MIT / Apache-2.0 | sus respectivos autores |

## GeneralUser GS

El banco GeneralUser GS se incluye sin modificar (`resources/soundfonts/GeneralUserGSv1.471.sf2`). Su licencia autoriza expresamente usar y distribuir el banco en proyectos de software, modificarlo y empaquetarlo. Se incluyen `GeneralUserGS-LICENSE.txt` y `GeneralUserGS-README.txt` junto al SF2 y en `resources/licenses/`.

La propia licencia de GeneralUser GS (v2.0) conserva una advertencia de su autor: algunas muestras proceden de bancos libres antiguos y no puede garantizar al 100 % el origen de todas ellas. El texto completo se incluye sin modificar en `resources/licenses/GeneralUserGS-LICENSE.txt`; se recomienda leerlo antes de un uso comercial o de una redistribución distinta de la prevista por el autor.

## Piano Steinway D · «Splendid Grand»

El sonido predeterminado es un extracto del preset `000:000 Grand Piano` de **MuseScore_General_Full.sf2 0.2.1 (HQ)**. Las muestras originales «Splendid Grand» fueron grabadas por AKAI con un Steinway Model D y liberadas como dominio público; S. Christian Collins las editó y programó para MuseScore General, cuyo banco se distribuye bajo licencia MIT. El archivo incluido conserva las 612 zonas, 144 muestras, capas de velocidad y bucles del preset original; se ha reempaquetado como SF2 independiente de un solo instrumento para PianoMan. Se conservan los avisos de autoría y la licencia en `resources/licenses/MuseScoreGeneralHQ-LICENSE.txt`, la documentación en `MuseScoreGeneralHQ-README.md` y las fuentes de muestras en `MuseScoreGeneralHQ-Sample-Sources.csv`.

El paquete Debian de referencia es `musescore-general-soundfont-lossless_0.2.1-1_all.deb` (Debian, sección sound). El SF2 original completo no se incluye entero: solo este preset extraído.

## Catálogo online

Los SoundFonts completos **MuseScore General 0.2** y **FluidR3 GM** del catálogo no se distribuyen con la aplicación: el usuario decide descargarlos desde los enlaces del catálogo (OSU Open Source Lab / MuseScore). Sus licencias se muestran en el catálogo antes de descargar (MIT, con atribución a FluidR3 / Frank Wen y MuseScore General). Drive, disponibilidad y tiempos dependen de esos servidores externos. El piano extraído de MuseScore General HQ que sí se incluye está documentado arriba.

## Nota sobre LAMEjs

LAMEjs se incluye como módulo JavaScript separado dentro del paquete (`assets/lamejs-*.js`) y se carga bajo demanda al exportar MP3. Su código fuente y esta licencia están disponibles en `resources/licenses/LAMEjs-LICENSE.txt` y en el paquete npm original. El resto del código de PianoMan puede distribuirse bajo MIT.
