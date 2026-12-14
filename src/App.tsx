import React, { useCallback, useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api } from './api/tauriClient';
import { Header } from './components/Header';
import { LoadingScreen } from './components/LoadingScreen';
import { OnboardingWizard } from './components/OnboardingWizard';
import { TelemetryStrip } from './components/TelemetryStrip';
import { UserProfileModal } from './components/UserProfileModal';
import { AgentsPage } from './pages/AgentsPage';
import { ApiPage } from './pages/ApiPage';
import { ChatPage } from './pages/ChatPage';
import { DevicesPage } from './pages/DevicesPage';
import { EditModelPage } from './pages/EditModelPage';
import { HardwareMonitorPage, type TelemetrySample } from './pages/HardwareMonitorPage';
import { HomePage } from './pages/HomePage';
import { HubPage } from './pages/HubPage';
import { MemoryPage } from './pages/MemoryPage';
import { ModelsPage } from './pages/ModelsPage';
import { SettingsPage } from './pages/SettingsPage';
import type {
  AgentProfile,
  ApiKeyInfo,
  ApiServerStatus,
  AppSettings,
  BackendState,
  ConnectedDevice,
  DiagnosticEntry,
  HardwareTelemetry,
  HubProfile,
  McpServerConfig,
  MemoryProfile,
  ModelProfile,
  NavTab,
  RequestLogEntry,
  TokenStats,
  UserAccountProfile,
} from './types/atonix';

interface Toast {
  id: number;
  kind: 'success' | 'error';
  message: string;
}

