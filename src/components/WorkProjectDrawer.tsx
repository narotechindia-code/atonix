import React, { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  FileCode2,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  Play,
  RotateCcw,
  Save,
  Search,
  Shield,
  Terminal,
  X,
} from 'lucide-react';
import { api } from '../api/tauriClient';
import type { FileEditProposal, ProjectFileNode, TerminalRunResult, WorkProject } from '../types/atonix';

interface WorkProjectDrawerProps {
  projects: WorkProject[];
  activeProject: WorkProject | null;
  activeConversationId: string | null;
  defaultPermissionMode?: WorkProject['permissionMode'];
  onSelectProject: (proj: WorkProject) => Promise<void>;
  onProjectsChanged: () => Promise<void>;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
  onInsertFileContext?: (path: string, content: string) => void;
  onClose: () => void;
}

export const WorkProjectDrawer: React.FC<WorkProjectDrawerProps> = ({
  projects,
  activeProject,
  activeConversationId,
  defaultPermissionMode = 'ask_before_edit',
  onSelectProject,
  onProjectsChanged,
  onNotify,
  onInsertFileContext,
  onClose,
}) => {
  const [tree, setTree] = useState<ProjectFileNode[]>([]);
  const [proposals, setProposals] = useState<FileEditProposal[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [selectedFile, setSelectedFile] = useState<{ path: string; content: string } | null>(null);
  const [editingFile, setEditingFile] = useState(false);
  const [editedContent, setEditedContent] = useState('');
  const [newFilePrompt, setNewFilePrompt] = useState('');
  const [showNewFileInput, setShowNewFileInput] = useState(false);
  const [fileSearch, setFileSearch] = useState('');
  const [searchResults, setSearchResults] = useState<[string, number, string][]>([]);
  const [activeSubTab, setActiveSubTab] = useState<'files' | 'diffs' | 'terminal'>('files');
  const [drawerHeight, setDrawerHeight] = useState(290);
  const [treeWidth, setTreeWidth] = useState(250);

  // Create Project Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRoot, setNewRoot] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPerm, setNewPerm] = useState<WorkProject['permissionMode']>('ask_before_edit');

  // Terminal State
  const [termCmd, setTermCmd] = useState('');
  const [termRunning, setTermRunning] = useState(false);
  const [termHistory, setTermHistory] = useState<TerminalRunResult[]>([]);

  const loadWorkspaceData = async (projectId: string) => {
    try {
      const [t, p] = await Promise.all([
        api.listWorkProjectTree(projectId),
        api.listWorkFileProposals(projectId),
      ]);
      setTree(t);
      setProposals(p);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  useEffect(() => {
    if (activeProject) {
      void loadWorkspaceData(activeProject.id);
    } else {
      setTree([]);
      setProposals([]);
      setSelectedFile(null);
    }
    const unlisten = listen<FileEditProposal>('work-proposal', (ev) => {
      if (activeProject && ev.payload.projectId === activeProject.id) {
        void loadWorkspaceData(activeProject.id);
      }
    });
    return () => {
      void unlisten.then((u) => u());
    };
  }, [activeProject]);

  const handlePickExistingFolder = async () => {
    try {
      const chosen = await open({ directory: true, title: 'Select Existing Project Folder' });
      if (typeof chosen === 'string' && chosen.trim()) {
        const folderName = chosen.split(/[\\/]/).filter(Boolean).pop() || 'Project';
        const proj = await api.createOrOpenWorkProject(folderName, chosen, '', defaultPermissionMode);
        await onProjectsChanged();
        await onSelectProject(proj);
        onNotify(`Opened project "${proj.name}"`);
      }
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newRoot.trim()) return;
    try {
      const proj = await api.createOrOpenWorkProject(newName.trim(), newRoot.trim(), newDesc.trim(), newPerm);
      setShowCreateModal(false);
      setNewName('');
      setNewRoot('');
      setNewDesc('');
      await onProjectsChanged();
      await onSelectProject(proj);
      onNotify(`Project "${proj.name}" ready`);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const handleOpenFile = async (relPath: string) => {
    if (!activeProject) return;
    try {
      const content = await api.readWorkProjectFile(activeProject.id, relPath);
      setSelectedFile({ path: relPath, content });
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const handleSearchFiles = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !fileSearch.trim()) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await api.searchWorkProjectFiles(activeProject.id, fileSearch);
      setSearchResults(res);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const handleRunCommand = async (e: React.FormEvent, confirmed = false) => {
    e.preventDefault();
    if (!activeProject || !termCmd.trim()) return;
    setTermRunning(true);
    try {
      const res = await api.runWorkTerminalCommand(activeProject.id, termCmd, confirmed);
      setTermHistory((prev) => [res, ...prev]);
      setTermCmd('');
      await loadWorkspaceData(activeProject.id);
    } catch (err) {
      const msg = String(err);
      if (msg.includes('CONFIRM_REQUIRED')) {
        if (window.confirm(`${msg}\n\nCommand: ${termCmd}\n\nProceed?`)) {
          void handleRunCommand(e, true);
        }
      } else {
        onNotify(msg, 'error');
      }
    } finally {
      setTermRunning(false);
    }
  };

  const handleProposalAction = async (id: string, act: 'accept' | 'reject' | 'undo') => {
    try {
      if (act === 'accept') await api.acceptWorkFileEdit(id);
      else if (act === 'reject') await api.rejectWorkFileEdit(id);
      else await api.undoWorkFileEdit(id);
      if (activeProject) await loadWorkspaceData(activeProject.id);
      onNotify(`Edit proposal ${act}ed`);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const renderTree = (nodes: ProjectFileNode[], depth = 0): React.ReactNode => {
    return nodes.map((n) => {
      const expanded = !!expandedDirs[n.relativePath];
      if (n.isDir) {
        return (
          <div key={n.relativePath}>
            <button
              type="button"
              className="tree-row-btn"
              style={{ paddingLeft: 8 + depth * 12 }}
              onClick={() =>
                setExpandedDirs((prev) => ({ ...prev, [n.relativePath]: !prev[n.relativePath] }))
              }
            >
              {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {expanded ? <FolderOpen size={13} /> : <Folder size={13} />}
              <span>{n.name}</span>
            </button>
            {expanded && n.children.length > 0 && renderTree(n.children, depth + 1)}
          </div>
        );
      }
      return (
        <button
          key={n.relativePath}
          type="button"
          className={`tree-row-btn ${selectedFile?.path === n.relativePath ? 'active' : ''}`}
          style={{ paddingLeft: 22 + depth * 12 }}
          onClick={() => void handleOpenFile(n.relativePath)}
        >
          <FileCode2 size={13} />
          <span>{n.name}</span>
        </button>
      );
    });
  };

  const startHeightResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = drawerHeight;
    const onMove = (mv: MouseEvent) => {
      setDrawerHeight(Math.max(170, Math.min(580, startH + (mv.clientY - startY))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startTreeResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = treeWidth;
    const onMove = (mv: MouseEvent) => {
      setTreeWidth(Math.max(170, Math.min(480, startW + (mv.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="work-drawer-panel" style={{ height: activeProject ? drawerHeight : 'auto' }}>
      <div className="work-drawer-header">
        <div className="work-project-selector-row">
          <div className="work-toolbar-left">
            <button type="button" className="btn-primary btn-xs" onClick={() => setShowCreateModal(true)}>
              <FolderPlus size={13} /> Create Project
            </button>
            <button type="button" className="btn-secondary btn-xs" onClick={handlePickExistingFolder}>
              <FolderOpen size={13} /> Select Existing Project
            </button>
            {projects.length > 0 && (
              <select
                className="inline-select"
                value={activeProject?.id || ''}
                onChange={(e) => {
                  const found = projects.find((p) => p.id === e.target.value);
                  if (found) void onSelectProject(found);
                }}
              >
                <option value="" disabled>
                  Switch Project...
                </option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="work-toolbar-right">
            {activeProject && (
              <>
                <div className="subtab-group">
                  <button
                    type="button"
                    className={`box-tab-btn btn-xs ${activeSubTab === 'files' ? 'active' : ''}`}
                    onClick={() => setActiveSubTab('files')}
                  >
                    Files
                  </button>
                  <button
                    type="button"
                    className={`box-tab-btn btn-xs ${activeSubTab === 'diffs' ? 'active' : ''}`}
                    onClick={() => setActiveSubTab('diffs')}
                  >
                    Edits & Diffs ({proposals.filter((p) => p.status === 'pending').length})
                  </button>
                  <button
                    type="button"
                    className={`box-tab-btn btn-xs ${activeSubTab === 'terminal' ? 'active' : ''}`}
                    onClick={() => setActiveSubTab('terminal')}
                  >
                    <Terminal size={12} /> Terminal
                  </button>
                </div>
                <div className="work-perm-inline">
                  <Shield size={13} className="accent-icon" />
                  <select
                    className="inline-select"
                    value={activeProject.permissionMode}
                    onChange={async (e) => {
                      const mode = e.target.value as WorkProject['permissionMode'];
                      const upd = await api.updateWorkProjectPermission(activeProject.id, mode);
                      await onProjectsChanged();
                      await onSelectProject(upd);
                      onNotify(`Permission set to ${mode.replace(/_/g, ' ')}`);
                    }}
                  >
                    <option value="ask_before_edit">Ask</option>
                    <option value="allow_project_edits">Write</option>
                    <option value="review">Review</option>
                    <option value="plan">Plan</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              title="Hide Project Panel"
              aria-label="Hide Project Panel"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {activeProject && (
          <div className="work-project-meta-bar">
            <span>
              <strong>{activeProject.name}</strong> — <code>{activeProject.rootPath}</code>
            </span>
          </div>
        )}
      </div>

      {activeProject && activeSubTab === 'files' && (
        <div className="work-files-split" style={{ gridTemplateColumns: `${treeWidth}px 6px minmax(0, 1fr)` }}>
          <div className="work-tree-col">
            <form onSubmit={handleSearchFiles} className="work-search-form">
              <input
                type="text"
                className="text-input"
                placeholder="Search in project..."
                value={fileSearch}
                onChange={(e) => setFileSearch(e.target.value)}
              />
              <button type="submit" className="icon-btn" title="Search">
                <Search size={13} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title="New File in Project"
                onClick={() => setShowNewFileInput((v) => !v)}
              >
                <FilePlus size={13} />
              </button>
            </form>
            {showNewFileInput && activeProject && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const rel = newFilePrompt.trim();
                  if (!rel) return;
                  try {
                    await api.proposeWorkFileEdit(
                      activeProject.id,
                      activeConversationId || 'manual',
                      rel,
                      'create',
                      ''
                    );
                    setShowNewFileInput(false);
                    setNewFilePrompt('');
                    await loadWorkspaceData(activeProject.id);
                    onNotify(`File "${rel}" created/proposed (${activeProject.permissionMode})`);
                  } catch (err) {
                    onNotify(String(err), 'error');
                  }
                }}
                className="work-search-form"
              >
                <input
                  type="text"
                  className="text-input"
                  placeholder="path/to/file.ts"
                  value={newFilePrompt}
                  onChange={(e) => setNewFilePrompt(e.target.value)}
                  autoFocus
                />
                <button type="submit" className="btn-primary btn-xs">
                  Add
                </button>
              </form>
            )}
            {searchResults.length > 0 && (
              <div className="work-search-results">
                {searchResults.map(([path, line, txt], i) => (
                  <button
                    key={i}
                    type="button"
                    className="tree-row-btn"
                    onClick={() => void handleOpenFile(path)}
                  >
                    <span className="truncate-cell">
                      {path}:{line} — {txt}
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="work-tree-scroll">{renderTree(tree)}</div>
          </div>
          <div className="work-col-resizer" onMouseDown={startTreeResize} title="Drag to resize file tree" />
          <div className="work-preview-col">
            {selectedFile ? (
              <>
                <div className="work-file-header">
                  <code>{selectedFile.path}</code>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {!editingFile ? (
                      <button
                        type="button"
                        className="btn-secondary btn-xs"
                        onClick={() => {
                          setEditedContent(selectedFile.content);
                          setEditingFile(true);
                        }}
                      >
                        <Edit3 size={12} /> Edit
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn-primary btn-xs"
                          onClick={async () => {
                            if (!activeProject) return;
                            try {
                              const prop = await api.proposeWorkFileEdit(
                                activeProject.id,
                                activeConversationId || 'manual',
                                selectedFile.path,
                                'edit',
                                editedContent
                              );
                              setEditingFile(false);
                              if (prop.status === 'accepted') {
                                setSelectedFile({ path: selectedFile.path, content: editedContent });
                                onNotify(`Saved ${selectedFile.path}`);
                              } else {
                                onNotify(`Proposed edit for ${selectedFile.path} (check Edits & Diffs)`);
                              }
                              await loadWorkspaceData(activeProject.id);
                            } catch (err) {
                              onNotify(String(err), 'error');
                            }
                          }}
                        >
                          <Save size={12} /> Save
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-xs"
                          onClick={() => setEditingFile(false)}
                        >
                          Cancel
                        </button>
                      </>
                    )}
                    {onInsertFileContext && (
                      <button
                        type="button"
                        className="btn-secondary btn-xs"
                        onClick={() => onInsertFileContext(selectedFile.path, selectedFile.content)}
                      >
                        Ask AI About File
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-secondary btn-xs"
                      onClick={() => {
                        setEditingFile(false);
                        setSelectedFile(null);
                      }}
                    >
                      Close
                    </button>
                  </div>
                </div>
                {editingFile ? (
                  <textarea
                    className="work-file-code"
                    style={{ border: 'none', resize: 'none', outline: 'none', fontFamily: 'monospace' }}
                    value={editedContent}
                    onChange={(e) => setEditedContent(e.target.value)}
                  />
                ) : (
                  <pre className="work-file-code">{selectedFile.content}</pre>
                )}
              </>
            ) : (
              <div className="empty-state-box">
                <p className="empty-desc">Select a file from the project tree to inspect its contents.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {activeProject && activeSubTab === 'diffs' && (
        <div className="work-diffs-list">
          {proposals.length === 0 ? (
            <p className="empty-desc">No proposed or applied file edits yet.</p>
          ) : (
            proposals.map((p) => (
              <div key={p.id} className="diff-card">
                <div className="diff-card-head">
                  <div>
                    <strong>{p.relativePath}</strong>{' '}
                    <span className="tag-chip">{p.operation}</span>{' '}
                    <span className={`status-pill ${p.status === 'accepted' ? 'status-connected' : 'status-amber'}`}>
                      {p.status}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {p.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          className="btn-primary btn-xs"
                          onClick={() => void handleProposalAction(p.id, 'accept')}
                        >
                          <Check size={12} /> Accept
                        </button>
                        <button
                          type="button"
                          className="btn-danger-outline btn-xs"
                          onClick={() => void handleProposalAction(p.id, 'reject')}
                        >
                          <X size={12} /> Reject
                        </button>
                      </>
                    )}
                    {p.status === 'accepted' && (
                      <button
                        type="button"
                        className="btn-secondary btn-xs"
                        onClick={() => void handleProposalAction(p.id, 'undo')}
                      >
                        <RotateCcw size={12} /> Undo
                      </button>
                    )}
                  </div>
                </div>
                <pre className="diff-code-pre">{p.diffText}</pre>
              </div>
            ))
          )}
        </div>
      )}

      {activeProject && activeSubTab === 'terminal' && (
        <div className="work-terminal-box">
          <form onSubmit={(e) => void handleRunCommand(e, false)} className="work-term-form">
            <input
              type="text"
              className="text-input"
              placeholder={`Run command inside ${activeProject.name} (e.g., npm test, cargo check, dir)`}
              value={termCmd}
              onChange={(e) => setTermCmd(e.target.value)}
            />
            <button type="submit" className="btn-primary btn-xs" disabled={termRunning}>
              <Play size={12} /> {termRunning ? 'Running...' : 'Run'}
            </button>
          </form>
          <div className="work-term-output">
            {termHistory.map((r) => (
              <div key={r.runId} className="term-run-entry">
                <div className="term-run-head">
                  <code>$ {r.command}</code>
                  <span>
                    exit {r.exitCode} · {r.durationMs}ms
                  </span>
                </div>
                {r.stdout && <pre className="term-stdout">{r.stdout}</pre>}
                {r.stderr && <pre className="term-stderr">{r.stderr}</pre>}
              </div>
            ))}
          </div>
        </div>
      )}

      {showCreateModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3 className="modal-title">Create Work Project</h3>
            <form onSubmit={handleCreateProject} className="modal-form">
              <label className="field-label">
                Project Name
                <input
                  type="text"
                  className="text-input"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., ATONIX Backend"
                  required
                />
              </label>
              <label className="field-label">
                Root Folder
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    className="text-input"
                    value={newRoot}
                    onChange={(e) => setNewRoot(e.target.value)}
                    placeholder="C:\\Projects\\MyApp"
                    required
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={async () => {
                      const dir = await open({ directory: true, title: 'Choose Project Root Folder' });
                      if (typeof dir === 'string') setNewRoot(dir);
                    }}
                  >
                    Browse
                  </button>
                </div>
              </label>
              <label className="field-label">
                Description (Optional)
                <input
                  type="text"
                  className="text-input"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Project workspace notes..."
                />
              </label>
              <label className="field-label">
                File Permission Policy
                <select
                  className="text-input"
                  value={newPerm}
                  onChange={(e) => setNewPerm(e.target.value as WorkProject['permissionMode'])}
                >
                  <option value="ask_before_edit">Ask (Ask Before Editing)</option>
                  <option value="allow_project_edits">Write (Allow Project Edits)</option>
                  <option value="review">Review (Diff Proposals)</option>
                  <option value="plan">Plan (Read Only)</option>
                  <option value="admin">Admin (Full Autonomous Control)</option>
                </select>
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Confirm Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {activeProject && (
        <div
          className="work-height-resizer"
          onMouseDown={startHeightResize}
          title="Drag to resize Work Project panel"
        />
      )}
    </div>
  );
};
