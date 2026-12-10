# ATONIX — Completion Implementation Plan

## Phase A — Backend Enhancements (`src-tauri/src/`)
1. **Structured Diagnostics (`logger.rs`)**: Thread-safe ring buffer (1000 entries) recording `timestamp`, `severity`, `component`, `message`; Tauri commands `get_diagnostic_logs`, `clear_diagnostic_logs`.
2. **Streaming Inference Console & Cancellation (`llama_manager.rs` + `lib.rs`)**:
   - Add `stream_inference_chat` command that streams SSE chunks from `llama-server` to the frontend via `inference-stream` events, measures real TTFT, latency, `usage`, and `timings`, and supports `stop_inference` via a `tokio::sync::watch` / `Notify` abort signal.
   - Add `open_model_location` using `explorer.exe /select,<path>`.
3. **Token Accounting & Limits (`api_server.rs` + `db.rs`)**:
   - Track `failed_requests` and `avg_response_ms` in `TokenStats`.
   - Enforce `max_input_tokens_limit` (estimate/check input before forwarding and reject if exceeded) and return `daily_tokens_used` in `TokenStats` for remaining-allowance calculation.
   - Track per-device observed request/token counts when requests match a configured client or via `test_device`.
4. **MCP Logs & Edit (`mcp_manager.rs` + `lib.rs`)**:
   - Capture stderr/stdout logs per MCP server and expose `get_mcp_logs` and `import_mcp_config_json`.
5. **Settings Validation & Reset (`db.rs` + `lib.rs`)**:
   - Add `density` (`comfortable` | `compact`) and `animations_enabled` (`bool`) to `AppSettings`.
   - Add `reset_settings` and `clear_request_logs` commands.

## Phase B — Frontend Enhancements (`src/`)
1. **Collapsible Telemetry Strip (`src/components/TelemetryStrip.tsx`)**: Placed cleanly below `Header`, showing GPU/VRAM/CPU/RAM + toggleable collapse state.
2. **Models Library + Inference Console (`src/pages/ModelsPage.tsx`, `src/pages/InferenceConsole.tsx`)**:
   - Sorting, List/Grid toggle, original filename & imported date, Details modal, Open Location, Remove confirmation.
   - Full streaming Inference Console with system prompt, parameters (temp, top_p, top_k, repeat_penalty), Stop button, Copy, Clear, real token/TTFT/latency metrics, and history.
3. **Devices (`src/pages/DevicesPage.tsx`)**: Presets, Connect/Disconnect/Reconnect, request & token counters.
4. **API & Token Accounting (`src/pages/ApiPage.tsx`)**: Integrated Request Playground, failed requests, avg delay, remaining allowances, limit warnings.
5. **Hardware Monitor (`src/pages/HardwareMonitorPage.tsx`)**: Real-time SVG sparkline charts + detailed Model Resource Allocation card.
6. **Settings & Diagnostics (`src/pages/SettingsPage.tsx`)**: Density/animations, all token limits, restart-needed banner, MCP JSON import + logs, structured diagnostic log filter/export, reset settings confirmation.

## Phase C — Testing & Release Rebuild
- Add Rust unit tests for structured logger, input token limit enforcement, and `TokenStats` calculations.
- Run `cargo test`, `tsc && vite build`, `npm.cmd run tauri build`.
- Update `release/ATONIX.exe` and `release/ATONIX-Setup-x64.exe` and verify live launch + API endpoints.
