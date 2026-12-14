import React, { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { readFile } from '@tauri-apps/plugin-fs';
import { ArrowLeft, Box, Plus, X } from 'lucide-react';
import type { ModelProfile } from '../types/atonix';

interface EditModelPageProps {
  model: ModelProfile;
  onBack: () => void;
  onSave: (update: Partial<ModelProfile> & { id: string }) => Promise<void>;
}

const CATEGORIES = ['General', 'Coding', 'Reasoning', 'Chat', 'Vision', 'Embedding'];

export const EditModelPage: React.FC<EditModelPageProps> = ({ model, onBack, onSave }) => {
  const [displayName, setDisplayName] = useState(model.displayName);
  const [description, setDescription] = useState(model.description);
  const [category, setCategory] = useState(model.category || 'General');
  const [modelKind, setModelKind] = useState(model.modelKind || 'text_to_text');
  const [tags, setTags] = useState<string[]>(model.tags);
  const [newTag, setNewTag] = useState('');
  const [logoPath, setLogoPath] = useState<string | null>(model.logoPath);
  const [defaultContextWindow, setDefaultContextWindow] = useState(model.defaultContextWindow);
  const [defaultGpuLayers, setDefaultGpuLayers] = useState(model.defaultGpuLayers);
  const [defaultThreads, setDefaultThreads] = useState(model.defaultThreads);
  const [defaultTemperature, setDefaultTemperature] = useState(model.defaultTemperature);
  const [defaultTopP, setDefaultTopP] = useState(model.defaultTopP);
  const [defaultMaxTokens, setDefaultMaxTokens] = useState(model.defaultMaxTokens);
  const [saving, setSaving] = useState(false);

  const handleChangeLogo = async () => {
    const selected = await open({
      multiple: false,
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (typeof selected === 'string') {
      const bytes = await readFile(selected);
      const ext = selected.split('.').pop()?.toLowerCase() || 'png';
      const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      setLogoPath(`data:${mime};base64,${btoa(binary)}`);
    }
  };

  const handleAddTag = () => {
    const t = newTag.trim().toLowerCase();
    if (t && !tags.includes(t)) {
      setTags([...tags, t]);
    }
    setNewTag('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        id: model.id,
        displayName,
        description,
        category,
        tags,
        logoPath,
        defaultContextWindow: Number(defaultContextWindow),
        defaultGpuLayers: Number(defaultGpuLayers),
        defaultThreads: Number(defaultThreads),
        defaultTemperature: Number(defaultTemperature),
        defaultTopP: Number(defaultTopP),
        defaultMaxTokens: Number(defaultMaxTokens),
        modelKind,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <button
        type="button"
        onClick={onBack}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          background: 'none',
          border: 'none',
          color: 'var(--text-secondary)',
          cursor: 'pointer',
          padding: 0,
          marginBottom: 10,
          fontSize: 13.5,
        }}
      >
        <ArrowLeft size={15} />
        <span>Models / Edit Model</span>
      </button>

      <div className="page-header">
        <div>
          <h1 className="page-title">Edit Model</h1>
          <p className="page-subtitle">Update the model details, profile and runtime settings.</p>
        </div>
      </div>

      <div className="card" style={{ padding: 28 }}>
        <div className="edit-model-layout">
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 170,
                height: 170,
                borderRadius: 18,
                backgroundColor: 'var(--bg-active-row)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              {logoPath ? (
                <img src={logoPath} alt={displayName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <Box size={64} strokeWidth={1.6} />
              )}
            </div>

            <button type="button" className="btn btn-secondary btn-sm" onClick={handleChangeLogo}>
              Change Logo
            </button>
            {logoPath && (
              <button
                type="button"
                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: 12, cursor: 'pointer' }}
                onClick={() => setLogoPath(null)}
              >
                Reset Logo
              </button>
            )}
          </div>

          <div style={{ display: 'grid', gap: 18 }}>
            <div>
              <label className="field-label">Model Name</label>
              <input
                className="input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
              <div className="field-help">Source file: {model.fileName} (never renamed or modified)</div>
            </div>

            <div>
              <label className="field-label">Description</label>
              <textarea
                className="textarea"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="responsive-grid-2">
              <div>
                <label className="field-label">Model Type</label>
                <select className="select" value={modelKind} onChange={(e) => setModelKind(e.target.value)}>
                  <option value="text_to_text">Text to Text</option>
                  <option value="img_to_text">Img to Text (Vision / mmproj)</option>
                  <option value="txt_to_image">Txt to Image (Image Generator)</option>
                </select>
              </div>
              <div>
                <label className="field-label">Category</label>
                <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label">Tags</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                  {tags.map((t) => (
                    <span
                      key={t}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '4px 10px',
                        borderRadius: 999,
                        backgroundColor: 'var(--bg-active-pill)',
                        color: 'var(--text-status-ok)',
                        fontSize: 12.5,
                        fontWeight: 600,
                      }}
                    >
                      <span>{t}</span>
                      <button
                        type="button"
                        onClick={() => setTags(tags.filter((x) => x !== t))}
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', display: 'flex' }}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    placeholder="Add tag..."
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                  />
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddTag}>
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 12 }}>Default Runtime & Generation Settings</div>
              <div className="responsive-grid-3">
                <div>
                  <label className="field-label">Context Window</label>
                  <input
                    type="number"
                    className="input"
                    min={256}
                    max={model.contextLength || 131072}
                    value={defaultContextWindow}
                    onChange={(e) => setDefaultContextWindow(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="field-label">GPU Layers (-ngl)</label>
                  <input
                    type="number"
                    className="input"
                    min={0}
                    max={999}
                    value={defaultGpuLayers}
                    onChange={(e) => setDefaultGpuLayers(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="field-label">CPU Threads</label>
                  <input
                    type="number"
                    className="input"
                    min={1}
                    max={128}
                    value={defaultThreads}
                    onChange={(e) => setDefaultThreads(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="field-label">Temperature</label>
                  <input
                    type="number"
                    step="0.05"
                    className="input"
                    min={0}
                    max={2}
                    value={defaultTemperature}
                    onChange={(e) => setDefaultTemperature(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="field-label">Top-P</label>
                  <input
                    type="number"
                    step="0.05"
                    className="input"
                    min={0}
                    max={1}
                    value={defaultTopP}
                    onChange={(e) => setDefaultTopP(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="field-label">Max Output Tokens</label>
                  <input
                    type="number"
                    className="input"
                    min={1}
                    max={65536}
                    value={defaultMaxTokens}
                    onChange={(e) => setDefaultMaxTokens(Number(e.target.value))}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--border-subtle)' }}>
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </form>
  );
};
