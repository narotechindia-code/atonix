import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  Hand,
  Home,
  Play,
  Plus,
  RotateCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { api } from '../api/tauriClient';
import type { BrowserDomSnapshot, BrowserState } from '../types/atonix';
import { AtonixLogoLoader } from './AtonixLogoLoader';

interface BrowserArtifactPanelProps {
  open: boolean;
  isActiveTab: boolean;
  browserState: BrowserState;
  width: number;
  onResizeWidth: (w: number) => void;
  onClose: () => void;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
  onDomSnapshot?: (snap: BrowserDomSnapshot) => void;
}

export const BrowserArtifactPanel: React.FC<BrowserArtifactPanelProps> = ({
  open,
  isActiveTab,
  browserState,
  width,
  onResizeWidth,
  onClose,
  onNotify,
  onDomSnapshot,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [addressInput, setAddressInput] = useState(browserState.url || 'https://duckduckgo.com');
  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [domInfo, setDomInfo] = useState<BrowserDomSnapshot | null>(null);

  useEffect(() => {
    if (browserState.url) {
      setAddressInput(browserState.url);
    }
  }, [browserState.url]);

  // Sync native Microsoft WebView2 child bounds with this viewport container
  // and temporarily hide native HWND whenever a modal-backdrop is open so popups never go behind the browser
  useEffect(() => {
    const syncBounds = () => {
      const hasModalOpen = document.querySelector('.modal-backdrop') !== null;
      if (!open || !isActiveTab || hasModalOpen || !viewportRef.current) {
        void api.browserSetBounds(0, 0, 100, 100, false).catch(() => {});
        return;
      }
      const rect = viewportRef.current.getBoundingClientRect();
      const maxAvailW = Math.max(120, Math.floor(window.innerWidth - rect.left));
      const clampedW = Math.min(Math.floor(rect.width), maxAvailW);
      if (clampedW >= 80 && rect.height >= 80) {
        void api
          .browserSetBounds(rect.left, rect.top, clampedW, rect.height, true)
          .catch(() => {});
      }
    };

    if (open && isActiveTab && viewportRef.current) {
      const rect = viewportRef.current.getBoundingClientRect();
      void api
        .browserOpen(
          Math.max(0, rect.left),
          Math.max(0, rect.top),
          Math.max(240, rect.width),
          Math.max(240, rect.height),
          browserState.url || undefined
        )
        .then(() => {
          requestAnimationFrame(syncBounds);
          setTimeout(syncBounds, 180);
        })
        .catch((e) => onNotify(`Browser open failed: ${String(e)}`, 'error'));
    } else {
      void api.browserSetBounds(0, 0, 100, 100, false).catch(() => {});
    }

    const observer = new ResizeObserver(syncBounds);
    if (viewportRef.current) {
      observer.observe(viewportRef.current);
    }
    const modalObserver = new MutationObserver(syncBounds);
    modalObserver.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', syncBounds);
    return () => {
      observer.disconnect();
      modalObserver.disconnect();
      window.removeEventListener('resize', syncBounds);
    };
  }, [open, isActiveTab, width]);

  useEffect(() => {
    return () => {
      void api.browserSetBounds(0, 0, 100, 100, false).catch(() => {});
    };
  }, []);

  if (!open) return null;

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;
    const onMove = (mv: MouseEvent) => {
      const delta = startX - mv.clientX;
      const maxW = Math.max(360, window.innerWidth - 380);
      onResizeWidth(Math.max(300, Math.min(maxW, startWidth + delta)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleGo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.browserNavigate(addressInput);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const handleInspect = async () => {
    try {
      const snap = await api.browserInspectDom();
      setDomInfo(snap);
      onDomSnapshot?.(snap);
      onNotify(`Inspected ${snap.elements.length} interactive elements on ${snap.title || snap.url}`);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const handleScreenshot = async () => {
    try {
      const dataUrl = await api.browserCaptureScreenshot();
      setScreenshotUrl(dataUrl);
      onNotify('Captured live WebView2 screenshot');
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const controlLabel =
    browserState.controlMode === 'ai_controlling'
      ? 'AI Controlling'
      : browserState.controlMode === 'user_controlling'
      ? 'User Controlling'
      : browserState.controlMode === 'waiting_for_approval'
      ? 'Waiting for Approval'
      : browserState.controlMode === 'navigating'
      ? 'Navigating'
      : browserState.controlMode === 'error'
      ? 'Browser Error'
      : 'Browser Ready';

  return (
    <aside className="browser-artifact-pane" style={{ width }}>
      <div className="browser-resizer" onMouseDown={startResize} title="Drag to resize browser" />
      <div className="browser-toolbar-top">
        <div className="browser-title-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {browserState.loading ? (
              <AtonixLogoLoader spinning size={16} />
            ) : (
              <Globe size={15} className="accent-icon" />
            )}
            <span className="browser-pane-title">ATONIX Browser</span>
            <span className={`browser-control-pill mode-${browserState.controlMode}`}>
              {controlLabel}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {browserState.controlMode === 'user_controlling' ? (
              <button
                type="button"
                className="btn-secondary btn-xs"
                onClick={() => void api.browserSetControlMode('ready')}
                title="Allow ATONIX AI to control browser"
              >
                <Play size={12} /> Resume AI
              </button>
            ) : (
              <button
                type="button"
                className="btn-secondary btn-xs"
                onClick={() => void api.browserSetControlMode('user_controlling')}
                title="Take manual control immediately"
              >
                <Hand size={12} /> Take Control
              </button>
            )}
            <button type="button" className="icon-btn" onClick={handleInspect} title="Inspect DOM">
              <Eye size={14} />
            </button>
            <button type="button" className="icon-btn" onClick={handleScreenshot} title="Capture Screenshot">
              <Camera size={14} />
            </button>
            <button type="button" className="icon-btn" onClick={onClose} title="Collapse Browser">
              <X size={15} />
            </button>
          </div>
        </div>

        <form className="browser-nav-bar" onSubmit={handleGo}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void api.browserBack()}
            title="Back"
          >
            <ArrowLeft size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void api.browserForward()}
            title="Forward"
          >
            <ArrowRight size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void api.browserReload()}
            title="Refresh"
          >
            <RotateCw size={14} className={browserState.loading ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void api.browserHome()}
            title="Home"
          >
            <Home size={14} />
          </button>
          <input
            type="text"
            className="browser-address-input"
            value={addressInput}
            onChange={(e) => setAddressInput(e.target.value)}
            placeholder="Enter URL or search..."
          />
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              void navigator.clipboard.writeText(browserState.url || addressInput);
              onNotify('URL copied to clipboard');
            }}
            title="Copy URL"
          >
            <Copy size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              if (browserState.url) window.open(browserState.url, '_blank');
            }}
            title="Open in default browser"
          >
            <ExternalLink size={13} />
          </button>
          <button type="submit" className="btn-primary btn-xs">
            Go
          </button>
        </form>

        {/* Multi-Tab Strip */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            marginTop: 6,
            overflowX: 'auto',
            paddingBottom: 2,
          }}
        >
          {(browserState.tabs && browserState.tabs.length > 0
            ? browserState.tabs
            : [{ id: 'tab-1', label: 'atonix-browser-tab-1', url: browserState.url, title: browserState.title || 'Tab 1', loading: browserState.loading }]
          ).map((t) => {
            const isAct = (browserState.activeTabId || 'tab-1') === t.id;
            return (
              <div
                key={t.id}
                onClick={() => void api.browserSwitchTab(t.id)}
                title={t.url}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 8px',
                  borderRadius: 'var(--radius-sm)',
                  border: isAct ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                  backgroundColor: isAct ? 'var(--bg-active-pill)' : 'var(--bg-surface)',
                  color: isAct ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontSize: 12,
                  fontWeight: isAct ? 600 : 500,
                  cursor: 'pointer',
                  maxWidth: 150,
                  flexShrink: 0,
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t.title && t.title !== 'ATONIX Browser' ? t.title : t.url.replace(/^https?:\/\//, '').split('/')[0] || 'New Tab'}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ padding: 1, width: 16, height: 16 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    void api.browserCloseTab(t.id);
                  }}
                  title="Close tab"
                >
                  <X size={11} />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className="icon-btn"
            style={{ width: 24, height: 24, flexShrink: 0 }}
            onClick={() => void api.browserNewTab()}
            title="New Tab"
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      {browserState.controlMode === 'waiting_for_approval' && browserState.pendingApprovalAction && (
        <div className="browser-approval-banner">
          <ShieldAlert size={15} />
          <span>Approve sensitive action: {browserState.pendingApprovalAction}?</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn-primary btn-xs"
              onClick={() => void api.browserSetControlMode('ready')}
            >
              Approve
            </button>
            <button
              type="button"
              className="btn-secondary btn-xs"
              onClick={() => void api.browserSetControlMode('user_controlling')}
            >
              Deny
            </button>
          </div>
        </div>
      )}

      {/* Native WebView2 renders directly over this container */}
      <div ref={viewportRef} className="browser-webview-surface">
        <div className="browser-surface-placeholder">
          <AtonixLogoLoader spinning={browserState.loading} size={28} />
          <span>Embedded WebView2 Active ({browserState.url})</span>
          <small>Isolated profile: {browserState.profileDir}</small>
        </div>
      </div>

      {(domInfo || screenshotUrl) && (
        <div className="browser-inspector-strip">
          {domInfo && (
            <div className="browser-dom-summary">
              <strong>DOM:</strong> {domInfo.elements.length} controls · {domInfo.title || domInfo.url}
            </div>
          )}
          {screenshotUrl && (
            <div className="browser-shot-preview">
              <img src={screenshotUrl} alt="WebView2 capture" />
              <button type="button" className="icon-btn" onClick={() => setScreenshotUrl(null)}>
                <X size={12} />
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
