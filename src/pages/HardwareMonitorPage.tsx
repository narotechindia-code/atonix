import React from 'react';
import { Cpu, HardDrive, Layers, Thermometer } from 'lucide-react';
import type { BackendState, HardwareTelemetry, MetricValue, ModelProfile } from '../types/atonix';

export interface TelemetrySample {
  gpuUtil: number | null;
  gpuTemp: number | null;
  vramPct: number | null;
  cpuUtil: number | null;
  ramPct: number | null;
}

interface HardwareMonitorPageProps {
  telemetry: HardwareTelemetry | null;
  history: TelemetrySample[];
  backend: BackendState;
  activeModel: ModelProfile | null;
}

function formatMetric(m?: MetricValue, decimals = 1): string {
  if (!m || m.value == null) return 'N/A';
  const val = Number.isInteger(m.value) ? m.value.toString() : m.value.toFixed(decimals);
  return m.unit ? `${val} ${m.unit}` : val;
}

function MetricRow({ label, metric, decimals = 1 }: { label: string; metric?: MetricValue; decimals?: number }) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '10px 0',
        borderBottom: '1px solid var(--border-subtle)',
      }}
    >
      <div>
        <div style={{ fontWeight: 600, fontSize: 13.5 }}>{label}</div>
        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Source: {metric?.source ?? 'Unavailable'}</div>
      </div>
      <div style={{ fontWeight: 700, fontSize: 15 }}>{formatMetric(metric, decimals)}</div>
    </div>
  );
}

