import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Bot,
  Check,
  Clipboard,
  Database,
  Eye,
  EyeOff,
  FolderOpen,
  Monitor,
  Moon,
  Palette,
  PlugZap,
  RefreshCcw,
  Save,
  Sun,
  Usb,
  WifiOff,
} from 'lucide-react';
import type { AccentId, Quantize, Settings, ThemeMode, VelocityCurve } from '../../shared/types';
import { QUANTIZE_OPTIONS } from '../../shared/music';
import { useApp, type SettingsTab } from '../state/AppContext';
import { studio } from '../state/studio';
import { Modal } from './Modal';
import { NektarMapper } from './NektarMapper';

const TABS: Array<{ id: SettingsTab; label: string; hint: string; Icon: typeof Palette }> = [
  { id: 'appearance', label: 'Apariencia', hint: 'Tema, acento y cristal', Icon: Palette },
  { id: 'midi', label: 'MIDI y teclado', hint: 'Nektar, PC y grabación', Icon: Usb },
  { id: 'mcp', label: 'MCP para IA', hint: 'Servidor, token y conexión', Icon: Bot },
  { id: 'data', label: 'Datos', hint: 'Carpeta, copia y versión', Icon: Database },
];

const ACCENTS: Array<{ id: AccentId; label: string; color: string }> = [
  { id: 'teal', label: 'Marea', color: '#0b6f79' },
  { id: 'cobalt', label: 'Cobalto', color: '#2556a6' },
  { id: 'coral', label: 'Coral', color: '#b5482d' },
  { id: 'violet', label: 'Lavanda', color: '#6346a6' },
  { id: 'amber', label: 'Ámbar', color: '#94600b' },
];

const THEMES: Array<{ id: ThemeMode; label: string; Icon: typeof Sun }> = [
  { id: 'light', label: 'Aero claro', Icon: Sun },
  { id: 'dark', label: 'Aero noche', Icon: Moon },
  { id: 'system', label: 'Sistema', Icon: Monitor },
];

function SwitchRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="setting-row">
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
      <button type="button" role="switch" aria-checked={checked} aria-label={title} className={`switch ${checked ? 'is-on' : ''}`} onClick={() => onChange(!checked)}>
        <span />
      </button>
    </div>
  );
}

