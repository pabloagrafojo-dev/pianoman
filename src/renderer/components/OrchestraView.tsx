import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowUpCircle,
  Bot,
  Circle,
  FileMusic,
  Hand,
  Headphones,
  Minus,
  Play,
  Plus,
  Repeat2,
  Square,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Instrument, Song, SongTrack, TrackPatch } from '../../shared/types';
import { beatsPerBar, clamp, totalBeats } from '../../shared/music';
import { effectiveTrackNotes } from '../../shared/clips';
import {
  CHAIR_ROLES,
  audioQuality,
  bestInstrumentForRole,
  existingChairCount,
  groupTracksBySection,
  instrumentsOfSection,
  sectionInfo,
  sectionOfInstrument,
  sortByQuality,
  soundingSummary,
  type SectionId,
  type SectionInfo,
} from '../../shared/ensemble';
import { useApp } from '../state/AppContext';
import { studio, useStudioSelector } from '../state/studio';
import { activeProject, activeSong, findInstrument, plural } from '../lib/selectors';
import { QualityBadge, qualityMarks } from './QualityBadge';

/** Colocación en la sala: percusión y coro al fondo, vientos en medio, cuerdas delante. */
const STAGE_ORDER: SectionId[] = ['percussion', 'choir', 'brass', 'woodwinds', 'strings', 'keys'];

function isAudible(song: Song, track: SongTrack): boolean {
  const anySolo = song.tracks.some((t) => t.solo);
  return !track.muted && (!anySolo || track.solo);
}