function Sparkline({
  title,
  values,
  unit,
  max = 100,
}: {
  title: string;
  values: (number | null)[];
  unit: string;
  max?: number;
}) {
  const valid = values.filter((v): v is number => v != null);
  const latest = values.length > 0 ? values[values.length - 1] : null;
  const width = 260;
  const height = 54;

  const points = values
    .map((v, i) => {
      if (v == null) return null;
      const x = values.length > 1 ? (i / (values.length - 1)) * width : width;
      const clamped = Math.max(0, Math.min(max, v));
      const y = height - (clamped / max) * (height - 8) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(' ');

  return (
    <div className="card" style={{ padding: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>{title}</span>
        <span style={{ fontSize: 16, fontWeight: 800 }}>
          {latest != null ? `${latest.toFixed(1)}${unit}` : 'N/A'}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 54, display: 'block' }}>
        <line x1="0" y1={height - 1} x2={width} y2={height - 1} stroke="var(--border-subtle)" strokeWidth="1" />
        {valid.length >= 2 && (
          <polyline fill="none" stroke="var(--accent)" strokeWidth="2.2" strokeLinejoin="round" points={points} />
        )}
      </svg>
    </div>
  );
}

export const HardwareMonitorPage: React.FC<HardwareMonitorPageProps> = ({
  telemetry,
  history,
  backend,
  activeModel,
}) => {
  const isModelLoaded = backend.status === 'running' && activeModel != null;
  const modelWeightGb = activeModel ? (activeModel.fileSizeBytes / (1024 * 1024 * 1024)).toFixed(2) : null;

  return (
    <div style={{ display: 'grid', gap: 24 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">Hardware Monitor</h1>
          <p className="page-subtitle">Real-time system, GPU, and model resource telemetry.</p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <span className={`status-badge ${telemetry?.adlConnected ? 'running' : 'stopped'}`}>
            <span className="status-dot" />
            AMD ADL: {telemetry?.adlConnected ? 'Connected' : 'Unavailable'}
          </span>
          <span className={`status-badge ${telemetry?.nvmlConnected ? 'running' : 'stopped'}`}>
            <span className="status-dot" />
            NVIDIA NVML: {telemetry?.nvmlConnected ? 'Connected' : 'Unavailable'}
          </span>
          <span className={`status-badge ${telemetry?.rtssConnected ? 'running' : 'stopped'}`}>
            <span className="status-dot" />
            RTSS: {telemetry?.rtssConnected ? 'Connected' : 'Not Running'}
          </span>
        </div>
      </div>

      <div className="responsive-grid-4">
        <Sparkline title="GPU Utilization" values={history.map((h) => h.gpuUtil)} unit="%" />
        <Sparkline title="GPU Temperature" values={history.map((h) => h.gpuTemp)} unit="°C" max={110} />
        <Sparkline title="VRAM Utilization" values={history.map((h) => h.vramPct)} unit="%" />
        <Sparkline title="CPU Utilization" values={history.map((h) => h.cpuUtil)} unit="%" />
      </div>

      <div className="responsive-grid-2">
        <div className="card" style={{ padding: 28 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <Thermometer size={18} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>GPU Telemetry</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {telemetry?.gpuName ?? 'Detecting...'} ({telemetry?.gpuProviderStatus ?? 'Waiting'})
              </div>
            </div>
          </div>

          <MetricRow label="GPU Utilization" metric={telemetry?.gpuUtilization} />
          <MetricRow label="Dedicated VRAM Used" metric={telemetry?.vramUsedMb} decimals={0} />
          <MetricRow label="Dedicated VRAM Total" metric={telemetry?.vramTotalMb} decimals={0} />
          <MetricRow label="GPU Memory Utilization" metric={telemetry?.gpuMemoryUtilization} />
          <MetricRow label="GPU Power" metric={telemetry?.gpuPowerWatts} />
          <MetricRow label="Core Clock" metric={telemetry?.gpuCoreClockMhz} decimals={0} />
          <MetricRow label="Memory Clock" metric={telemetry?.gpuMemClockMhz} decimals={0} />
          <MetricRow label="GPU Temperature (Edge)" metric={telemetry?.gpuTempC} />
          <MetricRow label="GPU Hotspot Temperature" metric={telemetry?.gpuHotspotTempC} />
          <MetricRow label="Fan Speed" metric={telemetry?.gpuFanRpm} decimals={0} />
        </div>

        <div style={{ display: 'grid', gap: 24, alignContent: 'start' }}>
          <div className="card" style={{ padding: 28 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <Cpu size={18} />
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>CPU Telemetry</div>
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{telemetry?.cpuName ?? 'Detecting...'}</div>
              </div>
            </div>
            <MetricRow label="CPU Utilization" metric={telemetry?.cpuUtilization} />
            <MetricRow label="CPU Frequency" metric={telemetry?.cpuClockMhz} decimals={0} />
            <MetricRow label="CPU Temperature" metric={telemetry?.cpuTempC} />
          </div>

          <div className="card" style={{ padding: 28 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <HardDrive size={18} />
              <div style={{ fontWeight: 700, fontSize: 15 }}>System Memory</div>
            </div>
            <MetricRow label="Total RAM" metric={telemetry?.ramTotalMb} decimals={0} />
            <MetricRow label="Used RAM" metric={telemetry?.ramUsedMb} decimals={0} />
            <MetricRow label="Available RAM" metric={telemetry?.ramAvailableMb} decimals={0} />
          </div>

          <div className="card" style={{ padding: 28 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <Layers size={18} />
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>Model Resource Allocation</div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  {isModelLoaded ? `Active: ${activeModel?.displayName}` : 'Inactive (No model loaded)'}
                </div>
              </div>
            </div>
            <MetricRow label="Model Process RAM" metric={telemetry?.modelRamMb} decimals={0} />
            <MetricRow label="Model VRAM Allocation" metric={telemetry?.modelVramMb} decimals={0} />
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border-subtle)', fontSize: 13.5 }}>
              <span style={{ fontWeight: 600 }}>Model Weights (GGUF Size)</span>
              <span style={{ fontWeight: 700 }}>{isModelLoaded && modelWeightGb ? `${modelWeightGb} GB` : 'Inactive'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border-subtle)', fontSize: 13.5 }}>
              <span style={{ fontWeight: 600 }}>GPU Offloaded Layers (-ngl)</span>
              <span style={{ fontWeight: 700 }}>{isModelLoaded && backend.gpuOffloadedLayers != null ? backend.gpuOffloadedLayers : 'N/A'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', fontSize: 13.5 }}>
              <span style={{ fontWeight: 600 }}>Context Window Allocated</span>
              <span style={{ fontWeight: 700 }}>{isModelLoaded && backend.contextTotalTokens != null ? `${backend.contextTotalTokens.toLocaleString()} tok` : 'N/A'}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
