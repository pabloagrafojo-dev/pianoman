import { useState, type ReactNode } from 'react';
import {
  AudioLines,
  BookOpen,
  Bot,
  Download,
  FileJson,
  FileMusic,
  FileText,
  LoaderCircle,
  Music2,
} from 'lucide-react';
import { writeMidiFile } from '../../shared/midiFile';
import { effectiveTrackNotes } from '../../shared/clips';
import { keyName, timeSignatureName } from '../../shared/music';
import { useApp } from '../state/AppContext';
import { studio } from '../state/studio';
import { activeProject, activeSong, activeTrack, findInstrument, formatDuration, songSummary } from '../lib/selectors';
import { audioBufferToMp3, audioBufferToWav } from '../audio/render';
import { buildConductorPdfHtml, buildScorePdfHtml } from '../lib/pdf';
import { Modal } from './Modal';

type ExportId = 'midi' | 'wav' | 'mp3' | 'score-pdf' | 'script-pdf' | 'project-json' | 'ai-orchestra';

function slugify(name: string, fallback = 'pianoman'): string {
  const clean = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return clean || fallback;
}

function ExportRow({
  icon,
  title,
  description,
  meta,
  buttonLabel,
  busy,
  disabled,
  onExport,
  testId,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  meta: string;
  buttonLabel: string;
  busy: boolean;
  disabled: boolean;
  onExport: () => void;
  testId: string;
}) {
  return (
    <article className="export-row">
      <span className="export-row-icon">{icon}</span>
      <div className="export-row-copy">
        <h3>{title}</h3>
        <p>{description}</p>
        <small>{meta}</small>
      </div>
      <button type="button" className="btn btn-secondary btn-sm export-row-btn" disabled={disabled} onClick={onExport} data-testid={testId}>
        {busy ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />}
        {busy ? 'Preparando…' : buttonLabel}
      </button>
    </article>
  );
}

