import React, { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  FolderOpen,
  Globe,
  Palette,
  Plus,
  Search,
  Sparkles,
  Upload,
  User,
} from 'lucide-react';
import { api } from '../api/tauriClient';
import logoPng from '../assets/logo.png';
import type {
  AppSettings,
  HfDownloadProgressEvent,
  HuggingFaceModelInfo,
  ModelProfile,
  UserAccountProfile,
} from '../types/atonix';

interface OnboardingWizardProps {
  initialProfile: UserAccountProfile | null;
  initialSettings: AppSettings;
  models: ModelProfile[];
  onSaveProfile: (profile: UserAccountProfile) => Promise<void>;
  onModelsUpdated: () => Promise<void>;
  onPreviewSettings: (next: AppSettings) => void;
  onComplete: (finalSettings: AppSettings) => Promise<void>;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

const EMPTY_PROFILE: UserAccountProfile = {
  id: 'default',
  name: '',
  avatarDataUrl: null,
  dateOfBirth: '',
  nation: '',
  state: '',
  languages: '',
  occupation: '',
  timezone: '',
  bio: '',
  responseStyle: 'Balanced & Clear',
  updatedAt: '',
};

const ACCENT_PRESETS = [
  { name: 'ATONIX Green', hex: '#5ed321' },
  { name: 'Emerald', hex: '#10b981' },
  { name: 'Ocean Blue', hex: '#2563eb' },
  { name: 'Amber', hex: '#d97706' },
  { name: 'Slate', hex: '#475569' },
];

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  initialProfile,
  initialSettings,
  models,
  onSaveProfile,
  onModelsUpdated,
  onPreviewSettings,
  onComplete,
  onNotify,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [profile, setProfile] = useState<UserAccountProfile>(initialProfile ?? EMPTY_PROFILE);
  const [settingsDraft, setSettingsDraft] = useState<AppSettings>(initialSettings);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Step 2: Hugging Face quick search & download
  const [hfQuery, setHfQuery] = useState('');
  const [hfModels, setHfModels] = useState<HuggingFaceModelInfo[]>([]);
  const [hfLoading, setHfLoading] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [hfProgress, setHfProgress] = useState<HfDownloadProgressEvent | null>(null);

  useEffect(() => {
    const unlisten = listen<HfDownloadProgressEvent>('hf-download-progress', (ev) => {
      setHfProgress(ev.payload);
      if (ev.payload.done) {
        setDownloadingKey(null);
        if (ev.payload.error) {
          onNotify(ev.payload.error, 'error');
        } else if (ev.payload.savedPath) {
          onNotify(`Downloaded & imported ${ev.payload.filename}`);
          void onModelsUpdated();
        }
      }
    });
    return () => {
      unlisten.then((u) => u());
    };
  }, [onModelsUpdated, onNotify]);

  useEffect(() => {
    if (step !== 2) return;
    const timer = setTimeout(() => {
      setHfLoading(true);
      api
        .searchHuggingFaceModels(hfQuery)
        .then((res) => setHfModels(res.slice(0, 6)))
        .catch(() => {})
        .finally(() => setHfLoading(false));
    }, 300);
    return () => clearTimeout(timer);
  }, [step, hfQuery]);

  // Auto-select first model as default when models arrive
  useEffect(() => {
    if (models.length > 0 && !settingsDraft.defaultModelId) {
      setSettingsDraft((prev) => ({ ...prev, defaultModelId: models[0].id }));
    }
  }, [models, settingsDraft.defaultModelId]);

