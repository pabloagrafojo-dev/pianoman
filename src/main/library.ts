import { createHash } from 'node:crypto';
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { open, rm } from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import type { Instrument, Sf2Ref } from '../shared/types';
import type { Sf2File } from '../shared/sf2';
import { parseSf2 } from '../shared/sf2';
import {
  buildCuratedGeneralUserBank,
  buildFullGeneralUserBank,
  buildUserSf2Bank,
} from '../shared/sf2Library';
import {
  AUDIO_IMPORT_LIMIT_BYTES,
  DOWNLOAD_LIMIT_BYTES,
  SAMPLE_IMPORT_LIMIT_BYTES,
  SF2_IMPORT_LIMIT_BYTES,
} from './catalog';

export interface CatalogProgress {
  id: string;
  received: number;
  total: number;
  phase: 'download' | 'extract' | 'import' | 'done' | 'error';
}

export interface DownloadedSf2 {
  sf2Path: string;
  displayName: string;
  cleanupPaths: string[];
}

export interface Sf2ImportResult {
  fileName: string;
  prefix: string;
  instruments: Instrument[];
  bank: Sf2File;
  displayName: string;
}

const SAFE_FILE = /^[a-zA-Z0-9_.-]{1,200}$/;
const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus'];

export function isSafeFileName(name: string): boolean {
  return SAFE_FILE.test(name) && !name.includes('..') && path.basename(name) === name;
}

export function getBundledSoundFontPath(resourcesDir: string): string {
  return path.join(resourcesDir, 'soundfonts', 'GeneralUserGSv1.471.sf2');
}

export function loadBundledSf2(resourcesDir: string): { filePath: string; fileName: string; bank: Sf2File } | null {
  const filePath = getBundledSoundFontPath(resourcesDir);
  if (!existsSync(filePath)) return null;
  try {
    const bank = parseSf2(new Uint8Array(readFileSync(filePath)));
    return { filePath, fileName: path.basename(filePath), bank };
  } catch (error) {
    console.error('[library] No se pudo leer el banco incluido:', error);
    return null;
  }
}

export function getBundledSteinwayPath(resourcesDir: string): string {
  return path.join(resourcesDir, 'soundfonts', 'SteinwayD-Splendid.sf2');
}

/** Banco principal extraído de MuseScore_General.sf2: un único preset Steinway D. */
export function loadBundledSteinway(resourcesDir: string): { filePath: string; fileName: string; bank: Sf2File } | null {
  const filePath = getBundledSteinwayPath(resourcesDir);
  if (!existsSync(filePath)) return null;
  try {
    const bank = parseSf2(new Uint8Array(readFileSync(filePath)));
    return { filePath, fileName: path.basename(filePath), bank };
  } catch (error) {
    console.error('[library] No se pudo leer el piano Steinway incluido:', error);
    return null;
  }
}

export function buildBundledCuratedInstruments(resourcesDir: string): Instrument[] | null {
  const bundled = loadBundledSf2(resourcesDir);
  if (!bundled) return null;
  return buildCuratedGeneralUserBank(bundled.bank, bundled.fileName, 'bundled');
}

export function buildBundledFullInstruments(resourcesDir: string): Instrument[] | null {
  const bundled = loadBundledSf2(resourcesDir);
  if (!bundled) return null;
  return buildFullGeneralUserBank(bundled.bank, bundled.fileName, 'bundled');
}

export function resolveSf2Path(ref: Pick<Sf2Ref, 'fileName' | 'origin'>, dataDir: string, resourcesDir: string): string {
  if (!isSafeFileName(ref.fileName)) throw new Error('Nombre de SoundFont no válido.');
  const base = ref.origin === 'bundled' ? path.join(resourcesDir, 'soundfonts') : path.join(dataDir, 'soundfonts');
  const full = path.join(base, ref.fileName);
  const normalizedBase = path.resolve(base) + path.sep;
  if (!path.resolve(full).startsWith(normalizedBase)) throw new Error('Ruta de SoundFont no permitida.');
  if (!existsSync(full)) throw new Error(`No se encontró el SoundFont «${ref.fileName}».`);
  return full;
}

export function readSf2Bytes(ref: Pick<Sf2Ref, 'fileName' | 'origin'>, dataDir: string, resourcesDir: string): Buffer {
  return readFileSync(resolveSf2Path(ref, dataDir, resourcesDir));
}