export function ExportModal({ onClose }: { onClose: () => void }) {
  const { workspace, boot, toast } = useApp();
  const project = activeProject(workspace);
  const song = activeSong(workspace);
  const track = activeTrack(workspace);
  const [busy, setBusy] = useState<ExportId | null>(null);

  if (!project || !song || !track) return null;
  const instrument = findInstrument(workspace, track.instrumentId);
  const stats = songSummary(song);
  const base = slugify(song.title, 'cancion');

  const finish = (canceled: boolean, label: string) => {
    if (!canceled) toast(`${label} exportado correctamente.`, 'success');
  };

  const run = async (id: ExportId) => {
    if (busy) return;
    setBusy(id);
    try {
      if (id === 'midi') {
        const bytes = writeMidiFile(song, workspace.instruments);
        const result = await window.pianoMan.saveFile({
          defaultName: `${base}.mid`,
          filters: [{ name: 'MIDI estándar', extensions: ['mid'] }],
          data: bytes,
          encoding: 'binary',
        });
        finish(result.canceled, 'MIDI');
      } else if (id === 'wav' || id === 'mp3') {
        const buffer = await studio.renderSongForExport(song.id);
        if (id === 'wav') {
          const bytes = audioBufferToWav(buffer);
          const result = await window.pianoMan.saveFile({
            defaultName: `${base}.wav`,
            filters: [{ name: 'Audio WAV', extensions: ['wav'] }],
            data: bytes,
            encoding: 'binary',
          });
          finish(result.canceled, 'Audio WAV');
        } else {
          const bytes = await audioBufferToMp3(buffer);
          const result = await window.pianoMan.saveFile({
            defaultName: `${base}.mp3`,
            filters: [{ name: 'Audio MP3', extensions: ['mp3'] }],
            data: bytes,
            encoding: 'binary',
          });
          finish(result.canceled, 'Audio MP3');
        }
      } else if (id === 'score-pdf') {
        const html = buildScorePdfHtml(workspace, project, song, track);
        const result = await window.pianoMan.exportPdf(`${base}-partitura.pdf`, html);
        finish(result.canceled, 'Partitura PDF');
      } else if (id === 'script-pdf') {
        const html = buildConductorPdfHtml(workspace, project);
        const result = await window.pianoMan.exportPdf(`${slugify(project.name, 'proyecto')}-guion.pdf`, html);
        finish(result.canceled, 'Guion PDF');
      } else if (id === 'project-json') {
        const result = await window.pianoMan.saveFile({
          defaultName: `${slugify(project.name, 'proyecto')}-proyecto.json`,
          filters: [{ name: 'Proyecto PianoMan (JSON)', extensions: ['json'] }],
          data: JSON.stringify({ format: 'pianoman-project', version: boot.version, exportedAt: new Date().toISOString(), project }, null, 2),
          encoding: 'utf8',
        });
        finish(result.canceled, 'Proyecto JSON');
      } else if (id === 'ai-orchestra') {
        const buffer = await studio.renderSongForExport(song.id);
        const wavBytes = audioBufferToWav(buffer);
        const savedWav = await window.pianoMan.saveRenderFile(`${base}-ia-orquesta.wav`, wavBytes);
        const brief = {
          format: 'pianoman-ai-orchestra-brief',
          version: boot.version,
          generatedAt: new Date().toISOString(),
          audioPath: savedWav.path,
          durationSeconds: Math.round(buffer.duration * 100) / 100,
          song: {
            id: song.id,
            title: song.title,
            composer: song.composer,
            bpm: song.bpm,
            timeSignature: timeSignatureName(song.timeSignature),
            key: keyName(song.keySignature),
            measures: song.measures,
            globalFx: song.fx,
            cues: song.cues,
          },
          tracks: song.tracks.map((tr) => {
            const inst = findInstrument(workspace, tr.instrumentId);
            return {
              id: tr.id,
              name: tr.name,
              instrumentId: tr.instrumentId,
              instrumentName: inst.name,
              category: inst.category,
              section: inst.section ?? null,
              clef: tr.clef,
              volume: tr.volume,
              pan: tr.pan,
              fxPresetId: tr.fxPresetId ?? null,
              notes: effectiveTrackNotes(song, tr.id),
            };
          }),
          patterns: song.patterns ?? [],
          clips: song.clips ?? [],
          fxHits: song.fxHits ?? [],
        };
        const result = await window.pianoMan.saveFile({
          defaultName: `${base}-dossier-ia.json`,
          filters: [{ name: 'Dossier IA Orquesta (JSON)', extensions: ['json'] }],
          data: JSON.stringify(brief, null, 2),
          encoding: 'utf8',
        });
        if (!result.canceled) toast(`Dossier IA y audio WAV guardados (audio en ${savedWav.path}).`, 'success');
      }
    } catch (error) {
      toast(`No se pudo exportar: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      title="Lleva tu música contigo"
      eyebrow="EXPORTAR · SALIDA DEL ESTUDIO"
      description="Formatos abiertos y listos para compartir, imprimir o seguir produciendo en otra herramienta."
      size="lg"
      onClose={onClose}
      testId="export-modal"
    >
      <div className="export-context">
        <span className="export-context-icon"><Music2 size={20} /></span>
        <div>
          <div className="eyebrow">EXPORTANDO LA CANCIÓN ACTIVA</div>
          <strong>{project.name} / {song.title}</strong>
          <small>{formatDuration(stats.seconds)} · {stats.noteCount} notas · {song.tracks.length} pistas · {song.bpm} BPM</small>
        </div>
      </div>

      <div className="export-list">
        <ExportRow
          icon={<FileMusic size={21} />}
          title="MIDI de la canción"
          description="Todas las pistas de la canción activa, con tempo, compás, tonalidad, programas GM y notas. Formato SMF 1, PPQN 480."
          meta=".mid · se abre en cualquier DAW o notador"
          buttonLabel="Exportar MIDI"
          busy={busy === 'midi'}
          disabled={busy !== null}
          onExport={() => void run('midi')}
          testId="export-midi"
        />
        <ExportRow
          icon={<AudioLines size={21} />}
          title="Audio WAV sin pérdida"
          description="Render offline de todas las pistas, efectos, envíos y audio de acompañamiento, con 16 bits estéreo y cola de reverb incluida."
          meta=".wav · calidad CD / frecuencia del motor de audio"
          buttonLabel="Renderizar WAV"
          busy={busy === 'wav'}
          disabled={busy !== null}
          onExport={() => void run('wav')}
          testId="export-wav"
        />
        <ExportRow
          icon={<AudioLines size={21} />}
          title="Audio MP3 · 192 kbps"
          description="La misma mezcla renderizada y codificada con LAME para compartir, escuchar fuera o enviar al móvil."
          meta=".mp3 · estéreo 192 kbps · puede tardar unos segundos"
          buttonLabel="Renderizar MP3"
          busy={busy === 'mp3'}
          disabled={busy !== null}
          onExport={() => void run('mp3')}
          testId="export-mp3"
        />
        <ExportRow
          icon={<FileText size={21} />}
          title="Partitura en PDF"
          description={`Pentagrama de «${track.name}» (${instrument.name}) con clave, armadura, compases, notas, plicas, silencios e indicaciones del director.`}
          meta={`${stats.bars} compases · A4 · listo para imprimir`}
          buttonLabel="Exportar partitura"
          busy={busy === 'score-pdf'}
          disabled={busy !== null}
          onExport={() => void run('score-pdf')}
          testId="export-score-pdf"
        />
        <ExportRow
          icon={<BookOpen size={21} />}
          title="Guion del director en PDF"
          description="Todas las canciones del proyecto en orden: datos, indicaciones, notas de programa y partitura de la pista guía."
          meta={`${project.songs.length} ${project.songs.length === 1 ? 'canción' : 'canciones'} · A4 · una sección por obra`}
          buttonLabel="Exportar guion"
          busy={busy === 'script-pdf'}
          disabled={busy !== null}
          onExport={() => void run('script-pdf')}
          testId="export-script-pdf"
        />
        <ExportRow
          icon={<Bot size={21} />}
          title="Paquete Orquesta + Audio para IA (MCP)"
          description="Renderiza el WAV completo con loops, efectos de biblioteca y golpes SFX en la carpeta renders/, y guarda el dossier JSON con cada sección de la orquesta listo para tu IA."
          meta=".wav + .json · ideal para dirección orquestal asistida por MCP"
          buttonLabel="Generar para IA"
          busy={busy === 'ai-orchestra'}
          disabled={busy !== null}
          onExport={() => void run('ai-orchestra')}
          testId="export-ai-orchestra"
        />
        <ExportRow
          icon={<FileJson size={21} />}
          title="Proyecto completo en JSON"
          description="Copia legible del proyecto activo: canciones, pistas, notas, cues, instrumentos referenciados y efectos. Ideal para archivar o inspeccionar."
          meta=".json · el proyecto activo (no la biblioteca entera)"
          buttonLabel="Exportar proyecto"
          busy={busy === 'project-json'}
          disabled={busy !== null}
          onExport={() => void run('project-json')}
          testId="export-project-json"
        />
      </div>

      <div className="export-note">
        <Download size={15} />
        <p>Los archivos se guardan donde tú elijas. La exportación de audio se hace en tu equipo: no se envía nada a ningún servidor. Si cierras el diálogo del sistema, no se escribe nada.</p>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-quiet" onClick={onClose}>Cerrar</button>
      </div>
    </Modal>
  );
}
