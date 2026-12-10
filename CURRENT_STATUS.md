# ATONIX — Current Project Status (Audit)

## 1. Stack & Architecture
- **Frontend**: React 18, TypeScript, Vite 6, Manrope font (`@fontsource/manrope`), CSS design tokens (`src/styles/tokens.css`, `src/styles/global.css`), Tauri 2 IPC (`src/api/tauriClient.ts`).
- **Backend**: Tauri 2 (`tauri 2.13.0`), Rust (`atonix`), Axum (`api_server.rs`), SQLite (`rusqlite` bundled in `db.rs`), `llama.cpp` `b13101` Windows x64 Vulkan (`llama-server.exe` + `ggml-vulkan.dll`).
- **Build & Packaging**: User-space toolchain in `X:\NaroLibSpace` (`cargo`, `rustup`, `w64devkit`, `NSIS 3.10`), producing `release/ATONIX.exe` and `release/ATONIX-Setup-x64.exe`.

## 2. Audit Matrix

### Fully Implemented
- ATONIX branding (`Assets/Logo/Logo.png` preserved), Manrope font, minimal white/green theme + dark theme.
- Horizontal top navigation (`Home`, `Models`, `Devices`, `API`, `Settings`) with boxy bottom-line active tabs.
- Binary GGUF header parser (`gguf.rs`) & SHA-256 head/tail duplicate detection.
- Model Library import (file picker, folder scan, drag-and-drop), search, category filter, and non-destructive profile editing (`EditModelPage.tsx`).
- `llama-server.exe` process lifecycle bound to Windows Job Objects (`KILL_ON_JOB_CLOSE`), `/health` readiness gating, unload/restart/switch.
- Local Axum API server (`127.0.0.1:8080` default) with SHA-256 Bearer keys, `/health`, `/v1/models`, `/v1/chat/completions`, `/v1/completions`.
- Windows hardware telemetry (`DXGI` VRAM, `AMD ADL` via `atiadlxx.dll`, `Sysinfo` CPU/RAM, optional `RTSSSharedMemoryV2` check) with `N/A` fallback.
- Windows tray icon, startup registry toggle, and NSIS installer bundle.

### Partially Implemented
- **Models Library**: Missing sorting, list/grid view toggle, imported date & original filename display, View Details modal, and Open Model Location action.
- **Inference Console**: Only a basic single-prompt test box exists in `ApiPage.tsx`; missing a full streaming Inference Console inside the Models workspace (system prompt, streaming output, stop generation, temperature/top-p/top-k/repeat penalty, TTFT, context utilization, history).
- **Devices**: Missing client presets (LM Studio, Open WebUI, VS Code), Connect action, and per-device request/token counters.
- **API & Token Accounting**: Missing integrated HTTP Request Playground, failed request count, average response delay, `max_input_tokens_limit` enforcement, remaining allowance display, and approaching-limit warnings.
- **Hardware Monitor**: Missing real-time trend charts, top collapsible telemetry strip, and detailed model resource breakdown (weights, KV cache, compute buffers, CPU/GPU layers).
- **Settings**: Missing `sessionTokenLimit` / `maxInputTokensLimit` inputs in Model Defaults, density & animation toggles in Appearance, JSON import & server logs in MCP, and cache clear / reset settings / structured log filtering & export in Advanced.

### Not Implemented
- Collapsible top Hardware Telemetry Strip.
- Structured diagnostic event log (`timestamp`, `severity`, `component`, `message`) with search/filter/export.
- In-app confirmation dialogs for destructive actions (model removal, key revocation, settings reset).

### Broken or Requiring Correction
- `cargo test` & `tauri build` verification needs to be re-run after all new features are added.
- `api_server.rs` defines `max_input_tokens_limit` in `AppSettings` but does not yet enforce or warn on input token limits.