  const handleDpUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProfile((p) => ({ ...p, avatarDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleStep1Next = async (e: React.FormEvent) => {
    e.preventDefault();
    setStepError(null);
    if (
      !profile.name.trim() ||
      !profile.dateOfBirth.trim() ||
      !profile.nation.trim() ||
      !profile.state.trim() ||
      !profile.languages.trim() ||
      !profile.occupation.trim()
    ) {
      setStepError('Please complete all required profile fields (Name, DOB, Nation, State, Languages, Occupation).');
      return;
    }
    setBusy(true);
    try {
      await onSaveProfile({
        ...profile,
        id: 'default',
        updatedAt: new Date().toISOString(),
      });
      setStep(2);
    } catch (err) {
      setStepError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePickModelDir = async () => {
    const dir = await open({ directory: true, multiple: false, title: 'Select Default Model Folder' });
    if (typeof dir === 'string') {
      const next = { ...settingsDraft, defaultModelDir: dir };
      setSettingsDraft(next);
      setStepError(null);
    }
  };

  const handleImportGguf = async () => {
    const file = await open({
      multiple: false,
      filters: [{ name: 'GGUF Model', extensions: ['gguf'] }],
    });
    if (typeof file === 'string') {
      setBusy(true);
      try {
        await api.importModelFile(file);
        await onModelsUpdated();
        setStepError(null);
        onNotify('GGUF model imported');
      } catch (err) {
        onNotify(String(err), 'error');
      } finally {
        setBusy(false);
      }
    }
  };

  const handleScanFolder = async () => {
    const dir = await open({ directory: true, multiple: false, title: 'Scan Folder for GGUF Models' });
    if (typeof dir === 'string') {
      setBusy(true);
      try {
        const added = await api.scanModelDirectory(dir);
        await onModelsUpdated();
        if (!settingsDraft.defaultModelDir) {
          setSettingsDraft((prev) => ({ ...prev, defaultModelDir: dir }));
        }
        setStepError(null);
        onNotify(`Imported ${added.length} model(s) from folder`);
      } catch (err) {
        onNotify(String(err), 'error');
      } finally {
        setBusy(false);
      }
    }
  };

  const handleDownloadHf = async (repoId: string, filename: string) => {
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
      await api.downloadHuggingFaceModel(repoId, filename, settingsDraft.defaultModelDir || null);
      await onModelsUpdated();
    } catch (err) {
      setDownloadingKey(null);
      onNotify(String(err), 'error');
    }
  };

  const handleStep2Next = () => {
    setStepError(null);
    if (!settingsDraft.defaultModelDir.trim()) {
      setStepError('Please select a Default Model Directory before continuing.');
      return;
    }
    if (models.length === 0) {
      setStepError('Please import or download at least one .gguf model before continuing.');
      return;
    }
    setStep(3);
  };

  const updateAppearance = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    const next = { ...settingsDraft, [key]: val };
    setSettingsDraft(next);
    onPreviewSettings(next);
  };

  const handleFinish = async () => {
    setBusy(true);
    setStepError(null);
    try {
      await onComplete({
        ...settingsDraft,
        onboardingCompleted: true,
      });
    } catch (err) {
      setStepError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const stepsMeta = [
    { id: 1 as const, label: '1. User Profile', icon: <User size={15} /> },
    { id: 2 as const, label: '2. Models Setup', icon: <FolderOpen size={15} /> },
    { id: 3 as const, label: '3. Appearance', icon: <Palette size={15} /> },
  ];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 180,
        backgroundColor: 'var(--bg-page)',
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '32px 24px 48px',
      }}
    >
      <div style={{ width: 'min(940px, 96vw)', display: 'grid', gap: 24 }}>
        {/* Header & Stepper */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img src={logoPng} alt="ATONIX" style={{ width: 38, height: 38, borderRadius: 9, objectFit: 'contain' }} />
            <div>
              <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em' }}>
                Welcome to ATONIX
              </h1>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                Complete this one-time setup to personalize your local AI workspace.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {stepsMeta.map((s) => {
              const isDone = step > s.id;
              const isCurrent = step === s.id;
              return (
                <div
                  key={s.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 14px',
                    borderRadius: 999,
                    fontSize: 12.5,
                    fontWeight: 700,
                    border: isCurrent
                      ? '1px solid var(--accent)'
                      : '1px solid var(--border-subtle)',
                    backgroundColor: isCurrent || isDone ? 'var(--bg-active-pill)' : 'var(--bg-surface)',
                    color: isCurrent || isDone ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {isDone ? <Check size={14} style={{ color: 'var(--accent)' }} /> : s.icon}
                  <span>{s.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Main Card */}
        <div className="card" style={{ padding: '28px 32px', display: 'grid', gap: 20 }}>
          {stepError && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'rgba(220, 38, 38, 0.08)',
                border: '1px solid rgba(220, 38, 38, 0.25)',
                color: 'var(--danger)',
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              {stepError}
            </div>
          )}

          {/* STEP 1: USER ACCOUNT PROFILE */}
          {step === 1 && (
            <form onSubmit={handleStep1Next} style={{ display: 'grid', gap: 20 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Set Up Your User Profile</h2>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                  Your profile is stored locally on your PC and automatically shared with ATONIX Memory &amp; Chat.
                </p>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 16,
                  padding: '14px 18px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-subtle)',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div
                    style={{
                      width: 60,
                      height: 60,
                      borderRadius: '999px',
                      overflow: 'hidden',
                      border: '2px solid var(--border-subtle)',
                      backgroundColor: 'var(--bg-surface)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {profile.avatarDataUrl ? (
                      <img src={profile.avatarDataUrl} alt="DP" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <User size={24} style={{ color: 'var(--text-secondary)' }} />
                    )}
                  </div>
                  <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> Upload DP (Optional)
                    <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleDpUpload} />
                  </label>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setGoogleError('Your IP Is Blocked')}
                  >
                    <Globe size={14} /> Sign in with Google
                  </button>
                  {googleError && (
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--danger)' }}>{googleError}</span>
                  )}
                </div>
              </div>

              <div className="responsive-grid-2" style={{ gap: 16 }}>
                <div>
                  <label className="field-label">Full Name *</label>
                  <input
                    className="input"
                    value={profile.name}
                    onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Azad Bharatiyan"
                  />
                </div>
                <div>
                  <label className="field-label">Date of Birth *</label>
                  <input
                    type="date"
                    className="input"
                    value={profile.dateOfBirth}
                    onChange={(e) => setProfile((p) => ({ ...p, dateOfBirth: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="field-label">Nation *</label>
                  <input
                    className="input"
                    value={profile.nation}
                    onChange={(e) => setProfile((p) => ({ ...p, nation: e.target.value }))}
                    placeholder="e.g. India"
                  />
                </div>
                <div>
                  <label className="field-label">State / Region *</label>
                  <input
                    className="input"
                    value={profile.state}
                    onChange={(e) => setProfile((p) => ({ ...p, state: e.target.value }))}
                    placeholder="e.g. Maharashtra"
                  />
                </div>
                <div>
                  <label className="field-label">Languages *</label>
                  <input
                    className="input"
                    value={profile.languages}
                    onChange={(e) => setProfile((p) => ({ ...p, languages: e.target.value }))}
                    placeholder="e.g. English, Hindi"
                  />
                </div>
                <div>
                  <label className="field-label">Occupation / Role *</label>
                  <input
                    className="input"
                    value={profile.occupation}
                    onChange={(e) => setProfile((p) => ({ ...p, occupation: e.target.value }))}
                    placeholder="e.g. Software Engineer"
                  />
                </div>
                <div>
                  <label className="field-label">Timezone</label>
                  <input
                    className="input"
                    value={profile.timezone}
                    onChange={(e) => setProfile((p) => ({ ...p, timezone: e.target.value }))}
                    placeholder="e.g. Asia/Kolkata (IST)"
                  />
                </div>
                <div>
                  <label className="field-label">Preferred AI Response Style</label>
                  <select
                    className="select"
                    value={profile.responseStyle}
                    onChange={(e) => setProfile((p) => ({ ...p, responseStyle: e.target.value }))}
                  >
                    <option value="Balanced & Clear">Balanced &amp; Clear</option>
                    <option value="Concise & Direct">Concise &amp; Direct</option>
                    <option value="Detailed & Technical">Detailed &amp; Technical</option>
                    <option value="Friendly & Conversational">Friendly &amp; Conversational</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="field-label">Personal Bio &amp; Preferences (Optional)</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={profile.bio}
                  onChange={(e) => setProfile((p) => ({ ...p, bio: e.target.value }))}
                  placeholder="Optional context for better AI memory and replies..."
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? 'Saving...' : 'Continue to Models'} <ArrowRight size={15} />
                </button>
              </div>
            </form>
          )}

          {/* STEP 2: MODELS SETUP */}
          {step === 2 && (
            <div style={{ display: 'grid', gap: 18 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Configure Models &amp; Storage</h2>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                  Choose your default GGUF storage folder and import or download your first local model.
                </p>
              </div>

              <div>
                <label className="field-label">Default Model Directory *</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="input"
                    value={settingsDraft.defaultModelDir}
                    onChange={(e) => setSettingsDraft((p) => ({ ...p, defaultModelDir: e.target.value }))}
                    placeholder="Select folder for your GGUF models..."
                  />
                  <button type="button" className="btn btn-secondary" onClick={handlePickModelDir}>
                    <FolderOpen size={15} /> Browse
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleImportGguf} disabled={busy}>
                  <Plus size={14} /> Import .gguf File
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleScanFolder} disabled={busy}>
                  <FolderOpen size={14} /> Scan Folder
                </button>
              </div>

              {models.length > 0 && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <label className="field-label" style={{ margin: 0 }}>
                    Imported Models ({models.length}) — Select Default Model
                  </label>
                  <div style={{ display: 'grid', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
                    {models.map((m) => (
                      <label
                        key={m.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '8px 12px',
                          borderRadius: 'var(--radius-sm)',
                          border:
                            settingsDraft.defaultModelId === m.id
                              ? '1px solid var(--accent)'
                              : '1px solid var(--border-subtle)',
                          backgroundColor:
                            settingsDraft.defaultModelId === m.id ? 'var(--bg-active-pill)' : 'var(--bg-subtle)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                          <input
                            type="radio"
                            name="onboarding-default-model"
                            checked={settingsDraft.defaultModelId === m.id}
                            onChange={() => setSettingsDraft((p) => ({ ...p, defaultModelId: m.id }))}
                            style={{ accentColor: 'var(--accent)' }}
                          />
                          <span style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {m.displayName}
                          </span>
                        </div>
                        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', flexShrink: 0 }}>
                          {m.quantization} · {(m.fileSizeBytes / (1024 * 1024 * 1024)).toFixed(1)} GB
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Quick Hugging Face GGUF Search */}
              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 14,
                  display: 'grid',
                  gap: 10,
                }}
              >
                <label className="field-label" style={{ margin: 0 }}>
                  Or Search &amp; Download from Hugging Face
                </label>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={15}
                    style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
                  />
                  <input
                    className="input"
                    style={{ paddingLeft: 36 }}
                    placeholder="Search GGUF models (e.g. Qwen2.5-1.5B, Llama-3.2-1B)..."
                    value={hfQuery}
                    onChange={(e) => setHfQuery(e.target.value)}
                  />
                </div>

                {hfProgress && !hfProgress.done && (
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--accent)',
                      backgroundColor: 'var(--bg-active-pill)',
                      fontSize: 12.5,
                      fontWeight: 600,
                    }}
                  >
                    Downloading {hfProgress.filename}...{' '}
                    {hfProgress.totalBytes
                      ? `${Math.round((hfProgress.downloadedBytes / hfProgress.totalBytes) * 100)}%`
                      : `${(hfProgress.downloadedBytes / (1024 * 1024)).toFixed(1)} MB`}
                  </div>
                )}

                <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {hfLoading && <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>Searching Hugging Face...</div>}
                  {hfModels.map((repo) => (
                    <div
                      key={repo.id}
                      style={{
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-sm)',
                        padding: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                        flexShrink: 0,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                        <strong>{repo.id}</strong>
                        <span style={{ color: 'var(--text-secondary)' }}>{repo.downloads.toLocaleString()} dl</span>
                      </div>
                      {repo.ggufFiles.slice(0, 4).map((f) => {
                        const key = `${repo.id}/${f.rfilename}`;
                        const isBusy = downloadingKey === key;
                        return (
                          <div
                            key={f.rfilename}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 8,
                              padding: '5px 8px',
                              borderRadius: 6,
                              backgroundColor: 'var(--bg-subtle)',
                            }}
                          >
                            <span style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                              {f.rfilename}
                            </span>
                            <button
                              type="button"
                              className="btn btn-primary btn-xs"
                              disabled={downloadingKey !== null}
                              onClick={() => void handleDownloadHf(repo.id, f.rfilename)}
                            >
                              <Download size={12} /> {isBusy ? 'Downloading...' : 'Download'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <button type="button" className="btn btn-secondary" onClick={() => { setStepError(null); setStep(1); }}>
                  <ArrowLeft size={15} /> Back
                </button>
                <button type="button" className="btn btn-primary" onClick={handleStep2Next}>
                  Continue to Appearance <ArrowRight size={15} />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: APPEARANCE & FINISH */}
          {step === 3 && (
            <div style={{ display: 'grid', gap: 20 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Customize Appearance</h2>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                  Changes preview live. You can adjust any of these later in Settings → Appearance.
                </p>
              </div>

              <div className="responsive-grid-2" style={{ gap: 16 }}>
                <div>
                  <label className="field-label">Theme</label>
                  <select
                    className="select"
                    value={settingsDraft.theme}
                    onChange={(e) => updateAppearance('theme', e.target.value as 'light' | 'dark')}
                  >
                    <option value="light">Light (Minimal White)</option>
                    <option value="dark">Dark</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Layout Density</label>
                  <select
                    className="select"
                    value={settingsDraft.density}
                    onChange={(e) => updateAppearance('density', e.target.value as 'comfortable' | 'compact')}
                  >
                    <option value="comfortable">Comfortable</option>
                    <option value="compact">Compact</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="field-label">Accent Color</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  {ACCENT_PRESETS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      className={`btn btn-sm ${settingsDraft.accentColor.toLowerCase() === c.hex ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => updateAppearance('accentColor', c.hex)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      <span style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: c.hex, border: '1px solid rgba(0,0,0,0.15)' }} />
                      <span>{c.name}</span>
                    </button>
                  ))}
                  <input
                    type="color"
                    value={settingsDraft.accentColor}
                    onChange={(e) => updateAppearance('accentColor', e.target.value)}
                    title="Custom Accent Color"
                    style={{ width: 38, height: 34, padding: 2, border: '1px solid var(--border-subtle)', borderRadius: 6, cursor: 'pointer', background: 'transparent' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Subtle UI Animations</div>
                  <div className="field-help">Smooth transitions for tabs, cards, and modals</div>
                </div>
                <button
                  type="button"
                  className={`toggle ${settingsDraft.animationsEnabled ? 'checked' : ''}`}
                  onClick={() => updateAppearance('animationsEnabled', !settingsDraft.animationsEnabled)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Show Top Hardware Telemetry Strip</div>
                  <div className="field-help">Display live GPU, CPU, and VRAM summary bar beneath the header</div>
                </div>
                <button
                  type="button"
                  className={`toggle ${settingsDraft.showTelemetryStrip ? 'checked' : ''}`}
                  onClick={() => updateAppearance('showTelemetryStrip', !settingsDraft.showTelemetryStrip)}
                >
                  <span className="toggle-thumb" />
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => { setStepError(null); setStep(2); }}>
                  <ArrowLeft size={15} /> Back
                </button>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleFinish()}>
                  <Sparkles size={15} /> {busy ? 'Finishing Setup...' : 'Enter ATONIX'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
