import React from 'react';
import { Activity, ArrowRight, Box, Cpu, ShieldCheck, Sliders, Square, Zap } from 'lucide-react';
import type { BackendState, ModelProfile, NavTab, RequestLogEntry, TokenStats } from '../types/atonix';

interface HomePageProps {
  backend: BackendState;
  models: ModelProfile[];
  tokenStats: TokenStats;
  requestLogs: RequestLogEntry[];
  onNavigate: (tab: NavTab) => void;
  onStopModel: () => void;
  stopping: boolean;
}

export const HomePage: React.FC<HomePageProps> = ({
  backend,
  models,
  tokenStats,
  requestLogs,
  onNavigate,
  onStopModel,
  stopping,
}) => {
  const activeModel = models.find((m) => m.id === backend.activeModelId) ?? null;

  const ctxUsed = backend.contextUsedTokens ?? 0;
  const ctxTotal = backend.contextTotalTokens ?? 0;
  const ctxPercent = ctxTotal > 0 ? Math.min(100, (ctxUsed / ctxTotal) * 100) : 0;

  // Build linear chart points from recent request logs (oldest -> newest)
  const ordered = [...requestLogs].slice(0, 24).reverse();
  const series = ordered.map((r) => r.inputTokens + r.outputTokens);
  const maxVal = Math.max(10, ...series);
  const chartW = 860;
  const chartH = 110;
  const points = series
    .map((val, idx) => {
      const x = series.length > 1 ? (idx / (series.length - 1)) * chartW : chartW / 2;
      const y = chartH - (val / maxVal) * (chartH - 18) - 8;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const areaPoints = series.length >= 2 ? `0,${chartH} ${points} ${chartW},${chartH}` : '';

  return (
    <div>
      <section className="home-hero">
        <div>
          <h1 className="hero-heading">Run AI Models Locally With ATONIX</h1>
          <p className="hero-copy">
            Import, host and run GGUF models on your system. Fast, private and fully under your control.
          </p>
          <button className="btn btn-primary" style={{ padding: '13px 26px', fontSize: 15.5 }} onClick={() => onNavigate('models')}>
            <span>Load a Model</span>
            <ArrowRight size={17} />
          </button>
        </div>

        <div className="card" style={{ padding: 32 }}>
          {backend.status === 'running' && backend.activeModelName ? (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 24 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  {activeModel?.logoPath ? (
                    <img
                      src={activeModel.logoPath}
                      alt={backend.activeModelName}
                      style={{ width: 32, height: 32, borderRadius: 8, objectFit: 'cover' }}
                    />
                  ) : (
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 8,
                        backgroundColor: 'var(--bg-hover)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Box size={17} />
                    </div>
                  )}
                  <span style={{ fontWeight: 700, fontSize: 17, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {backend.activeModelName}
                  </span>
                </div>
                <span className="status-badge running">Running</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14, marginBottom: 24 }}>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 4 }}>Tokens / Sec</div>
                  <div style={{ fontSize: 22, fontWeight: 800 }}>
                    {backend.tokensPerSec != null ? `${backend.tokensPerSec.toFixed(1)} tok/s` : 'N/A'}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 4 }}>Response Time</div>
                  <div style={{ fontSize: 22, fontWeight: 800 }}>
                    {backend.responseTimeMs != null ? `${backend.responseTimeMs} ms` : 'N/A'}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 4 }}>VRAM Usage</div>
                  <div style={{ fontSize: 22, fontWeight: 800 }}>
                    {backend.vramUsedMb != null ? `${(backend.vramUsedMb / 1024).toFixed(1)} GB` : 'N/A'}
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: 22 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8 }}>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>Context Utilization</span>
                  <span style={{ fontWeight: 700 }}>
                    {ctxTotal > 0 ? `${ctxPercent.toFixed(1)}%` : 'N/A'}
                  </span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${ctxPercent}%` }} />
                </div>
              </div>

              <button
                className="btn btn-soft-green"
                style={{ width: '100%' }}
                onClick={onStopModel}
                disabled={stopping}
              >
                <Square size={14} />
                <span>{stopping ? 'Stopping...' : 'Stop Model'}</span>
              </button>
            </div>
          ) : backend.status === 'loading' ? (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
                <span style={{ fontWeight: 700, fontSize: 17 }}>{backend.activeModelName ?? 'Loading Model'}</span>
                <span className="status-badge loading">Loading</span>
              </div>
              <p style={{ margin: '0 0 14px', fontSize: 14, color: 'var(--text-secondary)' }}>
                {backend.loadMessage}
              </p>
              <div className="progress-track" style={{ marginBottom: 18 }}>
                <div className="progress-fill" style={{ width: `${backend.loadProgress}%` }} />
              </div>
              <button className="btn btn-secondary" style={{ width: '100%' }} onClick={onStopModel} disabled={stopping}>
                Cancel Load
              </button>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '24px 12px' }}>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 12,
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--text-status-ok)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 14,
                }}
              >
                <Cpu size={24} />
              </div>
              <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 6 }}>No Model Loaded</div>
              <p style={{ margin: '0 0 20px', fontSize: 14, color: 'var(--text-secondary)' }}>
                {backend.lastError
                  ? `Last error: ${backend.lastError}`
                  : models.length > 0
                  ? `${models.length} GGUF model${models.length === 1 ? '' : 's'} ready in your library.`
                  : 'Import a local GGUF model to start hosting.'}
              </p>
              <button className="btn btn-soft-green" onClick={() => onNavigate('models')}>
                Load a Model
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Real-Time Linear AI Usage Chart */}
      <section className="card" style={{ padding: '22px 26px', marginBottom: 28 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Activity size={18} style={{ color: 'var(--accent-hover)' }} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15.5 }}>Real-Time AI Usage</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Live token throughput across recent API &amp; inference requests
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', fontSize: 13 }}>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Session Tokens: </span>
              <strong>{tokenStats.sessionTotalTokens.toLocaleString()}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Requests: </span>
              <strong>{tokenStats.sessionRequests}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Speed: </span>
              <strong>{tokenStats.lastTokensPerSec != null ? `${tokenStats.lastTokensPerSec.toFixed(1)} tok/s` : 'N/A'}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Avg Delay: </span>
              <strong>{tokenStats.avgResponseMs != null ? `${Math.round(tokenStats.avgResponseMs)} ms` : 'N/A'}</strong>
            </div>
          </div>
        </div>

        {series.length < 2 ? (
          <div
            style={{
              height: 110,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 10,
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
              fontSize: 13,
            }}
          >
            {series.length === 1
              ? `1 request recorded (${series[0]} tokens). Send another request to plot the live trend.`
              : 'No inference requests recorded yet. Load a model and send a request to view live usage.'}
          </div>
        ) : (
          <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{ width: '100%', height: 110, display: 'block' }}>
            <defs>
              <linearGradient id="atonixUsageGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <line x1="0" y1={chartH - 1} x2={chartW} y2={chartH - 1} stroke="var(--border-subtle)" strokeWidth="1" />
            <polygon fill="url(#atonixUsageGrad)" points={areaPoints} />
            <polyline fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" points={points} />
          </svg>
        )}
      </section>

      {/* 3 Core Features at Bottom */}
      <section className="home-highlights">
        <div className="highlight-item">
          <div className="highlight-icon">
            <Zap size={18} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14.5 }}>High Performance</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Optimized with llama.cpp</div>
          </div>
        </div>

        <div className="highlight-item">
          <div className="highlight-icon">
            <Sliders size={18} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14.5 }}>Full Control</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Your models, your hardware</div>
          </div>
        </div>

        <div className="highlight-item">
          <div className="highlight-icon">
            <ShieldCheck size={18} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14.5 }}>Private &amp; Secure</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Runs entirely on your PC</div>
          </div>
        </div>
      </section>

      {/* Minimal Footer */}
      <footer
        style={{
          marginTop: 32,
          paddingTop: 18,
          borderTop: '1px solid var(--border-subtle)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          fontSize: 12.5,
          color: 'var(--text-secondary)',
        }}
      >
        <span>ATONIX v1.0.0 • Local GGUF Model Host</span>
        <span>atonix.narotech.in</span>
      </footer>
    </div>
  );
};