export function readSampleBytes(fileName: string, dataDir: string): Buffer {
  if (!isSafeFileName(fileName)) throw new Error('Nombre de muestra no válido.');
  const full = path.join(dataDir, 'samples', fileName);
  if (!path.resolve(full).startsWith(path.resolve(dataDir, 'samples') + path.sep)) throw new Error('Ruta de muestra no permitida.');
  if (!existsSync(full)) throw new Error(`No se encontró la muestra «${fileName}».`);
  return readFileSync(full);
}

function slugify(text: string, fallback = 'soundfont'): string {
  const clean = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return (clean || fallback).slice(0, 44);
}

function sniffSf2(filePath: string): boolean {
  try {
    const head = readHead(filePath, 12);
    return head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'sfbk';
  } catch {
    return false;
  }
}

function readHead(filePath: string, length: number): Buffer {
  const head = Buffer.alloc(length);
  const fd = openSync(filePath, 'r');
  try {
    readSync(fd, head, 0, length, 0);
  } finally {
    closeSync(fd);
  }
  return head;
}

function sniffZip(filePath: string): boolean {
  try {
    const head = readHead(filePath, 4);
    return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  } catch {
    return false;
  }
}

/** Importa un SF2 del usuario, lo copia a datos y devuelve sus instrumentos (aún sin guardar en el store). */
export function importSf2FromPath(sourcePath: string, dataDir: string, displayName?: string): Sf2ImportResult {
  const stat = statSync(sourcePath);
  if (!stat.isFile()) throw new Error('La ruta seleccionada no es un archivo.');
  if (stat.size > SF2_IMPORT_LIMIT_BYTES) throw new Error('El SoundFont supera el límite de 600 MB.');
  if (!sniffSf2(sourcePath)) throw new Error('El archivo no es un SoundFont SF2 válido (cabecera RIFF/sfbk ausente).');
  const bytes = readFileSync(sourcePath);
  const sha = createHash('sha256').update(bytes).digest('hex');
  const hash8 = sha.slice(0, 8);
  const baseName = displayName ?? path.basename(sourcePath, path.extname(sourcePath));
  const fileName = `${slugify(baseName)}-${hash8}.sf2`;
  const soundfontDir = path.join(dataDir, 'soundfonts');
  mkdirSync(soundfontDir, { recursive: true });
  const dest = path.join(soundfontDir, fileName);
  const bank = parseSf2(new Uint8Array(bytes));
  bank.name = baseName;
  let existingIsValid = false;
  if (existsSync(dest)) {
    try {
      const existingBytes = readFileSync(dest);
      existingIsValid = createHash('sha256').update(existingBytes).digest('hex') === sha;
    } catch {
      existingIsValid = false;
    }
  }
  if (!existingIsValid) {
    const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
    try {
      writeFileSync(tmp, bytes);
      renameSync(tmp, dest);
    } catch (error) {
      try {
        rmSync(tmp, { force: true });
      } catch {
        // Limpieza best-effort del temporal.
      }
      throw error;
    }
  }
  const prefix = `sf2.${hash8}`;
  const instruments = buildUserSf2Bank(bank, fileName, prefix, baseName);
  return { fileName, prefix, instruments, bank, displayName: baseName };
}

function audioExtension(filePath: string): string {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  if (!AUDIO_EXTENSIONS.includes(ext)) throw new Error('Formato de audio no admitido. Usa MP3, WAV, OGG, FLAC, M4A, AAC u OPUS.');
  return ext;
}

function sniffAudio(filePath: string, ext: string): boolean {
  const head = readHead(filePath, 12);
  const ascii = (start: number, end: number) => head.toString('ascii', start, end);
  switch (ext) {
    case 'wav':
      return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE';
    case 'mp3':
      return ascii(0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0);
    case 'ogg':
    case 'opus':
      return ascii(0, 4) === 'OggS';
    case 'flac':
      return ascii(0, 4) === 'fLaC';
    case 'm4a':
    case 'aac':
      return ascii(4, 8) === 'ftyp' || (head[0] === 0xff && (head[1] & 0xf0) === 0xf0);
    default:
      return false;
  }
}