export function OrchestraView() {
  const { workspace, dispatch, toast, openModal, mcpStatus } = useApp();
  const project = activeProject(workspace);
  const song = activeSong(workspace);
  const transport = useStudioSelector(
    (s) => ({ playing: s.playing, recording: s.recording, preparing: s.preparing }),
    (a, b) => a.playing === b.playing && a.recording === b.recording && a.preparing === b.preparing,
  );

  const groups = useMemo(() => (song ? groupTracksBySection(workspace, song) : []), [workspace, song]);

  if (!project || !song) {
    return (
      <div className="empty-state">
        <span className="empty-icon"><Users size={24} /></span>
        <h2>Abre una canción</h2>
        <p>El podio necesita una canción activa para sentar a la orquesta.</p>
      </div>
    );
  }

  const activeTrack = song.tracks.find((t) => t.id === workspace.ui.activeTrackId) ?? null;
  const sounding = soundingSummary(workspace, song);
  const usedSections = groups.filter((g) => g.tracks.length > 0).length;

  const patchTrack = (trackId: string, patch: TrackPatch) =>
    dispatch({ type: 'track.update', projectId: project.id, songId: song.id, trackId, patch });

  const selectTrack = (trackId: string) => {
    if (trackId !== workspace.ui.activeTrackId) void dispatch({ type: 'ui.set', patch: { activeTrackId: trackId } });
  };

  /** Deja sonando solo los atriles indicados (o todos con `null`) y arranca si está parado. */
  const conduct = async (ids: Set<string> | null) => {
    for (const track of song.tracks) {
      const patch: TrackPatch = {};
      const wanted = ids ? ids.has(track.id) : true;
      const wantSolo = ids ? wanted : false;
      if (track.solo !== wantSolo) patch.solo = wantSolo;
      if (wanted && track.muted) patch.muted = false;
      if (Object.keys(patch).length > 0) await patchTrack(track.id, patch);
    }
    if (!transport.playing && !transport.preparing) await studio.play(false);
  };

  const setSectionMuted = async (tracks: SongTrack[], muted: boolean) => {
    for (const track of tracks) {
      if (track.muted !== muted) await patchTrack(track.id, { muted });
    }
  };

  const openScore = (trackId: string) => {
    void dispatch({ type: 'ui.set', patch: { activeTrackId: trackId, view: 'score' } });
  };

  const byId = new Map(groups.map((g) => [g.section.id, g]));

  return (
    <div className="orch-view" data-testid="orchestra-view">
      <header className="orch-podium">
        <div className="orch-podium-title">
          <span className="eyebrow"><span className="eyebrow-line" /> PODIO DEL DIRECTOR · {song.title}</span>
          <h1>Tu orquesta</h1>
          <p>
            {song.tracks.length === 0
              ? 'Aún no hay nadie en la sala.'
              : `${plural(song.tracks.length, 'atril', 'atriles')} en ${plural(usedSections, 'familia', 'familias')}`}
            <span className="orch-sounding" data-testid="orch-sounding">
              <Volume2 size={13} /> Suena: <strong>{sounding}</strong>
            </span>
          </p>
        </div>

        <div className="orch-podium-actions">
          <TempoPulse song={song} projectId={project.id} />
          <div className="orch-baton">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => void conduct(null)}
              disabled={song.tracks.length === 0}
              title="Todos los atriles suenan juntos"
              data-testid="orch-tutti"
            >
              <Play size={17} fill="currentColor" /> Tutti
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-lg"
              onClick={() => void studio.stop()}
              disabled={!transport.playing && !transport.preparing}
              title="Parar y volver al principio"
            >
              <Square size={15} fill="currentColor" /> Parar
            </button>
          </div>
          <button type="button" className="btn btn-secondary btn-lg" onClick={() => openModal({ type: 'ensemble' })} data-testid="orch-form">
            <Users size={17} /> Formar orquesta
          </button>
        </div>
      </header>

      <div className="orch-body">
        <section className="orch-stage" aria-label="Escenario por familias">
          {STAGE_ORDER.map((id) => {
            const group = byId.get(id);
            if (!group) return null;
            return (
              <SectionCard
                key={id}
                section={group.section}
                tracks={group.tracks}
                song={song}
                activeTrackId={activeTrack?.id ?? null}
                instrumentOf={(track) => findInstrument(workspace, track.instrumentId)}
                onSelect={selectTrack}
                onOpenScore={openScore}
                onPlaySection={() => void conduct(new Set(group.tracks.map((t) => t.id)))}
                onPlayTrack={(track) => { selectTrack(track.id); void conduct(new Set([track.id])); }}
                onToggleSection={() => void setSectionMuted(group.tracks, !group.tracks.every((t) => t.muted))}
                onToggleTrack={(track) => void patchTrack(track.id, { muted: !track.muted })}
                onAdd={() => openModal({ type: 'ensemble', section: id })}
              />
            );
          })}
          <div className="orch-rostrum" aria-hidden="true">
            <span>Podio</span>
          </div>
        </section>

        <aside className="orch-inspector" aria-label="Atril seleccionado">
          {activeTrack ? (
            <ChairInspector
              key={activeTrack.id}
              track={activeTrack}
              song={song}
              recording={transport.recording}
              mcpRunning={mcpStatus.running}
              onPatch={(patch) => void patchTrack(activeTrack.id, patch)}
              onOpenScore={() => openScore(activeTrack.id)}
              onPlaySolo={() => void conduct(new Set([activeTrack.id]))}
              onDelete={async () => {
                const result = await dispatch({ type: 'track.delete', projectId: project.id, songId: song.id, trackId: activeTrack.id });
                if (result.ok) toast(`«${activeTrack.name}» ha dejado la orquesta.`, 'info');
              }}
            />
          ) : (
            <div className="orch-inspector-empty">
              <Hand size={22} />
              <strong>Elige un atril</strong>
              <p>Pincha un instrumento del escenario para ponerlo en tus manos: lo tocas, le escribes su partitura o le cambias el sonido.</p>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openModal({ type: 'ensemble' })}>
                <Users size={14} /> Formar orquesta
              </button>
            </div>
          )}
        </aside>
      </div>

      <DirectorScore
        song={song}
        groups={groups}
        activeTrackId={activeTrack?.id ?? null}
        loopEnabled={workspace.ui.loopEnabled}
        loopStartBar={workspace.ui.loopStartBar}
        loopEndBar={workspace.ui.loopEndBar}
        onSelectTrack={selectTrack}
        onOpenScore={openScore}
        onRange={(startBar, endBar) => void dispatch({ type: 'ui.set', patch: { loopStartBar: startBar, loopEndBar: endBar } })}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pulso del director