export const App: React.FC = () => {
  const [tab, setTab] = useState<NavTab>('home');
  const [editingModel, setEditingModel] = useState<ModelProfile | null>(null);
  const [models, setModels] = useState<ModelProfile[]>([]);
  const [backend, setBackend] = useState<BackendState>({
    status: 'stopped',
    activeModelId: null,
    activeModelName: null,
    llamaPort: 8081,
    loadProgress: 0,
    loadMessage: 'Idle',
    lastError: null,
    tokensPerSec: null,
    responseTimeMs: null,
    vramUsedMb: null,
    contextUsedTokens: null,
    contextTotalTokens: null,
    activeRequests: 0,
    gpuOffloadedLayers: null,
    cpuOffloadedLayers: null,
    pid: null,
  });
  const [devices, setDevices] = useState<ConnectedDevice[]>([]);
  const [apiStatus, setApiStatus] = useState<ApiServerStatus>({
    running: false,
    host: '127.0.0.1',
    port: 8080,
    allowExternal: false,
    activeConnections: 0,
    lastError: null,
  });
  const [apiKeys, setApiKeys] = useState<ApiKeyInfo[]>([]);
  const [tokenStats, setTokenStats] = useState<TokenStats>({
    sessionInputTokens: 0,
    sessionOutputTokens: 0,
    sessionTotalTokens: 0,
    sessionRequests: 0,
    sessionFailedRequests: 0,
    avgResponseMs: null,
    dailyTokensUsed: 0,
    lifetimeInputTokens: 0,
    lifetimeOutputTokens: 0,
    lifetimeTotalTokens: 0,
    lifetimeRequests: 0,
    lastTokensPerSec: null,
    lastPromptPerSec: null,
    lastTtftMs: null,
  });
  const [requestLogs, setRequestLogs] = useState<RequestLogEntry[]>([]);
  const [telemetry, setTelemetry] = useState<HardwareTelemetry | null>(null);
  const [telemetryHistory, setTelemetryHistory] = useState<TelemetrySample[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [backendLogs, setBackendLogs] = useState<string[]>([]);
  const [diagnosticLogs, setDiagnosticLogs] = useState<DiagnosticEntry[]>([]);
  const [dataDir, setDataDir] = useState('');
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [hubs, setHubs] = useState<HubProfile[]>([]);
  const [memoryProfiles, setMemoryProfiles] = useState<MemoryProfile[]>([]);
  const [selectedMemoryProfileId, setSelectedMemoryProfileId] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserAccountProfile | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<{
    currentVersion: string;
    latestVersion: string;
    notes: string;
    downloadUrl: string;
    fileName: string;
    htmlUrl: string;
  } | null>(null);
  const [updateDownloading, setUpdateDownloading] = useState(false);
  const [updateProgressPct, setUpdateProgressPct] = useState<number | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [restarting, setRestarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [appLoading, setAppLoading] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState('Initializing ATONIX...');
  const notificationsEnabledRef = React.useRef(true);

  const notify = useCallback((message: string, kind: 'success' | 'error' = 'success') => {
    if (kind !== 'error' && !notificationsEnabledRef.current) return;
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, kind, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const pushTelemetry = useCallback((snap: HardwareTelemetry) => {
    setTelemetry(snap);
    setTelemetryHistory((prev) => {
      const next: TelemetrySample = {
        gpuUtil: snap.gpuUtilization.value,
        gpuTemp: snap.gpuTempC.value,
        vramPct: snap.gpuMemoryUtilization.value,
        cpuUtil: snap.cpuUtilization.value,
        ramPct:
          snap.ramTotalMb.value && snap.ramUsedMb.value
            ? (snap.ramUsedMb.value / snap.ramTotalMb.value) * 100
            : null,
      };
      return [...prev.slice(-59), next];
    });
  }, []);

  const applyThemeAndDensity = useCallback((s: AppSettings) => {
    document.documentElement.setAttribute('data-theme', s.theme === 'dark' ? 'dark' : 'light');
    document.documentElement.setAttribute('data-density', s.density === 'compact' ? 'compact' : 'comfortable');
    document.documentElement.setAttribute('data-animations', s.animationsEnabled ? 'on' : 'off');
    if (s.accentColor) {
      document.documentElement.style.setProperty('--accent', s.accentColor);
      document.documentElement.style.setProperty('--accent-hover', s.accentColor);
      document.documentElement.style.setProperty('--accent-soft', `color-mix(in srgb, ${s.accentColor} 14%, transparent)`);
      document.documentElement.style.setProperty('--bg-active-pill', `color-mix(in srgb, ${s.accentColor} 16%, transparent)`);
      document.documentElement.style.setProperty('--bg-active-row', `color-mix(in srgb, ${s.accentColor} 9%, transparent)`);
      document.documentElement.style.setProperty('--bg-status-ok', `color-mix(in srgb, ${s.accentColor} 16%, transparent)`);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [m, b, d, a, k, ts, rl, s, logs, diag, dd, mcp, ag, hb, mp, up] = await Promise.all([
        api.listModels(),
        api.getBackendState(),
        api.listDevices(),
        api.getApiStatus(),
        api.listApiKeys(),
        api.getTokenStats(),
        api.getRequestLogs(50),
        api.getSettings(),
        api.getBackendLogs(),
        api.getDiagnosticLogs(),
        api.getDataDirectory(),
        api.listMcpServers(),
        api.listAgents(),
        api.listHubs(),
        api.listMemoryProfiles(),
        api.getUserProfile().catch(() => null),
      ]);
      let finalMp = mp;
      if (!finalMp.some((m) => m.label === 'Default User Profile')) {
        try {
          const defProf = await api.ensureMemoryProfile('default-user', null, 'Default User Profile');
          finalMp = [defProf, ...finalMp];
        } catch {
          // ignore if unavailable
        }
      }
      setModels(m);
      setBackend(b);
      setDevices(d);
      setApiStatus(a);
      setApiKeys(k);
      setTokenStats(ts);
      setRequestLogs(rl);
      setSettings(s);
      setBackendLogs(logs);
      setDiagnosticLogs(diag);
      setDataDir(dd);
      setMcpServers(mcp);
      setAgents(ag);
      setHubs(hb);
      setMemoryProfiles(finalMp);
      setUserProfile(up);
      notificationsEnabledRef.current = s.notifications;
      applyThemeAndDensity(s);
      if (!s.onboardingCompleted) {
        setShowOnboarding(true);
      }
    } catch (e) {
      notify(String(e), 'error');
    } finally {
      setAppLoading(false);
    }
  }, [applyThemeAndDensity, notify]);

  useEffect(() => {
    refreshAll();
    api.getHardwareTelemetry().then(pushTelemetry).catch(() => {});
    const updateTimer = setTimeout(() => {
      api
        .checkForUpdates()
        .then((info) => {
          if (info.updateAvailable) {
            setAvailableUpdate(info);
          }
        })
        .catch(() => {});
    }, 3000);

    const unlistenBackend = listen<BackendState>('backend-state', (ev) => {
      setBackend(ev.payload);
    });
    const unlistenTelemetry = listen<HardwareTelemetry>('hardware-telemetry', (ev) => {
      pushTelemetry(ev.payload);
    });
    const unlistenLog = listen<string>('backend-log', (ev) => {
      setBackendLogs((prev) => [...prev.slice(-499), ev.payload]);
    });
    const unlistenDiag = listen<DiagnosticEntry>('diagnostic-log', (ev) => {
      setDiagnosticLogs((prev) => [ev.payload, ...prev.slice(0, 999)]);
    });
    const unlistenAgent = listen<{ agentId: string; status: AgentProfile['status'] }>('agent-status', (ev) => {
      setAgents((prev) =>
        prev.map((a) => (a.id === ev.payload.agentId ? { ...a, status: ev.payload.status } : a))
      );
    });
    const unlistenAppData = listen('app-data-changed', () => {
      void refreshAll();
    });

    const timer = setInterval(() => {
      api.getTokenStats().then(setTokenStats).catch(() => {});
      api.getRequestLogs(30).then(setRequestLogs).catch(() => {});
      api.listDevices().then(setDevices).catch(() => {});
    }, 5000);

    return () => {
      clearTimeout(updateTimer);
      clearInterval(timer);
      unlistenBackend.then((u) => u());
      unlistenTelemetry.then((u) => u());
      unlistenLog.then((u) => u());
      unlistenDiag.then((u) => u());
      unlistenAgent.then((u) => u());
      unlistenAppData.then((u) => u());
    };
  }, [pushTelemetry, refreshAll]);

  const handleNavigate = (next: NavTab) => {
    setEditingModel(null);
    setTab(next);
    if (next !== 'chat') {
      void api.browserSetBounds(0, 0, 100, 100, false).catch(() => {});
    }
    if (next === 'api' || next === 'home') {
      api.getTokenStats().then(setTokenStats).catch(() => {});
      api.getRequestLogs(50).then(setRequestLogs).catch(() => {});
    }
    if (next === 'devices') {
      api.listDevices().then(setDevices).catch(() => {});
    }
  };

  const handleToggleTheme = async () => {
    if (!settings) return;
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    const updated = { ...settings, theme: nextTheme } as AppSettings;
    setSettings(updated);
    applyThemeAndDensity(updated);
    await api.saveSettings(updated);
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    notify(`${label} copied to clipboard`);
  };

  const activeModel = models.find((m) => m.id === backend.activeModelId) ?? null;

  return (
    <div className={tab === 'chat' ? 'app-shell app-shell-chat' : 'app-shell'}>
      {appLoading && <LoadingScreen message={loadingMessage} />}
      {!appLoading && showOnboarding && settings && (
        <OnboardingWizard
          initialProfile={userProfile}
          initialSettings={settings}
          models={models}
          onSaveProfile={async (next) => {
            const saved = await api.saveUserProfile(next);
            setUserProfile(saved);
            setMemoryProfiles(await api.listMemoryProfiles());
          }}
          onModelsUpdated={async () => {
            setModels(await api.listModels());
          }}
          onPreviewSettings={(next) => {
            setSettings(next);
            applyThemeAndDensity(next);
          }}
          onComplete={async (finalSettings) => {
            const saved = await api.saveSettings(finalSettings);
            notificationsEnabledRef.current = saved.notifications;
            setSettings(saved);
            applyThemeAndDensity(saved);
            setModels(await api.listModels());
            setShowOnboarding(false);
            notify('Initial setup completed! Welcome to ATONIX.');
          }}
          onNotify={notify}
        />
      )}
      {availableUpdate && (
        <div className="modal-backdrop" onClick={() => !updateDownloading && setAvailableUpdate(null)}>
          <div className="modal-card" style={{ maxWidth: 520, width: '92vw' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent, #22c55e)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                  Update Available
                </div>
                <h3 style={{ margin: '2px 0 0', fontSize: 18 }}>
                  ATONIX v{availableUpdate.latestVersion}
                </h3>
              </div>
              {!updateDownloading && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAvailableUpdate(null)}>
                  Later
                </button>
              )}
            </div>
            <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--text-muted)' }}>
              Installed version: <strong>v{availableUpdate.currentVersion}</strong> &rarr; New version:{' '}
              <strong>v{availableUpdate.latestVersion}</strong>
            </p>
            <div
              style={{
                maxHeight: 220,
                overflowY: 'auto',
                padding: 12,
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--bg-muted, #f8fafc)',
                fontSize: 12.5,
                lineHeight: 1.55,
                whiteSpace: 'pre-wrap',
                marginBottom: 14,
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: 4 }}>Patch Notes</div>
              {availableUpdate.notes || 'Bug fixes and performance improvements.'}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              {!updateDownloading && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAvailableUpdate(null)}>
                  Remind Later
                </button>
              )}
              {availableUpdate.downloadUrl && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={updateDownloading}
                  onClick={async () => {
                    setUpdateDownloading(true);
                    setUpdateProgressPct(0);
                    let unlisten: (() => void) | null = null;
                    try {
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
                        availableUpdate.downloadUrl,
                        availableUpdate.fileName || 'ATONIX-Update',
                      );
                      notify(`Update downloaded & launched: ${savedPath}`);
                      setAvailableUpdate(null);
                    } catch (e) {
                      notify(`Update failed: ${String(e)}`, 'error');
                    } finally {
                      unlisten?.();
                      setUpdateDownloading(false);
                    }
                  }}
                >
                  {updateDownloading
                    ? `Downloading${updateProgressPct !== null ? ` (${updateProgressPct}%)` : '...'}`
                    : `Download & Install v${availableUpdate.latestVersion}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      <Header
        activeTab={tab}
        onNavigate={handleNavigate}
        backend={backend}
        theme={settings?.theme === 'dark' ? 'dark' : 'light'}
        onToggleTheme={handleToggleTheme}
        onRefresh={async () => {
          setLoadingMessage('Refreshing ATONIX...');
          setAppLoading(true);
          await refreshAll();
          notify('Refreshed state');
        }}
        onRestartBackend={async () => {
          setRestarting(true);
          try {
            const b = await api.restartBackend();
            setBackend(b);
            notify('Backend restarted');
          } catch (e) {
            notify(String(e), 'error');
          } finally {
            setRestarting(false);
          }
        }}
        restarting={restarting}
        userProfile={userProfile}
        onOpenProfile={() => setShowProfileModal(true)}
      />

      {settings?.showTelemetryStrip !== false && (
        <TelemetryStrip telemetry={telemetry} onOpenMonitor={() => handleNavigate('monitor')} />
      )}

      <main className={tab === 'chat' ? 'app-main app-main-chat' : 'app-main'}>
        {tab === 'home' && (
          <HomePage
            backend={backend}
            models={models}
            tokenStats={tokenStats}
            requestLogs={requestLogs}
            onNavigate={handleNavigate}
            stopping={stopping}
            onStopModel={async () => {
              setStopping(true);
              try {
                const b = await api.unloadModel();
                setBackend(b);
                notify('Model stopped');
              } catch (e) {
                notify(String(e), 'error');
              } finally {
                setStopping(false);
              }
            }}
          />
        )}

        <div style={{ display: tab === 'chat' ? 'flex' : 'none', flex: 1, minHeight: 0, width: '100%' }}>
          <ChatPage
            isActiveTab={tab === 'chat'}
            models={models}
            agents={agents}
            hubs={hubs}
            memoryProfiles={memoryProfiles}
            backend={backend}
            onLoadModel={async (id) => {
              const b = await api.loadModel(id);
              setBackend(b);
              notify(`Loaded ${b.activeModelName}`);
            }}
            onNotify={notify}
          />
        </div>

        {tab === 'models' && !editingModel && (
          <ModelsPage
            models={models}
            backend={backend}
            onRefreshModels={async () => setModels(await api.listModels())}
            onImportFile={async (path) => {
              try {
                const m = await api.importModelFile(path);
                setModels(await api.listModels());
                notify(`Imported ${m.displayName}`);
              } catch (e) {
                notify(String(e), 'error');
              }
            }}
            onScanFolder={async (dir) => {
              try {
                const added = await api.scanModelDirectory(dir);
                setModels(await api.listModels());
                notify(`Imported ${added.length} model(s)`);
              } catch (e) {
                notify(String(e), 'error');
              }
            }}
            onLoadModel={async (id) => {
              try {
                const b = await api.loadModel(id);
                setBackend(b);
                notify(`Loaded ${b.activeModelName}`);
              } catch (e) {
                notify(String(e), 'error');
              }
            }}
            onUnloadModel={async () => {
              try {
                const b = await api.unloadModel();
                setBackend(b);
                notify('Model unloaded');
              } catch (e) {
                notify(String(e), 'error');
              }
            }}
            onEditModel={(m) => setEditingModel(m)}
            onSetDefault={async (id) => {
              await api.setDefaultModel(id);
              setModels(await api.listModels());
              notify('Default model updated');
            }}
            onRemoveModel={async (id) => {
              await api.removeModel(id);
              setModels(await api.listModels());
              notify('Model removed from library');
            }}
            onOpenLocation={async (filePath) => {
              try {
                await api.openModelLocation(filePath);
              } catch (e) {
                notify(String(e), 'error');
              }
            }}
            onCopy={handleCopy}
            onNotify={notify}
          />
        )}

        {tab === 'models' && editingModel && (
          <EditModelPage
            model={editingModel}
            onBack={() => setEditingModel(null)}
            onSave={async (upd) => {
              try {
                await api.updateModelProfile(upd);
                setModels(await api.listModels());
                setEditingModel(null);
                notify('Model profile saved');
              } catch (e) {
                notify(String(e), 'error');
              }
            }}
          />
        )}

        {tab === 'agents' && (
          <AgentsPage
            agents={agents}
            mcpServers={mcpServers}
            backend={backend}
            onRefresh={refreshAll}
            onNotify={notify}
          />
        )}

        {tab === 'hub' && (
          <HubPage
            hubs={hubs}
            agents={agents}
            models={models}
            onRefresh={refreshAll}
            onNotify={notify}
          />
        )}

        {tab === 'memory' && (
          <MemoryPage
            profiles={memoryProfiles}
            devices={devices}
            initialProfileId={selectedMemoryProfileId}
            onRefresh={refreshAll}
            onToast={(type, message) => notify(message, type === 'error' ? 'error' : 'success')}
          />
        )}

        {tab === 'devices' && (
          <DevicesPage
            devices={devices}
            onAddDevice={async (input) => {
              await api.addDevice(input);
              setDevices(await api.listDevices());
              notify('Device added');
            }}
            onUpdateDevice={async (input) => {
              await api.updateDevice(input);
              setDevices(await api.listDevices());
              notify('Device updated');
            }}
            onTestDevice={async (id) => {
              const updated = await api.testDevice(id);
              setDevices(await api.listDevices());
              notify(`Device status: ${updated.status}`, updated.status === 'connected' ? 'success' : 'error');
            }}
            onDisconnectDevice={async (id) => {
              await api.disconnectDevice(id);
              setDevices(await api.listDevices());
              notify('Device disconnected');
            }}
            onBlockDevice={async (id, blocked) => {
              await api.blockDevice(id, blocked);
              setDevices(await api.listDevices());
              notify(blocked ? 'Device blocked' : 'Device unblocked');
            }}
            onRemoveDevice={async (id) => {
              await api.removeDevice(id);
              setDevices(await api.listDevices());
              notify('Device removed');
            }}
            onViewMemory={async (device) => {
              const prof = await api.ensureMemoryProfile(device.clientId, device.id, device.name);
              setMemoryProfiles(await api.listMemoryProfiles());
              setSelectedMemoryProfileId(prof.id);
              setTab('memory');
            }}
          />
        )}

        {tab === 'api' && settings && (
          <ApiPage
            apiStatus={apiStatus}
            backend={backend}
            settings={settings}
            apiKeys={apiKeys}
            tokenStats={tokenStats}
            requestLogs={requestLogs}
            onToggleServer={async (enable) => {
              try {
                const st = enable ? await api.startApiServer() : await api.stopApiServer();
                setApiStatus(st);
                notify(st.running ? 'API server started' : 'API server stopped');
              } catch (e) {
                notify(String(e), 'error');
              }
            }}
            onSavePortAndHost={async (port, host, allowExternal) => {
              try {
                const next = { ...settings, apiPort: port, apiHost: host, apiAllowExternal: allowExternal };
                await api.saveSettings(next);
                setSettings(next);
                if (apiStatus.running) {
                  setApiStatus(await api.restartApiServer());
                }
                notify('API settings saved');
              } catch (e) {
                notify(String(e), 'error');
              }
            }}
            onGenerateKey={async (name) => {
              const res = await api.generateApiKey(name);
              setApiKeys(await api.listApiKeys());
              notify('Generated new API key');
              return res.plaintextKey;
            }}
            onRevokeKey={async (id) => {
              await api.revokeApiKey(id);
              setApiKeys(await api.listApiKeys());
              notify('API key revoked');
            }}
            onTestConnection={(key) => api.testApiConnection(key)}
            onTestPrompt={async (prompt) => {
              const res = await api.testInferencePrompt(prompt);
              setBackend(await api.getBackendState());
              return res;
            }}
            onClearLogs={async () => {
              await api.clearRequestLogs();
              setRequestLogs([]);
              notify('Request history cleared');
            }}
            onCopy={handleCopy}
          />
        )}

        {tab === 'monitor' && (
          <HardwareMonitorPage
            telemetry={telemetry}
            history={telemetryHistory}
            backend={backend}
            activeModel={activeModel}
          />
        )}

        {tab === 'settings' && settings && (
          <SettingsPage
            settings={settings}
            backend={backend}
            models={models}
            telemetry={telemetry}
            backendLogs={backendLogs}
            diagnosticLogs={diagnosticLogs}
            dataDir={dataDir}
            mcpServers={mcpServers}
            onSaveSettings={async (next) => {
              notificationsEnabledRef.current = next.notifications;
              const saved = await api.saveSettings(next);
              notificationsEnabledRef.current = saved.notifications;
              setSettings(saved);
              applyThemeAndDensity(saved);
              notify('Settings saved');
            }}
            onResetSettings={async () => {
              const reset = await api.resetSettings();
              setSettings(reset);
              applyThemeAndDensity(reset);
              notify('Settings reset to defaults');
            }}
            onClearDiagnosticLogs={async () => {
              await api.clearDiagnosticLogs();
              setDiagnosticLogs([]);
              notify('Diagnostic logs cleared');
            }}
            onClearRequestHistory={async () => {
              await api.clearRequestLogs();
              setRequestLogs([]);
              notify('API request history cleared');
            }}
            onDetectLlama={() => api.detectLlamaBinary()}
            onExportConfig={() => api.exportConfigJson()}
            onImportConfig={async (json) => {
              const saved = await api.importConfigJson(json);
              setSettings(saved);
              applyThemeAndDensity(saved);
              notify('Configuration imported');
            }}
            onSaveMcp={async (srv) => {
              await api.saveMcpServer(srv);
              setMcpServers(await api.listMcpServers());
              notify('MCP server saved');
            }}
            onImportMcpJson={async (json) => {
              const list = await api.importMcpConfigJson(json);
              setMcpServers(list);
              notify('MCP configuration imported');
            }}
            onStartMcp={async (id) => {
              await api.startMcpServer(id);
              setMcpServers(await api.listMcpServers());
              notify('MCP server started');
            }}
            onStopMcp={async (id) => {
              await api.stopMcpServer(id);
              setMcpServers(await api.listMcpServers());
              notify('MCP server stopped');
            }}
            onRemoveMcp={async (id) => {
              await api.removeMcpServer(id);
              setMcpServers(await api.listMcpServers());
              notify('MCP server removed');
            }}
            onRerunOnboarding={() => setShowOnboarding(true)}
            onNotify={notify}
          />
        )}
      </main>

      <div className="bottom-accent-bar" />

      {showProfileModal && (
        <UserProfileModal
          profile={userProfile}
          onClose={() => setShowProfileModal(false)}
          onSave={async (next) => {
            const saved = await api.saveUserProfile(next);
            setUserProfile(saved);
            setMemoryProfiles(await api.listMemoryProfiles());
            notify('User profile saved and synced to Memory');
          }}
        />
      )}

      <div className="toast-container">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <span style={{ fontSize: 13.5, fontWeight: 500 }}>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
