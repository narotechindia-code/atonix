import React, { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { readFile } from '@tauri-apps/plugin-fs';
import { ArrowDown, ArrowUp, Edit3, FileText, Layers, Play, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { api } from '../api/tauriClient';
import type { AgentProfile, HubAgentLink, HubInput, HubProfile, HubRunRecord, ModelProfile } from '../types/atonix';

interface HubPageProps {
  hubs: HubProfile[];
  agents: AgentProfile[];
  models: ModelProfile[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

const HUB_RULES = ['General', 'Coding', 'Research', 'Analytical', 'Professional', 'Strict', 'Custom'];
const THINKING_LEVELS: HubInput['thinkingLevel'][] = ['low', 'medium', 'high', 'maximum'];
const EXEC_MODES: { id: HubInput['executionMode']; label: string }[] = [
  { id: 'sequential', label: 'Sequential Pipeline' },
  { id: 'parallel', label: 'Parallel + Synthesis' },
  { id: 'specialist_handoff', label: 'Specialist Handoff' },
];

export const HubPage: React.FC<HubPageProps> = ({ hubs, agents, models, onRefresh, onNotify }) => {
  const [editing, setEditing] = useState<HubInput | null>(null);
  const [agentSearch, setAgentSearch] = useState('');
  const [selectedHub, setSelectedHub] = useState<HubProfile | null>(null);
  const [docSearch, setDocSearch] = useState('');
  const [docMatches, setDocMatches] = useState<[string, string][]>([]);
  const [hubPrompt, setHubPrompt] = useState('');
  const [hubOutput, setHubOutput] = useState<{ content: string; agents: string[]; citations: string[] } | null>(null);
  const [runningHub, setRunningHub] = useState(false);
  const [hubRuns, setHubRuns] = useState<HubRunRecord[]>([]);

  const startCreate = () => {
    if (models.length === 0) {
      onNotify('Import at least one GGUF base model in Models first.', 'error');
      return;
    }
    setEditing({
      name: '',
      logoPath: null,
      description: '',
      baseModelId: models[0].id,
      executionMode: 'sequential',
      rulePreset: 'General',
      customRules: '',
      thinkingLevel: 'medium',
      agents: [],
    });
  };

  const startEdit = (h: HubProfile) => {
    setEditing({
      id: h.id,
      name: h.name,
      logoPath: h.logoPath,
      description: h.description,
      baseModelId: h.baseModelId,
      executionMode: h.executionMode,
      rulePreset: h.rulePreset,
      customRules: h.customRules,
      thinkingLevel: h.thinkingLevel,
      agents: h.agents,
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

  const toggleAgentInHub = (ag: AgentProfile) => {
    if (!editing) return;
    const exists = editing.agents.find((a) => a.agentId === ag.id);
    if (exists) {
      setEditing({ ...editing, agents: editing.agents.filter((a) => a.agentId !== ag.id) });
    } else {
      if (editing.agents.length >= 10) {
        onNotify('A Hub supports up to 10 agents.', 'error');
        return;
      }
      const next: HubAgentLink = {
        agentId: ag.id,
        roleName: ag.category || 'Specialist',
        execOrder: editing.agents.length,
        enabled: true,
      };
      setEditing({ ...editing, agents: [...editing.agents, next] });
    }
  };

  const moveAgent = (idx: number, dir: -1 | 1) => {
    if (!editing) return;
    const target = idx + dir;
    if (target < 0 || target >= editing.agents.length) return;
    const copy = [...editing.agents];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setEditing({ ...editing, agents: copy.map((a, i) => ({ ...a, execOrder: i })) });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      const saved = await api.saveHub(editing);
      setEditing(null);
      await onRefresh();
      setSelectedHub(saved);
      onNotify(`Hub '${saved.hubModelId}' saved`);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const handleUploadDoc = async (hubId: string) => {
    const selected = await open({
      multiple: false,
      filters: [{ name: 'Documents', extensions: ['pdf', 'docx', 'txt', 'md'] }],
    });
    if (typeof selected === 'string') {
      try {
        const doc = await api.uploadHubDocument(hubId, selected);
        await onRefresh();
        const updatedList = await api.listHubs();
        setSelectedHub(updatedList.find((x) => x.id === hubId) ?? null);
        onNotify(`Indexed '${doc.fileName}' (${doc.chunkCount} chunks)`);
      } catch (err) {
        onNotify(String(err), 'error');
      }
    }
  };

  if (editing) {
    const filteredAgents = agents.filter(
      (a) =>
        !agentSearch.trim() ||
        a.name.toLowerCase().includes(agentSearch.toLowerCase()) ||
        a.category.toLowerCase().includes(agentSearch.toLowerCase())
    );

    return (
      <form onSubmit={handleSave} style={{ display: 'grid', gap: 20 }}>
        <div className="page-header" style={{ marginBottom: 0 }}>
          <div>
            <h1 className="page-title">{editing.id ? 'Edit Hub' : 'Create New Hub'}</h1>
            <p className="page-subtitle">Compose a virtual AI model from agents, documents, rules, and a base GGUF model.</p>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Hub</button>
          </div>
        </div>

        <div className="responsive-grid-2">
          <div className="card" style={{ padding: 26, display: 'grid', gap: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Hub Identity &amp; Configuration</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: 'var(--bg-active-row)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                {editing.logoPath ? <img src={editing.logoPath} alt="Hub" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Layers size={24} />}
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handlePickLogo}>Change Logo</button>
            </div>

            <div>
              <label className="field-label">Hub Name (creates virtual model atonix/&lt;slug&gt;)</label>
              <input className="input" required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Research Assistant" />
            </div>

            <div>
              <label className="field-label">Description</label>
              <textarea className="textarea" rows={2} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </div>

            <div>
              <label className="field-label">Base GGUF Model</label>
              <select className="select" value={editing.baseModelId} onChange={(e) => setEditing({ ...editing, baseModelId: e.target.value })}>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>{m.displayName} ({m.quantization})</option>
                ))}
              </select>
            </div>

            <div className="responsive-grid-3">
              <div>
                <label className="field-label">Execution Mode</label>
                <select className="select" value={editing.executionMode} onChange={(e) => setEditing({ ...editing, executionMode: e.target.value as HubInput['executionMode'] })}>
                  {EXEC_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </div>
              <div>
                <label className="field-label">Hub Rules</label>
                <select className="select" value={editing.rulePreset} onChange={(e) => setEditing({ ...editing, rulePreset: e.target.value })}>
                  {HUB_RULES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div>
                <label className="field-label">Thinking Preset</label>
                <select className="select" value={editing.thinkingLevel} onChange={(e) => setEditing({ ...editing, thinkingLevel: e.target.value as HubInput['thinkingLevel'] })}>
                  {THINKING_LEVELS.map((t) => <option key={t} value={t}>{t.toUpperCase()}</option>)}
                </select>
              </div>
            </div>

            {(editing.thinkingLevel === 'high' || editing.thinkingLevel === 'maximum') && (
              <div style={{ fontSize: 12.5, padding: '8px 12px', borderRadius: 8, backgroundColor: 'var(--bg-status-warn)', color: 'var(--text-status-warn)' }}>
                Note: High/Maximum presets expand RAG context and multi-agent depth; native chain-of-thought depends on the selected base GGUF model.
              </div>
            )}

            <div>
              <label className="field-label">Additional Hub Instructions (Priority over agent rules)</label>
              <textarea className="textarea" rows={3} value={editing.customRules} onChange={(e) => setEditing({ ...editing, customRules: e.target.value })} />
            </div>
          </div>

          <div className="card" style={{ padding: 26, display: 'grid', gap: 14, alignContent: 'start' }}>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Select &amp; Order Agents ({editing.agents.length} / 10)</div>
            <input className="input" placeholder="Search agents..." value={agentSearch} onChange={(e) => setAgentSearch(e.target.value)} />

            <div style={{ maxHeight: 220, overflowY: 'auto', display: 'grid', gap: 8 }}>
              {filteredAgents.map((ag) => {
                const selected = editing.agents.some((x) => x.agentId === ag.id);
                return (
                  <label key={ag.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: selected ? 'var(--bg-active-row)' : 'var(--bg-subtle)', cursor: 'pointer' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                      <input type="checkbox" checked={selected} onChange={() => toggleAgentInHub(ag)} />
                      <span>{ag.name}</span>
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{ag.category}</span>
                  </label>
                );
              })}
            </div>

            {editing.agents.length > 0 && (
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'grid', gap: 8 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Execution Order &amp; Roles</div>
                {editing.agents.map((link, idx) => {
                  const ag = agents.find((a) => a.id === link.agentId);
                  return (
                    <div key={link.agentId} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 22, fontWeight: 700 }}>{idx + 1}.</span>
                      <span style={{ flex: 1, fontWeight: 600, fontSize: 13 }}>{ag?.name ?? link.agentId}</span>
                      <input
                        className="input"
                        style={{ width: 130, padding: '6px 8px' }}
                        value={link.roleName}
                        onChange={(e) => {
                          const next = editing.agents.map((x, i) => (i === idx ? { ...x, roleName: e.target.value } : x));
                          setEditing({ ...editing, agents: next });
                        }}
                      />
                      <button type="button" className="icon-btn" onClick={() => moveAgent(idx, -1)}><ArrowUp size={14} /></button>
                      <button type="button" className="icon-btn" onClick={() => moveAgent(idx, 1)}><ArrowDown size={14} /></button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </form>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Hub</h1>
          <p className="page-subtitle">Virtual composed AI models combining agents, documents, rules, and GGUF models.</p>
        </div>
        <button className="btn btn-primary" onClick={startCreate}>
          <Plus size={16} />
          <span>Create New Hub</span>
        </button>
      </div>

      {hubs.length === 0 ? (
        <div className="card" style={{ padding: 56, textAlign: 'center', color: 'var(--text-secondary)' }}>
          No Hubs created yet. Click "+ Create New Hub" to compose a virtual model (e.g. <code>atonix/research-assistant</code>).
        </div>
      ) : (
        <div className="responsive-grid-2">
          <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
            {hubs.map((h) => {
              const baseModel = models.find((m) => m.id === h.baseModelId);
              const isSelected = selectedHub?.id === h.id;
              return (
                <div
                  key={h.id}
                  className="card"
                  style={{
                    padding: 20,
                    cursor: 'pointer',
                    backgroundColor: isSelected ? 'var(--bg-active-row)' : 'var(--bg-surface)',
                  }}
                  onClick={async () => {
                    setSelectedHub(h);
                    setHubRuns(await api.listHubRuns(h.id));
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 16 }}>{h.name}</div>
                      <div style={{ fontSize: 12.5, fontFamily: 'monospace', color: 'var(--text-status-ok)' }}>{h.hubModelId}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                        Base: {baseModel?.displayName ?? 'Missing'} • {h.agents.length} agents • {h.documents.length} docs • {h.thinkingLevel}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                      <button className="btn btn-secondary btn-sm" onClick={() => startEdit(h)}><Edit3 size={13} /></button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={async () => {
                          await api.deleteHub(h.id);
                          if (selectedHub?.id === h.id) setSelectedHub(null);
                          await onRefresh();
                          onNotify('Hub deleted');
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {selectedHub ? (
            <div className="card" style={{ padding: 24, display: 'grid', gap: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 17 }}>{selectedHub.name}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    API Model ID: <code>{selectedHub.hubModelId}</code>
                  </div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => handleUploadDoc(selectedHub.id)}>
                  <Upload size={14} /> Upload Document (PDF/DOCX/TXT/MD)
                </button>
              </div>

              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 8 }}>Indexed Documents ({selectedHub.documents.length})</div>
                {selectedHub.documents.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No documents attached yet.</div>
                ) : (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {selectedHub.documents.map((d) => (
                      <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 8, backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)', fontSize: 13 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <FileText size={15} />
                          <div>
                            <div style={{ fontWeight: 600 }}>{d.fileName}</div>
                            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              {d.fileType} • {d.chunkCount} chunks • {d.status}
                            </div>
                          </div>
                        </div>
                        <button
                          className="icon-btn"
                          onClick={async () => {
                            await api.deleteHubDocument(d.id);
                            await onRefresh();
                            const updatedList = await api.listHubs();
                            setSelectedHub(updatedList.find((x) => x.id === selectedHub.id) ?? null);
                          }}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {selectedHub.documents.length > 0 && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <input className="input" placeholder="Search indexed chunks..." value={docSearch} onChange={(e) => setDocSearch(e.target.value)} />
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={async () => setDocMatches(await api.searchHubDocuments(selectedHub.id, docSearch))}
                    >
                      <Search size={14} />
                    </button>
                  </div>
                )}
                {docMatches.length > 0 && (
                  <div style={{ marginTop: 8, display: 'grid', gap: 6, fontSize: 12 }}>
                    {docMatches.map(([fname, chunk], i) => (
                      <div key={i} style={{ padding: 8, borderRadius: 6, backgroundColor: 'var(--bg-subtle)' }}>
                        <strong>{fname}:</strong> {chunk.slice(0, 180)}...
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 14 }}>
                <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 8 }}>Run Hub Inference</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="input" placeholder={`Ask ${selectedHub.hubModelId}...`} value={hubPrompt} onChange={(e) => setHubPrompt(e.target.value)} />
                  <button
                    className="btn btn-primary"
                    disabled={runningHub || !hubPrompt.trim()}
                    onClick={async () => {
                      setRunningHub(true);
                      try {
                        const res = await api.runHubPrompt(selectedHub.id, hubPrompt.trim());
                        setHubOutput(res);
                        setHubRuns(await api.listHubRuns(selectedHub.id));
                      } catch (err) {
                        onNotify(String(err), 'error');
                      } finally {
                        setRunningHub(false);
                      }
                    }}
                  >
                    <Play size={14} /> {runningHub ? 'Running...' : 'Run'}
                  </button>
                </div>
                {hubOutput && (
                  <div style={{ marginTop: 12, padding: 14, borderRadius: 10, backgroundColor: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)', whiteSpace: 'pre-wrap', fontSize: 13.5 }}>
                    {hubOutput.content}
                  </div>
                )}
              </div>

              {hubRuns.length > 0 && (
                <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, fontSize: 12.5 }}>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Recent Hub Runs ({hubRuns.length})</div>
                  {hubRuns.slice(0, 5).map((r) => (
                    <div key={r.id} style={{ padding: '4px 0', color: 'var(--text-secondary)' }}>
                      {new Date(r.timestamp).toLocaleTimeString()} • {r.promptPreview} ({r.durationMs}ms, {r.tokensUsed} tok)
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="card" style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)' }}>
              Select a Hub on the left to manage documents, search RAG chunks, or test multi-agent inference.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
