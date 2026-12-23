import type { Clef, Project, Song, SongTrack, TimeSignature, Workspace } from '../../shared/types';
import {
  barBeat,
  beatsPerBar,
  keyShortName as fmtShortKey,
  keyName,
  formatSeconds,
  timeSignatureName,
  totalBeats,
} from '../../shared/music';
import { buildSheetModel, stepToY } from './notation';
import { effectiveTrackNotes } from '../../shared/clips';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeColor(value: string | undefined, fallback = '#1b2c34'): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function fmtNote(tag: string, attrs: Record<string, string | number>, body = ''): string {
  const attrText = Object.entries(attrs)
    .map(([k, v]) => `${k}="${esc(v)}"`)
    .join(' ');
  return body ? `<${tag} ${attrText}>${body}</${tag}>` : `<${tag} ${attrText}/>`;
}

export function sheetSvgMarkup(
  notes: SongTrack['notes'],
  timeSignature: TimeSignature,
  keySignature: Project['songs'][number]['keySignature'],
  clef: Clef,
  measureCount: number,
  trackColor: string,
  width = 720,
  zoom = 0.78,
): string {
  const color = safeColor(trackColor);
  const model = buildSheetModel({
    notes: notes.map((n) => ({ ...n, color }) as SongTrack['notes'][number]),
    timeSignature,
    keySignature,
    clef,
    measureCount,
    width,
    zoom,
  });
  const z = model.zoom;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${model.width} ${model.height}" width="100%" role="img" aria-label="Partitura">`);

  for (const row of model.rows) {
    const first = row.measures[0];
    if (!first) continue;
    const last = row.measures[row.measures.length - 1];
    const x0 = model.marginX;
    const x1 = last.x + last.width;
    for (let i = 0; i < 5; i++) {
      out.push(fmtNote('line', { x1: x0, x2: x1, y1: row.staffTop + i * row.lineGap, y2: row.staffTop + i * row.lineGap, stroke: '#203039', 'stroke-width': 0.8 }));
    }
    for (const measure of row.measures) {
      out.push(fmtNote('line', { x1: measure.x, x2: measure.x, y1: row.staffTop, y2: row.staffBottom, stroke: '#203039', 'stroke-width': 0.9 }));
      out.push(fmtNote('line', { x1: measure.x + measure.width, x2: measure.x + measure.width, y1: row.staffTop, y2: row.staffBottom, stroke: '#203039', 'stroke-width': 0.9 }));
      if (measure.isFinal) out.push(fmtNote('line', { x1: measure.x + measure.width - 3 * z, x2: measure.x + measure.width - 3 * z, y1: row.staffTop, y2: row.staffBottom, stroke: '#203039', 'stroke-width': 0.9 }));
      out.push(`<text x="${measure.x + 4 * z}" y="${row.y + 15 * z}" font-family="Consolas, monospace" font-size="${8.2 * z}" fill="#657781">${measure.index + 1}</text>`);
    }
    if (first.isFirstOverall) {
      out.push(`<text x="${first.x + 6 * z}" y="${row.staffBottom + 4 * z}" font-family="Cambria Math, Segoe UI Symbol, serif" font-size="${50 * z}" fill="#14232b">${clef === 'treble' ? '𝄞' : '𝄢'}</text>`);
      model.keySymbols.forEach((sym, i) => {
        const y = stepToY(sym.stepIndex, clef, row.staffBottom, row.lineGap) + 4 * z;
        out.push(`<text x="${first.x + 44 * z + i * 11 * z}" y="${y}" text-anchor="middle" font-family="Cambria Math, Segoe UI Symbol, serif" font-size="${17 * z}" fill="#14232b">${sym.glyph}</text>`);
      });
      const tx = first.x + 50 * z + model.keySymbols.length * 11 * z + 5 * z;
      out.push(`<text x="${tx}" y="${row.staffTop + 18 * z}" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="${21 * z}" fill="#14232b">${timeSignature.numerator}</text>`);
      out.push(`<text x="${tx}" y="${row.staffTop + 37 * z}" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="${21 * z}" fill="#14232b">${timeSignature.denominator}</text>`);
    }
    for (const measure of row.measures) {
      if (model.emptyMeasures.includes(measure.index)) {
        out.push(fmtNote('rect', { x: measure.noteStartX + measure.noteAreaWidth * 0.44, y: row.staffTop + row.lineGap, width: 10 * z, height: row.lineGap * 0.55, rx: 1, fill: '#73858d' }));
      }
    }
  }

  // Ties
  const segByKey = new Map(model.segments.map((s) => [s.key, s]));
  for (const seg of model.segments) {
    if (!seg.tiedTo) continue;
    const next = segByKey.get(`${seg.noteId}:${seg.segmentIndex + 1}`);
    if (!next || next.rowIndex !== seg.rowIndex) continue;
    const ax = seg.x + 10 * z;
    const bx = next.x - 10 * z;
    if (bx <= ax + 5) continue;
    const bend = (bx - ax) * 0.5;
    out.push(fmtNote('path', { d: `M ${ax} ${seg.y - 9 * z} Q ${(ax + bx) / 2} ${seg.y - 9 * z - bend} ${bx} ${next.y - 9 * z}`, fill: 'none', stroke: color, 'stroke-width': 1.3 * z, opacity: 0.8 }));
  }

  // Notes
  for (const seg of model.segments) {
    for (const ly of seg.ledgerLines) {
      out.push(fmtNote('line', { x1: seg.x - 10 * z, x2: seg.x + 10 * z, y1: ly, y2: ly, stroke: '#31434c', 'stroke-width': z }));
    }
    if (seg.accidental) {
      out.push(`<text x="${seg.x - 17.5 * z}" y="${seg.y + 4.5 * z}" text-anchor="middle" font-family="Cambria Math, Segoe UI Symbol, serif" font-size="${18 * z}" fill="${color}">${seg.accidental}</text>`);
    }
    const stemX = seg.x + (seg.stemUp ? 5.1 : -5.1) * z;
    const stemEnd = seg.stemUp ? seg.y - 31 * z : seg.y + 31 * z;
    if (!seg.whole) {
      out.push(fmtNote('line', { x1: stemX, y1: seg.y + (seg.stemUp ? 0.2 : -0.2) * z, x2: stemX, y2: stemEnd, stroke: color, 'stroke-width': 1.5 * z, 'stroke-linecap': 'round' }));
      for (let f = 0; f < seg.flags; f++) {
        const d = seg.stemUp
          ? `M ${stemX} ${stemEnd + f * 5.2 * z} Q ${stemX + 10 * z} ${stemEnd + f * 5.2 * z + 4 * z} ${stemX + 7 * z} ${stemEnd + f * 5.2 * z + 13 * z}`
          : `M ${stemX} ${stemEnd - f * 5.2 * z} Q ${stemX - 10 * z} ${stemEnd - f * 5.2 * z - 4 * z} ${stemX - 7 * z} ${stemEnd - f * 5.2 * z - 13 * z}`;
        out.push(fmtNote('path', { d, fill: 'none', stroke: color, 'stroke-width': 2 * z, 'stroke-linecap': 'round' }));
      }
    }
    out.push(fmtNote('ellipse', {
      cx: seg.x,
      cy: seg.y,
      rx: (seg.whole ? 7.2 : 6.1) * z,
      ry: 4.3 * z,
      fill: seg.filled ? color : '#ffffff',
      stroke: color,
      'stroke-width': 1.55 * z,
      transform: `rotate(-20 ${seg.x} ${seg.y})`,
    }));
    if (seg.dotted) out.push(fmtNote('circle', { cx: seg.x + (seg.stemUp ? 11.5 : -11.5) * z, cy: seg.y - 1.2 * z, r: 1.7 * z, fill: color }));
  }
  out.push('</svg>');
  return out.join('');
}

