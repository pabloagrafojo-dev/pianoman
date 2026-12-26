import { useEffect, useMemo, useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronDown,
  CloudDownload,
  Drum,
  Guitar,
  Heart,
  Library,
  Megaphone,
  Mic,
  Music2,
  Piano,
  Play,
  Radio,
  Search,
  Sparkles,
  Upload,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import type { Instrument } from '../../shared/types';
import { INSTRUMENT_CATEGORIES } from '../../shared/builtinInstruments';
import { getDefaultInstrument, instrumentsByFamily, newTrackId } from '../../shared/factory';
import { QualityBadge } from './QualityBadge';
import { ORCHESTRA_TEMPLATES, resolveTemplateInstrument, type OrchestraTemplate } from '../../shared/orchestra';
import { useApp } from '../state/AppContext';
import { studio } from '../state/studio';
import { activeProject, activeSong, activeTrack } from '../lib/selectors';
import { SynthLab } from './SynthLab';

const CATEGORY_COLOR: Record<string, string> = {
  Teclados: '#0b6f79',
  'Cuerdas frotadas': '#4a67b1',
  'Guitarras y pulsadas': '#8a5a2b',
  'Vientos madera': '#2d7a75',
  'Vientos metal': '#a86a16',
  Bajos: '#7a4da0',
  Sintetizadores: '#356a9a',
  Voces: '#b04b6c',
  Percusión: '#c05633',
  Efectos: '#8b5c8a',
  'Muestras propias': '#406075',
};

const CATEGORY_DISPLAY_LABEL: Record<string, string> = {
  Voces: 'Coro y Voces',
  'Cuerdas frotadas': 'Orquesta · Cuerdas',
};

const ORCHESTRA_CATEGORIES = new Set(['Cuerdas frotadas', 'Voces', 'Vientos madera', 'Vientos metal', 'Percusión']);

const SECTION_ORDER: Record<string, string[]> = {
  'Cuerdas frotadas': ['Violines', 'Violas', 'Violonchelos', 'Contrabajos', 'Conjunto de cuerdas', 'Articulaciones', 'Orquesta completa'],
  Voces: ['Coro completo', 'Coro SATB · Voz por voz', 'Coros especiales', 'Atmósferas vocales'],
  'Vientos madera': ['Flautas', 'Lengüeta doble', 'Clarinetes', 'Conjunto de maderas', 'Saxofones', 'Flautas étnicas'],
  'Vientos metal': ['Trompas', 'Trompetas', 'Trombones y Tuba', 'Conjunto de metales'],
  Percusión: ['Percusión sinfónica', 'Láminas'],
};

function groupBySection(items: Instrument[], category: string): Array<{ title: string; items: Instrument[] }> {
  const order = SECTION_ORDER[category] ?? [];
  const map = new Map<string, Instrument[]>();
  for (const inst of items) {
    const key = inst.section || 'General';
    const list = map.get(key) ?? [];
    list.push(inst);
    map.set(key, list);
  }
  return [...map.entries()]
    .map(([title, list]) => ({ title, items: list }))
    .sort((a, b) => {
      const ia = order.indexOf(a.title);
      const ib = order.indexOf(b.title);
      if (ia !== -1 || ib !== -1) {
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      }
      return a.title.localeCompare(b.title, 'es');
    });
}

const SOURCE_LABEL: Record<Instrument['source'], string> = {
  synth: 'Síntesis',
  sf2: 'SoundFont',
  sample: 'Muestra',
};

function CategoryGlyph({ category }: { category: string }) {
  if (category === 'Teclados') return <Piano size={28} strokeWidth={1.5} />;
  if (category === 'Cuerdas frotadas') return <Music2 size={28} strokeWidth={1.5} />;
  if (category === 'Guitarras y pulsadas') return <Guitar size={28} strokeWidth={1.5} />;
  if (category === 'Vientos madera') return <Wind size={28} strokeWidth={1.5} />;
  if (category === 'Vientos metal') return <Megaphone size={28} strokeWidth={1.5} />;
  if (category === 'Bajos') return <Waves size={28} strokeWidth={1.5} />;
  if (category === 'Sintetizadores') return <Radio size={28} strokeWidth={1.5} />;
  if (category === 'Voces') return <Mic size={28} strokeWidth={1.5} />;
  if (category === 'Percusión') return <Drum size={28} strokeWidth={1.5} />;
  if (category === 'Efectos') return <AudioLines size={28} strokeWidth={1.5} />;
  if (category === 'Muestras propias' || category === 'Mis sonidos') return <Sparkles size={28} strokeWidth={1.5} />;
  return <Music2 size={28} strokeWidth={1.5} />;
}

export function InstrumentsView() {
  const { workspace, dispatch, openModal, toast } = useApp();
  const project = activeProject(workspace);
  const song = activeSong(workspace);
  const track = activeTrack(workspace);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('Todos');
  const [labId, setLabId] = useState<string>(track?.instrumentId ?? getDefaultInstrument(workspace)?.id ?? '');
  const [visible, setVisible] = useState(36);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [importing, setImporting] = useState<'sf2' | 'sample' | null>(null);

  useEffect(() => {
    if (!workspace.instruments.some((i) => i.id === labId)) {
      setLabId(track?.instrumentId ?? getDefaultInstrument(workspace)?.id ?? '');
    }
  }, [workspace.instruments, labId, track?.instrumentId]);

  useEffect(() => setVisible(36), [search, filter]);

  const categories = useMemo(() => {
    const present = new Set(workspace.instruments.map((i) => i.category));
    return INSTRUMENT_CATEGORIES.filter((c) => present.has(c));
  }, [workspace.instruments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matching = workspace.instruments.filter((inst) => {
      if (filter === 'Favoritos' && !inst.favorite) return false;
      if (filter === 'Orquesta y Coro') {
        const isOrch =
          ORCHESTRA_CATEGORIES.has(inst.category) ||
          inst.tags.some((t) => /orquesta|coro|satb|arpa|sinfón/i.test(t));
        if (!isOrch) return false;
      } else if (filter !== 'Todos' && filter !== 'Favoritos' && inst.category !== filter) {
        return false;
      }
      if (!q) return true;
      return `${inst.name} ${inst.description} ${inst.category} ${inst.section ?? ''} ${inst.tags.join(' ')}`.toLowerCase().includes(q);
    });
    return instrumentsByFamily(matching).flatMap((group) => group.instruments);
  }, [workspace.instruments, search, filter]);

  const sectionedGroups = useMemo(() => {
    if (search.trim()) return null;
    if (filter === 'Cuerdas frotadas' || filter === 'Voces' || filter === 'Vientos madera' || filter === 'Vientos metal' || filter === 'Percusión') {
      return groupBySection(filtered, filter);
    }
    if (filter === 'Orquesta y Coro') {
      const byFam = instrumentsByFamily(filtered);
      return byFam.map((g) => ({ title: CATEGORY_DISPLAY_LABEL[g.category] ?? g.category, items: g.instruments }));
    }
    return null;
  }, [filtered, filter, search]);

  const applyTemplate = async (template: OrchestraTemplate) => {
    if (!project || !song) {
      toast('Abre una canción antes de añadir una plantilla de orquesta.', 'info');
      return;
    }
    let added = 0;
    for (const seed of template.tracks) {
      if (song.tracks.some((t) => t.name.toLowerCase() === seed.name.toLowerCase())) continue;
      const inst = resolveTemplateInstrument(workspace, seed.preferredInstrumentIds);
      const res = await dispatch({
        type: 'track.create',
        projectId: project.id,
        songId: song.id,
        input: {
          id: newTrackId(),
          name: seed.name,
          instrumentId: inst.id,
          clef: seed.clef,
          color: seed.color,
          pan: seed.pan,
          volume: seed.volume,
          fxPresetId: seed.fxPresetId,
        },
      });
      if (res.ok) added += 1;
    }
    if (added > 0) {
      toast(`${template.name}: ${added} pistas orquestales añadidas con paneo de sala.`, 'success');
    } else {
      toast('Esas secciones ya existen en la canción activa.', 'info');
    }
  };

  const counts = useMemo(
    () => ({
      all: workspace.instruments.length,
      synth: workspace.instruments.filter((i) => i.source === 'synth').length,
      sf2: workspace.instruments.filter((i) => i.source === 'sf2').length,
      sample: workspace.instruments.filter((i) => i.source === 'sample').length,
      favorites: workspace.instruments.filter((i) => i.favorite).length,
    }),
    [workspace.instruments],
  );

  const activeInstrumentId = track?.instrumentId ?? null;

  const preview = async (id: string) => {
    if (previewId) return;
    setPreviewId(id);
    await studio.previewInstrument(id);
    window.setTimeout(() => setPreviewId(null), 450);
  };

  const assign = async (id: string) => {
    if (!project || !song || !track) return;
    if (track.instrumentId === id) return;
    const result = await dispatch({
      type: 'track.update',
      projectId: project.id,
      songId: song.id,
      trackId: track.id,
      patch: { instrumentId: id },
    });
    if (result.ok) toast(`Instrumento asignado a la pista ${track.name}.`, 'success');
  };

  const toggleFavorite = async (inst: Instrument) => {
    await dispatch({ type: 'instrument.update', instrumentId: inst.id, patch: { favorite: !inst.favorite } });
  };

  const importSf2 = async () => {
    if (importing) return;
    setImporting('sf2');
    try {
      const result = await window.pianoMan.importSoundFont();
      if (result.canceled) return;
      if (result.error) toast(result.error, 'error');
      else if ((result.count ?? 0) > 0) toast(`${result.count} instrumentos nuevos añadidos desde el SoundFont.`, 'success');
      else toast('Ese SoundFont ya estaba en tu biblioteca; no se han duplicado sus presets.', 'info');
    } catch (error) {
      toast(`No se pudo importar el SoundFont: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setImporting(null);
    }
  };

  const importSample = async () => {
    if (importing) return;
    setImporting('sample');
    try {
      const result = await window.pianoMan.importSample();
      if (result.canceled) return;
      if (result.error) toast(result.error, 'error');
      else {
        const instrument = result.instruments?.[0];
        if (instrument) setLabId(instrument.id);
        toast('Muestra importada. Ajusta su nota raíz y su envolvente en el taller.', 'success');
      }
    } catch (error) {
      toast(`No se pudo importar la muestra: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setImporting(null);
    }
  };

  const orchestraCount = useMemo(
    () =>
      workspace.instruments.filter(
        (inst) =>
          ORCHESTRA_CATEGORIES.has(inst.category) ||
          inst.tags.some((t) => /orquesta|coro|satb|arpa|sinfón/i.test(t)),
      ).length,
    [workspace.instruments],
  );

  const filters = [
    { id: 'Todos', label: 'Todos', count: counts.all },
    { id: 'Orquesta y Coro', label: 'Orquesta y Coro', count: orchestraCount },
    { id: 'Favoritos', label: 'Favoritos', count: counts.favorites },
    ...categories.map((c) => ({
      id: c,
      label: CATEGORY_DISPLAY_LABEL[c] ?? c,
      count: workspace.instruments.filter((i) => i.category === c).length,
    })),
  ];

  return (
    <div className="view-pad library-view">
      <header className="view-heading">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> BIBLIOTECA DE SONIDOS · LOCAL + ONLINE
          </div>
          <h1>Instrumentos para tu <em>próxima idea</em></h1>
          <p>Sonidos sintetizados desde cero, bancos SoundFont y tus propias muestras. Escucha, elige y esculpe el timbre sin salir de PianoMan.</p>
        </div>
        <div className="view-heading-actions">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => void importSample()} disabled={importing !== null}>
            <Upload size={15} /> {importing === 'sample' ? 'Importando…' : 'Muestra'}
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => void importSf2()} disabled={importing !== null}>
            <Upload size={15} /> {importing === 'sf2' ? 'Importando…' : 'SoundFont SF2'}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openModal({ type: 'catalog' })}>
            <CloudDownload size={16} /> Explorar online
          </button>
        </div>
      </header>

      <div className="library-stats">
        <div><span>EN LA BIBLIOTECA</span><strong>{String(counts.all).padStart(2, '0')}</strong></div>
        <div><span>SÍNTESIS AERO</span><strong>{String(counts.synth).padStart(2, '0')}</strong></div>
        <div><span>SOUNDFONT SF2</span><strong>{String(counts.sf2).padStart(2, '0')}</strong></div>
        <div><span>MUESTRAS PROPIAS</span><strong>{String(counts.sample).padStart(2, '0')}</strong></div>
        <div className="library-stats-note"><Library size={15} /> Orquesta cuerda por cuerda + Coro SATB listos sin conexión.</div>
      </div>

      {song && (
        <section className="orchestra-templates-bar" aria-label="Plantillas de orquesta y coro">
          <div className="orchestra-templates-head">
            <span className="eyebrow">PLANTILLAS SINFÓNICAS · 1 CLIC</span>
            <small>Añade secciones completas a «{song.title}» con paneo real de auditorio y acústica configurada.</small>
          </div>
          <div className="orchestra-templates-grid">
            {ORCHESTRA_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className="orchestra-tpl-card"
                onClick={() => void applyTemplate(tpl)}
              >
                <div className="orchestra-tpl-top">
                  <strong>{tpl.name}</strong>
                  <span className="source-badge">{tpl.badge}</span>
                </div>
                <small>{tpl.description}</small>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="library-layout">
        <div className="library-main">
          <div className="library-filters">
            <label className="search-field">
              <Search size={17} aria-hidden="true" />
              <span className="sr-only">Buscar instrumentos</span>
              <input
                type="search"
                value={search}
                placeholder="Busca por nombre, timbre o etiqueta…"
                onChange={(event) => setSearch(event.target.value)}
                data-testid="instrument-search"
              />
              {search && (
                <button type="button" className="search-clear" aria-label="Borrar búsqueda" onClick={() => setSearch('')}>
                  <X size={14} />
                </button>
              )}
            </label>
            <div className="filter-chips" role="group" aria-label="Filtrar por categoría">
              {filters.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`filter-chip ${filter === item.id ? 'is-active' : ''}`}
                  aria-pressed={filter === item.id}
                  onClick={() => setFilter(item.id)}
                >
                  {item.label} <small>{item.count}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="library-results-head">
            <span>
              {filtered.length} {filtered.length === 1 ? 'instrumento' : 'instrumentos'}
              {filter !== 'Todos' ? ` en ${filter}` : ''}
              {filter === 'Todos' && !search ? ' · ordenados por familia' : ''}
              {search ? ` para «${search}»` : ''}
            </span>
            {activeTrack(workspace) && <span className="library-target">Pista activa: <i className="color-dot" style={{ background: track?.color }} /> {track?.name}</span>}
          </div>

          {filtered.length === 0 ? (
            <div className="library-empty">
              <div className="empty-icon"><Search size={24} /></div>
              <h3>Nada por aquí… todavía</h3>
              <p>No hay instrumentos que coincidan con esa búsqueda. Prueba con otra palabra o importa un sonido nuevo.</p>
              <div className="library-empty-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setSearch('');
                    setFilter('Todos');
                  }}
                >
                  Limpiar filtros
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void importSf2()} disabled={importing !== null}>
                  <Upload size={15} /> Importar SoundFont SF2
                </button>
              </div>
            </div>
          ) : sectionedGroups ? (
            <div className="library-sections-stack">
              {sectionedGroups.map((group) => (
                <section key={group.title} className="library-section-group">
                  <header className="library-section-head">
                    <h3>{group.title}</h3>
                    <span>{group.items.length}</span>
                  </header>
                  <div className="instrument-grid">
                    {group.items.map((inst) => {
                      const color = CATEGORY_COLOR[inst.category] ?? 'var(--accent)';
                      const inUse = inst.id === activeInstrumentId;
                      const selected = inst.id === labId;
                      return (
                        <article key={inst.id} className={`instrument-card ${inUse ? 'is-current' : ''} ${selected ? 'is-selected' : ''}`}>
                          <button
                            type="button"
                            className="instrument-main"
                            onClick={() => setLabId(inst.id)}
                            aria-label={`Abrir el taller de ${inst.name}`}
                          >
                            <div className="instrument-glyph" style={{ ['--inst-color' as string]: color }}>
                              <span className="instrument-glyph-icon"><CategoryGlyph category={inst.category} /></span>
                              <span className="source-badge">{SOURCE_LABEL[inst.source]}</span>
                              <svg className="instrument-wave" viewBox="0 0 220 46" preserveAspectRatio="none" aria-hidden="true">
                                <path d="M0 30 C18 8, 28 8, 42 24 S68 42, 84 24 S112 4, 130 22 S158 42, 178 22 S202 8, 220 26" fill="none" stroke="currentColor" strokeWidth="1.2" />
                                <path d="M0 36 C22 18, 36 20, 52 32 S82 46, 100 32 S128 16, 148 30 S178 44, 198 30 S212 24, 220 30" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.5" />
                              </svg>
                            </div>
                            <div className="instrument-copy">
                              <span className="instrument-cat">{inst.section ?? inst.category} <QualityBadge instrument={inst} compact /></span>
                              <h3>{inst.name}</h3>
                              <p>{inst.description}</p>
                            </div>
                          </button>
                          <div className="instrument-actions">
                            <button
                              type="button"
                              className="icon-btn play-btn"
                              aria-label={`Escuchar ${inst.name}`}
                              title="Escuchar prueba"
                              onClick={() => void preview(inst.id)}
                              disabled={previewId !== null}
                            >
                              <Play size={14} fill="currentColor" />
                            </button>
                            <button
                              type="button"
                              className={`btn btn-sm ${inUse ? 'btn-success-soft' : 'btn-secondary'} instrument-assign`}
                              disabled={!activeTrack(workspace) || inUse}
                              onClick={() => void assign(inst.id)}
                            >
                              {inUse ? <><Check size={14} /> En uso</> : 'Usar en la pista'}
                            </button>
                            <button
                              type="button"
                              className={`icon-btn heart-btn ${inst.favorite ? 'is-favorite' : ''}`}
                              aria-label={inst.favorite ? `Quitar ${inst.name} de favoritos` : `Añadir ${inst.name} a favoritos`}
                              aria-pressed={inst.favorite}
                              title="Favorito"
                              onClick={() => void toggleFavorite(inst)}
                            >
                              <Heart size={15} fill={inst.favorite ? 'currentColor' : 'none'} />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <>
              <div className="instrument-grid">
                {filtered.slice(0, visible).map((inst) => {
                  const color = CATEGORY_COLOR[inst.category] ?? 'var(--accent)';
                  const inUse = inst.id === activeInstrumentId;
                  const selected = inst.id === labId;
                  return (
                    <article key={inst.id} className={`instrument-card ${inUse ? 'is-current' : ''} ${selected ? 'is-selected' : ''}`}>
                      <button
                        type="button"
                        className="instrument-main"
                        onClick={() => setLabId(inst.id)}
                        aria-label={`Abrir el taller de ${inst.name}`}
                      >
                        <div className="instrument-glyph" style={{ ['--inst-color' as string]: color }}>
                          <span className="instrument-glyph-icon"><CategoryGlyph category={inst.category} /></span>
                          <span className="source-badge">{SOURCE_LABEL[inst.source]}</span>
                          <svg className="instrument-wave" viewBox="0 0 220 46" preserveAspectRatio="none" aria-hidden="true">
                            <path d="M0 30 C18 8, 28 8, 42 24 S68 42, 84 24 S112 4, 130 22 S158 42, 178 22 S202 8, 220 26" fill="none" stroke="currentColor" strokeWidth="1.2" />
                            <path d="M0 36 C22 18, 36 20, 52 32 S82 46, 100 32 S128 16, 148 30 S178 44, 198 30 S212 24, 220 30" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.5" />
                          </svg>
                        </div>
                        <div className="instrument-copy">
                          <span className="instrument-cat">{inst.category} <QualityBadge instrument={inst} compact /></span>
                          <h3>{inst.name}</h3>
                          <p>{inst.description}</p>
                        </div>
                      </button>
                      <div className="instrument-actions">
                        <button
                          type="button"
                          className="icon-btn play-btn"
                          aria-label={`Escuchar ${inst.name}`}
                          title="Escuchar prueba"
                          onClick={() => void preview(inst.id)}
                          disabled={previewId !== null}
                        >
                          <Play size={14} fill="currentColor" />
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${inUse ? 'btn-success-soft' : 'btn-secondary'} instrument-assign`}
                          disabled={!activeTrack(workspace) || inUse}
                          onClick={() => void assign(inst.id)}
                        >
                          {inUse ? <><Check size={14} /> En uso</> : 'Usar en la pista'}
                        </button>
                        <button
                          type="button"
                          className={`icon-btn heart-btn ${inst.favorite ? 'is-favorite' : ''}`}
                          aria-label={inst.favorite ? `Quitar ${inst.name} de favoritos` : `Añadir ${inst.name} a favoritos`}
                          aria-pressed={inst.favorite}
                          title="Favorito"
                          onClick={() => void toggleFavorite(inst)}
                        >
                          <Heart size={15} fill={inst.favorite ? 'currentColor' : 'none'} />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
              {visible < filtered.length && (
                <div className="library-more">
                  <button type="button" className="btn btn-secondary" onClick={() => setVisible((v) => v + 48)}>
                    Mostrar más instrumentos <ChevronDown size={16} />
                  </button>
                  <span>{Math.min(visible, filtered.length)} de {filtered.length}</span>
                </div>
              )}
            </>
          )}
        </div>

        <SynthLab instrumentId={labId} onSelectInstrument={setLabId} />
      </div>
    </div>
  );
}
