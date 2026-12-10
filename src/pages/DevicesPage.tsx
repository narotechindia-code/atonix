import React, { useState } from 'react';
import { Ban, Brain, CheckCircle2, Code2, Globe, Info, MoreHorizontal, Plug, Plus, RefreshCw, Terminal, Trash2, Unplug, Edit3, X } from 'lucide-react';
import type { ConnectedDevice } from '../types/atonix';

interface DevicesPageProps {
  devices: ConnectedDevice[];
  onAddDevice: (input: { name: string; deviceModelNumber?: string; deviceType: ConnectedDevice['deviceType']; endpoint: string; secret?: string }) => Promise<void>;
  onUpdateDevice: (input: { id: string; name: string; deviceModelNumber?: string; deviceType: ConnectedDevice['deviceType']; endpoint: string; secret?: string }) => Promise<void>;
  onTestDevice: (id: string) => Promise<void>;
  onDisconnectDevice: (id: string) => Promise<void>;
  onBlockDevice: (id: string, blocked: boolean) => Promise<void>;
  onRemoveDevice: (id: string) => Promise<void>;
  onViewMemory: (device: ConnectedDevice) => Promise<void>;
}

const DEVICE_TYPES: ConnectedDevice['deviceType'][] = ['Client', 'Extension', 'Local App', 'MCP', 'Custom HTTP'];

function DeviceIcon({ type }: { type: string }) {
  if (type === 'Extension') return <Code2 size={18} />;
  if (type === 'MCP') return <Terminal size={18} />;
  if (type === 'Custom HTTP') return <Globe size={18} />;
  return <Plug size={18} />;
}

