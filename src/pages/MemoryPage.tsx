import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Download,
  Edit3,
  History,
  Lock,
  Pause,
  Play,
  Plus,
  Search,
  Shield,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api/tauriClient';
import { ConnectedDevice, MemoryEntry, MemoryProfile, MemoryRetrievalLog } from '../types/atonix';

const MEMORY_CATEGORIES = [
  'All',
  'Personal Preferences',
  'Technical Preferences',
  'Project Context',
  'Workflows',
  'Communication Style',
  'Explicit Instructions',
  'Conversation Summaries',
  'Learned Preferences',
] as const;

interface MemoryPageProps {
  profiles: MemoryProfile[];
  devices: ConnectedDevice[];
  initialProfileId?: string | null;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const MemoryPage: React.FC<MemoryPageProps> = ({
  profiles,
  devices,
  initialProfileId,
  onRefresh,
  onToast,
}) => {
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [retrievals, setRetrievals] = useState<MemoryRetrievalLog[]>([]);
  const [activeTab, setActiveTab] = useState<'entries' | 'history'>('entries');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'inferred'>('all');

  // Add/Edit Entry Modal
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [editingEntry, setEditingEntry] = useState<MemoryEntry | null>(null);
  const [entryCategory, setEntryCategory] = useState<string>('Personal Preferences');
  const [entryContent, setEntryContent] = useState('');
  const [entryStatus, setEntryStatus] = useState<'confirmed' | 'inferred'>('confirmed');
  const [savingEntry, setSavingEntry] = useState(false);

  // Import Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [importJson, setImportJson] = useState('');

  // Create Profile Modal
  const [showCreateProfile, setShowCreateProfile] = useState(false);
  const [newProfileLabel, setNewProfileLabel] = useState('');
  const [newProfileDeviceId, setNewProfileDeviceId] = useState<string>('');

  useEffect(() => {
    if (initialProfileId && profiles.some((p) => p.id === initialProfileId)) {
      setSelectedProfileId(initialProfileId);
    } else if (!selectedProfileId && profiles.length > 0) {
      setSelectedProfileId(profiles[0].id);
    } else if (selectedProfileId && !profiles.some((p) => p.id === selectedProfileId)) {
      setSelectedProfileId(profiles[0]?.id ?? null);
    }
  }, [profiles, initialProfileId, selectedProfileId]);

  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) ?? null,
    [profiles, selectedProfileId]
  );

  const linkedDevice = useMemo(() => {
    if (!selectedProfile?.deviceId) return null;
    return devices.find((d) => d.id === selectedProfile.deviceId) ?? null;
  }, [selectedProfile, devices]);

  const loadProfileData = async (profileId: string) => {
    try {
      const [e, r] = await Promise.all([
        api.listMemoryEntries(profileId),
        api.listMemoryRetrievals(profileId),
      ]);
      setEntries(e);
      setRetrievals(r);
    } catch (err) {
      onToast('error', `Failed to load memory entries: ${String(err)}`);
    }
  };

  useEffect(() => {
    if (selectedProfileId) {
      void loadProfileData(selectedProfileId);
    } else {
      setEntries([]);
      setRetrievals([]);
    }
  }, [selectedProfileId]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (categoryFilter !== 'All' && e.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && e.confidenceStatus !== statusFilter) return false;
      if (q && !e.content.toLowerCase().includes(q) && !e.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [entries, searchQuery, categoryFilter, statusFilter]);

  const handleToggleProfile = async (field: 'enabled' | 'paused') => {
    if (!selectedProfile) return;
    try {
      const enabled = field === 'enabled' ? !selectedProfile.enabled : selectedProfile.enabled;
      const paused = field === 'paused' ? !selectedProfile.paused : selectedProfile.paused;
      await api.updateMemoryProfile(selectedProfile.id, enabled, paused, selectedProfile.retentionDays);
      await onRefresh();
      onToast(
        'success',
        field === 'enabled'
          ? `Memory ${enabled ? 'enabled' : 'disabled'} for ${selectedProfile.label}`
          : `Memory ${paused ? 'paused' : 'resumed'} for ${selectedProfile.label}`
      );
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const handleRetentionChange = async (days: number) => {
    if (!selectedProfile) return;
    try {
      await api.updateMemoryProfile(
        selectedProfile.id,
        selectedProfile.enabled,
        selectedProfile.paused,
        days
      );
      await onRefresh();
      onToast('success', `Retention updated to ${days === 0 ? 'Indefinite' : `${days} days`}`);
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const openAddEntry = () => {
    setEditingEntry(null);
    setEntryCategory('Personal Preferences');
    setEntryContent('');
    setEntryStatus('confirmed');
    setShowEntryModal(true);
  };

  const openEditEntry = (entry: MemoryEntry) => {
    setEditingEntry(entry);
    setEntryCategory(entry.category);
    setEntryContent(entry.content);
    setEntryStatus(entry.confidenceStatus);
    setShowEntryModal(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfile || !entryContent.trim()) return;
    setSavingEntry(true);
    try {
      if (editingEntry) {
        await api.updateMemoryEntry(
          editingEntry.id,
          entryCategory,
          entryContent.trim(),
          entryStatus
        );
        onToast('success', 'Memory updated');
      } else {
        await api.addMemoryEntry(
          selectedProfile.id,
          entryCategory,
          entryContent.trim(),
          'ATONIX Desktop',
          entryStatus
        );
        onToast('success', 'Memory saved securely (DPAPI encrypted)');
      }
      setShowEntryModal(false);
      await loadProfileData(selectedProfile.id);
      await onRefresh();
    } catch (err) {
      onToast('error', String(err));
    } finally {
      setSavingEntry(false);
    }
  };

  const handleApproveInferred = async (entry: MemoryEntry) => {
    try {
      await api.updateMemoryEntry(entry.id, entry.category, entry.content, 'confirmed');
      if (selectedProfile) await loadProfileData(selectedProfile.id);
      onToast('success', 'Inferred memory confirmed');
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const handleDeleteEntry = async (id: string) => {
    try {
      await api.deleteMemoryEntry(id);
      if (selectedProfile) await loadProfileData(selectedProfile.id);
      await onRefresh();
      onToast('info', 'Memory entry deleted');
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const handleClearProfile = async () => {
    if (!selectedProfile) return;
    if (!window.confirm(`Clear all saved memories for "${selectedProfile.label}"?`)) return;
    try {
      await api.clearProfileMemory(selectedProfile.id);
      await loadProfileData(selectedProfile.id);
      await onRefresh();
      onToast('info', `Cleared memory for ${selectedProfile.label}`);
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const handleExport = async () => {
    if (!selectedProfile) return;
    try {
      const json = await api.exportProfileMemory(selectedProfile.id);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `atonix-memory-${selectedProfile.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('success', 'Exported encrypted-at-rest memory as portable JSON');
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProfile || !importJson.trim()) return;
    try {
      const imported = await api.importProfileMemory(selectedProfile.id, importJson);
      setShowImportModal(false);
      setImportJson('');
      await loadProfileData(selectedProfile.id);
      await onRefresh();
      onToast('success', `Imported ${imported.length} memory entries`);
    } catch (err) {
      onToast('error', String(err));
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newProfileLabel.trim();
    if (!label) return;
    const device = devices.find((d) => d.id === newProfileDeviceId) ?? null;
    const clientId = device?.clientId || `custom-${Date.now()}`;
    try {
      const created = await api.ensureMemoryProfile(clientId, device?.id ?? null, label);
      setShowCreateProfile(false);
      setNewProfileLabel('');
      setNewProfileDeviceId('');
      await onRefresh();
      setSelectedProfileId(created.id);
      onToast('success', `Memory profile "${created.label}" ready`);
    } catch (err) {
      onToast('error', String(err));
    }
  };

  return (
    <div className="page-container">
      <div className="page-header-row">
        <div>
          <h1 className="page-title">Cross-Model Memory</h1>
          <p className="page-subtitle">
            Client-isolated, DPAPI-encrypted context shared across GGUF models and Hubs.
          </p>
        </div>
        <div className="header-actions-group">
          <span className="pill-badge pill-green">
            <Lock size={13} /> Windows DPAPI Encrypted
          </span>
          <button
            type="button"
            className="btn-primary"
            onClick={() => setShowCreateProfile(true)}
          >
            <Plus size={15} /> New Profile
          </button>
        </div>
      </div>

      <div className="split-workspace">
        {/* Left column: Client Memory Profiles */}
        <div className="panel-card workspace-list-col">
          <div className="panel-header-row">
            <span className="panel-title">Client Profiles ({profiles.length})</span>
          </div>
          {profiles.length === 0 ? (
            <div className="empty-state-box">
              <Brain size={24} className="muted-icon" />
              <p className="empty-title">No Memory Profiles Yet</p>
              <p className="empty-desc">
                Profiles are created automatically when clients connect, or you can create one manually.
              </p>
            </div>
          ) : (
            <div className="profile-list">
              {profiles.map((p) => {
                const dev = p.deviceId ? devices.find((d) => d.id === p.deviceId) : null;
                const active = p.id === selectedProfileId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`profile-list-item ${active ? 'active' : ''}`}
                    onClick={() => setSelectedProfileId(p.id)}
                  >
                    <div className="profile-item-top">
                      <span className="profile-item-name">{p.label}</span>
                      <span
                        className={`status-dot-label ${
                          !p.enabled ? 'muted' : p.paused ? 'amber' : 'green'
                        }`}
                      >
                        {!p.enabled ? 'Disabled' : p.paused ? 'Paused' : 'Active'}
                      </span>
                    </div>
                    <div className="profile-item-meta">
                      <span>{dev ? dev.deviceType : 'Local Profile'}</span>
                      <span>{p.entryCount} memories</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right column: Selected Profile Details & Entries */}
        <div className="workspace-main-col">
          {!selectedProfile ? (
            <div className="panel-card empty-state-box">
              <Brain size={28} className="muted-icon" />
              <p className="empty-title">Select a Memory Profile</p>
              <p className="empty-desc">
                Inspect saved preferences, confirm inferred facts, or review cross-model retrieval logs.
              </p>
            </div>
          ) : (
            <>
              {/* Client Metadata & Controls */}
              <div className="panel-card">
                <div className="profile-detail-header">
                  <div>
                    <h2 className="section-heading">{selectedProfile.label}</h2>
                    <p className="muted-text">
                      Profile ID: <code>{selectedProfile.id}</code>
                    </p>
                  </div>
                  <div className="header-actions-group">
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => void handleToggleProfile('paused')}
                      disabled={!selectedProfile.enabled}
                    >
                      {selectedProfile.paused ? <Play size={14} /> : <Pause size={14} />}
                      {selectedProfile.paused ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      className={selectedProfile.enabled ? 'btn-secondary' : 'btn-primary'}
                      onClick={() => void handleToggleProfile('enabled')}
                    >
                      {selectedProfile.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button type="button" className="btn-secondary" onClick={handleExport}>
                      <Download size={14} /> Export
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setShowImportModal(true)}
                    >
                      <Upload size={14} /> Import
                    </button>
                    <button type="button" className="btn-danger-outline" onClick={handleClearProfile}>
                      <Trash2 size={14} /> Clear
                    </button>
                  </div>
                </div>

                {/* Device Identity Metadata Grid */}
                <div className="meta-grid-4">
                  <div className="meta-cell">
                    <span className="meta-label">Device Name</span>
                    <span className="meta-value">{linkedDevice?.name ?? selectedProfile.label}</span>
                  </div>
                  <div className="meta-cell">
                    <span className="meta-label">Device Model Number</span>
                    <span className="meta-value">{linkedDevice?.deviceModelNumber || 'N/A'}</span>
                  </div>
                  <div className="meta-cell">
                    <span className="meta-label">Client Application</span>
                    <span className="meta-value">{linkedDevice?.deviceType ?? 'ATONIX Local'}</span>
                  </div>
                  <div className="meta-cell">
                    <span className="meta-label">IP Address</span>
                    <span className="meta-value">{linkedDevice?.ipAddress || '127.0.0.1'}</span>
                  </div>
                  <div className="meta-cell">
                    <span className="meta-label">Active AI Model</span>
                    <span className="meta-value">{linkedDevice?.activeAiModel || 'N/A'}</span>
                  </div>
                  <div className="meta-cell">
                    <span className="meta-label">Total Requests</span>
                    <span className="meta-value">{linkedDevice?.requestCount ?? 0}</span>
                  </div>
                  <div className="meta-cell">
                    <span className="meta-label">Total Tokens</span>
                    <span className="meta-value">
                      {linkedDevice ? linkedDevice.tokenCount.toLocaleString() : '0'}
                    </span>
                  </div>
                  <div className="meta-cell">
                    <span className="meta-label">Retention Policy</span>
                    <select
                      className="inline-select"
                      value={selectedProfile.retentionDays}
                      onChange={(e) => void handleRetentionChange(Number(e.target.value))}
                    >
                      <option value={0}>Indefinite</option>
                      <option value={7}>7 days</option>
                      <option value={30}>30 days</option>
                      <option value={90}>90 days</option>
                      <option value={365}>365 days</option>
                    </select>
                  </div>
                </div>

                <div className="privacy-banner">
                  <Shield size={14} />
                  <span>
                    Secret-filtering active: passwords, bearer tokens, API keys, and private keys are automatically blocked from memory storage.
                  </span>
                </div>
              </div>

              {/* Sub-tabs: Entries vs Retrieval History */}
              <div className="panel-card">
                <div className="subtab-bar-row">
                  <div className="subtab-group">
                    <button
                      type="button"
                      className={`box-tab-btn ${activeTab === 'entries' ? 'active' : ''}`}
                      onClick={() => setActiveTab('entries')}
                    >
                      <Brain size={14} /> Saved Memories ({entries.length})
                    </button>
                    <button
                      type="button"
                      className={`box-tab-btn ${activeTab === 'history' ? 'active' : ''}`}
                      onClick={() => setActiveTab('history')}
                    >
                      <History size={14} /> Retrieval History ({retrievals.length})
                    </button>
                  </div>
                  {activeTab === 'entries' && (
                    <button type="button" className="btn-primary" onClick={openAddEntry}>
                      <Plus size={14} /> Add Memory
                    </button>
                  )}
                </div>

                {activeTab === 'entries' ? (
                  <>
                    <div className="filter-toolbar">
                      <div className="search-input-wrap">
                        <Search size={14} className="search-icon" />
                        <input
                          type="text"
                          className="text-input search-input"
                          placeholder="Search memory content or category..."
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                        />
                      </div>
                      <select
                        className="text-input compact-select"
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value)}
                      >
                        {MEMORY_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <select
                        className="text-input compact-select"
                        value={statusFilter}
                        onChange={(e) =>
                          setStatusFilter(e.target.value as 'all' | 'confirmed' | 'inferred')
                        }
                      >
                        <option value="all">All Status</option>
                        <option value="confirmed">Confirmed Only</option>
                        <option value="inferred">Inferred (Needs Review)</option>
                      </select>
                    </div>

                    {filteredEntries.length === 0 ? (
                      <div className="empty-state-box">
                        <p className="empty-title">No Matching Memories</p>
                        <p className="empty-desc">
                          Add explicit preferences or context so ATONIX can inject relevant facts across models.
                        </p>
                      </div>
                    ) : (
                      <div className="memory-entries-list">
                        {filteredEntries.map((entry) => (
                          <div key={entry.id} className="memory-entry-card">
                            <div className="memory-entry-head">
                              <div className="memory-badges">
                                <span className="tag-chip">{entry.category}</span>
                                <span
                                  className={`status-pill ${
                                    entry.confidenceStatus === 'confirmed'
                                      ? 'status-connected'
                                      : 'status-amber'
                                  }`}
                                >
                                  {entry.confidenceStatus === 'confirmed' ? 'Confirmed' : 'Inferred'}
                                </span>
                                <span className="muted-text">Source: {entry.sourceClient}</span>
                              </div>
                              <div className="entry-actions">
                                {entry.confidenceStatus === 'inferred' && (
                                  <button
                                    type="button"
                                    className="btn-secondary btn-xs"
                                    onClick={() => void handleApproveInferred(entry)}
                                    title="Confirm inferred memory"
                                  >
                                    <CheckCircle2 size={13} /> Confirm
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="icon-btn"
                                  onClick={() => openEditEntry(entry)}
                                  title="Edit memory"
                                >
                                  <Edit3 size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn danger"
                                  onClick={() => void handleDeleteEntry(entry.id)}
                                  title="Delete memory"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                            <p className="memory-entry-content">{entry.content}</p>
                            <div className="memory-entry-foot">
                              <span>Updated: {new Date(entry.updatedAt).toLocaleString()}</span>
                              {entry.lastUsed && (
                                <span>Last Used: {new Date(entry.lastUsed).toLocaleString()}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : retrievals.length === 0 ? (
                  <div className="empty-state-box">
                    <p className="empty-title">No Retrieval History Yet</p>
                    <p className="empty-desc">
                      When a model or Hub injects memories from this profile, the usage is logged here.
                    </p>
                  </div>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>Model / Hub</th>
                        <th>Query Preview</th>
                        <th>Memories Used</th>
                      </tr>
                    </thead>
                    <tbody>
                      {retrievals.map((r) => (
                        <tr key={r.id}>
                          <td>{new Date(r.timestamp).toLocaleString()}</td>
                          <td>
                            <code>{r.modelId}</code>
                          </td>
                          <td className="truncate-cell">{r.queryPreview}</td>
                          <td>{r.entriesUsed}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Add/Edit Memory Entry Modal */}
      {showEntryModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3 className="modal-title">{editingEntry ? 'Edit Memory' : 'Add Memory'}</h3>
            <form onSubmit={handleSaveEntry} className="modal-form">
              <label className="field-label">
                Category
                <select
                  className="text-input"
                  value={entryCategory}
                  onChange={(e) => setEntryCategory(e.target.value)}
                >
                  {MEMORY_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                Confirmation Status
                <select
                  className="text-input"
                  value={entryStatus}
                  onChange={(e) => setEntryStatus(e.target.value as 'confirmed' | 'inferred')}
                >
                  <option value="confirmed">Confirmed Fact / Preference</option>
                  <option value="inferred">Inferred (Pending Review)</option>
                </select>
              </label>
              <label className="field-label">
                Memory Content
                <textarea
                  className="text-input"
                  rows={4}
                  value={entryContent}
                  onChange={(e) => setEntryContent(e.target.value)}
                  placeholder="e.g., Always respond with concise TypeScript examples and avoid external dependencies."
                  required
                />
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowEntryModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={savingEntry}>
                  {savingEntry ? 'Saving...' : 'Save Memory'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import JSON Modal */}
      {showImportModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3 className="modal-title">Import Memory JSON</h3>
            <form onSubmit={handleImport} className="modal-form">
              <label className="field-label">
                Paste Exported JSON Array
                <textarea
                  className="text-input"
                  rows={8}
                  value={importJson}
                  onChange={(e) => setImportJson(e.target.value)}
                  placeholder='[{"category": "Technical Preferences", "content": "..."}]'
                  required
                />
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowImportModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Import Memories
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Profile Modal */}
      {showCreateProfile && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3 className="modal-title">Create Client Memory Profile</h3>
            <form onSubmit={handleCreateProfile} className="modal-form">
              <label className="field-label">
                Profile Label
                <input
                  type="text"
                  className="text-input"
                  value={newProfileLabel}
                  onChange={(e) => setNewProfileLabel(e.target.value)}
                  placeholder="e.g., Vimal-Workstation"
                  required
                />
              </label>
              <label className="field-label">
                Link to Connected Device (Optional)
                <select
                  className="text-input"
                  value={newProfileDeviceId}
                  onChange={(e) => setNewProfileDeviceId(e.target.value)}
                >
                  <option value="">Standalone / Local Profile</option>
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.deviceType})
                    </option>
                  ))}
                </select>
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowCreateProfile(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Create Profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