export function importSampleInstrument(sourcePath: string, dataDir: string): Instrument {
  const stat = statSync(sourcePath);
  if (!stat.isFile()) throw new Error('La ruta seleccionada no es un archivo.');
  if (stat.size > SAMPLE_IMPORT_LIMIT_BYTES) throw new Error('La muestra supera el límite de 120 MB.');
  if (stat.size < 64) throw new Error('El archivo de audio está vacío o es demasiado pequeño.');
  const ext = audioExtension(sourcePath);
  if (!sniffAudio(sourcePath, ext)) throw new Error('El contenido del archivo no coincide con su extensión de audio.');
  const bytes = readFileSync(sourcePath);
  const hash12 = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  const fileName = `${hash12}.${ext}`;
  const dir = path.join(dataDir, 'samples');
  mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, fileName);
  if (!existsSync(dest)) copyFileSync(sourcePath, dest);
  const originalName = path.basename(sourcePath);
  const name = originalName.replace(/\.[^.]+$/, '').slice(0, 70) || 'Muestra';
  return {
    id: `sample.${hash12}`,
    name,
    category: 'Muestras propias',
    description: `Muestra única importada desde ${originalName}. Se afina cromáticamente a partir de C4; ajusta la nota raíz en el taller.`,
    source: 'sample',
    favorite: false,
    builtin: false,
    tags: ['muestra', 'usuario'],
    sample: {
      fileName,
      originalName,
      rootKey: 60,
      gain: 0.86,
      attack: 0.005,
      release: 0.25,
      loop: false,
    },
    createdAt: new Date().toISOString(),
  };
}

export function importBackingAudioCopy(sourcePath: string, dataDir: string): { fileName: string; originalName: string; sizeBytes: number } {
  const stat = statSync(sourcePath);
  if (!stat.isFile()) throw new Error('La ruta seleccionada no es un archivo.');
  if (stat.size > AUDIO_IMPORT_LIMIT_BYTES) throw new Error('El audio supera el límite de 250 MB.');
  if (stat.size < 64) throw new Error('El archivo de audio está vacío o es demasiado pequeño.');
  const ext = audioExtension(sourcePath);
  if (!sniffAudio(sourcePath, ext)) throw new Error('El contenido del archivo no coincide con su extensión de audio.');
  const bytes = readFileSync(sourcePath);
  const hash12 = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  const fileName = `${hash12}.${ext}`;
  const dir = path.join(dataDir, 'audio');
  mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, fileName);
  if (!existsSync(dest)) copyFileSync(sourcePath, dest);
  return { fileName, originalName: path.basename(sourcePath), sizeBytes: stat.size };
}

export function readBackingAudioBytes(fileName: string, dataDir: string): Buffer {
  if (!isSafeFileName(fileName) || fileName.includes('..')) throw new Error('Nombre de audio no válido.');
  const dir = path.join(dataDir, 'audio');
  const full = path.join(dir, fileName);
  if (!path.resolve(full).startsWith(path.resolve(dir) + path.sep)) throw new Error('Ruta de audio no permitida.');
  if (!existsSync(full)) throw new Error(`No se encontró el audio «${fileName}».`);
  return readFileSync(full);
}

export function describeDownloadError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'AbortError' || /aborted|abort/i.test(error.message)) return 'Descarga cancelada.';
    return error.message;
  }
  return String(error);
}

interface DownloadArgs {
  id: string;
  url: string;
  declaredFormat?: 'sf2' | 'zip';
  expectedName: string;
  dataDir: string;
  publish: (progress: CatalogProgress) => void;
  signal: AbortSignal;
}

/**
 * Descarga un SF2 o un ZIP con SF2, muestra progreso y devuelve una ruta temporal lista para importar.
 * No instala nada en la biblioteca: eso lo hace el proceso principal después de validar el import.
 */
