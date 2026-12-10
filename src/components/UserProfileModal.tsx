import React, { useState } from 'react';
import { Globe, Upload, User, X } from 'lucide-react';
import type { UserAccountProfile } from '../types/atonix';

interface UserProfileModalProps {
  profile: UserAccountProfile | null;
  onClose: () => void;
  onSave: (profile: UserAccountProfile) => Promise<void>;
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

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  profile,
  onClose,
  onSave,
}) => {
  const [form, setForm] = useState<UserAccountProfile>(profile ?? EMPTY_PROFILE);
  const [saving, setSaving] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  const handleDpUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, avatarDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        ...form,
        id: 'default',
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{
          width: 'min(72vw, 1020px)',
          maxWidth: '94vw',
          maxHeight: '88vh',
          overflowY: 'auto',
          padding: '28px 32px',
          display: 'grid',
          gap: 22,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: 'var(--text-primary)' }}>
              User Account Profile
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 13.5, color: 'var(--text-secondary)' }}>
              Stored locally and automatically synced with ATONIX Memory &amp; Chat for personalized outputs.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave} style={{ display: 'grid', gap: 22 }}>
          {/* Avatar + Google Login Card */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              padding: '16px 20px',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-subtle)',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: '999px',
                  overflow: 'hidden',
                  border: '2px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {form.avatarDataUrl ? (
                  <img
                    src={form.avatarDataUrl}
                    alt="Profile DP"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  <User size={28} style={{ color: 'var(--text-secondary)' }} />
                )}
              </div>
              <div style={{ display: 'grid', gap: 6 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {form.name.trim() || 'Local ATONIX Account'}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> Change DP
                    <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleDpUpload} />
                  </label>
                  {form.avatarDataUrl && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setForm((p) => ({ ...p, avatarDataUrl: null }))}
                    >
                      Remove Photo
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setGoogleError('Your IP Is Blocked')}
                style={{ fontWeight: 600 }}
              >
                <Globe size={15} /> Sign in with Google
              </button>
              {googleError && (
                <span
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: 'var(--danger)',
                    padding: '3px 8px',
                    borderRadius: 6,
                    backgroundColor: 'rgba(220, 38, 38, 0.08)',
                  }}
                >
                  {googleError}
                </span>
              )}
            </div>
          </div>

          {/* Profile Fields Grid */}
          <div className="responsive-grid-2" style={{ gap: 18 }}>
            <div>
              <label className="field-label">Full Name</label>
              <input
                className="input"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Azad Bharatiyan"
              />
            </div>

            <div>
              <label className="field-label">Date of Birth</label>
              <input
                type="date"
                className="input"
                value={form.dateOfBirth}
                onChange={(e) => setForm((p) => ({ ...p, dateOfBirth: e.target.value }))}
              />
            </div>

            <div>
              <label className="field-label">Nation</label>
              <input
                className="input"
                value={form.nation}
                onChange={(e) => setForm((p) => ({ ...p, nation: e.target.value }))}
                placeholder="e.g. India"
              />
            </div>

            <div>
              <label className="field-label">State / Region</label>
              <input
                className="input"
                value={form.state}
                onChange={(e) => setForm((p) => ({ ...p, state: e.target.value }))}
                placeholder="e.g. Maharashtra"
              />
            </div>

            <div>
              <label className="field-label">Languages</label>
              <input
                className="input"
                value={form.languages}
                onChange={(e) => setForm((p) => ({ ...p, languages: e.target.value }))}
                placeholder="e.g. English, Hindi"
              />
            </div>

            <div>
              <label className="field-label">Occupation / Role</label>
              <input
                className="input"
                value={form.occupation}
                onChange={(e) => setForm((p) => ({ ...p, occupation: e.target.value }))}
                placeholder="e.g. Software Engineer"
              />
            </div>

            <div>
              <label className="field-label">Timezone</label>
              <input
                className="input"
                value={form.timezone}
                onChange={(e) => setForm((p) => ({ ...p, timezone: e.target.value }))}
                placeholder="e.g. Asia/Kolkata (IST)"
              />
            </div>

            <div>
              <label className="field-label">Preferred AI Response Style</label>
              <select
                className="select"
                value={form.responseStyle}
                onChange={(e) => setForm((p) => ({ ...p, responseStyle: e.target.value }))}
              >
                <option value="Balanced & Clear">Balanced &amp; Clear</option>
                <option value="Concise & Direct">Concise &amp; Direct</option>
                <option value="Detailed & Technical">Detailed &amp; Technical</option>
                <option value="Friendly & Conversational">Friendly &amp; Conversational</option>
              </select>
            </div>
          </div>

          <div>
            <label className="field-label">Personal Bio &amp; Preferences</label>
            <textarea
              className="textarea"
              rows={4}
              value={form.bio}
              onChange={(e) => setForm((p) => ({ ...p, bio: e.target.value }))}
              placeholder="Optional context about your work, interests, or how you want ATONIX to respond..."
            />
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 10,
              paddingTop: 12,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
