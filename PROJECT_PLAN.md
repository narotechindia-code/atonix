# ATONIX — Project Plan

## 1. Overview
**ATONIX** is a production 64-bit Windows 10/11 desktop application for importing, managing, configuring, hosting, and monitoring local GGUF language models. Built with **Tauri 2 (Rust)**, **React + TypeScript + Vite**, and **llama.cpp (`llama-server`)**, it provides a minimal white/green interface matching the ATONIX visual reference, a local OpenAI-compatible REST API with Bearer authentication and real token accounting, and native Windows hardware telemetry tailored for AMD Radeon GPUs (RX 6750 XT) as well as NVIDIA/CPU/RAM.

## 2. Environment & Dependency Inventory (Verified)
| Component | Status | Notes |
|---|---|---|
| OS | Windows 10/11 x64 | Verified |
| GPU | AMD Radeon RX 6750 XT (Driver 32.0.21045.29003) | `vulkan-1.dll` present in System32 |
| CPU / RAM | AMD Ryzen 5 5600 (6C/12T), 23.92 GB RAM | Verified |
| Node.js / npm | v26.12.1 / 11.20.0 | Installed (`npm.cmd`) |
| WebView2 | 158.0.4370.61 | Installed |
| Git | Installed | Verified |
| Logo Asset | `Assets/Logo/Logo.png` | Preserved untouched |
| Rust (`rustc`/`cargo`) | Missing — To Install | `rustup` (`x86_64-pc-windows-msvc`) |
| MSVC C++ Build Tools | Missing — To Install | VS 2022 Build Tools (`VCTools`) |
| NSIS | Missing — To Install | Required for `ATONIX-Setup-x64.exe` |
| `llama.cpp` Runtime | Missing — To Provision | Official `ggml-org/llama.cpp` Win x64 Vulkan release |

## 3. Phased Execution Plan
1. **Phase 1 — Inspection & Planning**: Inspect workspace, hardware, and reference UI; author `PROJECT_PLAN.md`, `ARCHITECTURE.md`, `IMPLEMENTATION_STATUS.md`, `TEST_PLAN.md`.
2. **Phase 2 — Toolchain & Runtime Provisioning**: Install MSVC Build Tools, Rustup, NSIS; download and verify `llama-server.exe` (Vulkan) + DLLs.
3. **Phase 3 — Frontend Scaffold & Design System**: Initialize Vite + React + TypeScript + Tailwind + Manrope font + `Logo.png` integration + Tauri 2 project structure.
4. **Phase 4 — Core Rust Backend**:
   - `gguf.rs`: Binary GGUF header/metadata parser & duplicate fingerprint.
   - `db.rs`: SQLite storage for models, editable profiles, devices, hashed API keys, token/request logs, settings, MCP servers.
   - `llama_manager.rs`: Process lifecycle with Windows Job Objects (`KILL_ON_JOB_CLOSE`), stdout/stderr streaming, `/health` readiness gating, crash detection, clean unload/switch.
   - `api_server.rs`: Axum OpenAI-compatible proxy (`/v1/chat/completions`, `/v1/completions`, `/v1/models`, `/health`) with CSPRNG Bearer keys, token limits, and real `usage`/`timings` accounting.
   - `telemetry.rs`: Native Windows hardware monitor (`atiadlxx.dll` AMD ADL, DXGI VRAM, PDH/Sysinfo CPU/RAM, optional RTSS shared memory) with explicit source labels and `N/A` fallback.
   - `mcp_manager.rs`: Optional MCP server lifecycle & stdio JSON-RPC tool discovery.
5. **Phase 5 — UI Implementation**:
   - Consistent horizontal header (`Home`, `Models`, `Devices`, `API`, `Settings` + status/controls).
   - Home, Models, Edit Model, Connected Devices, API Setup, Hardware Monitor, Settings (with MCP & Diagnostics sub-views).
6. **Phase 6 — Testing, Optimization & Packaging**:
   - `cargo test`, `tsc --noEmit`, `vite build`, `tauri build`, NSIS installer verification, and `/release/` packaging.

## 4. Risk Register
| Risk | Impact | Mitigation |
|---|---|---|
| Orphaned `llama-server.exe` on crash | High (VRAM leak) | Bind child process to Windows Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` + explicit shutdown hook |
| Missing MSVC/Rust toolchain | Blocker for Tauri build | Install via `winget` non-interactively and verify `cargo --version` & `cl.exe` |
| AMD GPU sensor unavailability without elevated privileges | Medium | Load `atiadlxx.dll` dynamically; fall back to DXGI/PDH; never fabricate values, report `N/A` |
| PowerShell `npm.ps1` ExecutionPolicy error | Low | Invoke `npm.cmd` in automated scripts and build commands |
| Corrupt/huge GGUF file import | Medium | Stream only GGUF header + KV metadata in `gguf.rs`; never copy model weights |
