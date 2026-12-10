# ATONIX — Technical Architecture

## 1. System Architecture
```
+-------------------------------------------------------------------+
|                     ATONIX Desktop UI (WebView2)                  |
|  React 18 + TypeScript + Vite + Manrope Font + CSS Design Tokens  |
|  Pages: Home | Models | Edit Model | Devices | API | Settings     |
|  Modal/Drawer: Hardware Monitor | Diagnostic Logs                 |
+---------------------------------+---------------------------------+
                                  | Tauri 2 IPC (invoke / emit)
+---------------------------------v---------------------------------+
|                      Tauri 2 Rust Core (atonix)                   |
|                                                                   |
|  +---------------+  +---------------+  +-----------------------+  |
|  | gguf.rs       |  | db.rs         |  | llama_manager.rs      |  |
|  | Binary GGUF   |  | SQLite        |  | Job Object + Child    |  |
|  | Header Parser |  | (rusqlite)    |  | Stdout/Stderr/Health  |  |
|  +---------------+  +-------+-------+  +-----------+-----------+  |
|                             |                      |              |
|  +---------------+  +-------v-------+              |              |
|  | telemetry.rs  |  | api_server.rs |<-------------+              |
|  | ADL/DXGI/PDH/ |  | Axum HTTP     |  Proxies /v1/* to           |
|  | RTSS (Polled) |  | 127.0.0.1:8080|  llama-server loopback      |
|  +---------------+  +---------------+                             |
|                                                                   |
|  +---------------+  +---------------+                             |
|  | mcp_manager   |  | config/logs   |                             |
|  | Stdio/HTTP    |  | AppData       |                             |
|  +---------------+  +---------------+                             |
+---------------------------------+---------------------------------+
                                  | Spawned Child (Job Object)
+---------------------------------v---------------------------------+
|               llama-server.exe (llama.cpp Vulkan/CPU)             |
|               Internal Loopback: 127.0.0.1:8081                   |
+-------------------------------------------------------------------+
```

## 2. Module Responsibilities
- **`gguf.rs`**: Reads GGUF v2/v3 magic, tensor count, and KV pairs (`general.architecture`, `general.name`, `general.quantization_version`, `*.context_length`, file size) in O(header) time without reading weights into memory. Computes a fast 64KB head+tail+size fingerprint for duplicate detection.
- **`db.rs`**: Manages `%APPDATA%\ATONIX\atonix.db` with WAL mode. Tables: `models`, `devices`, `api_keys`, `request_logs`, `token_counters`, `settings`, `mcp_servers`. API keys are stored as SHA-256 hashes with a displayable prefix (`atonix_xxxx...`).
- **`llama_manager.rs`**:
  - Validates parameters (context window >= 512, threads > 0, gpu_layers >= 0, valid GGUF path).
  - Spawns `llama-server.exe` on `127.0.0.1:8081` inside a Windows Job Object (`KILL_ON_JOB_CLOSE`).
  - Streams stdout/stderr lines to UI and rotating log file; polls `http://127.0.0.1:8081/health` before transitioning status from `loading` to `running`.
  - Guarantees single active backend process; unloading/switching terminates the Job Object and waits for exit before spawning the next model.
- **`api_server.rs`**:
  - Axum HTTP server bound to `127.0.0.1:8080` by default (configurable host/port; external binding requires explicit user opt-in and active API key).
  - Endpoints: `GET /health`, `GET /v1/models`, `POST /v1/chat/completions`, `POST /v1/completions`.
  - Enforces Bearer token auth, max input/output token limits, and optional session/daily token budgets.
  - Parses real `usage` (`prompt_tokens`, `completion_tokens`, `total_tokens`) and `timings` (`predicted_per_second`, `prompt_per_second`, `predicted_ms`) from `llama-server` responses (including streaming SSE final chunk).
- **`telemetry.rs`**:
  - Runs on a dedicated background OS thread at configurable interval (default 1000 ms), completely decoupled from inference.
  - Providers:
    1. **AMD ADL (`atiadlxx.dll`)**: Dynamic FFI for RX 6750 XT utilization, core/VRAM clocks, power (W), edge & hotspot temps, fan RPM.
    2. **DXGI (`dxgi.dll`)**: Dedicated VRAM used/total and adapter description.
    3. **Windows PDH / `sysinfo`**: CPU utilization, frequency, total/used/available RAM.
    4. **RTSS Shared Memory (`RTSSSharedMemoryV2`)**: Optional read-only integration if RTSS is running.
  - Every field carries `{ value: Option<f64>, unit: String, source: String }` and renders `N/A` when `None`.

## 3. Security & Reliability
- No hardcoded secrets; CSPRNG (`rand::rngs::OsRng`) for API key generation.
- Path canonicalization and `.gguf` extension/magic validation before passing paths to `llama-server`.
- No arbitrary shell execution (`Command::new` with explicit arg vectors, `CREATE_NO_WINDOW`).
- Graceful shutdown hook in Tauri `RunEvent::Exit` terminates `llama-server`, `api_server`, and any active MCP child processes.
