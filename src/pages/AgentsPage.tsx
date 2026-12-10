import React, { useState } from 'react';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readFile, readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
import {
  Bot,
  Copy,
  Download,
  Edit3,
  FileCode2,
  Play,
  Plus,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/tauriClient';
import type {
  AgentExecutionLog,
  AgentInput,
  AgentMcpAssociation,
  AgentProfile,
  BackendState,
  McpServerConfig,
} from '../types/atonix';

interface AgentsPageProps {
  agents: AgentProfile[];
  mcpServers: McpServerConfig[];
  backend: BackendState;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

const CATEGORIES = ['General', 'Coding', 'Research', 'Analysis', 'Support', 'Automation'];
const RULE_PRESETS = [
  'General Assistant',
  'Coding Assistant',
  'Research Assistant',
  'Data Analysis',
  'Technical Support',
  'Strict Instructions',
  'Custom Rules',
];

const DEFAULT_SKILLS_MD = `# Agent Skills

## Core Capabilities
- Analyze user requests clearly and methodically.
- Follow work instructions and configured rules.

## Output Format
- Use structured, concise responses.
`;

export const AgentsPage: React.FC<AgentsPageProps> = ({
  agents,
  mcpServers,
  backend,
  onRefresh,
  onNotify,
}) => {
  const [editing, setEditing] = useState<AgentInput | null>(null);
  const [skillsTab, setSkillsTab] = useState<'edit' | 'preview'>('edit');
  const [runTarget, setRunTarget] = useState<AgentProfile | null>(null);
  const [runPrompt, setRunPrompt] = useState('');
  const [runResult, setRunResult] = useState<AgentExecutionLog | null>(null);
  const [running, setRunning] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<string | null>(null);
  const [logsTarget, setLogsTarget] = useState<AgentProfile | null>(null);
  const [logs, setLogs] = useState<AgentExecutionLog[]>([]);

  const startCreate = () => {
    if (agents.length >= 10) {
      onNotify('Maximum limit of 10 agents reached.', 'error');
      return;
    }
    setEditing({
      name: '',
      logoPath: null,
      description: '',
      category: 'General',
      workInstructions: 'Assist the user accurately while respecting all rules and skills.',
      skillsMd: DEFAULT_SKILLS_MD,
      rulePreset: 'General Assistant',
      customRules: '',
      enabled: true,
      mcpAssociations: [],
    });
  };

  const startEdit = (a: AgentProfile) => {
    setEditing({
      id: a.id,
      name: a.name,
      logoPath: a.logoPath,
      description: a.description,
      category: a.category,
      workInstructions: a.workInstructions,
      skillsMd: a.skillsMd,
      rulePreset: a.rulePreset,
      customRules: a.customRules,
      enabled: a.enabled,
      mcpAssociations: a.mcpAssociations,
    });
  };

  const handlePickLogo = async () => {
    if (!editing) return;
    const selected = await open({
      multiple: false,
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (typeof selected === 'string') {
      const bytes = await readFile(selected);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      setEditing({ ...editing, logoPath: `data:image/png;base64,${btoa(bin)}` });
    }
  };

  const handleImportSkills = async () => {
    if (!editing) return;
    const selected = await open({
      multiple: false,
      filters: [{ name: 'Markdown', extensions: ['md', 'txt'] }],
    });
    if (typeof selected === 'string') {
      const txt = await readTextFile(selected);
      setEditing({ ...editing, skillsMd: txt });
      onNotify('Imported SKILLS.md');
    }
  };

  const handleExportSkills = async () => {
    if (!editing) return;
    const dest = await save({
      defaultPath: `${editing.name || 'agent'}-SKILLS.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (dest) {
      await writeTextFile(dest, editing.skillsMd);
      onNotify('Exported SKILLS.md');
    }
  };

  const toggleMcpAssoc = (srvId: string) => {
    if (!editing) return;
    const exists = editing.mcpAssociations.find((m) => m.mcpServerId === srvId);
    if (exists) {
      setEditing({
        ...editing,
        mcpAssociations: editing.mcpAssociations.filter((m) => m.mcpServerId !== srvId),
      });
    } else {
      const next: AgentMcpAssociation = {
        mcpServerId: srvId,
        enabled: true,
        requireConfirmation: true,
        allowedTools: [],
      };
      setEditing({ ...editing, mcpAssociations: [...editing.mcpAssociations, next] });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await api.saveAgent(editing);
      setEditing(null);
      await onRefresh();
      onNotify('Agent saved');
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const executeRun = async (confirmTools: boolean) => {
    if (!runTarget || !runPrompt.trim()) return;
    setRunning(true);
    setPendingConfirm(null);
    try {
      const res = await api.runAgent(runTarget.id, runPrompt.trim(), confirmTools);
      setRunResult(res);
      await onRefresh();
    } catch (err) {
      const msg = String(err);
      if (msg.includes('CONFIRMATION_REQUIRED:')) {
        setPendingConfirm(msg.replace('CONFIRMATION_REQUIRED:', '').trim());
      } else {
        onNotify(msg, 'error');
      }
    } finally {
      setRunning(false);
    }
  };

  if (editing) {
    return (
      <form onSubmit={handleSave} style={{ display: 'grid', gap: 20 }}>
        <div className="page-header" style={{ marginBottom: 0 }}>
          <div>
            <h1 className="page-title">{editing.id ? 'Edit Agent' : 'Create Agent'}</h1>
            <p className="page-subtitle">Configure identity, work instructions, SKILLS.md, rules, and MCP tools.</p>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Save Agent
            </button>
          </div>
        </div>

        <div className="responsive-grid-2">
          <div className="card" style={{ padding: 26, display: 'grid', gap: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Identity &amp; Rules</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 12,
                  backgroundColor: 'var(--bg-active-row)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  flexShrink: 0,
                }}
              >
                {editing.logoPath ? (
                  <img src={editing.logoPath} alt="Agent" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <Bot size={28} />
                )}
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handlePickLogo}>
                Change Logo
              </button>
            </div>

            <div className="responsive-grid-2">
              <div>
                <label className="field-label">Agent Name</label>
                <input
                  className="input"
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g. Code Reviewer"
                />
              </div>
              <div>
                <label className="field-label">Category</label>
                <select
                  className="select"
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="field-label">Description</label>
              <input
                className="input"
                value={editing.description}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                placeholder="Short summary of this agent's purpose"
              />
            </div>

            <div>
              <label className="field-label">Work Instructions</label>
              <textarea
                className="textarea"
                rows={4}
                value={editing.workInstructions}
                onChange={(e) => setEditing({ ...editing, workInstructions: e.target.value })}
                placeholder="Responsibilities, objectives, approach, and constraints..."
              />
            </div>

            <div className="responsive-grid-2">
              <div>
                <label className="field-label">Rules Preset</label>
                <select
                  className="select"
                  value={editing.rulePreset}
                  onChange={(e) => setEditing({ ...editing, rulePreset: e.target.value })}
                >
                  {RULE_PRESETS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 22 }}>
                <input
                  type="checkbox"
                  checked={editing.enabled}
                  onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })}
                />
                <span style={{ fontWeight: 600 }}>Agent Enabled</span>
              </div>
            </div>

            <div>
              <label className="field-label">Custom Rules</label>
              <textarea
                className="textarea"
                rows={3}
                value={editing.customRules}
                onChange={(e) => setEditing({ ...editing, customRules: e.target.value })}
                placeholder="Additional rules injected into agent execution..."
              />
            </div>
          </div>

          <div style={{ display: 'grid', gap: 20 }}>
            <div className="card" style={{ padding: 26, display: 'grid', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 16 }}>
                  <FileCode2 size={18} />
                  <span>SKILLS.md</span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className={`nav-pill ${skillsTab === 'edit' ? 'active' : ''}`} onClick={() => setSkillsTab('edit')}>
                    Edit
                  </button>
                  <button type="button" className={`nav-pill ${skillsTab === 'preview' ? 'active' : ''}`} onClick={() => setSkillsTab('preview')}>
                    Preview
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleImportSkills} title="Import SKILLS.md">
                    <Upload size={13} />
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportSkills} title="Export SKILLS.md">
                    <Download size={13} />
                  </button>
                </div>
              </div>

              {skillsTab === 'edit' ? (
                <textarea
                  className="textarea"
                  rows={10}
                  style={{ fontFamily: 'monospace', fontSize: 12.5 }}
                  value={editing.skillsMd}
                  onChange={(e) => setEditing({ ...editing, skillsMd: e.target.value })}
                />
              ) : (
                <div
                  style={{
                    minHeight: 210,
                    maxHeight: 280,
                    overflowY: 'auto',
                    padding: 14,
                    borderRadius: 8,
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                    whiteSpace: 'pre-wrap',
                    fontSize: 13.5,
                  }}
                >
                  {editing.skillsMd || 'Empty SKILLS.md'}
                </div>
              )}
            </div>

            <div className="card" style={{ padding: 26, display: 'grid', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 16 }}>
                <Terminal size={18} />
                <span>Assigned MCP Servers ({editing.mcpAssociations.length})</span>
              </div>
              {mcpServers.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  No MCP servers configured yet. Add servers in Settings → MCP Servers.
                </div>
              ) : (
                mcpServers.map((srv) => {
                  const assoc = editing.mcpAssociations.find((m) => m.mcpServerId === srv.id);
                  return (
                    <div
                      key={srv.id}
                      style={{
                        padding: 12,
                        borderRadius: 8,
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: assoc ? 'var(--bg-active-row)' : 'var(--bg-subtle)',
                        display: 'grid',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, cursor: 'pointer' }}>
                          <input type="checkbox" checked={!!assoc} onChange={() => toggleMcpAssoc(srv.id)} />
                          <span>{srv.name}</span>
                        </label>
                        <span className={`status-badge ${srv.status === 'running' ? 'running' : 'stopped'}`}>
                          {srv.status}
                        </span>
                      </div>
                      {(srv.toolDetails?.length ?? 0) > 0 && (
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          Tools: {(srv.toolDetails ?? []).map((t) => `${t.name}${t.description ? ` (${t.description})` : ''}`).join(', ')}
                        </div>
                      )}
                      {assoc && (
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                          <input
                            type="checkbox"
                            checked={assoc.requireConfirmation}
                            onChange={(e) => {
                              setEditing({
                                ...editing,
                                mcpAssociations: editing.mcpAssociations.map((m) =>
                                  m.mcpServerId === srv.id ? { ...m, requireConfirmation: e.target.checked } : m
                                ),
                              });
                            }}
                          />
                          Require confirmation before invoking MCP tools
                        </label>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </form>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Agents ({agents.length} / 10)</h1>
          <p className="page-subtitle">Create custom AI agents with work instructions, SKILLS.md, rules, and MCP tools.</p>
        </div>

        <button className="btn btn-primary" onClick={startCreate} disabled={agents.length >= 10}>
          <Plus size={16} />
          <span>Create Agent</span>
        </button>
      </div>

      {agents.length === 0 ? (
        <div className="card" style={{ padding: 56, textAlign: 'center', color: 'var(--text-secondary)' }}>
          No custom agents created yet. Click "+ Create Agent" to build your first agent (up to 10).
        </div>
      ) : (
        <div className="responsive-grid-3">
          {agents.map((a) => (
            <div key={a.id} className="card" style={{ padding: 22, display: 'grid', gap: 14, alignContent: 'space-between' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 10,
                      backgroundColor: 'var(--bg-active-row)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                      flexShrink: 0,
                    }}
                  >
                    {a.logoPath ? (
                      <img src={a.logoPath} alt={a.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <Bot size={19} />
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 15.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {a.name}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {a.category} • {a.rulePreset}
                    </div>
                  </div>
                </div>
                <span className={`status-badge ${a.status === 'running' || a.status === 'completed' ? 'running' : a.status === 'failed' ? 'error' : 'stopped'}`}>
                  {a.status}
                </span>
              </div>

              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                {a.description || a.workInstructions.slice(0, 90)}
              </div>

              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                MCP: {a.mcpAssociations.filter((m) => m.enabled).length} • Last used: {a.lastUsed ? new Date(a.lastUsed).toLocaleTimeString() : 'Never'}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={!a.enabled || backend.status !== 'running'}
                  onClick={() => {
                    setRunTarget(a);
                    setRunResult(null);
                    setPendingConfirm(null);
                  }}
                >
                  <Play size={13} /> Run
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => startEdit(a)}>
                  <Edit3 size={13} /> Edit
                </button>
                <button
                  className="icon-btn"
                  title="Duplicate Agent"
                  onClick={async () => {
                    try {
                      await api.duplicateAgent(a.id);
                      await onRefresh();
                      onNotify('Agent duplicated');
                    } catch (e) {
                      onNotify(String(e), 'error');
                    }
                  }}
                >
                  <Copy size={15} />
                </button>
                <button
                  className="icon-btn"
                  title="Execution Logs"
                  onClick={async () => {
                    setLogsTarget(a);
                    setLogs(await api.listAgentLogs(a.id, 30));
                  }}
                >
                  <Terminal size={15} />
                </button>
                <button
                  className="icon-btn"
                  title="Delete Agent"
                  onClick={async () => {
                    await api.deleteAgent(a.id);
                    await onRefresh();
                    onNotify('Agent deleted');
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {runTarget && (
        <div className="modal-backdrop" onClick={() => setRunTarget(null)}>
          <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>Run Agent: {runTarget.name}</h3>
              <button className="icon-btn" onClick={() => setRunTarget(null)}><X size={18} /></button>
            </div>
            <div style={{ display: 'grid', gap: 12 }}>
              <textarea
                className="textarea"
                rows={3}
                placeholder="Enter task or prompt for this agent..."
                value={runPrompt}
                onChange={(e) => setRunPrompt(e.target.value)}
              />
              {pendingConfirm && (
                <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-status-warn)', color: 'var(--text-status-warn)', fontSize: 13 }}>
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>MCP Tool Confirmation Required</div>
                  <div>{pendingConfirm}</div>
                  <button className="btn btn-primary btn-sm" style={{ marginTop: 8 }} onClick={() => executeRun(true)}>
                    Confirm &amp; Execute Tool
                  </button>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button className="btn btn-primary" disabled={running || !runPrompt.trim()} onClick={() => executeRun(false)}>
                  <Play size={14} /> {running ? 'Running...' : 'Execute'}
                </button>
              </div>
              {runResult && (
                <div style={{ padding: 14, borderRadius: 10, backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    {runResult.summary} {runResult.toolsUsed.length > 0 && `• Tools: ${runResult.toolsUsed.join(', ')}`}
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{runResult.output}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {logsTarget && (
        <div className="modal-backdrop" onClick={() => setLogsTarget(null)}>
          <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0 }}>{logsTarget.name} — Execution History</h3>
              <button className="icon-btn" onClick={() => setLogsTarget(null)}><X size={18} /></button>
            </div>
            <div style={{ maxHeight: 360, overflowY: 'auto', display: 'grid', gap: 10 }}>
              {logs.length === 0 ? (
                <div style={{ color: 'var(--text-secondary)' }}>No execution logs recorded yet.</div>
              ) : (
                logs.map((l) => (
                  <div key={l.id} style={{ padding: 12, borderRadius: 8, backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)', fontSize: 13 }}>
                    <div style={{ fontWeight: 700 }}>{l.summary} ({new Date(l.timestamp).toLocaleString()})</div>
                    <div style={{ marginTop: 4, whiteSpace: 'pre-wrap', color: 'var(--text-secondary)' }}>{l.output.slice(0, 300)}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