export async function downloadSf2ToTemp(args: DownloadArgs): Promise<DownloadedSf2> {
  let parsed: URL;
  try {
    parsed = new URL(args.url);
  } catch {
    throw new Error('URL no válida.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Solo se permiten URLs http o https.');
  if (parsed.username || parsed.password) throw new Error('La URL no puede contener credenciales.');

  const downloadsDir = path.join(args.dataDir, 'downloads');
  mkdirSync(downloadsDir, { recursive: true });
  const stamp = Date.now();
  const safeId = args.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'download';
  const partPath = path.join(downloadsDir, `${safeId}-${stamp}.part`);
  const cleanupPaths: string[] = [partPath];

  args.publish({ id: args.id, received: 0, total: 0, phase: 'download' });
  let response: Response;
  try {
    response = await fetch(parsed.toString(), { redirect: 'follow', signal: args.signal });
  } catch (error) {
    throw new Error(`No se pudo conectar con el servidor: ${describeDownloadError(error)}`);
  }
  if (!response.ok) {
    await rm(partPath, { force: true });
    throw new Error(`El servidor respondió ${response.status}. Prueba de nuevo o usa otra fuente.`);
  }
  if (!response.body) {
    await rm(partPath, { force: true });
    throw new Error('El servidor no envió contenido.');
  }
  const headerTotal = Number(response.headers.get('content-length') ?? 0);
  const total = Number.isFinite(headerTotal) && headerTotal > 0 ? headerTotal : 0;
  if (total > DOWNLOAD_LIMIT_BYTES) throw new Error('El archivo remoto supera el límite de descarga de 1,1 GB.');

  const handle = await open(partPath, 'w');
  let received = 0;
  let lastReport = 0;
  try {
    const reader = response.body.getReader();
    for (;;) {
      if (args.signal.aborted) throw Object.assign(new Error('Descarga cancelada.'), { name: 'AbortError' });
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      received += value.byteLength;
      if (received > DOWNLOAD_LIMIT_BYTES) {
        await reader.cancel();
        throw new Error('La descarga supera el límite permitido de 1,1 GB.');
      }
      await handle.write(value);
      const now = Date.now();
      if (now - lastReport > 140 || (total > 0 && received >= total)) {
        lastReport = now;
        args.publish({ id: args.id, received, total, phase: 'download' });
      }
    }
  } catch (error) {
    await handle.close().catch(() => undefined);
    await rm(partPath, { force: true }).catch(() => undefined);
    throw error;
  }
  await handle.close();
  if (received < 32) {
    await rm(partPath, { force: true }).catch(() => undefined);
    throw new Error('La descarga quedó vacía; el servidor no devolvió el archivo.');
  }
  args.publish({ id: args.id, received, total: total || received, phase: 'download' });

  const looksZip = sniffZip(partPath);
  const looksSf2 = sniffSf2(partPath);
  if (!looksZip && !looksSf2) {
    await rm(partPath, { force: true }).catch(() => undefined);
    throw new Error('El archivo descargado no es un SoundFont SF2 ni un ZIP con SF2.');
  }

  if (looksSf2) {
    return { sf2Path: partPath, displayName: args.expectedName, cleanupPaths };
  }

  args.publish({ id: args.id, received, total: total || received, phase: 'extract' });
  try {
    let zip: AdmZip;
    try {
      zip = new AdmZip(partPath);
    } catch (error) {
      throw new Error(`No se pudo abrir el ZIP descargado: ${describeDownloadError(error)}`);
    }
    const entries = zip
      .getEntries()
      .filter((e) => !e.isDirectory && /\.sf2$/i.test(e.entryName))
      .sort((a, b) => b.header.size - a.header.size);
    const best = entries[0];
    if (!best) throw new Error('El ZIP no contiene ningún archivo .sf2.');
    if (best.header.size > SF2_IMPORT_LIMIT_BYTES) {
      throw new Error('El SoundFont dentro del ZIP supera el límite de 600 MB.');
    }
    const extractPath = path.join(downloadsDir, `${safeId}-${stamp}-extracted.sf2`);
    cleanupPaths.push(extractPath);
    zip.extractEntryTo(best, downloadsDir, false, true, false, `${safeId}-${stamp}-extracted.sf2`);
    if (!existsSync(extractPath) || !sniffSf2(extractPath)) {
      throw new Error('El SF2 extraído del ZIP no es válido.');
    }
    return { sf2Path: extractPath, displayName: args.expectedName, cleanupPaths };
  } catch (error) {
    // Cualquier fallo al abrir/extraer el ZIP debe limpiar el .part y el .sf2 parcial;
    // el llamador aún no conoce cleanupPaths porque la función no ha retornado.
    for (const p of cleanupPaths) await rm(p, { force: true }).catch(() => undefined);
    throw error;
  }
}

export function cleanupDownload(paths: string[]): void {
  for (const p of paths) {
    try {
      if (existsSync(p)) unlinkSync(p);
    } catch {
      // Limpieza best-effort de temporales.
    }
  }
}