const BASE_CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #14232b; font-size: 10.5pt; line-height: 1.5; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .eyebrow { font-family: Consolas, 'Courier New', monospace; font-size: 7.5pt; letter-spacing: .14em; text-transform: uppercase; color: #0b6f79; font-weight: 700; }
  h1, h2, h3 { font-family: Georgia, 'Times New Roman', serif; font-weight: 400; margin: 0; color: #14232b; }
  h1 { font-size: 28pt; line-height: 1.05; margin: 5pt 0 6pt; letter-spacing: -.02em; }
  h2 { font-size: 19pt; line-height: 1.12; margin: 4pt 0 3pt; }
  h3 { font-size: 12.5pt; margin: 3pt 0 3pt; }
  p { margin: 3pt 0; color: #344a55; }
  .topline { display: flex; justify-content: space-between; gap: 12pt; border-bottom: 1.5pt solid #14232b; padding-bottom: 8pt; margin-bottom: 12pt; }
  .topline-right { text-align: right; font-family: Consolas, monospace; font-size: 7.5pt; color: #586e79; white-space: nowrap; }
  .meta { display: flex; flex-wrap: wrap; gap: 0; border-top: 1pt solid #cad5d9; border-bottom: 1pt solid #cad5d9; margin: 10pt 0 12pt; }
  .meta div { flex: 1 1 22%; padding: 7pt 9pt 7pt 0; min-width: 90pt; }
  .meta span { display: block; font-family: Consolas, monospace; font-size: 6.8pt; letter-spacing: .12em; color: #687d86; text-transform: uppercase; }
  .meta strong { display: block; font-size: 10.5pt; margin-top: 2pt; }
  .sheet-wrap { width: 100%; margin: 6pt 0 10pt; }
  .sheet-wrap svg { width: 100%; height: auto; display: block; }
  table.cues { width: 100%; border-collapse: collapse; margin-top: 8pt; font-size: 9pt; }
  table.cues th { text-align: left; font-family: Consolas, monospace; font-size: 7pt; letter-spacing: .1em; color: #657984; font-weight: 400; border-bottom: 1pt solid #b9c8ce; padding: 4pt 6pt 4pt 0; }
  table.cues td { padding: 5pt 8pt 5pt 0; vertical-align: top; border-bottom: .6pt solid #dbe4e7; }
  table.cues td.bar { font-family: Consolas, monospace; font-size: 8.5pt; white-space: nowrap; color: #0b6f79; font-weight: 700; width: 50pt; }
  table.cues td.label { font-weight: 700; width: 115pt; }
  .foot { margin-top: 16pt; border-top: 1pt solid #cad5d9; padding-top: 5pt; font-family: Consolas, monospace; font-size: 7pt; color: #6b7e87; display: flex; justify-content: space-between; gap: 12pt; }
  .small { font-size: 9pt; color: #536873; }
  code { font-family: Consolas, monospace; font-size: 8.5pt; }
  .song-block { page-break-inside: avoid; }
  .song-block + .song-block { page-break-before: always; border-top: none; margin-top: 0; padding-top: 0; }
  .sequence-line { display: flex; gap: 8pt; align-items: baseline; }
  .sequence-number { font-family: Consolas, monospace; color: #0b6f79; font-size: 10pt; font-weight: 700; }
  @page { size: A4; margin: 12mm 13mm 13mm; }
`;

function page(title: string, body: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${BASE_CSS}</style></head><body>${body}</body></html>`;
}

function cuesTable(song: Song): string {
  if (song.cues.length === 0) return '';
  const rows = [...song.cues]
    .sort((a, b) => a.beat - b.beat)
    .map((cue) => {
      const pos = barBeat(cue.beat, song.timeSignature);
      return `<tr><td class="bar">Comp. ${pos.bar} · ${pos.beat}</td><td class="label">${esc(cue.label)}</td><td>${esc(cue.note)}</td></tr>`;
    })
    .join('');
  return `<h3>Indicaciones del director</h3><table class="cues"><thead><tr><th>Posición</th><th>Título</th><th>Nota</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function songFacts(song: Song): string {
  return `<div class="meta">
    <div><span>Compás</span><strong>${esc(timeSignatureName(song.timeSignature))}</strong></div>
    <div><span>Tonalidad</span><strong>${esc(fmtShortKey(song.keySignature))}</strong></div>
    <div><span>Tempo</span><strong>${song.bpm} BPM</strong></div>
    <div><span>Duración</span><strong>${esc(formatSeconds((totalBeats(song) / song.bpm) * 60))}</strong></div>
    <div><span>Compases</span><strong>${Math.max(song.measures, Math.ceil(totalBeats(song) / beatsPerBar(song.timeSignature) - 1e-6))}</strong></div>
    <div><span>Pistas</span><strong>${song.tracks.length}</strong></div>
  </div>`;
}

export function buildScorePdfHtml(workspace: Workspace, project: Project, song: Song, track: SongTrack): string {
  const barLen = beatsPerBar(song.timeSignature);
  const measureCount = Math.max(song.measures, Math.ceil(totalBeats(song) / barLen - 1e-6));
  const instrument = workspace.instruments.find((i) => i.id === track.instrumentId);
  const svg = sheetSvgMarkup(effectiveTrackNotes(song, track.id), song.timeSignature, song.keySignature, track.clef, measureCount, track.color, 720, measureCount > 48 ? 0.7 : 0.78);
  const body = `
    <div class="topline"><div><div class="eyebrow">${esc(project.name)} · Partitura</div><h1>${esc(song.title)}</h1><p>${esc(song.composer || 'Sin compositor indicado')} · ${esc(song.description)}</p></div><div class="topline-right">PIANOMAN · AERO STUDIO<br/>${new Date().toLocaleDateString('es-ES')}</div></div>
    ${songFacts(song)}
    <div class="eyebrow">${esc(track.name)} · ${esc(instrument?.name ?? 'Instrumento')} · Clave de ${track.clef === 'treble' ? 'Sol' : 'Fa'}</div>
    <div class="sheet-wrap">${svg}</div>
    ${cuesTable(song)}
    <div class="foot"><span>PianoMan · Aero Studio</span><span>${esc(project.name)} · ${esc(song.title)} · ${esc(keyName(song.keySignature))}</span></div>
  `;
  return page(`${song.title} · Partitura`, body);
}

export function buildConductorPdfHtml(workspace: Workspace, project: Project): string {
  const totalSeconds = project.songs.reduce((sum, song) => sum + (totalBeats(song) / song.bpm) * 60, 0);
  const blocks = project.songs
    .map((song, index) => {
      const barLen = beatsPerBar(song.timeSignature);
      const measureCount = Math.max(song.measures, Math.ceil(totalBeats(song) / barLen - 1e-6));
      const guide = song.tracks[0];
      const instrument = guide ? workspace.instruments.find((i) => i.id === guide.instrumentId) : undefined;
      const svg = guide
        ? sheetSvgMarkup(effectiveTrackNotes(song, guide.id), song.timeSignature, song.keySignature, guide.clef, measureCount, guide.color, 720, measureCount > 32 ? 0.68 : 0.74)
        : '';
      return `<section class="song-block">
        <div class="sequence-line"><span class="sequence-number">${String(index + 1).padStart(2, '0')}</span><div><div class="eyebrow">Canción ${index + 1} de ${project.songs.length}</div><h2>${esc(song.title)}</h2></div></div>
        <p>${esc(song.composer ? `${song.composer} · ` : '')}${esc(song.description || 'Sin notas de programa.')}</p>
        ${songFacts(song)}
        ${cuesTable(song)}
        ${guide ? `<div class="eyebrow" style="margin-top:12pt">${esc(guide.name)} · ${esc(instrument?.name ?? 'Instrumento')}</div><div class="sheet-wrap">${svg}</div>` : ''}
        <div class="foot"><span>Guion del director · ${esc(project.name)}</span><span>Canción ${index + 1} / ${project.songs.length}</span></div>
      </section>`;
    })
    .join('');
  const body = `
    <div class="topline"><div><div class="eyebrow">GUION DEL DIRECTOR</div><h1>${esc(project.name)}</h1><p>${esc(project.description || 'Guion de sesión')}</p></div><div class="topline-right">PIANOMAN · AERO STUDIO<br/>${new Date().toLocaleDateString('es-ES')}</div></div>
    <div class="meta"><div><span>Programa</span><strong>${project.songs.length} ${project.songs.length === 1 ? 'canción' : 'canciones'}</strong></div><div><span>Duración estimada</span><strong>${esc(formatSeconds(totalSeconds))}</strong></div><div><span>Orden</span><strong>${project.songs.map((s) => s.title).map(esc).join(' · ')}</strong></div></div>
    ${blocks}
    <div class="foot"><span>PianoMan · Aero Studio</span><span>Guion generado el ${new Date().toLocaleString('es-ES')}</span></div>
  `;
  return page(`${project.name} · Guion del director`, body);
}
