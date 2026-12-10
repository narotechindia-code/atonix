import React, { useEffect, useMemo, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import {
  Box,
  Download,
  Edit3,
  ExternalLink,
  FolderOpen,
  Info,
  LayoutGrid,
  List,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  Square,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/tauriClient';
import type {
  BackendState,
  HfDownloadProgressEvent,
  HuggingFaceModelInfo,
  ModelProfile,
} from '../types/atonix';
import { InferenceConsole } from './InferenceConsole';

interface ModelsPageProps {
  models: ModelProfile[];
  backend: BackendState;
  onImportFile: (path: string) => Promise<void>;
  onScanFolder: (dir: string) => Promise<void>;
  onLoadModel: (id: string) => Promise<void>;
  onUnloadModel: () => Promise<void>;
  onEditModel: (model: ModelProfile) => void;
  onSetDefault: (id: string) => Promise<void>;
  onRemoveModel: (id: string) => Promise<void>;
  onOpenLocation: (filePath: string) => Promise<void>;
  onCopy: (text: string, label: string) => void;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

function formatBytes(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)} MB`;
}

export const ModelsPage: React.FC<ModelsPageProps> = ({
  models,
  backend,
  onImportFile,
  onScanFolder,
  onLoadModel,
  onUnloadModel,
  onEditModel,
  onSetDefault,
  onRemoveModel,
  onOpenLocation,
  onCopy,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'library' | 'console'>('library');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'date' | 'arch'>('date');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [detailsModel, setDetailsModel] = useState<ModelProfile | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<ModelProfile | null>(null);

  // Right-side Hugging Face Downloads slider state
  const [showHfDrawer, setShowHfDrawer] = useState(false);
  const [hfQuery, setHfQuery] = useState('');
  const [hfLoading, setHfLoading] = useState(false);
  const [hfModels, setHfModels] = useState<HuggingFaceModelInfo[]>([]);
  const [hfError, setHfError] = useState<string | null>(null);
  const [defaultDownloadDir, setDefaultDownloadDir] = useState('');
  const [hfProgress, setHfProgress] = useState<HfDownloadProgressEvent | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  useEffect(() => {
    const unlisten = listen<HfDownloadProgressEvent>('hf-download-progress', (ev) => {
      setHfProgress(ev.payload);
      if (ev.payload.done) {
        setDownloadingKey(null);
        if (ev.payload.error) {
          onNotify(ev.payload.error, 'error');
        } else if (ev.payload.savedPath) {
          onNotify(`Downloaded & imported ${ev.payload.filename}`);
        }
      }
    });
    return () => {
      unlisten.then((u) => u());
    };
  }, [onNotify]);

  useEffect(() => {
    if (!showHfDrawer) return;
    api.getSettings().then((s) => setDefaultDownloadDir(s.defaultModelDir || '')).catch(() => {});
  }, [showHfDrawer]);

  useEffect(() => {
    if (!showHfDrawer) return;
    const timer = setTimeout(() => {
      setHfLoading(true);
      setHfError(null);
      api
        .searchHuggingFaceModels(hfQuery)
        .then((res) => setHfModels(res))
        .catch((err) => setHfError(String(err)))
        .finally(() => setHfLoading(false));
    }, 320);
    return () => clearTimeout(timer);
  }, [showHfDrawer, hfQuery]);

  const handleChooseDownloadLocation = async () => {
    const dir = await open({ directory: true, multiple: false, title: 'Select Default Download Location' });
    if (typeof dir === 'string') {
      try {
        const cur = await api.getSettings();
        const saved = await api.saveSettings({ ...cur, defaultModelDir: dir });
        setDefaultDownloadDir(saved.defaultModelDir);
        onNotify(`Default download location set to ${dir}`);
      } catch (e) {
        onNotify(String(e), 'error');
      }
    }
  };

  const handleStartHfDownload = async (repoId: string, filename: string) => {
    const key = `${repoId}/${filename}`;
    setDownloadingKey(key);
    setHfProgress({
      repoId,
      filename,
      downloadedBytes: 0,
      totalBytes: null,
      done: false,
      error: null,
      savedPath: null,
    });
    try {
      await api.downloadHuggingFaceModel(repoId, filename, defaultDownloadDir || null);
    } catch (e) {
      setDownloadingKey(null);
      onNotify(String(e), 'error');
    }
  };

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    models.forEach((m) => set.add(m.category || 'General'));
    return Array.from(set);
  }, [models]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = models.filter((m) => {
      if (categoryFilter !== 'All' && m.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.fileName.toLowerCase().includes(q) ||
        m.architecture.toLowerCase().includes(q) ||
        m.quantization.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.displayName.localeCompare(b.displayName);
      if (sortBy === 'size') return b.fileSizeBytes - a.fileSizeBytes;
      if (sortBy === 'arch') return a.architecture.localeCompare(b.architecture);
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [models, search, categoryFilter, sortBy]);

  const handleBrowseFile = async () => {
    const selected = await open({
      multiple: false,
      filters: [{ name: 'GGUF Models', extensions: ['gguf'] }],
    });
    if (typeof selected === 'string') {
      await onImportFile(selected);
    }
  };

  const handleBrowseFolder = async () => {
    const selected = await open({ directory: true, multiple: false });
    if (typeof selected === 'string') {
      await onScanFolder(selected);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files);
    for (const f of files) {
      const anyFile = f as unknown as { path?: string };
      if (anyFile.path && anyFile.path.toLowerCase().endsWith('.gguf')) {
        await onImportFile(anyFile.path);
      }
    }
  };

  const handleLoadClick = async (id: string) => {
    setBusyId(id);
    try {
      await onLoadModel(id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
    >
      <div className="page-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <h1 className="page-title">Models</h1>
          <p className="page-subtitle">Manage your imported GGUF models and test local inference.</p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6, marginRight: 8 }}>
            <button
              className={`nav-pill ${subTab === 'library' ? 'active' : ''}`}
              onClick={() => setSubTab('library')}
            >
              Library ({models.length})
            </button>
            <button
              className={`nav-pill ${subTab === 'console' ? 'active' : ''}`}
              onClick={() => setSubTab('console')}
            >
              Inference Console
            </button>
          </div>

          {subTab === 'library' && (
            <>
              <button
                className="btn btn-secondary"
                onClick={() => setShowHfDrawer((v) => !v)}
                title="Search & download GGUF models from Hugging Face"
              >
                <Download size={16} />
                <span>Downloads</span>
              </button>
              <button className="btn btn-secondary" onClick={handleBrowseFolder}>
                <FolderOpen size={16} />
                <span>Scan Folder</span>
              </button>
              <button className="btn btn-primary" onClick={handleBrowseFile}>
                <Plus size={16} />
                <span>Import Model</span>
              </button>
            </>
          )}
        </div>
      </div>

      {subTab === 'console' ? (
        <InferenceConsole backend={backend} onCopy={onCopy} onNotify={onNotify} />
      ) : (
        <>
          {dragActive && (
            <div
              className="card"
              style={{
                padding: 24,
                marginBottom: 20,
                border: '2px dashed var(--accent)',
                backgroundColor: 'var(--bg-active-row)',
                textAlign: 'center',
                fontWeight: 600,
              }}
            >
              Drop .gguf model files here to import
            </div>
          )}

          <div style={{ display: 'flex', gap: 14, marginBottom: 22, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 300px' }}>
              <Search
                size={16}
                style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 36 }}
                placeholder="Search models by name, filename, architecture, quantization, or tag..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <select
              className="select"
              style={{ width: 175 }}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              className="select"
              style={{ width: 185 }}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'name' | 'size' | 'date' | 'arch')}
            >
              <option value="date">Sort: Imported Date</option>
              <option value="name">Sort: Name (A–Z)</option>
              <option value="size">Sort: Size (Largest)</option>
              <option value="arch">Sort: Architecture</option>
            </select>

            <div style={{ display: 'flex', gap: 4, border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 3 }}>
              <button
                type="button"
                className="icon-btn"
                style={{
                  width: 32,
                  height: 30,
                  backgroundColor: viewMode === 'list' ? 'var(--bg-subtle)' : 'transparent',
                }}
                onClick={() => setViewMode('list')}
                title="List view"
              >
                <List size={16} />
              </button>
              <button
                type="button"
                className="icon-btn"
                style={{
                  width: 32,
                  height: 30,
                  backgroundColor: viewMode === 'grid' ? 'var(--bg-subtle)' : 'transparent',
                }}
                onClick={() => setViewMode('grid')}
                title="Grid view"
              >
                <LayoutGrid size={16} />
              </button>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="card" style={{ padding: 56, textAlign: 'center', color: 'var(--text-secondary)' }}>
              {models.length === 0
                ? 'No GGUF models imported yet. Click "+ Import Model" or drop a .gguf file here.'
                : 'No models match your search filter.'}
            </div>
          ) : viewMode === 'list' ? (
            <div className="card" style={{ overflow: 'visible' }}>
              {filtered.map((m, idx) => {
                const isRunning = backend.status === 'running' && backend.activeModelId === m.id;
                const isLoadingThis = backend.status === 'loading' && backend.activeModelId === m.id;
                return (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '20px 26px',
                      gap: 16,
                      backgroundColor: isRunning ? 'var(--bg-active-row)' : 'transparent',
                      borderBottom: idx < filtered.length - 1 ? '1px solid var(--border-subtle)' : 'none',
                      borderTopLeftRadius: idx === 0 ? 'var(--radius-lg)' : 0,
                      borderTopRightRadius: idx === 0 ? 'var(--radius-lg)' : 0,
                      borderBottomLeftRadius: idx === filtered.length - 1 ? 'var(--radius-lg)' : 0,
                      borderBottomRightRadius: idx === filtered.length - 1 ? 'var(--radius-lg)' : 0,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 }}>
                      {m.logoPath ? (
                        <img
                          src={m.logoPath}
                          alt={m.displayName}
                          style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 42,
                            height: 42,
                            borderRadius: 10,
                            backgroundColor: 'var(--bg-hover)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Box size={19} />
                        </div>
                      )}

                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700, fontSize: 15.5 }}>{m.displayName}</span>
                          {m.isDefault && (
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 600,
                                padding: '2px 8px',
                                borderRadius: 999,
                                backgroundColor: 'var(--accent-soft)',
                                color: 'var(--text-status-ok)',
                              }}
                            >
                              Default
                            </span>
                          )}
                          {isRunning && <span className="status-badge running">Loaded</span>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3, flexWrap: 'wrap' }}>
                          <span>GGUF</span>
                          <span>{m.quantization}</span>
                          <span>{m.parameterLabel}</span>
                          <span>{formatBytes(m.fileSizeBytes)}</span>
                          <span>{m.architecture}</span>
                          <span>File: {m.fileName}</span>
                          <span>Imported: {new Date(m.createdAt).toLocaleDateString()}</span>
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, position: 'relative' }}>
                      {isRunning ? (
                        <button className="btn btn-soft-green btn-sm" onClick={onUnloadModel}>
                          <Square size={13} />
                          <span>Unload</span>
                        </button>
                      ) : isLoadingThis ? (
                        <button className="btn btn-secondary btn-sm" disabled>
                          <span>Loading ({backend.loadProgress}%)</span>
                        </button>
                      ) : (
                        <button
                          className="btn btn-secondary btn-sm"
                          disabled={busyId === m.id || backend.status === 'loading'}
                          onClick={() => handleLoadClick(m.id)}
                        >
                          <Play size={13} />
                          <span>{backend.status === 'running' ? 'Switch' : 'Load'}</span>
                        </button>
                      )}

                      <button
                        className="icon-btn"
                        onClick={() => setOpenMenuId(openMenuId === m.id ? null : m.id)}
                        aria-label="Model actions"
                      >
                        <MoreHorizontal size={17} />
                      </button>

                      {openMenuId === m.id && (
                        <div className="dropdown-menu" onMouseLeave={() => setOpenMenuId(null)}>
                          <button
                            className="dropdown-item"
                            onClick={() => {
                              setOpenMenuId(null);
                              setDetailsModel(m);
                            }}
                          >
                            <Info size={14} />
                            <span>View Details</span>
                          </button>
                          <button
                            className="dropdown-item"
                            onClick={() => {
                              setOpenMenuId(null);
                              onEditModel(m);
                            }}
                          >
                            <Edit3 size={14} />
                            <span>Edit Profile</span>
                          </button>
                          <button
                            className="dropdown-item"
                            onClick={() => {
                              setOpenMenuId(null);
                              onOpenLocation(m.filePath);
                            }}
                          >
                            <ExternalLink size={14} />
                            <span>Open Model Location</span>
                          </button>
                          <button
                            className="dropdown-item"
                            onClick={() => {
                              setOpenMenuId(null);
                              onSetDefault(m.id);
                            }}
                          >
                            <Star size={14} />
                            <span>Set as Default</span>
                          </button>
                          <button
                            className="dropdown-item danger"
                            onClick={() => {
                              setOpenMenuId(null);
                              setConfirmRemove(m);
                            }}
                          >
                            <Trash2 size={14} />
                            <span>Remove from Library</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="responsive-grid-3">
              {filtered.map((m) => {
                const isRunning = backend.status === 'running' && backend.activeModelId === m.id;
                const isLoadingThis = backend.status === 'loading' && backend.activeModelId === m.id;
                return (
                  <div
                    key={m.id}
                    className="card"
                    style={{
                      padding: 22,
                      display: 'grid',
                      gap: 14,
                      backgroundColor: isRunning ? 'var(--bg-active-row)' : 'var(--bg-surface)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                        {m.logoPath ? (
                          <img src={m.logoPath} alt={m.displayName} style={{ width: 40, height: 40, borderRadius: 10, objectFit: 'cover' }} />
                        ) : (
                          <div style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: 'var(--bg-hover)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Box size={18} />
                          </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {m.displayName}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            {m.quantization} • {formatBytes(m.fileSizeBytes)} • {m.architecture}
                          </div>
                        </div>
                      </div>
                      {isRunning && <span className="status-badge running">Loaded</span>}
                    </div>

                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      {m.description || m.fileName}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
                      {isRunning ? (
                        <button className="btn btn-soft-green btn-sm" onClick={onUnloadModel}>
                          <Square size={13} /> Unload
                        </button>
                      ) : isLoadingThis ? (
                        <button className="btn btn-secondary btn-sm" disabled>
                          Loading ({backend.loadProgress}%)
                        </button>
                      ) : (
                        <button className="btn btn-primary btn-sm" onClick={() => handleLoadClick(m.id)}>
                          <Play size={13} /> {backend.status === 'running' ? 'Switch' : 'Load'}
                        </button>
                      )}

                      <div style={{ display: 'flex', gap: 4 }}>
                        <button className="icon-btn" onClick={() => setDetailsModel(m)} title="View Details">
                          <Info size={15} />
                        </button>
                        <button className="icon-btn" onClick={() => onEditModel(m)} title="Edit Profile">
                          <Edit3 size={15} />
                        </button>
                        <button className="icon-btn" onClick={() => setConfirmRemove(m)} title="Remove">
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {detailsModel && (
        <div className="modal-backdrop" onClick={() => setDetailsModel(null)}>
          <div className="modal-card" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{detailsModel.displayName} — Details</h3>
              <button className="icon-btn" onClick={() => setDetailsModel(null)}>
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'grid', gap: 10, fontSize: 13 }}>
              <div><strong>Original Filename:</strong> {detailsModel.fileName}</div>
              <div><strong>Full Path:</strong> <code>{detailsModel.filePath}</code></div>
              <div><strong>SHA-256 Fingerprint:</strong> <code>{detailsModel.fileHash}</code></div>
              <div><strong>Format / Quantization:</strong> GGUF / {detailsModel.quantization}</div>
              <div><strong>Architecture / Size:</strong> {detailsModel.architecture} ({formatBytes(detailsModel.fileSizeBytes)})</div>
              <div><strong>Model Context Capacity:</strong> {detailsModel.contextLength.toLocaleString()} tokens</div>
              <div><strong>Default Context Window:</strong> {detailsModel.defaultContextWindow.toLocaleString()} tokens</div>
              <div><strong>Imported:</strong> {new Date(detailsModel.createdAt).toLocaleString()}</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button className="btn btn-secondary" onClick={() => onOpenLocation(detailsModel.filePath)}>
                <ExternalLink size={14} /> Open Location
              </button>
              <button className="btn btn-primary" onClick={() => setDetailsModel(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmRemove && (
        <div className="modal-backdrop" onClick={() => setConfirmRemove(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0, fontSize: 18 }}>Remove Model from Library?</h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: 13.5 }}>
              Remove <strong>{confirmRemove.displayName}</strong> from ATONIX? Your original <code>.gguf</code> file on disk will not be deleted.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
              <button className="btn btn-secondary" onClick={() => setConfirmRemove(null)}>
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  const target = confirmRemove;
                  setConfirmRemove(null);
                  await onRemoveModel(target.id);
                }}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Right-Side Hugging Face Downloads Slider */}
      {showHfDrawer && (
        <div
          className="modal-backdrop"
          style={{ justifyContent: 'flex-end', alignItems: 'stretch', padding: 0 }}
          onClick={() => setShowHfDrawer(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(540px, 94vw)',
              height: '100vh',
              backgroundColor: 'var(--bg-surface)',
              borderLeft: '1px solid var(--border-subtle)',
              boxShadow: 'var(--shadow-lg)',
              display: 'flex',
              flexDirection: 'column',
              padding: 20,
              gap: 14,
              overflow: 'hidden',
              boxSizing: 'border-box',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Hugging Face GGUF Downloads</h3>
                <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  Search real-time GGUF models &amp; auto-import after download.
                </p>
              </div>
              <button className="icon-btn" onClick={() => setShowHfDrawer(false)} title="Close Downloads">
                <X size={18} />
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '8px 10px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-subtle)',
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                  Download Folder
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                  title={defaultDownloadDir || 'System Downloads / ATONIX-Models'}
                >
                  {defaultDownloadDir || 'Downloads/ATONIX-Models (Default)'}
                </div>
              </div>
              <button type="button" className="btn btn-secondary" style={{ fontSize: 12, padding: '6px 10px', flexShrink: 0 }} onClick={handleChooseDownloadLocation}>
                <FolderOpen size={13} /> Default Download Location
              </button>
            </div>

            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 36 }}
                placeholder="Search Hugging Face GGUF (e.g. Qwen2.5, Llama-3, Gemma)..."
                value={hfQuery}
                onChange={(e) => setHfQuery(e.target.value)}
              />
            </div>

            {hfProgress && !hfProgress.done && (
              <div
                style={{
                  padding: 10,
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--accent)',
                  backgroundColor: 'var(--bg-active-pill)',
                  display: 'grid',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 600 }}>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    Downloading {hfProgress.filename}
                  </span>
                  <span>
                    {hfProgress.totalBytes
                      ? `${Math.round((hfProgress.downloadedBytes / hfProgress.totalBytes) * 100)}%`
                      : formatBytes(hfProgress.downloadedBytes)}
                  </span>
                </div>
                <div style={{ height: 6, borderRadius: 999, backgroundColor: 'var(--border-subtle)', overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: hfProgress.totalBytes
                        ? `${Math.min(100, Math.round((hfProgress.downloadedBytes / hfProgress.totalBytes) * 100))}%`
                        : '45%',
                      backgroundColor: 'var(--accent)',
                      transition: 'width 0.2s ease',
                    }}
                  />
                </div>
              </div>
            )}

            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                overflowX: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                paddingRight: 4,
              }}
            >
              {hfLoading && <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>Searching Hugging Face...</div>}
              {hfError && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{hfError}</div>}
              {!hfLoading && !hfError && hfModels.length === 0 && (
                <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>No GGUF repositories found.</div>
              )}
              {hfModels.map((repo) => (
                <div
                  key={repo.id}
                  style={{
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--radius-md)',
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    backgroundColor: 'var(--bg-surface)',
                    flexShrink: 0,
                    width: '100%',
                    boxSizing: 'border-box',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, width: '100%' }}>
                    <strong
                      style={{
                        fontSize: 13.5,
                        flex: 1,
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={repo.id}
                    >
                      {repo.id}
                    </strong>
                    <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', flexShrink: 0, whiteSpace: 'nowrap' }}>
                      {repo.downloads.toLocaleString()} dl · ♥ {repo.likes}
                    </span>
                  </div>
                  {repo.ggufFiles.length === 0 ? (
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>No .gguf files listed in repo</span>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
                      {repo.ggufFiles.slice(0, 15).map((f) => {
                        const key = `${repo.id}/${f.rfilename}`;
                        const isBusy = downloadingKey === key;
                        return (
                          <div
                            key={f.rfilename}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 10,
                              padding: '7px 10px',
                              borderRadius: 'var(--radius-sm)',
                              backgroundColor: 'var(--bg-subtle)',
                              width: '100%',
                              boxSizing: 'border-box',
                            }}
                          >
                            <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }} title={f.rfilename}>
                              <div
                                style={{
                                  fontSize: 12,
                                  fontWeight: 600,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {f.rfilename}
                              </div>
                              {f.size ? (
                                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{formatBytes(f.size)}</div>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ fontSize: 11.5, padding: '6px 12px', flexShrink: 0, whiteSpace: 'nowrap' }}
                              disabled={downloadingKey !== null}
                              onClick={() => void handleStartHfDownload(repo.id, f.rfilename)}
                            >
                              <Download size={12} /> {isBusy ? 'Downloading...' : 'Download'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