export const DevicesPage: React.FC<DevicesPageProps> = ({
  devices,
  onAddDevice,
  onUpdateDevice,
  onTestDevice,
  onDisconnectDevice,
  onBlockDevice,
  onRemoveDevice,
  onViewMemory,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [detailDevice, setDetailDevice] = useState<ConnectedDevice | null>(null);
  const [editing, setEditing] = useState<ConnectedDevice | null>(null);
  const [name, setName] = useState('');
  const [deviceModelNumber, setDeviceModelNumber] = useState('');
  const [deviceType, setDeviceType] = useState<ConnectedDevice['deviceType']>('Client');
  const [endpoint, setEndpoint] = useState('http://127.0.0.1:8080/health');
  const [secret, setSecret] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setDeviceModelNumber('');
    setDeviceType('Client');
    setEndpoint('http://127.0.0.1:8080/health');
    setSecret('');
    setModalOpen(true);
  };

  const applyPreset = (presetName: string, presetType: ConnectedDevice['deviceType'], presetUrl: string) => {
    setName(presetName);
    setDeviceType(presetType);
    setEndpoint(presetUrl);
  };

  const openEdit = (d: ConnectedDevice) => {
    setEditing(d);
    setName(d.name);
    setDeviceModelNumber(d.deviceModelNumber === 'N/A' ? '' : d.deviceModelNumber);
    setDeviceType(d.deviceType);
    setEndpoint(d.endpoint);
    setSecret('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const modelNum = deviceModelNumber.trim() || 'N/A';
    if (editing) {
      await onUpdateDevice({ id: editing.id, name, deviceModelNumber: modelNum, deviceType, endpoint, secret: secret || undefined });
    } else {
      await onAddDevice({ name, deviceModelNumber: modelNum, deviceType, endpoint, secret: secret || undefined });
    }
    setModalOpen(false);
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    try {
      await onTestDevice(id);
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Connected Devices</h1>
          <p className="page-subtitle">Manage applications and devices connected to your ATONIX API.</p>
        </div>

        <button className="btn btn-primary" onClick={openAdd}>
          <Plus size={16} />
          <span>Connect Device</span>
        </button>
      </div>

      <div className="card table-scroll" style={{ overflow: 'visible' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-secondary)', fontSize: 12.5 }}>
              <th style={{ padding: '14px 20px', fontWeight: 600 }}>Device Name</th>
              <th style={{ padding: '14px 12px', fontWeight: 600 }}>Device Model Number</th>
              <th style={{ padding: '14px 12px', fontWeight: 600 }}>Client Application</th>
              <th style={{ padding: '14px 12px', fontWeight: 600 }}>IP Address</th>
              <th style={{ padding: '14px 12px', fontWeight: 600 }}>Active AI Model</th>
              <th style={{ padding: '14px 12px', fontWeight: 600 }}>Connection Status</th>
              <th style={{ padding: '14px 12px', fontWeight: 600 }}>Last Active</th>
              <th style={{ padding: '14px 12px', fontWeight: 600 }}>Total Requests</th>
              <th style={{ padding: '14px 16px', width: 52 }} />
            </tr>
          </thead>
          <tbody>
            {devices.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ padding: 48, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  No connected clients configured yet. Click "+ Connect Device" to register and verify a client endpoint.
                </td>
              </tr>
            ) : (
              devices.map((d, idx) => (
                <tr
                  key={d.id}
                  style={{
                    borderBottom: idx < devices.length - 1 ? '1px solid var(--border-subtle)' : 'none',
                  }}
                >
                  <td style={{ padding: '14px 20px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 8,
                          backgroundColor: 'var(--bg-hover)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <DeviceIcon type={d.deviceType} />
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14 }}>{d.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{d.endpoint}</div>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '14px 12px', color: 'var(--text-secondary)', fontSize: 13 }}>
                    {d.deviceModelNumber || 'N/A'}
                  </td>
                  <td style={{ padding: '14px 12px', color: 'var(--text-secondary)', fontSize: 13.5 }}>{d.deviceType}</td>
                  <td style={{ padding: '14px 12px', fontSize: 13, color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                    {d.ipAddress || '127.0.0.1'}
                  </td>
                  <td style={{ padding: '14px 12px', fontSize: 13, fontWeight: d.activeAiModel && d.activeAiModel !== 'N/A' ? 600 : 400, color: 'var(--text-primary)' }}>
                    {d.activeAiModel || 'N/A'}
                  </td>
                  <td style={{ padding: '14px 12px' }}>
                    <span
                      className={`status-badge ${
                        d.blocked
                          ? 'error'
                          : d.status === 'connected'
                          ? 'running'
                          : d.status === 'unreachable'
                          ? 'error'
                          : 'stopped'
                      }`}
                    >
                      <span className="status-dot" />
                      <span>
                        {d.blocked
                          ? 'Blocked'
                          : d.status === 'connected'
                          ? `Connected${d.latencyMs != null ? ` (${d.latencyMs}ms)` : ''}`
                          : d.status === 'unreachable'
                          ? 'Unreachable'
                          : 'Disconnected'}
                      </span>
                    </span>
                  </td>
                  <td style={{ padding: '14px 12px', fontSize: 13, color: 'var(--text-secondary)' }}>
                    {d.lastActive ? new Date(d.lastActive).toLocaleTimeString() : 'Never'}
                  </td>
                  <td style={{ padding: '14px 12px', fontSize: 13, color: 'var(--text-secondary)' }}>
                    <div>{d.requestCount} req</div>
                    <div style={{ fontSize: 11.5 }}>{d.tokenCount.toLocaleString()} tok</div>
                  </td>
                  <td style={{ padding: '14px 20px', position: 'relative' }}>
                    <button
                      className="icon-btn"
                      onClick={() => setOpenMenuId(openMenuId === d.id ? null : d.id)}
                      aria-label="Device actions"
                    >
                      <MoreHorizontal size={17} />
                    </button>

                    {openMenuId === d.id && (
                      <div className="dropdown-menu" onMouseLeave={() => setOpenMenuId(null)}>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            setDetailDevice(d);
                          }}
                        >
                          <Info size={14} />
                          <span>Device Details</span>
                        </button>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            void onViewMemory(d);
                          }}
                        >
                          <Brain size={14} />
                          <span>View Memory Profile</span>
                        </button>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            handleTest(d.id);
                          }}
                        >
                          <RefreshCw size={14} className={testingId === d.id ? 'spin' : ''} />
                          <span>{d.status === 'connected' ? 'Test Connection' : 'Reconnect & Test'}</span>
                        </button>
                        {d.status === 'connected' && (
                          <button
                            className="dropdown-item"
                            onClick={() => {
                              setOpenMenuId(null);
                              onDisconnectDevice(d.id);
                            }}
                          >
                            <Unplug size={14} />
                            <span>Disconnect</span>
                          </button>
                        )}
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            onBlockDevice(d.id, !d.blocked);
                          }}
                        >
                          {d.blocked ? <CheckCircle2 size={14} /> : <Ban size={14} />}
                          <span>{d.blocked ? 'Unblock Device' : 'Block Device'}</span>
                        </button>
                        <button
                          className="dropdown-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            openEdit(d);
                          }}
                        >
                          <Edit3 size={14} />
                          <span>Edit Configuration</span>
                        </button>
                        <button
                          className="dropdown-item danger"
                          onClick={() => {
                            setOpenMenuId(null);
                            onRemoveDevice(d.id);
                          }}
                        >
                          <Trash2 size={14} />
                          <span>Remove</span>
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <form className="modal-card" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
                {editing ? 'Edit Connected Device' : 'Connect Device / Client'}
              </h3>
              <button type="button" className="icon-btn" onClick={() => setModalOpen(false)}>
                <X size={18} />
              </button>
            </div>

            {!editing && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyPreset('LM Studio', 'Client', 'http://127.0.0.1:8080/v1/models')}>
                  LM Studio
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyPreset('Open WebUI', 'Client', 'http://127.0.0.1:8080/v1/models')}>
                  Open WebUI
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyPreset('VS Code Extension', 'Extension', 'http://127.0.0.1:8080/v1/models')}>
                  VS Code
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => applyPreset('Custom HTTP Client', 'Custom HTTP', 'http://127.0.0.1:8080/health')}>
                  Custom HTTP
                </button>
              </div>
            )}

            <div style={{ display: 'grid', gap: 14 }}>
              <div>
                <label className="field-label">Device Name</label>
                <input
                  className="input"
                  placeholder="e.g. Vimal-PC, Pixel-9, Open WebUI"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="field-label">Device Model Number (Hardware, or leave blank for N/A)</label>
                <input
                  className="input"
                  placeholder="e.g. ROG Strix G16, iPhone 15 Pro, or N/A"
                  value={deviceModelNumber}
                  onChange={(e) => setDeviceModelNumber(e.target.value)}
                />
              </div>

              <div>
                <label className="field-label">Type</label>
                <select
                  className="select"
                  value={deviceType}
                  onChange={(e) => setDeviceType(e.target.value as ConnectedDevice['deviceType'])}
                >
                  {DEVICE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label">Health / Verification Endpoint</label>
                <input
                  className="input"
                  placeholder="http://127.0.0.1:8080/v1/models"
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="field-label">Bearer Secret / API Key (optional)</label>
                <input
                  type="password"
                  className="input"
                  placeholder={editing?.hasSecret ? 'Leave blank to keep existing secret' : 'atonix_...'}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Save Connection
              </button>
            </div>
          </form>
        </div>
      )}
      {detailDevice && (
        <div className="modal-backdrop" onClick={() => setDetailDevice(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{detailDevice.name}</h3>
              <button type="button" className="icon-btn" onClick={() => setDetailDevice(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="meta-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 13 }}>
              <div><strong>Client ID:</strong> <div style={{ color: 'var(--text-secondary)' }}><code>{detailDevice.clientId}</code></div></div>
              <div><strong>Device Model Number:</strong> <div style={{ color: 'var(--text-secondary)' }}>{detailDevice.deviceModelNumber || 'N/A'}</div></div>
              <div><strong>Client Application:</strong> <div style={{ color: 'var(--text-secondary)' }}>{detailDevice.deviceType}</div></div>
              <div><strong>IP Address:</strong> <div style={{ color: 'var(--text-secondary)' }}>{detailDevice.ipAddress || '127.0.0.1'}</div></div>
              <div><strong>Active AI Model:</strong> <div style={{ color: 'var(--text-secondary)' }}>{detailDevice.activeAiModel || 'N/A'}</div></div>
              <div><strong>Auth Status:</strong> <div style={{ color: 'var(--text-secondary)' }}>{detailDevice.authStatus}</div></div>
              <div><strong>First Connected:</strong> <div style={{ color: 'var(--text-secondary)' }}>{detailDevice.firstConnected ? new Date(detailDevice.firstConnected).toLocaleString() : 'N/A'}</div></div>
              <div><strong>Last Active:</strong> <div style={{ color: 'var(--text-secondary)' }}>{detailDevice.lastActive ? new Date(detailDevice.lastActive).toLocaleString() : 'Never'}</div></div>
              <div><strong>Total Requests:</strong> <div style={{ color: 'var(--text-secondary)' }}>{detailDevice.requestCount}</div></div>
              <div><strong>Total Tokens:</strong> <div style={{ color: 'var(--text-secondary)' }}>{detailDevice.tokenCount.toLocaleString()}</div></div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button type="button" className="btn btn-secondary" onClick={() => { setDetailDevice(null); void onViewMemory(detailDevice); }}>
                <Brain size={14} /> Open Memory Profile
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setDetailDevice(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
