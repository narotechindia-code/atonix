import React, { useEffect, useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, Play, Server, ShieldAlert, Trash2 } from 'lucide-react';
import { api } from '../api/tauriClient';
import type { ApiKeyInfo, ApiServerStatus, AppSettings, BackendState, RequestLogEntry, TokenStats } from '../types/atonix';

interface ApiPageProps {
  apiStatus: ApiServerStatus;
  backend: BackendState;
  settings: AppSettings;
  apiKeys: ApiKeyInfo[];
  tokenStats: TokenStats;
  requestLogs: RequestLogEntry[];
  onToggleServer: (enable: boolean) => Promise<void>;
  onSavePortAndHost: (port: number, host: string, allowExternal: boolean) => Promise<void>;
  onGenerateKey: (name: string) => Promise<string>;
  onRevokeKey: (id: string) => Promise<void>;
  onTestConnection: (apiKey?: string) => Promise<{ ok: boolean; statusCode: number; latencyMs: number; message: string }>;
  onTestPrompt: (prompt: string) => Promise<{ content: string; tokensPerSec: number | null; responseTimeMs: number; inputTokens: number; outputTokens: number }>;
  onClearLogs: () => Promise<void>;
  onCopy: (text: string, label: string) => void;
}

export const ApiPage: React.FC<ApiPageProps> = ({
  apiStatus,
  backend,
  settings,
  apiKeys,
  tokenStats,
  requestLogs,
  onToggleServer,
  onSavePortAndHost,
  onGenerateKey,
  onRevokeKey,
  onTestConnection,
  onTestPrompt,
  onClearLogs,
  onCopy,
}) => {
  const [subTab, setSubTab] = useState<'setup' | 'keys' | 'playground' | 'usage' | 'docs'>('setup');
  const [port, setPort] = useState(settings.apiPort);
  const [host, setHost] = useState(settings.apiHost);
  const [allowExternal, setAllowExternal] = useState(settings.apiAllowExternal);
  const [latestPlaintextKey, setLatestPlaintextKey] = useState<string | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [newKeyName, setNewKeyName] = useState('Default Client');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [promptInput, setPromptInput] = useState('Say hello in one concise sentence.');
  const [promptOutput, setPromptOutput] = useState<string | null>(null);
  const [runningPrompt, setRunningPrompt] = useState(false);

  const [pgEndpoint, setPgEndpoint] = useState('/v1/chat/completions');
  const [pgMethod, setPgMethod] = useState<'POST' | 'GET'>('POST');
  const [pgKey, setPgKey] = useState('');
  const [pgBody, setPgBody] = useState(
    JSON.stringify(
      {
        model: 'local-gguf',
        messages: [{ role: 'user', content: 'Hello ATONIX!' }],
        max_tokens: 128,
        temperature: 0.7,
      },
      null,
      2
    )
  );
  const [pgResponse, setPgResponse] = useState<{ statusCode: number; durationMs: number; body: string } | null>(null);
  const [pgError, setPgError] = useState<string | null>(null);
  const [pgRunning, setPgRunning] = useState(false);
  const [lanIps, setLanIps] = useState<string[]>([]);

  useEffect(() => {
    api.getLocalLanIps().then(setLanIps).catch(() => {});
  }, [apiStatus.allowExternal, apiStatus.running]);

  const primaryLanIp = lanIps[0] ?? null;
  const displayHost =
    apiStatus.allowExternal && primaryLanIp
      ? primaryLanIp
      : apiStatus.host === '0.0.0.0'
      ? '127.0.0.1'
      : apiStatus.host;
  const endpointUrl = `http://${displayHost}:${apiStatus.port}`;
  const activeKeyPrefix = apiKeys.find((k) => !k.revoked)?.prefix ?? 'No active key';

  const handleResetKey = async () => {
    const key = await onGenerateKey('Primary Key');
    setLatestPlaintextKey(key);
    setShowKey(true);
  };

  const handleTest = async () => {
    const res = await onTestConnection(latestPlaintextKey ?? undefined);
    setTestResult(`${res.ok ? 'OK' : 'Failed'} (${res.statusCode}) in ${res.latencyMs} ms — ${res.message}`);
  };

  const handleRunPrompt = async () => {
    setRunningPrompt(true);
    try {
      const res = await onTestPrompt(promptInput);
      setPromptOutput(
        `${res.content}\n\n[${res.inputTokens} in / ${res.outputTokens} out | ${
          res.tokensPerSec != null ? `${res.tokensPerSec.toFixed(1)} tok/s` : 'N/A'
        } | ${res.responseTimeMs} ms]`
      );
    } catch (e) {
      setPromptOutput(`Error: ${String(e)}`);
    } finally {
      setRunningPrompt(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">API Setup</h1>
          <p className="page-subtitle">Configure and manage the local OpenAI-compatible API server.</p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {(['setup', 'keys', 'playground', 'usage', 'docs'] as const).map((t) => (
            <button
              key={t}
              className={`nav-pill ${subTab === t ? 'active' : ''}`}
              onClick={() => setSubTab(t)}
            >
              {t === 'setup'
                ? 'Server'
                : t === 'keys'
                ? 'API Keys'
                : t === 'playground'
                ? 'Playground'
                : t === 'usage'
                ? 'Usage & Logs'
                : 'API Docs'}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'setup' && (
        <div className="responsive-grid-2">
          <div className="card" style={{ padding: 28 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingBottom: 20,
              borderBottom: '1px solid var(--border-subtle)',
              marginBottom: 22,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Server size={18} />
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>Enable API Server</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  {apiStatus.running ? `Listening on ${apiStatus.host}:${apiStatus.port}` : 'Server stopped'}
                </div>
              </div>
            </div>
            <button
              type="button"
              className={`toggle ${apiStatus.running ? 'checked' : ''}`}
              onClick={() => onToggleServer(!apiStatus.running)}
              aria-label="Toggle API server"
            >
              <span className="toggle-thumb" />
            </button>
          </div>

          <div style={{ display: 'grid', gap: 18 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', alignItems: 'center', gap: 16 }}>
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>Endpoint</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input" readOnly value={endpointUrl} />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onCopy(endpointUrl, 'Endpoint URL')}
                  title="Copy endpoint"
                >
                  <Copy size={15} />
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', alignItems: 'center', gap: 16 }}>
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>Port</span>
              <input
                type="number"
                className="input"
                min={1024}
                max={65535}
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', alignItems: 'center', gap: 16 }}>
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>API Key</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  type={showKey && latestPlaintextKey ? 'text' : 'password'}
                  readOnly
                  value={latestPlaintextKey ?? activeKeyPrefix}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowKey(!showKey)}
                  title="Toggle visibility"
                  disabled={!latestPlaintextKey}
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => latestPlaintextKey && onCopy(latestPlaintextKey, 'API Key')}
                  disabled={!latestPlaintextKey}
                  title="Copy API key"
                >
                  <Copy size={15} />
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', alignItems: 'center', gap: 16 }}>
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>Network Access</span>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={allowExternal}
                  onChange={async (e) => {
                    const checked = e.target.checked;
                    setAllowExternal(checked);
                    const nextHost = checked ? '0.0.0.0' : '127.0.0.1';
                    setHost(nextHost);
                    if (checked && !apiKeys.some((k) => !k.revoked)) {
                      const k = await onGenerateKey('Primary Key');
                      setLatestPlaintextKey(k);
                      setShowKey(true);
                    }
                    await onSavePortAndHost(port, nextHost, checked);
                  }}
                />
                <span>Allow external network connections (binds 0.0.0.0 &amp; exposes LAN IPv4)</span>
              </label>
            </div>

            {allowExternal && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '10px 12px',
                  borderRadius: 8,
                  backgroundColor: 'var(--bg-status-warn)',
                  color: 'var(--text-status-warn)',
                  fontSize: 12.5,
                }}
              >
                <ShieldAlert size={16} />
                <span>External binding exposes the API on your LAN. Ensure only authorized clients hold keys.</span>
              </div>
            )}

            {testResult && (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', padding: '8px 12px', backgroundColor: 'var(--bg-subtle)', borderRadius: 8 }}>
                {testResult}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, flexWrap: 'wrap', gap: 10 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleTest}>
                <Check size={14} />
                <span>Test Connection</span>
              </button>

              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={handleResetKey}>
                  Reset Key
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onSavePortAndHost(port, host, allowExternal)}
                >
                  Save
                </button>
              </div>
            </div>
          </div>
          </div>

          <div className="card" style={{ padding: 28, display: 'grid', gap: 18 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>Live API Summary</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                OpenAI-compatible endpoint & session overview
              </div>
            </div>

            <div className="responsive-grid-2">
              <div style={{ padding: 14, borderRadius: 10, backgroundColor: 'var(--bg-subtle)' }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Session Requests</div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{tokenStats.sessionRequests}</div>
              </div>
              <div style={{ padding: 14, borderRadius: 10, backgroundColor: 'var(--bg-subtle)' }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Session Tokens</div>
                <div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{tokenStats.sessionTotalTokens.toLocaleString()}</div>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Base URL for OpenAI Clients (This PC)</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input" readOnly value={`${endpointUrl}/v1`} />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onCopy(`${endpointUrl}/v1`, 'OpenAI Base URL')}
                >
                  <Copy size={14} />
                </button>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
                LAN Endpoint for Phones &amp; External Devices
              </div>
              {apiStatus.allowExternal && lanIps.length > 0 ? (
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="input" readOnly value={`http://${lanIps[0]}:${apiStatus.port}/v1`} />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onCopy(`http://${lanIps[0]}:${apiStatus.port}/v1`, 'LAN Base URL')}
                  >
                    <Copy size={14} />
                  </button>
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', padding: '10px 12px', borderRadius: 8, backgroundColor: 'var(--bg-subtle)' }}>
                  {lanIps.length > 0
                    ? `Enable "Allow external network connections" and click Save to connect from phones using http://${lanIps[0]}:${apiStatus.port}/v1 (127.0.0.1 only works on this PC).`
                    : 'Enable "Allow external network connections" and click Save to accept LAN connections.'}
                </div>
              )}
            </div>

            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              <div><strong>Routes:</strong> <code>/v1/chat/completions</code>, <code>/v1/completions</code>, <code>/v1/models</code>, <code>/health</code></div>
              <div><strong>Active Keys:</strong> {apiKeys.filter((k) => !k.revoked).length}</div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'keys' && (
        <div className="card" style={{ padding: 28 }}>
          <div style={{ display: 'flex', gap: 14, marginBottom: 22 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="Key name (e.g. VS Code, Open WebUI)"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
            />
            <button
              className="btn btn-primary"
              onClick={async () => {
                const k = await onGenerateKey(newKeyName || 'Client Key');
                setLatestPlaintextKey(k);
              }}
            >
              <KeyRound size={15} />
              <span>Generate API Key</span>
            </button>
          </div>

          {latestPlaintextKey && (
            <div
              style={{
                padding: '12px 16px',
                borderRadius: 10,
                backgroundColor: 'var(--bg-active-row)',
                border: '1px solid var(--accent)',
                marginBottom: 16,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div style={{ fontSize: 13 }}>
                <strong>New API Key (copy now — stored hashed):</strong> <code>{latestPlaintextKey}</code>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => onCopy(latestPlaintextKey, 'API Key')}>
                <Copy size={14} />
              </button>
            </div>
          )}

          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                <th style={{ padding: '10px 12px' }}>Name</th>
                <th style={{ padding: '10px 12px' }}>Prefix</th>
                <th style={{ padding: '10px 12px' }}>Created</th>
                <th style={{ padding: '10px 12px' }}>Status</th>
                <th style={{ padding: '10px 12px', textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {apiKeys.map((k) => (
                <tr key={k.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <td style={{ padding: '12px' }}>{k.name}</td>
                  <td style={{ padding: '12px', fontFamily: 'monospace' }}>{k.prefix}</td>
                  <td style={{ padding: '12px', color: 'var(--text-secondary)', fontSize: 12.5 }}>
                    {new Date(k.createdAt).toLocaleDateString()}
                  </td>
                  <td style={{ padding: '12px' }}>
                    <span className={`status-badge ${k.revoked ? 'stopped' : 'running'}`}>
                      {k.revoked ? 'Revoked' : 'Active'}
                    </span>
                  </td>
                  <td style={{ padding: '12px', textAlign: 'right' }}>
                    {!k.revoked && (
                      <button className="btn btn-danger btn-sm" onClick={() => onRevokeKey(k.id)}>
                        <Trash2 size={13} />
                        <span>Revoke</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'playground' && (
        <div className="responsive-grid-2">
          <div className="card" style={{ padding: 28, display: 'grid', gap: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Integrated API Request Playground</div>
            <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 10 }}>
              <select
                className="select"
                value={pgMethod}
                onChange={(e) => setPgMethod(e.target.value as 'POST' | 'GET')}
              >
                <option value="POST">POST</option>
                <option value="GET">GET</option>
              </select>
              <select
                className="select"
                value={pgEndpoint}
                onChange={(e) => {
                  const ep = e.target.value;
                  setPgEndpoint(ep);
                  setPgMethod(ep === '/v1/models' || ep === '/health' ? 'GET' : 'POST');
                }}
              >
                <option value="/v1/chat/completions">/v1/chat/completions</option>
                <option value="/v1/completions">/v1/completions</option>
                <option value="/v1/models">/v1/models</option>
                <option value="/health">/health</option>
              </select>
            </div>

            <div>
              <label className="field-label">Bearer API Key</label>
              <input
                className="input"
                type="password"
                placeholder={latestPlaintextKey ? 'Using generated key if left blank' : 'atonix_...'}
                value={pgKey}
                onChange={(e) => setPgKey(e.target.value)}
              />
            </div>

            {pgMethod === 'POST' && (
              <div>
                <label className="field-label">JSON Request Body</label>
                <textarea
                  className="textarea"
                  rows={9}
                  style={{ fontFamily: 'monospace', fontSize: 12.5 }}
                  value={pgBody}
                  onChange={(e) => setPgBody(e.target.value)}
                />
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary"
              disabled={pgRunning}
              onClick={async () => {
                setPgRunning(true);
                setPgError(null);
                try {
                  const res = await api.runApiPlayground({
                    method: pgMethod,
                    url: `${endpointUrl}${pgEndpoint}`,
                    apiKey: pgKey.trim() || latestPlaintextKey || undefined,
                    body: pgMethod === 'POST' ? pgBody : undefined,
                  });
                  setPgResponse(res);
                } catch (e) {
                  setPgError(String(e));
                } finally {
                  setPgRunning(false);
                }
              }}
            >
              <Play size={15} />
              <span>{pgRunning ? 'Sending...' : 'Send Request'}</span>
            </button>
          </div>

          <div className="card" style={{ padding: 28, display: 'grid', gap: 14, alignContent: 'start' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 700, fontSize: 16 }}>Response</div>
              {pgResponse && (
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <span className={`status-badge ${pgResponse.statusCode < 400 ? 'running' : 'error'}`}>
                    HTTP {pgResponse.statusCode}
                  </span>
                  <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{pgResponse.durationMs} ms</span>
                </div>
              )}
            </div>

            {pgError && (
              <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-status-err)', color: 'var(--text-status-err)', fontSize: 13 }}>
                {pgError}
              </div>
            )}

            <pre
              style={{
                margin: 0,
                padding: 16,
                borderRadius: 10,
                backgroundColor: 'var(--bg-subtle)',
                minHeight: 280,
                maxHeight: 460,
                overflow: 'auto',
                fontSize: 12.5,
                whiteSpace: 'pre-wrap',
              }}
            >
              {pgResponse
                ? (() => {
                    try {
                      return JSON.stringify(JSON.parse(pgResponse.body), null, 2);
                    } catch {
                      return pgResponse.body;
                    }
                  })()
                : 'Send a request to inspect the live HTTP status, duration, and JSON response.'}
            </pre>
          </div>
        </div>
      )}

      {subTab === 'usage' && (
        <div style={{ display: 'grid', gap: 20 }}>
          {(settings.dailyTokenLimit > 0 && tokenStats.dailyTokensUsed >= settings.dailyTokenLimit * 0.8) ||
          (settings.sessionTokenLimit > 0 && tokenStats.sessionTotalTokens >= settings.sessionTokenLimit * 0.8) ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '12px 16px',
                borderRadius: 10,
                backgroundColor: 'var(--bg-status-warn)',
                color: 'var(--text-status-warn)',
                fontSize: 13.5,
                fontWeight: 600,
              }}
            >
              <ShieldAlert size={18} />
              <span>Approaching configured token limit (80%+ used). Adjust limits in Settings → Model Defaults if needed.</span>
            </div>
          ) : null}

          <div className="responsive-grid-4">
            <div className="card" style={{ padding: 18 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Session Tokens</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{tokenStats.sessionTotalTokens.toLocaleString()}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                {tokenStats.sessionInputTokens} in / {tokenStats.sessionOutputTokens} out • {tokenStats.sessionFailedRequests} failed
              </div>
            </div>
            <div className="card" style={{ padding: 18 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Lifetime Tokens</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{tokenStats.lifetimeTotalTokens.toLocaleString()}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                {tokenStats.lifetimeRequests} total requests • {tokenStats.dailyTokensUsed.toLocaleString()} today
              </div>
            </div>
            <div className="card" style={{ padding: 18 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Generation Speed</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>
                {tokenStats.lastTokensPerSec != null ? `${tokenStats.lastTokensPerSec.toFixed(1)} tok/s` : 'N/A'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                Prompt: {tokenStats.lastPromptPerSec != null ? `${tokenStats.lastPromptPerSec.toFixed(1)} tok/s` : 'N/A'}
              </div>
            </div>
            <div className="card" style={{ padding: 18 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Avg Response Delay</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>
                {tokenStats.avgResponseMs != null ? `${Math.round(tokenStats.avgResponseMs)} ms` : 'N/A'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                Last: {tokenStats.lastTtftMs != null ? `${tokenStats.lastTtftMs} ms` : 'N/A'}
              </div>
            </div>
          </div>

          <div className="card" style={{ padding: 20 }}>
            <div style={{ fontWeight: 700, marginBottom: 12 }}>Capacity vs. Configured Allowances</div>
            <div className="responsive-grid-4" style={{ fontSize: 13 }}>
              <div>
                <div style={{ color: 'var(--text-secondary)' }}>Model Context Capacity</div>
                <strong>{backend.contextTotalTokens != null ? `${backend.contextTotalTokens.toLocaleString()} tokens` : 'Inactive'}</strong>
              </div>
              <div>
                <div style={{ color: 'var(--text-secondary)' }}>Max Output Limit</div>
                <strong>{settings.maxOutputTokensLimit > 0 ? `${settings.maxOutputTokensLimit.toLocaleString()} tok/req` : 'Unlimited'}</strong>
              </div>
              <div>
                <div style={{ color: 'var(--text-secondary)' }}>Remaining Session Allowance</div>
                <strong>
                  {settings.sessionTokenLimit > 0
                    ? `${Math.max(0, settings.sessionTokenLimit - tokenStats.sessionTotalTokens).toLocaleString()} tokens`
                    : 'Unlimited'}
                </strong>
              </div>
              <div>
                <div style={{ color: 'var(--text-secondary)' }}>Remaining Daily Allowance</div>
                <strong>
                  {settings.dailyTokenLimit > 0
                    ? `${Math.max(0, settings.dailyTokenLimit - tokenStats.dailyTokensUsed).toLocaleString()} tokens`
                    : 'Unlimited'}
                </strong>
              </div>
            </div>
          </div>

          <div className="card" style={{ padding: 20 }}>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Quick Inference Verification</div>
            <div style={{ display: 'flex', gap: 10 }}>
              <input className="input" value={promptInput} onChange={(e) => setPromptInput(e.target.value)} />
              <button className="btn btn-primary" onClick={handleRunPrompt} disabled={runningPrompt}>
                <Play size={15} />
                <span>{runningPrompt ? 'Running...' : 'Run Prompt'}</span>
              </button>
            </div>
            {promptOutput && (
              <pre
                style={{
                  marginTop: 12,
                  padding: 12,
                  borderRadius: 8,
                  backgroundColor: 'var(--bg-subtle)',
                  whiteSpace: 'pre-wrap',
                  fontSize: 13,
                }}
              >
                {promptOutput}
              </pre>
            )}
          </div>

          <div className="card table-scroll" style={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ fontWeight: 700 }}>Recent API Request History</div>
              {requestLogs.length > 0 && (
                <button className="btn btn-secondary btn-sm" onClick={onClearLogs}>
                  Clear History
                </button>
              )}
            </div>
            {requestLogs.length === 0 ? (
              <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>No API requests recorded yet.</div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-secondary)' }}>
                    <th style={{ padding: '8px 10px' }}>Time</th>
                    <th style={{ padding: '8px 10px' }}>Endpoint</th>
                    <th style={{ padding: '8px 10px' }}>Model</th>
                    <th style={{ padding: '8px 10px' }}>Tokens</th>
                    <th style={{ padding: '8px 10px' }}>Speed</th>
                    <th style={{ padding: '8px 10px' }}>Duration</th>
                    <th style={{ padding: '8px 10px' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {requestLogs.map((r) => (
                    <tr key={r.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '8px 10px' }}>{new Date(r.timestamp).toLocaleTimeString()}</td>
                      <td style={{ padding: '8px 10px', fontFamily: 'monospace' }}>{r.endpoint}</td>
                      <td style={{ padding: '8px 10px' }}>{r.model}</td>
                      <td style={{ padding: '8px 10px' }}>{r.inputTokens + r.outputTokens}</td>
                      <td style={{ padding: '8px 10px' }}>
                        {r.tokensPerSec != null ? `${r.tokensPerSec.toFixed(1)} tok/s` : 'N/A'}
                      </td>
                      <td style={{ padding: '8px 10px' }}>{r.durationMs} ms</td>
                      <td style={{ padding: '8px 10px' }}>
                        <span className={`status-badge ${r.success ? 'running' : 'error'}`}>{r.statusCode}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {subTab === 'docs' && (
        <div className="card" style={{ padding: 24 }}>
          <h3 style={{ marginTop: 0 }}>OpenAI-Compatible Local Endpoints</h3>
          <p style={{ color: 'var(--text-secondary)' }}>
            Point any OpenAI SDK or compatible client to <code>{endpointUrl}/v1</code> with your Bearer API key.
          </p>
          <pre
            style={{
              padding: 16,
              borderRadius: 10,
              backgroundColor: 'var(--bg-subtle)',
              overflowX: 'auto',
              fontSize: 12.5,
            }}
          >{`curl ${endpointUrl}/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_ATONIX_API_KEY" \\
  -d '{
    "model": "local-gguf",
    "messages": [{"role": "user", "content": "Hello ATONIX!"}],
    "temperature": 0.7
  }'`}</pre>
        </div>
      )}
    </div>
  );
};
