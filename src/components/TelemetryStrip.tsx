import React, { useState } from 'react';
import { Activity, ChevronDown, ChevronUp } from 'lucide-react';
import type { HardwareTelemetry, MetricValue } from '../types/atonix';

interface TelemetryStripProps {
  telemetry: HardwareTelemetry | null;
  onOpenMonitor: () => void;
}

function fmt(m?: MetricValue, decimals = 0): string {
  if (!m || m.value == null) return 'N/A';
  const v = decimals === 0 ? Math.round(m.value).toString() : m.value.toFixed(decimals);
  return m.unit ? `${v} ${m.unit}` : v;
}

export const TelemetryStrip: React.FC<TelemetryStripProps> = ({ telemetry, onOpenMonitor }) => {
  const [collapsed, setCollapsed] = useState(false);

  const vramText =
    telemetry?.vramUsedMb.value != null && telemetry?.vramTotalMb.value != null
      ? `${(telemetry.vramUsedMb.value / 1024).toFixed(1)} / ${(telemetry.vramTotalMb.value / 1024).toFixed(1)} GB`
      : 'N/A';

  const ramText =
    telemetry?.ramUsedMb.value != null && telemetry?.ramTotalMb.value != null
      ? `${(telemetry.ramUsedMb.value / 1024).toFixed(1)} / ${(telemetry.ramTotalMb.value / 1024).toFixed(1)} GB`
      : 'N/A';

  return (
    <div
      style={{
        borderBottom: '1px solid var(--border-subtle)',
        backgroundColor: 'var(--bg-subtle)',
        fontSize: 12,
      }}
    >
      <div
        style={{
          width: '100%',
          padding: collapsed ? '5px clamp(20px, 3.2vw, 52px)' : '7px clamp(20px, 3.2vw, 52px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
        }}
      >
        {!collapsed ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap', color: 'var(--text-secondary)' }}>
            <button
              type="button"
              onClick={onOpenMonitor}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                background: 'none',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                color: 'var(--text-primary)',
                fontWeight: 700,
                fontSize: 12,
              }}
              title="Open full Hardware Monitor"
            >
              <Activity size={13} style={{ color: 'var(--accent-hover)' }} />
              <span>{telemetry?.gpuName ?? 'Hardware'}</span>
            </button>

            <span>
              GPU: <strong style={{ color: 'var(--text-primary)' }}>{fmt(telemetry?.gpuUtilization)}</strong>
            </span>
            <span>
              Power: <strong style={{ color: 'var(--text-primary)' }}>{fmt(telemetry?.gpuPowerWatts)}</strong>
            </span>
            <span>
              Temp: <strong style={{ color: 'var(--text-primary)' }}>{fmt(telemetry?.gpuTempC)}</strong>
            </span>
            <span>
              VRAM: <strong style={{ color: 'var(--text-primary)' }}>{vramText}</strong>
            </span>
            <span>
              CPU: <strong style={{ color: 'var(--text-primary)' }}>{fmt(telemetry?.cpuUtilization)}</strong>
            </span>
            <span>
              RAM: <strong style={{ color: 'var(--text-primary)' }}>{ramText}</strong>
            </span>
          </div>
        ) : (
          <div style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
            Hardware Telemetry (collapsed)
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            onClick={onOpenMonitor}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-status-ok)',
              fontWeight: 600,
              cursor: 'pointer',
              padding: 0,
              fontSize: 12,
            }}
          >
            Monitor
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              background: 'none',
              border: 'none',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              padding: 0,
              fontSize: 12,
            }}
            title={collapsed ? 'Expand telemetry strip' : 'Collapse telemetry strip'}
          >
            {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>
    </div>
  );
};
