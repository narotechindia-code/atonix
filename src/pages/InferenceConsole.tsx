import React, { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Copy, Play, Square, Trash2 } from 'lucide-react';
import { api } from '../api/tauriClient';
import type { BackendState, InferenceStreamEvent } from '../types/atonix';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  inputTokens?: number;
  outputTokens?: number;
  tokensPerSec?: number | null;
  ttftMs?: number | null;
  latencyMs?: number;
}

interface InferenceConsoleProps {
  backend: BackendState;
  onCopy: (text: string, label: string) => void;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

export const InferenceConsole: React.FC<InferenceConsoleProps> = ({ backend, onCopy, onNotify }) => {
  const [systemPrompt, setSystemPrompt] = useState('You are a helpful, concise local AI assistant.');
  const [userPrompt, setUserPrompt] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [temperature, setTemperature] = useState(0.7);
  const [topP, setTopP] = useState(0.9);
  const [topK, setTopK] = useState(40);
  const [repeatPenalty, setRepeatPenalty] = useState(1.1);
  const [maxTokens, setMaxTokens] = useState(1024);

  const [lastStats, setLastStats] = useState<{
    inputTokens: number;
    outputTokens: number;
    tps: number | null;
    ttftMs: number | null;
    latencyMs: number;
  } | null>(null);

  const activeReqId = useRef<string | null>(null);

  useEffect(() => {
    const unlisten = listen<InferenceStreamEvent>('inference-stream', (ev) => {
      const data = ev.payload;
      if (data.requestId !== activeReqId.current) return;

      if (data.error) {
        onNotify(data.error, 'error');
        setStreaming(false);
        return;
      }

      if (data.delta) {
        setTurns((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last && last.role === 'assistant') {
            copy[copy.length - 1] = { ...last, content: last.content + data.delta };
          }
          return copy;
        });
      }

      if (data.done) {
        setStreaming(false);
        setLastStats({
          inputTokens: data.inputTokens,
          outputTokens: data.outputTokens,
          tps: data.tokensPerSec,
          ttftMs: data.ttftMs,
          latencyMs: data.latencyMs,
        });
        setTurns((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last && last.role === 'assistant') {
            copy[copy.length - 1] = {
              ...last,
              inputTokens: data.inputTokens,
              outputTokens: data.outputTokens,
              tokensPerSec: data.tokensPerSec,
              ttftMs: data.ttftMs,
              latencyMs: data.latencyMs,
            };
          }
          return copy;
        });
      }
    });

    return () => {
      unlisten.then((u) => u());
    };
  }, [onNotify]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userPrompt.trim() || streaming) return;
    if (backend.status !== 'running') {
      onNotify('Load a model before running inference.', 'error');
      return;
    }

    const reqId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    activeReqId.current = reqId;

    const userTurn: ChatTurn = { id: `${reqId}-u`, role: 'user', content: userPrompt.trim() };
    const assistantTurn: ChatTurn = { id: `${reqId}-a`, role: 'assistant', content: '' };

    const historyMessages = [
      ...(systemPrompt.trim() ? [{ role: 'system', content: systemPrompt.trim() }] : []),
      ...turns.map((t) => ({ role: t.role, content: t.content })),
      { role: 'user', content: userPrompt.trim() },
    ];

    setTurns((prev) => [...prev, userTurn, assistantTurn]);
    setUserPrompt('');
    setStreaming(true);

    try {
      await api.streamInferenceChat({
        requestId: reqId,
        messages: historyMessages,
        temperature: Number(temperature),
        topP: Number(topP),
        topK: Number(topK),
        repeatPenalty: Number(repeatPenalty),
        maxTokens: Number(maxTokens),
      });
    } catch (err) {
      setStreaming(false);
      onNotify(String(err), 'error');
    }
  };

  const handleStop = async () => {
    await api.stopInference();
    setStreaming(false);
  };

  const ctxTotal = backend.contextTotalTokens ?? 0;
  const ctxUsed = lastStats ? lastStats.inputTokens + lastStats.outputTokens : backend.contextUsedTokens ?? 0;
  const ctxPct = ctxTotal > 0 ? Math.min(100, (ctxUsed / ctxTotal) * 100) : 0;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 310px', gap: 24, alignItems: 'start' }}>
      <div className="card" style={{ padding: 24, display: 'grid', gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Inference Console</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              {backend.status === 'running'
                ? `Active model: ${backend.activeModelName}`
                : 'No model loaded — load a model from the Library tab first.'}
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setTurns([]);
              setLastStats(null);
            }}
            disabled={streaming || turns.length === 0}
          >
            <Trash2 size={14} />
            <span>Clear</span>
          </button>
        </div>

        <div>
          <label className="field-label">System Prompt</label>
          <input
            className="input"
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder="System instructions..."
          />
        </div>

        <div
          style={{
            minHeight: 280,
            maxHeight: 460,
            overflowY: 'auto',
            padding: 16,
            borderRadius: 10,
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-subtle)',
            display: 'grid',
            gap: 14,
            alignContent: 'start',
          }}
        >
          {turns.length === 0 ? (
            <div style={{ color: 'var(--text-secondary)', textAlign: 'center', padding: '48px 16px' }}>
              Enter a prompt below to test streaming inference against your loaded GGUF model.
            </div>
          ) : (
            turns.map((t) => (
              <div
                key={t.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  backgroundColor: t.role === 'user' ? 'var(--bg-surface)' : 'var(--bg-active-row)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontWeight: 700, fontSize: 12, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
                    {t.role === 'user' ? 'User' : backend.activeModelName ?? 'Assistant'}
                  </span>
                  {t.role === 'assistant' && t.content && (
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 26, height: 26 }}
                      onClick={() => onCopy(t.content, 'Response')}
                      title="Copy response"
                    >
                      <Copy size={13} />
                    </button>
                  )}
                </div>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.6 }}>
                  {t.content || (streaming ? 'Generating...' : '')}
                </div>
                {t.role === 'assistant' && t.latencyMs != null && (
                  <div style={{ marginTop: 8, fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                    <span>In: {t.inputTokens ?? 0}</span>
                    <span>Out: {t.outputTokens ?? 0}</span>
                    <span>Total: {(t.inputTokens ?? 0) + (t.outputTokens ?? 0)}</span>
                    <span>Speed: {t.tokensPerSec != null ? `${t.tokensPerSec.toFixed(1)} tok/s` : 'N/A'}</span>
                    <span>TTFT: {t.ttftMs != null ? `${t.ttftMs} ms` : 'N/A'}</span>
                    <span>Latency: {t.latencyMs} ms</span>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSend} style={{ display: 'flex', gap: 10 }}>
          <input
            className="input"
            placeholder="Type your prompt..."
            value={userPrompt}
            onChange={(e) => setUserPrompt(e.target.value)}
            disabled={streaming}
          />
          {streaming ? (
            <button type="button" className="btn btn-danger" onClick={handleStop}>
              <Square size={15} />
              <span>Stop</span>
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={backend.status !== 'running' || !userPrompt.trim()}>
              <Play size={15} />
              <span>Send</span>
            </button>
          )}
        </form>
      </div>

      <div style={{ display: 'grid', gap: 20 }}>
        <div className="card" style={{ padding: 20, display: 'grid', gap: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Generation Parameters</div>
          <div>
            <label className="field-label">Temperature ({temperature})</label>
            <input type="range" min={0} max={2} step={0.05} value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} style={{ width: '100%' }} />
          </div>
          <div>
            <label className="field-label">Top P ({topP})</label>
            <input type="range" min={0} max={1} step={0.05} value={topP} onChange={(e) => setTopP(Number(e.target.value))} style={{ width: '100%' }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label className="field-label">Top K</label>
              <input type="number" className="input" min={1} max={200} value={topK} onChange={(e) => setTopK(Number(e.target.value))} />
            </div>
            <div>
              <label className="field-label">Repeat Penalty</label>
              <input type="number" step={0.05} className="input" min={0.8} max={2} value={repeatPenalty} onChange={(e) => setRepeatPenalty(Number(e.target.value))} />
            </div>
          </div>
          <div>
            <label className="field-label">Max Output Tokens</label>
            <input type="number" className="input" min={1} max={32768} value={maxTokens} onChange={(e) => setMaxTokens(Number(e.target.value))} />
          </div>
        </div>

        <div className="card" style={{ padding: 20, display: 'grid', gap: 10, fontSize: 13 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Last Response Telemetry</div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Input Tokens</span>
            <strong>{lastStats ? lastStats.inputTokens : 'N/A'}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Output Tokens</span>
            <strong>{lastStats ? lastStats.outputTokens : 'N/A'}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Total Tokens</span>
            <strong>{lastStats ? lastStats.inputTokens + lastStats.outputTokens : 'N/A'}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Tokens / Sec</span>
            <strong>{lastStats?.tps != null ? `${lastStats.tps.toFixed(1)} tok/s` : 'N/A'}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Time to First Token</span>
            <strong>{lastStats?.ttftMs != null ? `${lastStats.ttftMs} ms` : 'N/A'}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Context Utilization</span>
            <strong>{ctxTotal > 0 ? `${ctxPct.toFixed(1)}%` : 'N/A'}</strong>
          </div>
        </div>
      </div>
    </div>
  );
};