export function SettingsModal({ initialTab = 'appearance', onClose }: { initialTab?: SettingsTab; onClose: () => void }) {
  const { workspace, boot, dispatch, toast, mcpStatus } = useApp();
  const snapshot = useSyncExternalStore(studio.subscribe, studio.getSnapshot);
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [showToken, setShowToken] = useState(false);
  const [mcpEnabled, setMcpEnabled] = useState(workspace.settings.mcpEnabled);
  const [mcpPort, setMcpPort] = useState(workspace.settings.mcpPort);
  const [mcpBusy, setMcpBusy] = useState(false);
  const settings = workspace.settings;

  useEffect(() => {
    setMcpEnabled(workspace.settings.mcpEnabled);
    setMcpPort(workspace.settings.mcpPort);
  }, [workspace.settings.mcpEnabled, workspace.settings.mcpPort]);

  const update = (patch: Partial<Settings>) => {
    void dispatch({ type: 'settings.update', patch });
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copiado al portapapeles.`, 'success');
    } catch {
      toast('No se pudo copiar. Selecciona el texto y pulsa Ctrl+C.', 'error');
    }
  };

  const applyMcp = async () => {
    if (mcpBusy) return;
    const port = Math.max(1024, Math.min(65535, Math.round(mcpPort) || 8765));
    setMcpBusy(true);
    try {
      const status = await window.pianoMan.restartMcp({ enabled: mcpEnabled, port });
      if (status.running) toast(`Servidor MCP activo en 127.0.0.1:${status.port}.`, 'success');
      else if (status.lastError) toast(status.lastError, 'error');
      else toast('Servidor MCP detenido.', 'info');
    } catch (error) {
      toast(`No se pudo aplicar la configuración MCP: ${error instanceof Error ? error.message : String(error)}`, 'error');
    } finally {
      setMcpBusy(false);
    }
  };

  const endpoint = mcpStatus.url || `http://127.0.0.1:${mcpStatus.port}/mcp`;
  const httpConfig = JSON.stringify(
    {
      mcpServers: {
        'piano-man': {
          type: 'http',
          url: endpoint,
          headers: { Authorization: `Bearer ${mcpStatus.token}` },
        },
      },
    },
    null,
    2,
  );
  const stdioConfig = JSON.stringify(
    {
      mcpServers: {
        'piano-man': {
          command: 'node',
          args: [mcpStatus.bridgePath, mcpStatus.configPath],
        },
      },
    },
    null,
    2,
  );

  const backup = async () => {
    try {
      const date = new Date().toISOString().slice(0, 10);
      const result = await window.pianoMan.saveFile({
        defaultName: `PianoMan-copia-${date}.json`,
        filters: [{ name: 'Copia de seguridad PianoMan', extensions: ['json'] }],
        data: JSON.stringify(workspace, null, 2),
        encoding: 'utf8',
      });
      if (!result.canceled) toast('Copia de seguridad guardada.', 'success');
    } catch (error) {
      toast(`No se pudo guardar la copia: ${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  };

  return (
    <Modal
      title="Ajustes de PianoMan"
      eyebrow="TU ESTUDIO, A TU GUSTO"
      description="Apariencia, teclado, conexión con IA y tus datos locales."
      size="xl"
      onClose={onClose}
      testId="settings-modal"
    >
      <div className="settings-layout">
        <nav className="settings-tabs" aria-label="Secciones de ajustes">
          {TABS.map(({ id, label, hint, Icon }) => (
            <button key={id} type="button" className={`settings-tab ${tab === id ? 'is-active' : ''}`} aria-current={tab === id ? 'true' : undefined} onClick={() => setTab(id)}>
              <Icon size={18} />
              <span>
                <strong>{label}</strong>
                <small>{hint}</small>
              </span>
            </button>
          ))}
          <div className="settings-version">
            <span>{boot.version}</span>
            <small>PianoMan · Aero Studio</small>
          </div>
        </nav>

        <div className="settings-content">
          {tab === 'appearance' && (
            <>
              <section className="settings-section">
                <div className="eyebrow">ATMÓSFERA</div>
                <h3>Elige cómo se siente tu estudio</h3>
                <div className="theme-cards" role="group" aria-label="Tema de la interfaz">
                  {THEMES.map(({ id, label, Icon }) => (
                    <button key={id} type="button" className={`theme-card theme-card-${id} ${settings.theme === id ? 'is-active' : ''}`} aria-pressed={settings.theme === id} onClick={() => update({ theme: id })}>
                      <span className="theme-preview" aria-hidden="true">
                        <span className="theme-prev-bar" />
                        <span className="theme-prev-panel" />
                        <Icon size={17} />
                      </span>
                      <span className="theme-card-label">{settings.theme === id && <Check size={14} />}{label}</span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="settings-section">
                <div className="eyebrow">COLOR DE ACENTO</div>
                <h3>El pulso de la interfaz</h3>
                <div className="accent-swatches" role="group" aria-label="Color de acento">
                  {ACCENTS.map((accent) => (
                    <button key={accent.id} type="button" className={`accent-swatch ${settings.accent === accent.id ? 'is-active' : ''}`} aria-pressed={settings.accent === accent.id} onClick={() => update({ accent: accent.id })} title={accent.label}>
                      <span style={{ background: accent.color }}>{settings.accent === accent.id && <Check size={15} />}</span>
                      <small>{accent.label}</small>
                    </button>
                  ))}
                </div>
              </section>

              <section className="settings-section">
                <div className="eyebrow">MATERIAL Y MOVIMIENTO</div>
                <SwitchRow title="Cristal esmerilado" description="Barras, modales y capas flotantes usan translucidez y desenfoque." checked={settings.glass} onChange={(value) => update({ glass: value })} />
                <SwitchRow title="Reducir movimiento" description="Desactiva pulsos y transiciones no esenciales para una interfaz más quieta." checked={settings.reducedMotion} onChange={(value) => update({ reducedMotion: value })} />
              </section>
            </>
          )}

          {tab === 'midi' && (
            <>
              <section className="settings-section">
                <div className="settings-section-head">
                  <div>
                    <div className="eyebrow">TECLADO MIDI</div>
                    <h3>{snapshot.midiConnected ? 'Controlador conectado' : 'Conecta tu Nektar'}</h3>
                  </div>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => void studio.refreshMidiDevices()}>
                    <RefreshCcw size={14} /> Actualizar
                  </button>
                </div>
                <div className={`midi-status-card ${snapshot.midiConnected ? 'is-on' : snapshot.midiError ? 'is-error' : ''}`}>
                  <span className="midi-status-icon">{snapshot.midiConnected ? <Usb size={22} /> : snapshot.midiError ? <WifiOff size={22} /> : <Usb size={22} />}</span>
                  <div>
                    <strong>{snapshot.midiConnected ? snapshot.midiDeviceName : snapshot.midiError ? 'No se pudo acceder al MIDI' : 'Ningún dispositivo seleccionado'}</strong>
                    <p>
                      {snapshot.midiConnected
                        ? 'Recibiendo notas, velocity y pedal de sostén (CC64) en tiempo real.'
                        : snapshot.midiError ?? 'Conecta el Nektar SE-61 / SE-49 por USB. Si no aparece, pulsa Actualizar.'}
                    </p>
                  </div>
                </div>
                {snapshot.midiDevices.length > 0 ? (
                  <div className="midi-device-list" role="group" aria-label="Dispositivos MIDI disponibles">
                    {snapshot.midiDevices.map((device) => (
                      <button key={device.id} type="button" className={`midi-device-row ${snapshot.midiDeviceId === device.id ? 'is-active' : ''}`} onClick={() => void studio.chooseMidiInput(device.id)}>
                        <span className="midi-device-radio">{snapshot.midiDeviceId === device.id && <Check size={13} />}</span>
                        <span className="midi-device-copy">
                          <strong>{device.name}</strong>
                          <small>{device.manufacturer || 'Dispositivo MIDI'} · {device.connected ? 'conectado' : 'desconectado'}</small>
                        </span>
                      </button>
                    ))}
                    {snapshot.midiDeviceId && (
                      <button type="button" className="btn btn-quiet btn-sm" onClick={() => void studio.chooseMidiInput(null)}>
                        Desconectar este teclado
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="midi-empty-row">
                    <p>No hay entradas MIDI visibles. Revisa el cable USB y que el Nektar esté encendido.</p>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void studio.retryMidi()}>
                      <PlugZap size={15} /> Reintentar conexión
                    </button>
                  </div>
                )}
                <SwitchRow title="Conectar automáticamente" description="Al abrir PianoMan o enchufar el teclado, se elige el Nektar si está presente (o la primera entrada MIDI)." checked={settings.autoConnectMidi} onChange={(value) => { void dispatch({ type: 'settings.update', patch: { autoConnectMidi: value } }); void studio.initMidi(settings.midiInputId, value); }} />
              </section>

              <section className="settings-section">
                <div className="eyebrow">INTERPRETACIÓN</div>
                <h3>Teclado del ordenador y grabación</h3>
                <SwitchRow title="Tocar con el teclado del PC" description="Teclas A W S E D F T G Y H U J K… con la octava que elijas. Siempre puedes tocar con el ratón." checked={settings.computerKeyboard} onChange={(value) => update({ computerKeyboard: value })} />
                <SwitchRow title="Metrónomo al reproducir" description="Un clic por cada figura del denominador, con acento en el primer tiempo del compás." checked={settings.metronome} onChange={(value) => update({ metronome: value })} />
                <div className="form-grid three-col setting-inline-grid">
                  <label className="field">
                    <span>Octava del teclado del PC</span>
                    <span className="stepper-input">
                      <button type="button" aria-label="Bajar octava" onClick={() => update({ inputOctave: Math.max(1, settings.inputOctave - 1) })}>−</button>
                      <strong>C{settings.inputOctave}</strong>
                      <button type="button" aria-label="Subir octava" onClick={() => update({ inputOctave: Math.min(7, settings.inputOctave + 1) })}>+</button>
                    </span>
                  </label>
                  <label className="field">
                    <span>Curva de velocidad del PC</span>
                    <span className="select-wrap">
                      <select value={settings.velocityCurve} onChange={(event) => update({ velocityCurve: event.target.value as VelocityCurve })}>
                        <option value="soft">Suave</option>
                        <option value="linear">Lineal</option>
                        <option value="hard">Firme</option>
                      </select>
                    </span>
                  </label>
                  <label className="field">
                    <span>Cuantización al grabar</span>
                    <span className="select-wrap">
                      <select value={settings.recordQuantize} onChange={(event) => update({ recordQuantize: event.target.value as Quantize })}>
                        {QUANTIZE_OPTIONS.map((q) => (
                          <option key={q.id} value={q.id}>{q.label}</option>
                        ))}
                      </select>
                    </span>
                  </label>
                </div>
                <div className="settings-note">
                  <Usb size={16} />
                  <p>Tu Nektar SE-61 / SE-49 funciona como controlador MIDI estándar por USB: no necesita drivers propietarios. Las notas se graban en la pista activa al pulsar Grabar; el pedal de sostén alarga el sonido aunque la nota escrita termine al soltar la tecla.</p>
                </div>
              </section>

              <NektarMapper settings={settings} onUpdate={update} toast={toast} />
            </>
          )}

          {tab === 'mcp' && (
            <>
              <section className="settings-section">
                <div className="settings-section-head">
                  <div>
                    <div className="eyebrow">SERVIDOR MCP LOCAL</div>
                    <h3>Deja que tu IA vea y toque contigo</h3>
                  </div>
                  <span className={`status-pill ${mcpStatus.running ? 'is-on' : 'is-off'}`}>{mcpStatus.running ? `Activo · ${mcpStatus.port}` : 'Inactivo'}</span>
                </div>
                <p className="settings-lead">
                  PianoMan expone sus proyectos, partituras y el estado musical en tiempo real por MCP. Solo escucha en <code>127.0.0.1</code> y exige el token local.
                </p>
                <div className="mcp-config-grid">
                  <div className="mcp-field-card">
                    <span>ENDPOINT</span>
                    <code>{endpoint}</code>
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => void copy(endpoint, 'Endpoint')}><Clipboard size={14} /> Copiar</button>
                  </div>
                  <div className="mcp-field-card">
                    <span>TOKEN LOCAL</span>
                    <code className="token-code">{showToken ? mcpStatus.token : '•'.repeat(28)}</code>
                    <div className="mcp-token-actions">
                      <button type="button" className="btn btn-quiet btn-sm" onClick={() => setShowToken((v) => !v)}>{showToken ? <EyeOff size={14} /> : <Eye size={14} />} {showToken ? 'Ocultar' : 'Mostrar'}</button>
                      <button type="button" className="btn btn-quiet btn-sm" onClick={() => void copy(mcpStatus.token, 'Token')}><Clipboard size={14} /> Copiar</button>
                    </div>
                  </div>
                </div>

                <div className="mcp-controls">
                  <SwitchRow title="Servidor MCP activado" description="Al desactivarlo, la URL deja de aceptar conexiones hasta que lo vuelvas a activar." checked={mcpEnabled} onChange={setMcpEnabled} />
                  <div className="mcp-port-row">
                    <label className="field">
                      <span>Puerto local (1024–65535)</span>
                      <input type="number" min={1024} max={65535} value={mcpPort} onChange={(event) => setMcpPort(Math.round(Number(event.target.value) || 8765))} />
                    </label>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void applyMcp()} disabled={mcpBusy}>
                      <PlugZap size={15} /> {mcpBusy ? 'Aplicando…' : 'Aplicar y reiniciar servidor'}
                    </button>
                  </div>
                  <p className="settings-hint">Si el puerto elegido está ocupado, PianoMan probará el siguiente libre y lo recordará.</p>
                  {mcpStatus.lastError && <div className="form-error" role="alert">{mcpStatus.lastError}</div>}
                </div>
              </section>

              <section className="settings-section">
                <div className="eyebrow">CONFIGURACIÓN LISTA PARA COPIAR</div>
                <h3>Conecta Claude Code, Hermes o DeepSeek Harness</h3>
                <p className="settings-lead">Elige transporte HTTP (recomendado si tu cliente lo admite) o stdio mediante el puente incluido. El puente lee la URL y el token de tu archivo local <code>mcp.json</code>.</p>
                <div className="code-block">
                  <div className="code-block-head"><span>HTTP · mcpServers</span><button type="button" className="btn btn-quiet btn-sm" onClick={() => void copy(httpConfig, 'Configuración HTTP')}><Clipboard size={14} /> Copiar HTTP</button></div>
                  <pre>{httpConfig}</pre>
                </div>
                <div className="code-block">
                  <div className="code-block-head"><span>STDIO · puente local (Node 18+)</span><button type="button" className="btn btn-quiet btn-sm" onClick={() => void copy(stdioConfig, 'Configuración stdio')}><Clipboard size={14} /> Copiar stdio</button></div>
                  <pre>{stdioConfig}</pre>
                </div>
                <div className="mcp-tool-list">
                  <span>get_orchestra_brief</span><span>render_audio_mix</span><span>manage_clips</span><span>add_fx_hit</span><span>create_track</span><span>add_notes_batch</span><span>get_live_state</span><span>wait_for_musical_events</span><span>get_score</span><span>transport_control</span>
                </div>
                <div className="settings-note">
                  <Bot size={16} />
                  <p>Ejemplo para una IA: «Mira mi contexto, sigue mis notas con wait_for_musical_events y arregla las que suenen fuera de re menor». El manual incluye ejemplos de configuración y la lista completa de herramientas.</p>
                </div>
              </section>
            </>
          )}

          {tab === 'data' && (
            <>
              <section className="settings-section">
                <div className="eyebrow">ALMACENAMIENTO LOCAL</div>
                <h3>Tus datos, en tu ordenador</h3>
                <div className="data-path-card">
                  <FolderOpen size={20} />
                  <div>
                    <span>CARPETA DE DATOS</span>
                    <code>{boot.dataDir}</code>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void window.pianoMan.openDataFolder()}><FolderOpen size={14} /> Abrir carpeta</button>
                </div>
                <p className="settings-lead">
                  Proyectos, partituras, guiones, instrumentos importados y ajustes viven en <code>workspace.json</code>, con copia automática de seguridad. Los SoundFonts y muestras se guardan en subcarpetas locales. Nada se sube a internet.
                </p>
                <div className="data-actions-row">
                  <button type="button" className="btn btn-secondary" onClick={() => void backup()}><Save size={16} /> Exportar copia de seguridad</button>
                  <button type="button" className="btn btn-quiet" onClick={() => void window.pianoMan.openDataFolder()}><FolderOpen size={16} /> Abrir carpeta de datos</button>
                </div>
              </section>
              <section className="settings-section">
                <div className="eyebrow">RESUMEN</div>
                <h3>Lo que hay en tu estudio</h3>
                <div className="data-stats-grid">
                  <div><span>PROYECTOS</span><strong>{workspace.projects.length}</strong></div>
                  <div><span>CANCIONES</span><strong>{workspace.projects.reduce((n, p) => n + p.songs.length, 0)}</strong></div>
                  <div><span>INSTRUMENTOS</span><strong>{workspace.instruments.length}</strong></div>
                  <div><span>VERSIÓN</span><strong>{boot.version}</strong></div>
                </div>
              </section>
              <section className="settings-section">
                <div className="eyebrow">CRÉDITOS Y LICENCIAS</div>
                <h3>Hecho con cariño y piezas libres</h3>
                <ul className="credits-list">
                  <li><strong>GeneralUser GS v1.471</strong> · S. Christian Collins · GeneralUser GS License v2.0. Incluido con su licencia y README en <code>resources/licenses</code>.</li>
                  <li><strong>MuseScore General 0.2 / FluidR3</strong> · descarga opcional · MIT.</li>
                  <li><strong>LAMEjs</strong> · codificador MP3 · LGPL-3.0.</li>
                  <li><strong>Electron, React, Lucide</strong> · MIT / ISC.</li>
                </ul>
              </section>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
