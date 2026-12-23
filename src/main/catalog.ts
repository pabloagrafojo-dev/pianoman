import type { CatalogItem } from '../shared/types';
import { BUNDLED_SOUNDFONT_NAME } from '../shared/factory';

export const CATALOG: CatalogItem[] = [
  {
    id: 'bundled-generaluser',
    name: 'GeneralUser GS v1.471',
    description:
      'El banco General MIDI/GS de S. Christian Collins, ya incluido en PianoMan. Sonidos muestreados ligeros y muy musicales; añade los 269 presets o empieza por la selección curada.',
    sizeBytes: 31_281_186,
    license: 'GeneralUser GS License v2.0',
    url: '',
    format: 'sf2',
    badge: 'Incluido · 269 presets',
    bundled: true,
  },
  {
    id: 'musescore-general',
    name: 'MuseScore General 0.2',
    description:
      'SoundFont completo de MuseScore, basado en FluidR3Mono: orquesta, coros, pianos y toda la familia General MIDI. Su piano Steinway D ya viene incluido como sonido principal de PianoMan; esto añade el banco completo de 206 MB desde OSU Open Source Lab.',
    sizeBytes: 215_614_036,
    license: 'MIT · FluidR3 / MuseScore General',
    url: 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf2',
    format: 'sf2',
    badge: 'Descarga · 206 MB',
  },
  {
    id: 'fluidr3-gm',
    name: 'FluidR3 GM · archivo ZIP',
    description:
      'El clásico banco FluidR3 GM by Frank Wen, empaquetado en ZIP. PianoMan extrae el SF2 automáticamente y añade sus instrumentos a tu biblioteca.',
    sizeBytes: 131_834_190,
    license: 'MIT · FluidR3 by Frank Wen',
    url: 'https://ftp.osuosl.org/pub/musescore/soundfont/fluid-soundfont.zip',
    format: 'zip',
    badge: 'Descarga · 126 MB',
  },
];

export const BUNDLED_BANK_NAME = 'GeneralUser GS v1.471';
export const BUNDLED_BANK_FILE = BUNDLED_SOUNDFONT_NAME;

export const DOWNLOAD_LIMIT_BYTES = 1_100_000_000;
export const SF2_IMPORT_LIMIT_BYTES = 600_000_000;
export const AUDIO_IMPORT_LIMIT_BYTES = 250_000_000;
export const SAMPLE_IMPORT_LIMIT_BYTES = 120_000_000;