// ---------------------------------------------------------------------------

function TempoPulse({ song, projectId }: { song: Song; projectId: string }) {
  const { dispatch } = useApp();
  const taps = useRef<number[]>([]);
  const [flash, setFlash] = useState(0);
  const beatIndex = useStudioSelector((s) => (s.playing ? Math.floor(s.currentBeat + 1e-6) : -1));

  const setBpm = (bpm: number) => {
    const next = clamp(Math.round(bpm), 30, 260);
    if (next !== song.bpm) void dispatch({ type: 'song.update', projectId, songId: song.id, patch: { bpm: next } });
  };

  const tap = () => {
    const now = performance.now();
    const list = taps.current;
    if (list.length > 0 && now - list[list.length - 1] > 2500) list.length = 0;
    list.push(now);
    if (list.length > 6) list.shift();
    setFlash((n) => n + 1);
    if (list.length >= 2) {
      const intervals = list.slice(1).map((t, i) => t - list[i]);
      const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      setBpm(60000 / mean);
    }
  };

  return (
    <div className="orch-tempo" role="group" aria-label="Pulso del director">
      <button type="button" className="orch-tempo-step" onClick={() => setBpm(song.bpm - 1)} aria-label="Bajar el tempo">
        <Minus size={13} />
      </button>
      <button
        type="button"
        className="orch-tap"
        onClick={tap}
        title="Marca el pulso con varios clics seguidos: la orquesta sigue tu tempo, también mientras toca"
        data-testid="orch-tap"
      >
        <span key={`${flash}:${beatIndex}`} className={`orch-tap-light ${flash > 0 || beatIndex >= 0 ? 'is-beat' : ''}`} aria-hidden="true" />
        <span className="orch-tap-bpm">{song.bpm}</span>
        <span className="orch-tap-label">Marcar pulso</span>
      </button>
      <button type="button" className="orch-tempo-step" onClick={() => setBpm(song.bpm + 1)} aria-label="Subir el tempo">
        <Plus size={13} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Familia en el escenario
// ---------------------------------------------------------------------------

interface SectionCardProps {
  section: SectionInfo;
  tracks: SongTrack[];
  song: Song;
  activeTrackId: string | null;
  instrumentOf(track: SongTrack): Instrument;
  onSelect(trackId: string): void;
  onOpenScore(trackId: string): void;
  onPlaySection(): void;
  onPlayTrack(track: SongTrack): void;
  onToggleSection(): void;
  onToggleTrack(track: SongTrack): void;
  onAdd(): void;
}

function SectionCard({
  section,
  tracks,
  song,
  activeTrackId,
  instrumentOf,
  onSelect,
  onOpenScore,
  onPlaySection,
  onPlayTrack,
  onToggleSection,
  onToggleTrack,
  onAdd,
}: SectionCardProps) {
  const allMuted = tracks.length > 0 && tracks.every((t) => t.muted);
  const sounding = tracks.some((t) => isAudible(song, t));
  return (
    <article
      className={`orch-section orch-section--${section.id} ${tracks.length === 0 ? 'is-empty' : ''} ${sounding ? 'is-sounding' : ''}`}
      style={{ ['--sec' as string]: section.color }}
      data-section={section.id}
    >
      <header className="orch-section-head">
        <div className="orch-section-name">
          <strong>{section.name}</strong>
          <small>{tracks.length === 0 ? section.hint : plural(tracks.length, 'atril', 'atriles')}</small>
        </div>
        {tracks.length > 0 && (
          <div className="orch-section-actions">
            <button type="button" className="orch-mini-btn is-play" onClick={onPlaySection} title={`Que toquen solo ${section.plural}`}>
              <Play size={12} fill="currentColor" /> Solo
            </button>
            <button
              type="button"
              className={`orch-mini-btn ${allMuted ? 'is-muted' : ''}`}
              onClick={onToggleSection}
              aria-pressed={allMuted}
              title={allMuted ? `Que vuelvan a sonar ${section.plural}` : `Callar ${section.plural}`}
            >
              {allMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            </button>
          </div>
        )}
        <button type="button" className="orch-mini-btn" onClick={onAdd} title={`Añadir atriles a ${section.name}`} aria-label={`Añadir atriles a ${section.name}`}>
          <Plus size={13} />
        </button>
      </header>

      {tracks.length === 0 ? (
        <button type="button" className="orch-section-empty" onClick={onAdd}>
          <Plus size={14} /> Añadir {section.name.toLowerCase()}
        </button>
      ) : (
        <ul className="orch-chairs">
          {tracks.map((track) => {
            const instrument = instrumentOf(track);
            const audible = isAudible(song, track);
            const notes = effectiveTrackNotes(song, track.id).length;
            return (
              <li key={track.id}>
                <div
                  className={`orch-chair ${track.id === activeTrackId ? 'is-active' : ''} ${audible ? '' : 'is-silent'}`}
                  style={{ ['--chair' as string]: track.color }}
                  data-testid="orch-chair"
                >
                  <button
                    type="button"
                    className="orch-chair-main"
                    onClick={() => onSelect(track.id)}
                    onDoubleClick={() => onOpenScore(track.id)}
                    aria-pressed={track.id === activeTrackId}
                    title="Clic: ponerlo en tus manos · Doble clic: abrir su partitura"
                  >
                    <span className="orch-chair-dot" aria-hidden="true" />
                    <span className="orch-chair-text">
                      <strong>{track.name}</strong>
                      <small>
                        <QualityBadge instrument={instrument} compact />
                        <span>{instrument.name}</span>
                      </small>
                    </span>
                    <span className="orch-chair-notes">{notes === 0 ? 'sin partitura' : plural(notes, 'nota', 'notas')}</span>
                  </button>
                  <button type="button" className="orch-chair-btn" onClick={() => onPlayTrack(track)} title={`Que toque solo ${track.name}`} aria-label={`Que toque solo ${track.name}`}>
                    <Play size={12} fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    className={`orch-chair-btn ${track.muted ? 'is-muted' : ''}`}
                    onClick={() => onToggleTrack(track)}
                    aria-pressed={track.muted}
                    title={track.muted ? `Que vuelva a sonar ${track.name}` : `Callar ${track.name}`}
                    aria-label={track.muted ? `Que vuelva a sonar ${track.name}` : `Callar ${track.name}`}
                  >
                    {track.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Atril seleccionado
// ---------------------------------------------------------------------------

interface ChairInspectorProps {
  track: SongTrack;
  song: Song;
  recording: boolean;
  mcpRunning: boolean;
  onPatch(patch: TrackPatch): void;
  onOpenScore(): void;
  onPlaySolo(): void;
  onDelete(): Promise<void>;
}

function ChairInspector({ track, song, recording, mcpRunning, onPatch, onOpenScore, onPlaySolo, onDelete }: ChairInspectorProps) {
  const { workspace } = useApp();
  const [name, setName] = useState(track.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => setName(track.name), [track.name]);

  const instrument = findInstrument(workspace, track.instrumentId);
  const section = sectionInfo(sectionOfInstrument(instrument));
  const quality = audioQuality(instrument);
  const family = useMemo(() => instrumentsOfSection(workspace, section.id), [workspace, section.id]);
  const others = useMemo(
    () => sortByQuality(workspace.instruments.filter((i) => sectionOfInstrument(i) !== section.id)),
    [workspace, section.id],
  );

  // Si la biblioteca tiene un sonido mejor para este mismo atril, se ofrece.
  const upgrade = useMemo(() => {
    const role = CHAIR_ROLES.find((r) => existingChairCount({ tracks: [track] }, r) > 0);
    if (!role) return null;
    const best = bestInstrumentForRole(workspace, role);
    if (!best || best.id === instrument.id) return null;
    return audioQuality(best).score > quality.score ? best : null;
  }, [workspace, track, instrument.id, quality.score]);

  const commitName = () => {
    const clean = name.trim();
    if (!clean) {
      setName(track.name);
      return;
    }
    if (clean !== track.name) onPatch({ name: clean });
  };

  const noteCount = effectiveTrackNotes(song, track.id).length;
  const panLabel = Math.abs(track.pan) < 0.02 ? 'Centro' : track.pan < 0 ? `Izq. ${Math.round(-track.pan * 100)}` : `Der. ${Math.round(track.pan * 100)}`;

  return (
    <div className="orch-chair-panel" style={{ ['--chair' as string]: track.color }} data-testid="orch-inspector">
      <span className="eyebrow">EN TUS MANOS · {section.name}</span>
      <input
        className="orch-chair-name"
        type="text"
        value={name}
        maxLength={80}
        aria-label="Nombre del atril"
        onChange={(event) => setName(event.target.value)}
        onBlur={commitName}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      <p className="orch-chair-hint">
        Lo que toques ahora en el teclado suena con este instrumento. {noteCount === 0 ? 'Todavía no tiene partitura.' : `Su partitura tiene ${plural(noteCount, 'nota', 'notas')}.`}
      </p>

      <div className="orch-chair-cta">
        <button type="button" className="btn btn-primary" onClick={onOpenScore} data-testid="orch-open-score">
          <FileMusic size={16} /> Abrir su partitura
        </button>
        <button
          type="button"
          className={`btn ${recording ? 'btn-danger' : 'btn-secondary'}`}
          onClick={() => void studio.toggleRecord()}
          title="Toca su parte en el teclado y queda escrita en su partitura"
        >
          <Circle size={13} fill="currentColor" /> {recording ? 'Parar grabación' : 'Tocársela'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onPlaySolo}>
          <Play size={14} fill="currentColor" /> Que toque solo
        </button>
      </div>

      <div className="orch-field">
        <div className="orch-field-head">
          <span>Sonido</span>
          <QualityBadge instrument={instrument} />
        </div>
        <span className="select-wrap">
          <select value={instrument.id} onChange={(event) => onPatch({ instrumentId: event.target.value })} aria-label="Sonido del atril">
            <optgroup label={`${section.name} · de mayor a menor calidad`}>
              {family.map((i) => (
                <option key={i.id} value={i.id}>{qualityMarks(i)}  {i.name}</option>
              ))}
            </optgroup>
            <optgroup label="Resto de la biblioteca">
              {others.map((i) => (
                <option key={i.id} value={i.id}>{qualityMarks(i)}  {i.name}</option>
              ))}
            </optgroup>
          </select>
        </span>
        <small className="orch-field-note">{quality.detail}</small>
        <div className="orch-field-row">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => void studio.previewInstrument(instrument.id)}>
            <Headphones size={14} /> Escuchar
          </button>
          {upgrade && (
            <button type="button" className="btn btn-success-soft btn-sm" onClick={() => onPatch({ instrumentId: upgrade.id })} title={`Cambiar a «${upgrade.name}»`}>
              <ArrowUpCircle size={14} /> Mejor sonido: {upgrade.name}
            </button>
          )}
        </div>
      </div>

      <label className="orch-slider">
        <span>Volumen <strong>{Math.round(track.volume * 100)}%</strong></span>
        <input type="range" min={0} max={1.2} step={0.01} value={track.volume} onChange={(event) => onPatch({ volume: Number(event.target.value) })} />
      </label>
      <label className="orch-slider">
        <span>Sitio en la sala <strong>{panLabel}</strong></span>
        <input type="range" min={-1} max={1} step={0.01} value={track.pan} onChange={(event) => onPatch({ pan: Number(event.target.value) })} />
      </label>

      <div className="orch-field">
        <div className="orch-field-head"><span>Clave</span></div>
        <div className="segmented-field">
          <button type="button" className={track.clef === 'treble' ? 'is-active' : ''} aria-pressed={track.clef === 'treble'} onClick={() => onPatch({ clef: 'treble' })}>𝄞 Sol</button>
          <button type="button" className={track.clef === 'bass' ? 'is-active' : ''} aria-pressed={track.clef === 'bass'} onClick={() => onPatch({ clef: 'bass' })}>𝄢 Fa</button>
        </div>
      </div>

      {mcpRunning && (
        <p className="orch-ai-note">
          <Bot size={14} />
          <span>Tu IA conectada por MCP puede escribir o corregir esta parte: pídele, por ejemplo, «escribe la parte de {track.name}».</span>
        </p>
      )}

      <div className="orch-chair-danger">
        {confirmDelete ? (
          <>
            <span>¿Quitar «{track.name}» y su partitura?</span>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => void onDelete()}>Sí, quitar</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirmDelete(false)}>No</button>
          </>
        ) : (
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirmDelete(true)} disabled={song.tracks.length <= 1} title={song.tracks.length <= 1 ? 'La canción necesita al menos un atril' : undefined}>
            <Trash2 size={14} /> Quitar de la orquesta
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Guion del director: todas las partes a la vista, con selección a ratón
// ---------------------------------------------------------------------------

interface DirectorScoreProps {
  song: Song;
  groups: Array<{ section: SectionInfo; tracks: SongTrack[] }>;
  activeTrackId: string | null;
  loopEnabled: boolean;
  loopStartBar: number;
  loopEndBar: number;
  onSelectTrack(trackId: string): void;
  onOpenScore(trackId: string): void;
  onRange(startBar: number, endBar: number): void;
}

function DirectorScore({ song, groups, activeTrackId, loopEnabled, loopStartBar, loopEndBar, onSelectTrack, onOpenScore, onRange }: DirectorScoreProps) {
  const barLen = beatsPerBar(song.timeSignature);
  const bars = Math.max(1, song.measures, Math.ceil(totalBeats(song) / barLen - 1e-6));
  const lanesRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ anchor: number; bar: number; trackId: string | null } | null>(null);
  const lastLane = useRef<string | null>(null);

  const startBar = drag ? Math.min(drag.anchor, drag.bar) : clamp(loopStartBar, 1, bars);
  const endBar = drag ? Math.max(drag.anchor, drag.bar) : clamp(Math.max(loopStartBar, loopEndBar), startBar, bars);
  const visible = groups.filter((g) => g.tracks.length > 0);

  const barAt = (clientX: number): number => {
    const rect = lanesRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 1;
    return clamp(Math.floor(((clientX - rect.left) / rect.width) * bars) + 1, 1, bars);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const bar = barAt(event.clientX);
    const lane = (event.target as Element).closest<HTMLElement>('[data-track-id]');
    event.currentTarget.setPointerCapture(event.pointerId);
    lastLane.current = lane?.dataset.trackId ?? null;
    setDrag({ anchor: event.shiftKey ? startBar : bar, bar, trackId: lane?.dataset.trackId ?? null });
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const bar = barAt(event.clientX);
    if (bar !== drag.bar) setDrag({ ...drag, bar });
  };
  const onPointerUp = () => {
    if (!drag) return;
    const a = Math.min(drag.anchor, drag.bar);
    const b = Math.max(drag.anchor, drag.bar);
    if (drag.trackId) onSelectTrack(drag.trackId);
    onRange(a, b);
    studio.seek((a - 1) * barLen);
    setDrag(null);
  };

  const labelEvery = bars > 64 ? 8 : bars > 32 ? 4 : bars > 16 ? 2 : 1;

  return (
    <section className="dscore" aria-label="Guion del director" data-testid="director-score">
      <header className="dscore-head">
        <div>
          <span className="eyebrow">GUION DEL DIRECTOR</span>
          <h2>Todas las partes, compás a compás</h2>
        </div>
        <p className="dscore-help">Arrastra con el ratón sobre los compases para marcar un trozo. Doble clic en una parte abre su partitura.</p>
        <div className="dscore-actions">
          <span className="dscore-range" data-testid="dscore-range">
            Trozo: comp. {startBar}{endBar > startBar ? `–${endBar}` : ''}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void studio.playRange(startBar, endBar)} disabled={visible.length === 0}>
            <Play size={13} fill="currentColor" /> Tocar trozo
          </button>
          <button
            type="button"
            className={`btn btn-sm ${loopEnabled ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={loopEnabled}
            onClick={() => void studio.toggleLoop()}
            title="Repetir el trozo marcado una y otra vez"
            data-testid="dscore-loop"
          >
            <Repeat2 size={14} /> Bucle
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => onRange(1, bars)} title="Marcar la obra entera">
            Toda la obra
          </button>
        </div>
      </header>

      {visible.length === 0 ? (
        <p className="dscore-empty">Cuando formes la orquesta verás aquí la parte de cada instrumento.</p>
      ) : (
        <div className="dscore-grid">
          <div className="dscore-labels">
            <div className="dscore-ruler-spacer" />
            {visible.map((group) => (
              <div key={group.section.id} className="dscore-group" style={{ ['--sec' as string]: group.section.color }}>
                <div className="dscore-group-name">{group.section.name}</div>
                {group.tracks.map((track) => (
                  <button
                    key={track.id}
                    type="button"
                    className={`dscore-label ${track.id === activeTrackId ? 'is-active' : ''} ${isAudible(song, track) ? '' : 'is-silent'}`}
                    onClick={() => onSelectTrack(track.id)}
                    onDoubleClick={() => onOpenScore(track.id)}
                    title="Clic: seleccionar · Doble clic: abrir su partitura"
                  >
                    <i style={{ background: track.color }} aria-hidden="true" />
                    <span>{track.name}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>

          <div className="dscore-scroll">
            <div
              className={`dscore-lanes ${drag ? 'is-dragging' : ''}`}
              ref={lanesRef}
              style={{ minWidth: bars * 26, ['--bars' as string]: bars }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => setDrag(null)}
              onDoubleClick={() => {
                if (lastLane.current) onOpenScore(lastLane.current);
              }}
            >
              <div className="dscore-ruler" aria-hidden="true">
                {Array.from({ length: bars }, (_, i) => (
                  <span key={i} className={i + 1 >= startBar && i + 1 <= endBar ? 'is-in-range' : ''}>
                    {i % labelEvery === 0 ? i + 1 : ''}
                  </span>
                ))}
              </div>
              {visible.map((group) => (
                <div key={group.section.id} className="dscore-group-lanes">
                  <div className="dscore-group-gap" />
                  {group.tracks.map((track) => (
                    <TrackLane
                      key={track.id}
                      song={song}
                      track={track}
                      bars={bars}
                      barLen={barLen}
                      active={track.id === activeTrackId}
                      silent={!isAudible(song, track)}
                    />
                  ))}
                </div>
              ))}
              <div
                className={`dscore-selection ${loopEnabled ? 'is-loop' : ''}`}
                style={{ left: `${((startBar - 1) / bars) * 100}%`, width: `${((endBar - startBar + 1) / bars) * 100}%` }}
                aria-hidden="true"
              />
              <DirectorPlayhead totalBeats={bars * barLen} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function TrackLane({
  song,
  track,
  bars,
  barLen,
  active,
  silent,
}: {
  song: Song;
  track: SongTrack;
  bars: number;
  barLen: number;
  active: boolean;
  silent: boolean;
}) {
  const notes = effectiveTrackNotes(song, track.id);
  const total = bars * barLen;
  let low = 127;
  let high = 0;
  for (const note of notes) {
    if (note.pitch < low) low = note.pitch;
    if (note.pitch > high) high = note.pitch;
  }
  const span = Math.max(12, high - low + 1);
  const pad = (span - (high - low + 1)) / 2;
  const rowH = 100 / span;
  return (
    <div
      className={`dscore-lane ${active ? 'is-active' : ''} ${silent ? 'is-silent' : ''}`}
      data-track-id={track.id}
    >
      {notes.length > 0 && (
        <svg viewBox={`0 0 ${total} 100`} preserveAspectRatio="none" aria-hidden="true">
          {notes.map((note) => (
            <rect
              key={note.id}
              x={note.startBeat}
              y={(high - note.pitch + pad) * rowH}
              width={Math.max(0.12, note.durationBeats)}
              height={Math.max(7, rowH)}
              fill={track.color}
            />
          ))}
        </svg>
      )}
    </div>
  );
}

function DirectorPlayhead({ totalBeats: total }: { totalBeats: number }) {
  const beat = useStudioSelector((s) => s.currentBeat);
  const pct = clamp((beat / Math.max(0.001, total)) * 100, 0, 100);
  return <div className="dscore-playhead" style={{ left: `${pct}%` }} aria-hidden="true" />;
}
