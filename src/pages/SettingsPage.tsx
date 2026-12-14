import React, { useEffect, useMemo, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import {
  Copy,
  Cpu,
  Download,
  Edit3,
  FolderOpen,
  Palette,
  Play,
  Plus,
  RotateCcw,
  Server,
  Settings as SettingsIcon,
  Sliders,
  Square,
  Terminal,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '../api/tauriClient';
import type {
  AppSettings,
  BackendState,
  DiagnosticEntry,
  HardwareTelemetry,
  McpServerConfig,
  ModelProfile,
} from '../types/atonix';

interface SettingsPageProps {
  settings: AppSettings;
  backend: BackendState;
  models: ModelProfile[];
  telemetry: HardwareTelemetry | null;
  backendLogs: string[];
  diagnosticLogs: DiagnosticEntry[];
  dataDir: string;
  mcpServers: McpServerConfig[];
  onSaveSettings: (s: AppSettings) => Promise<void>;
  onResetSettings: () => Promise<void>;
  onClearDiagnosticLogs: () => Promise<void>;
  onClearRequestHistory: () => Promise<void>;
  onDetectLlama: () => Promise<{ found: boolean; path: string | null; version: string | null }>;
  onExportConfig: () => Promise<string>;
  onImportConfig: (json: string) => Promise<void>;
  onSaveMcp: (server: Omit<McpServerConfig, 'status' | 'tools' | 'lastError'>) => Promise<void>;
  onImportMcpJson: (json: string) => Promise<void>;
  onStartMcp: (id: string) => Promise<void>;
  onStopMcp: (id: string) => Promise<void>;
  onRemoveMcp: (id: string) => Promise<void>;
  onRerunOnboarding?: () => void;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

type SettingsTab = 'general' | 'defaults' | 'offload' | 'runtime' | 'hardware' | 'appearance' | 'mcp' | 'advanced';

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  backend,
  models,
  telemetry,
  backendLogs,
  diagnosticLogs,
  dataDir,
  mcpServers,
  onSaveSettings,
  onResetSettings,
  onClearDiagnosticLogs,
  onClearRequestHistory,
  onDetectLlama,
  onExportConfig,
  onImportConfig,
  onSaveMcp,
  onImportMcpJson,
  onStartMcp,
  onStopMcp,
  onRemoveMcp,
  onRerunOnboarding,
  onNotify,
}) => {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [llamaDetectMsg, setLlamaDetectMsg] = useState<string | null>(null);
  const [mcpName, setMcpName] = useState('');
  const [mcpCmd, setMcpCmd] = useState('');
  const [mcpArgs, setMcpArgs] = useState('');
  const [mcpImportText, setMcpImportText] = useState('');
  const [showMcpImport, setShowMcpImport] = useState(false);
  const [mcpLogsModal, setMcpLogsModal] = useState<{ name: string; lines: string[] } | null>(null);
  const [editingMcp, setEditingMcp] = useState<{
    id: string;
    name: string;
    command: string;
    argsText: string;
    enabled: boolean;
  } | null>(null);
  const [configText, setConfigText] = useState('');
  const [diagSearch, setDiagSearch] = useState('');
  const [diagSeverity, setDiagSeverity] = useState('ALL');
  const [confirmReset, setConfirmReset] = useState(false);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateDownloading, setUpdateDownloading] = useState(false);
  const [updateProgressPct, setUpdateProgressPct] = useState<number | null>(null);
  const [updateInfo, setUpdateInfo] = useState<{
    currentVersion: string;
    latestVersion: string;
    updateAvailable: boolean;
    releaseDate: string;
    notes: string;
    downloadUrl: string;
    fileName: string;
    htmlUrl: string;
  } | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const update = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
  };

  const updateAndSave = async <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    const next = { ...draft, [key]: val };
    setDraft(next);
    try {
      await onSaveSettings(next);
    } catch (e) {
      onNotify(String(e), 'error');
    }
  };

  const runtimeChangedWhileRunning =
    backend.status === 'running' &&
    (draft.llamaExecutablePath !== settings.llamaExecutablePath ||
      draft.hardwareAcceleration !== settings.hardwareAcceleration ||
      draft.batchSize !== settings.batchSize ||
      draft.ubatchSize !== settings.ubatchSize ||
      draft.parallelSlots !== settings.parallelSlots ||
      draft.kvCacheType !== settings.kvCacheType ||
      draft.flashAttention !== settings.flashAttention ||
      draft.useMmap !== settings.useMmap ||
      draft.useMlock !== settings.useMlock);

  const filteredDiagnostics = useMemo(() => {
    const q = diagSearch.trim().toLowerCase();
    return diagnosticLogs.filter((d) => {
      if (diagSeverity !== 'ALL' && d.severity !== diagSeverity) return false;
      if (!q) return true;
      return (
        d.component.toLowerCase().includes(q) ||
        d.message.toLowerCase().includes(q) ||
        d.severity.toLowerCase().includes(q)
      );
    });
  }, [diagnosticLogs, diagSearch, diagSeverity]);

  const handleBrowseModelDir = async () => {
    const dir = await open({ directory: true, multiple: false });
    if (typeof dir === 'string') void updateAndSave('defaultModelDir', dir);
  };

  const handleBrowseLlama = async () => {
    const file = await open({ multiple: false, filters: [{ name: 'Executable', extensions: ['exe'] }] });
    if (typeof file === 'string') void updateAndSave('llamaExecutablePath', file);
  };

  const commitIfDirty = () => {
    if (JSON.stringify(draft) !== JSON.stringify(settings)) {
      void onSaveSettings(draft).catch((e) => onNotify(String(e), 'error'));
    }
  };

  const handleExportLogs = () => {
    const text = filteredDiagnostics
      .map((d) => `[${d.timestamp}] [${d.severity}] [${d.component}] ${d.message}`)
      .join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `atonix-diagnostics-${new Date().toISOString().slice(0, 10)}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const subNav: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'general', label: 'General', icon: <SettingsIcon size={16} /> },
    { id: 'defaults', label: 'Model Defaults', icon: <Sliders size={16} /> },
    { id: 'offload', label: 'Offload & KV Cache', icon: <Cpu size={16} /> },
    { id: 'runtime', label: 'Runtime', icon: <Server size={16} /> },
    { id: 'hardware', label: 'Hardware', icon: <Cpu size={16} /> },
    { id: 'appearance', label: 'Appearance', icon: <Palette size={16} /> },
    { id: 'mcp', label: 'MCP Servers', icon: <Terminal size={16} /> },
    { id: 'advanced', label: 'Advanced', icon: <Wrench size={16} /> },
  ];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">Customize ATONIX to your workflow.</p>
        </div>
        <button
          className="btn btn-primary"
          onClick={async () => {
            try {
              await onSaveSettings(draft);
            } catch (e) {
              onNotify(String(e), 'error');
            }
          }}
        >
          Save Settings
        </button>
      </div>

      <div className="card settings-layout">
        <aside className="settings-sidebar">
          {subNav.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`settings-tab-btn ${tab === item.id ? 'active' : ''}`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </aside>

        <div style={{ padding: '32px 36px' }}>
          {tab === 'general' && (
            <div style={{ display: 'grid', gap: 28 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>General</h3>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Start with Windows</div>
                  <div className="field-help">Launch ATONIX on system startup</div>
                </div>
                <button
                  type="button"
                  className={`toggle ${draft.startWithWindows ? 'checked' : ''}`}
                  onClick={() => void updateAndSave('startWithWindows', !draft.startWithWindows)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Minimize to Tray</div>
                  <div className="field-help">Keep ATONIX running in the system tray when closing the window</div>
                </div>
                <button
                  type="button"
                  className={`toggle ${draft.minimizeToTray ? 'checked' : ''}`}
                  onClick={() => void updateAndSave('minimizeToTray', !draft.minimizeToTray)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Notifications</div>
                  <div className="field-help">Show toast notifications for model load and backend events</div>
                </div>
                <button
                  type="button"
                  className={`toggle ${draft.notifications ? 'checked' : ''}`}
                  onClick={() => void updateAndSave('notifications', !draft.notifications)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Auto-Load Default Model on Startup</div>
                  <div className="field-help">Automatically start your default GGUF model when ATONIX opens</div>
                </div>
                <button
                  type="button"
                  className={`toggle ${draft.autoLoadDefaultModel ? 'checked' : ''}`}
                  onClick={() => void updateAndSave('autoLoadDefaultModel', !draft.autoLoadDefaultModel)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Auto-Start Local API Server</div>
                  <div className="field-help">Start the OpenAI-compatible HTTP server automatically on launch</div>
                </div>
                <button
                  type="button"
                  className={`toggle ${draft.autoStartApi ? 'checked' : ''}`}
                  onClick={() => void updateAndSave('autoStartApi', !draft.autoStartApi)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Auto-Register LAN &amp; Mobile Clients</div>
                  <div className="field-help">Automatically list incoming API clients in Connected Devices</div>
                </div>
                <button
                  type="button"
                  className={`toggle ${draft.autoTrackDevices ? 'checked' : ''}`}
                  onClick={() => void updateAndSave('autoTrackDevices', !draft.autoTrackDevices)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div>
                <label className="field-label">Default Model Directory</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="input"
                    value={draft.defaultModelDir}
                    placeholder="Select default GGUF folder..."
                    onChange={(e) => update('defaultModelDir', e.target.value)}
                    onBlur={commitIfDirty}
                  />
                  <button type="button" className="btn btn-secondary" onClick={handleBrowseModelDir}>
                    <FolderOpen size={16} />
                  </button>
                </div>
              </div>

              <div>
                <label className="field-label">Default Model</label>
                <select
                  className="select"
                  value={draft.defaultModelId ?? ''}
                  onChange={(e) => void updateAndSave('defaultModelId', e.target.value || null)}
                >
                  <option value="">None</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </div>

              {onRerunOnboarding && (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingTop: 14,
                    borderTop: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>Initial Setup Wizard</div>
                    <div className="field-help">Re-open the 3-step first-run setup (Profile, Models, Appearance)</div>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onRerunOnboarding}>
                    <RotateCcw size={14} /> Re-run Setup Wizard
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'defaults' && (
            <div style={{ display: 'grid', gap: 20 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Model Defaults & Token Limits</h3>
              <div className="responsive-grid-2">
                <div>
                  <label className="field-label">Default Context Window</label>
                  <input type="number" className="input" min={256} value={draft.defaultContextWindow} onChange={(e) => update('defaultContextWindow', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Default GPU Layers (-ngl)</label>
                  <input type="number" className="input" min={0} value={draft.defaultGpuLayers} onChange={(e) => update('defaultGpuLayers', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Default CPU Threads</label>
                  <input type="number" className="input" min={1} value={draft.defaultThreads} onChange={(e) => update('defaultThreads', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Default Max Output Tokens</label>
                  <input type="number" className="input" min={1} value={draft.defaultMaxTokens} onChange={(e) => update('defaultMaxTokens', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Max Input Tokens Limit (0 = unlimited)</label>
                  <input type="number" className="input" min={0} value={draft.maxInputTokensLimit} onChange={(e) => update('maxInputTokensLimit', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Max Output Tokens Limit (0 = unlimited)</label>
                  <input type="number" className="input" min={0} value={draft.maxOutputTokensLimit} onChange={(e) => update('maxOutputTokensLimit', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Session Token Limit (0 = unlimited)</label>
                  <input type="number" className="input" min={0} value={draft.sessionTokenLimit} onChange={(e) => update('sessionTokenLimit', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Daily Token Limit (0 = unlimited)</label>
                  <input type="number" className="input" min={0} value={draft.dailyTokenLimit} onChange={(e) => update('dailyTokenLimit', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Default Top-K</label>
                  <input type="number" className="input" min={1} max={200} value={draft.defaultTopK} onChange={(e) => update('defaultTopK', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Default Repeat Penalty</label>
                  <input type="number" step="0.05" className="input" min={0.8} max={2.0} value={draft.defaultRepeatPenalty} onChange={(e) => update('defaultRepeatPenalty', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
              </div>
              <div>
                <label className="field-label">Default System Prompt</label>
                <textarea className="textarea" rows={2} value={draft.defaultSystemPrompt} onChange={(e) => update('defaultSystemPrompt', e.target.value)} onBlur={commitIfDirty} />
              </div>
            </div>
          )}

          {tab === 'offload' && (
            <div style={{ display: 'grid', gap: 18 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 17 }}>Offload, RAM &amp; KV Cache</h3>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Fine-tune CPU/GPU layer offload, system RAM mapping, and KV cache VRAM compression. Changes apply immediately on next load or reload.
                </p>
              </div>

              {(
                [
                  {
                    label: 'GPU Layers Offload (0 = CPU Only, 99 = Full GPU)',
                    value: draft.defaultGpuLayers,
                    min: 0,
                    max: 99,
                    step: 1,
                    hint: `CPU Offload: ${Math.max(0, 99 - draft.defaultGpuLayers)} layers`,
                    onChange: (v: number) => update('defaultGpuLayers', Math.max(0, Math.min(999, v))),
                  },
                  {
                    label: 'CPU Threads',
                    value: draft.defaultThreads,
                    min: 1,
                    max: 32,
                    step: 1,
                    hint: `${draft.defaultThreads} threads`,
                    onChange: (v: number) => update('defaultThreads', Math.max(1, Math.min(128, v))),
                  },
                  {
                    label: 'Context Window (Tokens)',
                    value: draft.defaultContextWindow,
                    min: 512,
                    max: 65536,
                    step: 512,
                    hint: `${draft.defaultContextWindow} ctx`,
                    onChange: (v: number) => update('defaultContextWindow', Math.max(256, Math.min(131072, v))),
                  },
                  {
                    label: 'Maximum VRAM Share (MB, 0 = Auto — overflow spills to System RAM)',
                    value: draft.maxVramShareMb ?? 0,
                    min: 0,
                    max: 24576,
                    step: 256,
                    hint: (draft.maxVramShareMb ?? 0) === 0
                      ? 'Auto (No Cap)'
                      : `${((draft.maxVramShareMb ?? 0) / 1024).toFixed(1)} GB VRAM -> Overflow to System RAM`,
                    onChange: (v: number) => update('maxVramShareMb', Math.max(0, v)),
                  },
                  {
                    label: 'RAM Memory Offload Limit (MB, 0 = Auto)',
                    value: draft.ramOffloadLimitMb ?? 0,
                    min: 0,
                    max: 65536,
                    step: 512,
                    hint: (draft.ramOffloadLimitMb ?? 0) === 0 ? 'Auto' : `${draft.ramOffloadLimitMb} MB`,
                    onChange: (v: number) => update('ramOffloadLimitMb', Math.max(0, v)),
                  },
                  {
                    label: 'Batch Size',
                    value: draft.batchSize,
                    min: 64,
                    max: 4096,
                    step: 64,
                    hint: `${draft.batchSize}`,
                    onChange: (v: number) => update('batchSize', Math.max(32, v)),
                  },
                  {
                    label: 'Micro-Batch Size (ubatch)',
                    value: draft.ubatchSize,
                    min: 32,
                    max: 2048,
                    step: 32,
                    hint: `${draft.ubatchSize}`,
                    onChange: (v: number) => update('ubatchSize', Math.max(32, v)),
                  },
                  {
                    label: 'Parallel Slots (Higher uses more KV Cache VRAM)',
                    value: draft.parallelSlots,
                    min: 1,
                    max: 8,
                    step: 1,
                    hint: `${draft.parallelSlots} slot(s)`,
                    onChange: (v: number) => update('parallelSlots', Math.max(1, Math.min(16, v))),
                  },
                ] as const
              ).map((item) => (
                <div
                  key={item.label}
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 12,
                    padding: '12px 14px',
                    display: 'grid',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <label className="field-label" style={{ margin: 0 }}>{item.label}</label>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 600 }}>{item.hint}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <input
                      type="range"
                      min={item.min}
                      max={item.max}
                      step={item.step}
                      value={Math.min(item.max, Math.max(item.min, item.value))}
                      onChange={(e) => item.onChange(Number(e.target.value))}
                      onMouseUp={commitIfDirty}
                      onTouchEnd={commitIfDirty}
                      style={{ flex: 1, accentColor: 'var(--accent)', cursor: 'pointer' }}
                    />
                    <input
                      type="number"
                      className="input"
                      style={{ width: 96, textAlign: 'right' }}
                      value={item.value}
                      onChange={(e) => item.onChange(Number(e.target.value) || 0)}
                      onBlur={commitIfDirty}
                    />
                  </div>
                </div>
              ))}

              <div className="responsive-grid-2">
                <div>
                  <label className="field-label">KV Cache Precision (q8_0 / q4_0 saves 50-75% VRAM)</label>
                  <select
                    className="select"
                    value={draft.kvCacheType}
                    onChange={(e) => void updateAndSave('kvCacheType', e.target.value)}
                  >
                    <option value="q8_0">q8_0 (Recommended — Low VRAM)</option>
                    <option value="q4_0">q4_0 (Ultra Low VRAM)</option>
                    <option value="f16">f16 (Full Precision — High VRAM)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
                {[
                  {
                    label: 'Auto VRAM Fit (--fit on)',
                    checked: draft.vramFitMode ?? false,
                    onToggle: () => void updateAndSave('vramFitMode', !(draft.vramFitMode ?? false)),
                  },
                  {
                    label: 'Keep KV Cache on GPU (Off = RAM)',
                    checked: draft.kvOffloadToGpu ?? true,
                    onToggle: () => void updateAndSave('kvOffloadToGpu', !(draft.kvOffloadToGpu ?? true)),
                  },
                  {
                    label: 'Unified KV Cache (--kv-unified)',
                    checked: draft.kvUnified ?? true,
                    onToggle: () => void updateAndSave('kvUnified', !(draft.kvUnified ?? true)),
                  },
                  {
                    label: 'Flash Attention (-fa on)',
                    checked: draft.flashAttention,
                    onToggle: () => void updateAndSave('flashAttention', !draft.flashAttention),
                  },
                  {
                    label: 'Use Memory Mapping (mmap)',
                    checked: draft.useMmap,
                    onToggle: () => void updateAndSave('useMmap', !draft.useMmap),
                  },
                  {
                    label: 'Lock Model in RAM (mlock)',
                    checked: draft.useMlock,
                    onToggle: () => void updateAndSave('useMlock', !draft.useMlock),
                  },
                  {
                    label: 'Offload Vision Projector (mmproj) to GPU',
                    checked: draft.mmprojOffloadToGpu ?? true,
                    onToggle: () => void updateAndSave('mmprojOffloadToGpu', !(draft.mmprojOffloadToGpu ?? true)),
                  },
                ].map((tog) => (
                  <div
                    key={tog.label}
                    role="switch"
                    aria-checked={tog.checked}
                    tabIndex={0}
                    className="atonix-toggle-row"
                    onClick={tog.onToggle}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        tog.onToggle();
                      }
                    }}
                  >
                    <span style={{ fontSize: 13, fontWeight: 500 }}>{tog.label}</span>
                    <div className={`atonix-toggle ${tog.checked ? 'on' : ''}`} />
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'runtime' && (
            <div style={{ display: 'grid', gap: 18 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>llama.cpp Runtime</h3>
              {runtimeChangedWhileRunning && (
                <div style={{ padding: '10px 14px', borderRadius: 8, backgroundColor: 'var(--bg-status-warn)', color: 'var(--text-status-warn)', fontSize: 13 }}>
                  Runtime changes will automatically reload the active model when applied.
                </div>
              )}

              <div>
                <label className="field-label">llama-server Executable Path (leave empty for bundled)</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="input" value={draft.llamaExecutablePath} placeholder="Auto-detect bundled llama-server.exe" onChange={(e) => update('llamaExecutablePath', e.target.value)} onBlur={commitIfDirty} />
                  <button type="button" className="btn btn-secondary" onClick={handleBrowseLlama}>Browse</button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={async () => {
                      const res = await onDetectLlama();
                      setLlamaDetectMsg(res.found ? `Found: ${res.path}` : 'llama-server.exe not found');
                    }}
                  >
                    Detect
                  </button>
                </div>
                {llamaDetectMsg && <div className="field-help">{llamaDetectMsg}</div>}
              </div>

              <div className="responsive-grid-3">
                <div>
                  <label className="field-label">Acceleration</label>
                  <select className="select" value={draft.hardwareAcceleration} onChange={(e) => void updateAndSave('hardwareAcceleration', e.target.value as AppSettings['hardwareAcceleration'])}>
                    <option value="auto">Auto (Vulkan GPU)</option>
                    <option value="vulkan">Vulkan</option>
                    <option value="cpu">CPU Only</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Batch Size</label>
                  <input type="number" className="input" value={draft.batchSize} onChange={(e) => update('batchSize', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Micro-batch Size</label>
                  <input type="number" className="input" value={draft.ubatchSize} onChange={(e) => update('ubatchSize', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">Parallel Slots</label>
                  <input type="number" className="input" value={draft.parallelSlots} onChange={(e) => update('parallelSlots', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">KV Cache Type</label>
                  <select className="select" value={draft.kvCacheType} onChange={(e) => void updateAndSave('kvCacheType', e.target.value)}>
                    <option value="f16">f16 (Default)</option>
                    <option value="q8_0">q8_0</option>
                    <option value="q4_0">q4_0</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Extra Backend Args</label>
                  <input className="input" placeholder="e.g. --no-warmup" value={draft.extraBackendArgs} onChange={(e) => update('extraBackendArgs', e.target.value)} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">GPU Device Index (--main-gpu)</label>
                  <input type="number" min={0} max={8} className="input" value={draft.gpuDeviceIndex} onChange={(e) => update('gpuDeviceIndex', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
                <div>
                  <label className="field-label">API Request Timeout (seconds)</label>
                  <input type="number" min={10} max={600} className="input" value={draft.requestTimeoutSec} onChange={(e) => update('requestTimeoutSec', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
              </div>

              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 16, display: 'grid', gap: 12 }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: 15 }}>Image Generation Runtime (stable-diffusion.cpp Vulkan)</h4>
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                    Used for Txt-to-Image models (FLUX / SDXL / SD). FLUX GGUFs auto-detect ae.safetensors, clip_l, and t5xxl in the model folder if left blank.
                  </p>
                </div>
                {(
                  [
                    { key: 'sdExecutablePath', label: 'sd-cli.exe Path (leave empty for bundled)', placeholder: 'Auto-detect bundled sd-cli.exe' },
                    { key: 'sdVaePath', label: 'FLUX / SD VAE Path (ae.safetensors)', placeholder: 'Auto-detect in model folder' },
                    { key: 'sdClipLPath', label: 'FLUX CLIP-L Path (clip_l.safetensors)', placeholder: 'Auto-detect in model folder' },
                    { key: 'sdT5xxlPath', label: 'FLUX T5-XXL Path (t5xxl_fp8 / t5xxl_q4_k.gguf)', placeholder: 'Auto-detect in model folder' },
                  ] as const
                ).map((field) => (
                  <div key={field.key}>
                    <label className="field-label">{field.label}</label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        className="input"
                        value={(draft[field.key] as string) || ''}
                        placeholder={field.placeholder}
                        onChange={(e) => update(field.key, e.target.value)}
                        onBlur={commitIfDirty}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={async () => {
                          const picked = await open({ multiple: false });
                          if (typeof picked === 'string') {
                            void updateAndSave(field.key, picked);
                          }
                        }}
                      >
                        Browse
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={draft.flashAttention} onChange={(e) => void updateAndSave('flashAttention', e.target.checked)} />
                  Flash Attention
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={draft.useMmap} onChange={(e) => void updateAndSave('useMmap', e.target.checked)} />
                  Memory Map (mmap)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input type="checkbox" checked={draft.useMlock} onChange={(e) => void updateAndSave('useMlock', e.target.checked)} />
                  Lock Memory (mlock)
                </label>
              </div>
            </div>
          )}

          {tab === 'hardware' && (
            <div style={{ display: 'grid', gap: 18 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Hardware Telemetry</h3>
              <div className="responsive-grid-2">
                <div>
                  <label className="field-label">Telemetry Provider</label>
                  <select className="select" value={draft.telemetryProvider} onChange={(e) => void updateAndSave('telemetryProvider', e.target.value as AppSettings['telemetryProvider'])}>
                    <option value="auto">Auto (ADL / NVML / DXGI / PDH / RTSS)</option>
                    <option value="adl">AMD ADL</option>
                    <option value="nvml">NVIDIA NVML</option>
                    <option value="dxgi">DXGI / Windows PDH</option>
                    <option value="rtss">RTSS Shared Memory</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Refresh Interval (ms)</label>
                  <input type="number" min={500} max={10000} step={250} className="input" value={draft.telemetryIntervalMs} onChange={(e) => update('telemetryIntervalMs', Number(e.target.value))} onBlur={commitIfDirty} />
                </div>
              </div>
              <div style={{ padding: 16, borderRadius: 10, backgroundColor: 'var(--bg-subtle)', fontSize: 13, display: 'grid', gap: 6 }}>
                <div><strong>GPU:</strong> {telemetry?.gpuName ?? 'N/A'}</div>
                <div><strong>Provider Status:</strong> {telemetry?.gpuProviderStatus ?? 'N/A'}</div>
                <div><strong>AMD ADL:</strong> {telemetry?.adlConnected ? 'Connected' : 'Unavailable'}</div>
                <div><strong>NVIDIA NVML:</strong> {telemetry?.nvmlConnected ? 'Connected' : 'Unavailable'}</div>
                <div><strong>RTSS Shared Memory:</strong> {telemetry?.rtssConnected ? 'Detected' : 'Not Running (optional)'}</div>
              </div>
            </div>
          )}

          {tab === 'appearance' && (
            <div style={{ display: 'grid', gap: 22 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Appearance</h3>
              <div className="responsive-grid-2">
                <div>
                  <label className="field-label">Theme</label>
                  <select className="select" value={draft.theme} onChange={(e) => void updateAndSave('theme', e.target.value as 'light' | 'dark')}>
                    <option value="light">Light (Minimal White)</option>
                    <option value="dark">Dark</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Layout Density</label>
                  <select className="select" value={draft.density} onChange={(e) => void updateAndSave('density', e.target.value as 'comfortable' | 'compact')}>
                    <option value="comfortable">Comfortable</option>
                    <option value="compact">Compact</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Subtle UI Animations</div>
                  <div className="field-help">Enable smooth transitions for tabs, cards, and modals</div>
                </div>
                <button
                  type="button"
                  className={`toggle ${draft.animationsEnabled ? 'checked' : ''}`}
                  onClick={() => void updateAndSave('animationsEnabled', !draft.animationsEnabled)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Show Top Hardware Telemetry Strip</div>
                  <div className="field-help">Display live GPU/CPU/VRAM summary bar beneath the header</div>
                </div>
                <button
                  type="button"
                  className={`toggle ${draft.showTelemetryStrip ? 'checked' : ''}`}
                  onClick={() => void updateAndSave('showTelemetryStrip', !draft.showTelemetryStrip)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div>
                <label className="field-label">Accent Color</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  {[
                    { name: 'ATONIX Green', hex: '#5ed321' },
                    { name: 'Emerald', hex: '#10b981' },
                    { name: 'Ocean Blue', hex: '#2563eb' },
                    { name: 'Amber', hex: '#d97706' },
                    { name: 'Slate', hex: '#475569' },
                  ].map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      className={`btn btn-sm ${draft.accentColor.toLowerCase() === c.hex ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => void updateAndSave('accentColor', c.hex)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      <span style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: c.hex, border: '1px solid rgba(0,0,0,0.15)' }} />
                      <span>{c.name}</span>
                    </button>
                  ))}
                  <input
                    type="color"
                    value={draft.accentColor}
                    onChange={(e) => void updateAndSave('accentColor', e.target.value)}
                    title="Custom Accent Color"
                    style={{ width: 38, height: 34, padding: 2, border: '1px solid var(--border-subtle)', borderRadius: 6, cursor: 'pointer', background: 'transparent' }}
                  />
                </div>
              </div>

              <div style={{ padding: 14, borderRadius: 10, backgroundColor: 'var(--bg-subtle)', fontSize: 13, color: 'var(--text-secondary)' }}>
                <strong>Typography:</strong> Geom (bundled locally)
              </div>
            </div>
          )}

          {tab === 'mcp' && (
            <div style={{ display: 'grid', gap: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <h3 style={{ margin: 0, fontSize: 17 }}>MCP Servers (Advanced)</h3>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowMcpImport(!showMcpImport)}>
                  <Upload size={14} /> Import MCP JSON
                </button>
              </div>

              {showMcpImport && (
                <div style={{ display: 'grid', gap: 10, padding: 14, borderRadius: 10, backgroundColor: 'var(--bg-subtle)' }}>
                  <textarea
                    className="textarea"
                    rows={4}
                    placeholder='Paste {"mcpServers": { "fs": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "."] } }}'
                    value={mcpImportText}
                    onChange={(e) => setMcpImportText(e.target.value)}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowMcpImport(false)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={async () => {
                        try {
                          await onImportMcpJson(mcpImportText);
                          setMcpImportText('');
                          setShowMcpImport(false);
                        } catch (e) {
                          onNotify(String(e), 'error');
                        }
                      }}
                    >
                      Import
                    </button>
                  </div>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 8 }}>
                <input className="input" placeholder="Name" value={mcpName} onChange={(e) => setMcpName(e.target.value)} />
                <input className="input" placeholder="Command (e.g. npx)" value={mcpCmd} onChange={(e) => setMcpCmd(e.target.value)} />
                <input className="input" placeholder="Args (space-separated)" value={mcpArgs} onChange={(e) => setMcpArgs(e.target.value)} />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={async () => {
                    if (!mcpName.trim() || !mcpCmd.trim()) {
                      onNotify('Enter both MCP server Name and Command.', 'error');
                      return;
                    }
                    let finalCmd = mcpCmd.trim();
                    let finalArgs = mcpArgs.split(/\s+/).filter(Boolean);
                    // Auto-split if user pasted e.g. "npx -y inspo-mcp" into Command box without args
                    if (finalArgs.length === 0 && !finalCmd.includes(':\\') && finalCmd.includes(' ')) {
                      const parts = finalCmd.split(/\s+/).filter(Boolean);
                      finalCmd = parts[0];
                      finalArgs = parts.slice(1);
                    }
                    try {
                      await onSaveMcp({
                        id: '',
                        name: mcpName.trim(),
                        command: finalCmd,
                        args: finalArgs,
                        enabled: true,
                      });
                      setMcpName('');
                      setMcpCmd('');
                      setMcpArgs('');
                    } catch (e) {
                      onNotify(String(e), 'error');
                    }
                  }}
                >
                  <Plus size={14} /> Add
                </button>
              </div>

              {mcpServers.map((s) => (
                <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 14, border: '1px solid var(--border-subtle)', borderRadius: 10, gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 700 }}>{s.name}</span>
                      <span className={`status-badge ${s.status === 'running' ? 'running' : 'stopped'}`}>{s.status}</span>
                      {!s.enabled && <span className="pill-badge">Disabled</span>}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                      <code>{s.command} {s.args.join(' ')}</code>
                      {s.tools.length > 0 && ` • Tools: ${s.tools.join(', ')}`}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        setEditingMcp({
                          id: s.id,
                          name: s.name,
                          command: s.command,
                          argsText: s.args.join(' '),
                          enabled: s.enabled,
                        })
                      }
                      title="Edit MCP server"
                    >
                      <Edit3 size={13} /> Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        try {
                          const lines = await api.getMcpLogs(s.id);
                          setMcpLogsModal({ name: s.name, lines });
                        } catch (e) {
                          onNotify(String(e), 'error');
                        }
                      }}
                    >
                      Logs
                    </button>
                    {s.status === 'running' ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={async () => {
                          try {
                            await onStopMcp(s.id);
                          } catch (e) {
                            onNotify(String(e), 'error');
                          }
                        }}
                      >
                        <Square size={13} /> Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-soft-green btn-sm"
                        onClick={async () => {
                          try {
                            await onStartMcp(s.id);
                          } catch (e) {
                            onNotify(String(e), 'error');
                          }
                        }}
                      >
                        <Play size={13} /> Start
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={async () => {
                        try {
                          await onRemoveMcp(s.id);
                        } catch (e) {
                          onNotify(String(e), 'error');
                        }
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'advanced' && (
            <div style={{ display: 'grid', gap: 20 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Software Updates</h3>
              <div
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: 16,
                  display: 'grid',
                  gap: 12,
                  background: 'var(--bg-muted, rgba(0,0,0,0.02))',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>
                      ATONIX Desktop {updateInfo ? `v${updateInfo.currentVersion}` : 'v26.12.14.3'}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                      {updateInfo
                        ? updateInfo.updateAvailable
                          ? `Update available: v${updateInfo.latestVersion}`
                          : `You are on the latest version (v${updateInfo.latestVersion})`
                        : 'Check GitHub Releases & atonix.narotech.in for new versions and patch notes.'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={updateChecking || updateDownloading}
                      onClick={async () => {
                        setUpdateChecking(true);
                        try {
                          const info = await api.checkForUpdates();
                          setUpdateInfo(info);
                          onNotify(
                            info.updateAvailable
                              ? `Update v${info.latestVersion} is available!`
                              : `ATONIX v${info.currentVersion} is up to date.`,
                          );
                        } catch (e) {
                          onNotify(`Update check failed: ${String(e)}`, 'error');
                        } finally {
                          setUpdateChecking(false);
                        }
                      }}
                    >
                      <RotateCcw size={13} /> {updateChecking ? 'Checking...' : 'Check for Updates'}
                    </button>
                    {updateInfo?.updateAvailable && updateInfo.downloadUrl && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={updateDownloading}
                        onClick={async () => {
                          setUpdateDownloading(true);
                          setUpdateProgressPct(0);
                          let unlisten: (() => void) | null = null;
                          try {
                            const { listen } = await import('@tauri-apps/api/event');
                            unlisten = await listen<{ downloadedBytes: number; totalBytes?: number | null; done: boolean }>(
                              'app-update-progress',
                              (ev) => {
                                if (ev.payload.totalBytes && ev.payload.totalBytes > 0) {
                                  setUpdateProgressPct(
                                    Math.min(100, Math.round((ev.payload.downloadedBytes / ev.payload.totalBytes) * 100)),
                                  );
                                }
                              },
                            );
                            const savedPath = await api.downloadAndInstallUpdate(
                              updateInfo.downloadUrl,
                              updateInfo.fileName || 'ATONIX-Update',
                            );
                            onNotify(`Update downloaded & launched: ${savedPath}`);
                          } catch (e) {
                            onNotify(`Update download failed: ${String(e)}`, 'error');
                          } finally {
                            unlisten?.();
                            setUpdateDownloading(false);
                          }
                        }}
                      >
                        <Download size={13} />{' '}
                        {updateDownloading
                          ? `Downloading${updateProgressPct !== null ? ` (${updateProgressPct}%)` : '...'}`
                          : `Download & Install v${updateInfo.latestVersion}`}
                      </button>
                    )}
                  </div>
                </div>
                {updateInfo?.notes && (
                  <div
                    style={{
                      fontSize: 12.5,
                      lineHeight: 1.55,
                      padding: 12,
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                      background: 'var(--bg-card, #fff)',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>
                      Patch Notes (v{updateInfo.latestVersion})
                    </div>
                    {updateInfo.notes}
                  </div>
                )}
              </div>

              <h3 style={{ margin: 0, fontSize: 17 }}>Advanced & Diagnostics</h3>
              <div style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <strong>Data Directory:</strong> <code>{dataDir}</code>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(dataDir);
                    onNotify('Data directory copied to clipboard');
                  }}
                >
                  <Copy size={12} /> Copy
                </button>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    try {
                      setConfigText(await onExportConfig());
                      onNotify('Configuration exported below');
                    } catch (e) {
                      onNotify(String(e), 'error');
                    }
                  }}
                >
                  Export Config JSON
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    if (!configText.trim()) {
                      setConfigText('{\n  \n}');
                      onNotify('Paste configuration JSON in the box below, then click Import Config JSON again');
                      return;
                    }
                    try {
                      await onImportConfig(configText);
                    } catch (e) {
                      onNotify(String(e), 'error');
                    }
                  }}
                >
                  Import Config JSON
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onClearRequestHistory}>
                  Clear API History
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirmReset(true)}>
                  <RotateCcw size={13} /> Reset Settings
                </button>
              </div>

              {configText && (
                <textarea className="textarea" rows={5} value={configText} onChange={(e) => setConfigText(e.target.value)} />
              )}

              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 10 }}>
                  <label className="field-label" style={{ margin: 0 }}>Structured Diagnostic Logs ({filteredDiagnostics.length})</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportLogs}>
                      <Download size={13} /> Export
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={onClearDiagnosticLogs}>
                      Clear
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
                  <input
                    className="input"
                    placeholder="Filter logs by component or message..."
                    value={diagSearch}
                    onChange={(e) => setDiagSearch(e.target.value)}
                  />
                  <select className="select" style={{ width: 140 }} value={diagSeverity} onChange={(e) => setDiagSeverity(e.target.value)}>
                    <option value="ALL">All Levels</option>
                    <option value="INFO">INFO</option>
                    <option value="WARN">WARN</option>
                    <option value="ERROR">ERROR</option>
                  </select>
                </div>

                <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 8, backgroundColor: 'var(--bg-subtle)', padding: 10, fontSize: 12 }}>
                  {filteredDiagnostics.length === 0 ? (
                    <div style={{ color: 'var(--text-secondary)' }}>No diagnostic entries matching filter.</div>
                  ) : (
                    filteredDiagnostics.map((d) => (
                      <div key={d.id} style={{ padding: '4px 0', borderBottom: '1px solid var(--border-subtle)', display: 'flex', gap: 8 }}>
                        <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>{new Date(d.timestamp).toLocaleTimeString()}</span>
                        <strong style={{ color: d.severity === 'ERROR' ? 'var(--danger)' : d.severity === 'WARN' ? 'var(--text-status-warn)' : 'var(--text-status-ok)', flexShrink: 0 }}>
                          [{d.severity}]
                        </strong>
                        <span style={{ fontWeight: 600, flexShrink: 0 }}>[{d.component}]</span>
                        <span>{d.message}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <label className="field-label">Raw llama-server Output</label>
                <pre
                  style={{
                    maxHeight: 180,
                    overflowY: 'auto',
                    padding: 12,
                    borderRadius: 8,
                    backgroundColor: 'var(--bg-subtle)',
                    fontSize: 12,
                    margin: 0,
                  }}
                >
                  {backendLogs.length > 0 ? backendLogs.join('\n') : 'No backend logs captured yet.'}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>

      {mcpLogsModal && (
        <div className="modal-backdrop" onClick={() => setMcpLogsModal(null)}>
          <div className="modal-card" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>{mcpLogsModal.name} — Logs</h3>
              <button className="icon-btn" onClick={() => setMcpLogsModal(null)}>
                <X size={18} />
              </button>
            </div>
            <pre style={{ maxHeight: 300, overflowY: 'auto', padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-subtle)', fontSize: 12 }}>
              {mcpLogsModal.lines.length > 0 ? mcpLogsModal.lines.join('\n') : 'No logs recorded for this server.'}
            </pre>
          </div>
        </div>
      )}

      {editingMcp && (
        <div className="modal-backdrop" onClick={() => setEditingMcp(null)}>
          <div className="modal-card" style={{ width: 'min(560px, 92vw)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>Edit MCP Server</h3>
              <button className="icon-btn" onClick={() => setEditingMcp(null)}>
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'grid', gap: 14 }}>
              <div>
                <label className="field-label">Server Name</label>
                <input
                  className="input"
                  value={editingMcp.name}
                  onChange={(e) => setEditingMcp((p) => (p ? { ...p, name: e.target.value } : p))}
                />
              </div>
              <div>
                <label className="field-label">Executable Command</label>
                <input
                  className="input"
                  placeholder="e.g. npx or C:\Program Files\nodejs\npx.cmd"
                  value={editingMcp.command}
                  onChange={(e) => setEditingMcp((p) => (p ? { ...p, command: e.target.value } : p))}
                />
              </div>
              <div>
                <label className="field-label">Arguments (space-separated)</label>
                <input
                  className="input"
                  placeholder="e.g. -y @modelcontextprotocol/server-filesystem C:\path"
                  value={editingMcp.argsText}
                  onChange={(e) => setEditingMcp((p) => (p ? { ...p, argsText: e.target.value } : p))}
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                <input
                  type="checkbox"
                  checked={editingMcp.enabled}
                  onChange={(e) => setEditingMcp((p) => (p ? { ...p, enabled: e.target.checked } : p))}
                />
                Enabled for Agent automatic startup
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingMcp(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    if (!editingMcp.name.trim() || !editingMcp.command.trim()) {
                      onNotify('Name and Command are required.', 'error');
                      return;
                    }
                    let finalCmd = editingMcp.command.trim();
                    let finalArgs = editingMcp.argsText.split(/\s+/).filter(Boolean);
                    if (finalArgs.length === 0 && !finalCmd.includes(':\\') && finalCmd.includes(' ')) {
                      const parts = finalCmd.split(/\s+/).filter(Boolean);
                      finalCmd = parts[0];
                      finalArgs = parts.slice(1);
                    }
                    try {
                      await onSaveMcp({
                        id: editingMcp.id,
                        name: editingMcp.name.trim(),
                        command: finalCmd,
                        args: finalArgs,
                        enabled: editingMcp.enabled,
                      });
                      setEditingMcp(null);
                    } catch (e) {
                      onNotify(String(e), 'error');
                    }
                  }}
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmReset && (
        <div className="modal-backdrop" onClick={() => setConfirmReset(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Reset All Settings?</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
              This will restore all General, Model Defaults, Runtime, Hardware, and Appearance settings to their factory defaults. Imported models and API keys will not be deleted.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
              <button className="btn btn-secondary" onClick={() => setConfirmReset(false)}>Cancel</button>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  setConfirmReset(false);
                  try {
                    await onResetSettings();
                  } catch (e) {
                    onNotify(String(e), 'error');
                  }
                }}
              >
                Reset Defaults
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
