import React, { useState } from 'react';
import { Activity, HelpCircle, Moon, RefreshCw, RotateCcw, Sun, User, X } from 'lucide-react';
import logoPng from '../assets/logo.png';
import type { BackendState, NavTab, UserAccountProfile } from '../types/atonix';

interface HeaderProps {
  activeTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  backend: BackendState;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onRefresh: () => void;
  onRestartBackend: () => void;
  restarting: boolean;
  userProfile?: UserAccountProfile | null;
  onOpenProfile?: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'chat', label: 'Chat' },
  { id: 'models', label: 'Models' },
  { id: 'agents', label: 'Agents' },
  { id: 'hub', label: 'Hub' },
  { id: 'memory', label: 'Memory' },
  { id: 'devices', label: 'Devices' },
  { id: 'api', label: 'API' },
  { id: 'settings', label: 'Settings' },
];

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onNavigate,
  backend,
  theme,
  onToggleTheme,
  onRefresh,
  onRestartBackend,
  restarting,
  userProfile,
  onOpenProfile,
}) => {
  const [showHelp, setShowHelp] = useState(false);

  const statusLabel =
    backend.status === 'running'
      ? 'Running'
      : backend.status === 'loading'
      ? 'Loading'
      : backend.status === 'error'
      ? 'Error'
      : 'Stopped';

  return (
    <>
      <header className="top-header">
        <div className="top-header-inner">
          <div className="header-left">
            <button className="brand-link" onClick={() => onNavigate('home')} title="ATONIX Home">
              <img src={logoPng} alt="ATONIX" className="brand-logo" />
              <span className="brand-name">ATONIX Host</span>
            </button>

            <nav className="nav-pills" aria-label="Primary Navigation">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  className={`nav-pill ${activeTab === item.id ? 'active' : ''}`}
                  onClick={() => onNavigate(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="header-right">
            <div className={`status-badge ${backend.status}`} title={backend.loadMessage}>
              <span className="status-dot" />
              <span>{statusLabel}</span>
            </div>

            <button
              className={`icon-btn ${activeTab === 'monitor' ? 'active' : ''}`}
              onClick={() => onNavigate('monitor')}
              title="Hardware Monitor"
              style={activeTab === 'monitor' ? { backgroundColor: 'var(--bg-active-pill)', color: 'var(--text-primary)' } : undefined}
            >
              <Activity size={17} />
            </button>

            <button className="icon-btn" onClick={onRefresh} title="Refresh state">
              <RefreshCw size={16} />
            </button>

            <button
              className="icon-btn"
              onClick={onRestartBackend}
              disabled={restarting || backend.status === 'stopped'}
              title="Restart backend"
            >
              <RotateCcw size={16} className={restarting ? 'spin' : ''} />
            </button>

            <button
              className="icon-btn"
              onClick={onToggleTheme}
              title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>

            <button className="icon-btn" onClick={() => setShowHelp(true)} title="Help & Quick Guide">
              <HelpCircle size={17} />
            </button>

            <button
              className="icon-btn"
              onClick={onOpenProfile}
              title={userProfile?.name ? `Account Profile: ${userProfile.name}` : 'User Account Profile'}
              style={{
                padding: userProfile?.avatarDataUrl ? 0 : undefined,
                overflow: 'hidden',
                borderRadius: '999px',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {userProfile?.avatarDataUrl ? (
                <img
                  src={userProfile.avatarDataUrl}
                  alt={userProfile.name || 'Profile'}
                  style={{ width: 30, height: 30, objectFit: 'cover', borderRadius: '999px', display: 'block' }}
                />
              ) : (
                <User size={16} />
              )}
            </button>
          </div>
        </div>
      </header>

      {showHelp && (
        <div className="modal-backdrop" onClick={() => setShowHelp(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>ATONIX Quick Guide</h3>
              <button className="icon-btn" onClick={() => setShowHelp(false)}>
                <X size={18} />
              </button>
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: 13.5, display: 'grid', gap: 10 }}>
              <p style={{ margin: 0 }}>
                <strong>1. Import GGUF Models:</strong> Open <em>Models</em> and click <strong>Import Model</strong> or drag & drop any <code>.gguf</code> file. Original files are never copied or modified.
              </p>
              <p style={{ margin: 0 }}>
                <strong>2. Host Locally:</strong> Click <strong>Load</strong> to start <code>llama-server</code> with Vulkan/CPU acceleration.
              </p>
              <p style={{ margin: 0 }}>
                <strong>3. Connect Clients:</strong> Use <em>API</em> to generate a Bearer API key and connect any OpenAI-compatible client to <code>http://127.0.0.1:8080/v1</code>.
              </p>
              <p style={{ margin: 0 }}>
                <strong>4. Hardware Telemetry:</strong> Click the pulse icon in the header or go to <em>Settings → Hardware</em> to inspect real-time GPU, CPU, and VRAM metrics.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
