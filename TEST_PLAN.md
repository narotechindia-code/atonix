# ATONIX — Test Plan

## 1. Automated Unit & Integration Tests (`cargo test`)
1. **GGUF Parser (`gguf::tests`)**:
   - Valid GGUF v3 synthetic buffer -> extracts architecture, quantization, context length, tensor count.
   - Invalid magic / truncated file -> returns structured error without panic.
   - Duplicate fingerprint -> identical files yield identical hash; distinct files differ.
2. **Database & Security (`db::tests`)**:
   - Schema migration creates all tables cleanly in temp SQLite DB.
   - API key generation -> stored as hash, never plaintext; verification succeeds for valid key and fails for revoked/invalid key.
   - Model profile update -> updates display name, logo, tags, category without touching source file path.
3. **API Server & Token Accounting (`api_server::tests`)**:
   - Unauthenticated `/v1/chat/completions` returns `401 Unauthorized`.
   - Authenticated request with valid key passes auth middleware.
   - Per-request and daily token limits reject over-limit requests with `429` / `400`.
   - `llama-server` JSON `usage` + `timings` parsing extracts exact token counts and tok/s.
4. **Telemetry (`telemetry::tests`)**:
   - Unavailable providers return `None` (`N/A`), never fabricated numbers.
   - DXGI / Sysinfo returns non-zero system RAM and GPU adapter info on Windows x64.

## 2. Frontend & Build Verification
- `npx tsc --noEmit` exits 0 with zero TypeScript errors.
- `npm.cmd run build` produces `dist/` with bundled Manrope font and `Logo.png`.
- `npm.cmd run tauri build` produces `ATONIX.exe` and `ATONIX-Setup-x64.exe`.

## 3. End-to-End Functional Checklist (25 Required Checks)
1. Application launches cleanly (`ATONIX.exe`).
2. `Assets/Logo/Logo.png` displays correctly without distortion.
3. Manrope font loads and renders across all views.
4. Header navigation (`Home`, `Models`, `Devices`, `API`, `Settings`) + Hardware Monitor works.
5. GGUF import (file picker + folder scan + drag/drop) works.
6. Model metadata (size, quantization, architecture, context) loads.
7. Model profile editing (name, description, category, tags, defaults) works without altering GGUF file.
8. Model logo replacement works without altering weights.
9. Model loads successfully via `llama-server.exe` (Vulkan on RX 6750 XT).
10. Model unload stops `llama-server.exe` and releases VRAM/RAM.
11. Model switching terminates previous process before starting next.
12. Inference works (via API / quick test).
13. Token accounting records real input/output/total tokens & tok/s (session vs lifetime).
14. API server starts/stops/restarts on `127.0.0.1:8080`.
15. OpenAI-compatible API requests (`/v1/models`, `/v1/chat/completions`) succeed.
16. API authentication rejects invalid/revoked keys and accepts valid keys.
17. Connected devices can be tested with real HTTP/health checks.
18. Connections can be disconnected/reconnected.
19. Hardware metrics update in real time (RX 6750 XT + CPU + RAM).
20. Unavailable sensors display `N/A` with provider status.
21. Backend restart recovers cleanly without duplicate processes.
22. Application shutdown cleans up all child processes.
23. Settings persist across application restarts.
24. `ATONIX-Setup-x64.exe` installs cleanly with shortcuts.
25. Uninstaller removes application and shortcuts cleanly.
