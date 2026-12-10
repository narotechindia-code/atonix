<div align="center">
  <img src="Assets/Logo/Logo.png" alt="ATONIX LLM Logo" width="88" />
  <h1>ATONIX LLM</h1>
  <p><strong>Open-Source Local AI Software System by Narotech India</strong></p>
  <p>
    <a href="https://github.com/narotechindia-code/atonix/releases/latest">
      <img src="https://img.shields.io/github/v/release/narotechindia-code/atonix?color=5ED321&label=Release&style=flat-square" alt="Latest Release" />
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/License-MIT-black?style=flat-square" alt="MIT License" />
    </a>
    <a href="https://atonix.narotech.in">
      <img src="https://img.shields.io/badge/Website-atonix.narotech.in-5ED321?style=flat-square" alt="Website" />
    </a>
    <img src="https://img.shields.io/badge/Platforms-7%20Native%20Builds-111827?style=flat-square" alt="7 Native Builds" />
  </p>
  <p>
    <a href="https://atonix.narotech.in"><strong>Official Website</strong></a> ·
    <a href="https://atonix.narotech.in/web/"><strong>Launch ATONIX Web</strong></a> ·
    <a href="https://github.com/narotechindia-code/atonix/releases/latest"><strong>Download v1.0.3</strong></a> ·
    <a href="https://github.com/narotechindia-code/atonix/releases"><strong>All Releases</strong></a>
  </p>
</div>

<br />

<div align="center">
  <img src="Assets/Promo/atonix-banner.jpg" alt="ATONIX LLM Promotional Banner" width="100%" />
</div>

---

**ATONIX LLM** is a complete open-source local AI software system engineered by **Narotech India**. Import, manage, host, and run GGUF language models privately on your own hardware across **7 native platforms**—with zero cloud lock-in.

## 7 Native Platforms · One Local AI Core

<div align="center">
  <img src="Assets/Promo/atonix-ecosystem.jpg" alt="ATONIX 7-Platform Ecosystem" width="100%" />
</div>

<br />

| Platform | Target | Stack | Download |
| :--- | :--- | :--- | :--- |
| **ATONIX Host** | Windows 10/11 (x64) | Rust · Tauri 2 · React · llama.cpp | [Setup (.exe)](https://github.com/narotechindia-code/atonix/releases/latest/download/ATONIX-Host-Setup-x64.exe) |
| **ATONIX PC** | Windows 10/11 (x64) | Flutter Desktop | [Portable (.zip)](https://github.com/narotechindia-code/atonix/releases/latest/download/ATONIX-PC-win64.zip) |
| **ATONIX Mobile** | Android | Flutter + Native Kotlin | [Android (.apk)](https://github.com/narotechindia-code/atonix/releases/latest/download/ATONIX-Mobile.apk) |
| **ATONIX Mac** | macOS Apple Silicon | Rust · Tauri 2 · Metal | [macOS (.dmg)](https://github.com/narotechindia-code/atonix/releases/latest/download/ATONIX-Mac-aarch64.dmg) |
| **ATONIX X1** | Linux (amd64) | Rust · Tauri 2 · WebKitGTK | [AppImage](https://github.com/narotechindia-code/atonix/releases/latest/download/ATONIX-X1-amd64.AppImage) · [.deb](https://github.com/narotechindia-code/atonix/releases/latest/download/ATONIX-X1-amd64.deb) |
| **ATONIX CLI** | Windows Terminal | Dart Native + llama-server | [CLI (.zip)](https://github.com/narotechindia-code/atonix/releases/latest/download/ATONIX-CLI-win64.zip) |
| **ATONIX Web** | Any Browser | Zero-Install Web Client | [Open ATONIX Web](https://atonix.narotech.in/web/) |

## Feature Showcase

<table>
  <tr>
    <td width="50%">
      <img src="Assets/Promo/atonix-agents-hubs.jpg" alt="Custom Agents & Virtual Hubs" width="100%" />
      <br />
      <sub><strong>Custom Agents &amp; Virtual Hubs:</strong> Compose SKILLS.md agents, MCP tools, and local RAG documents into addressable virtual models.</sub>
    </td>
    <td width="50%">
      <img src="Assets/Promo/atonix-browser-work.jpg" alt="Embedded AI Browser & Work Mode" width="100%" />
      <br />
      <sub><strong>Embedded AI Browser &amp; Work Mode:</strong> Inspect DOM, fill forms, highlight elements, and edit project files with diff review.</sub>
    </td>
  </tr>
</table>

## Key Capabilities

- **Zero-Copy GGUF Library & System-Compatible Downloader:** Parse GGUF headers directly without duplicating multi-gigabyte files. Search and download compatible single-file GGUFs from Hugging Face filtered to your live RAM/VRAM with Pause, Resume, Cancel & Delete, and one-click loading.
- **Custom Agents & Virtual Hubs:** Create up to 10 custom agents with `SKILLS.md`, rules, and real MCP servers; compose multiple agents and local RAG documents (`PDF`, `DOCX`, `TXT`, `MD`) into addressable Virtual Hub models.
- **Cross-Model Shared Memory:** Persistent, client-isolated memory profiles shared across different GGUF models, Hubs, and paired devices.
- **AI-Controlled Embedded Browser:** Native WebView2 browser artifact supporting multi-tab research, DOM inspection, form filling, clicking, scrolling, element highlighting, and instant manual **Take Control** takeover.
- **OpenAI-Compatible Local & LAN API:** Serve `/v1/chat/completions`, `/v1/completions`, and `/v1/models` with Bearer API keys, token limits, and automatic port fallback (`8080–8090`).
- **Vendor-Agnostic Hardware Telemetry:** Real-time GPU/CPU/RAM monitoring (AMD ADL, NVIDIA NVML, DXGI, Windows PDH) with explicit sensor sources.
- **Cross-Platform Auto-Updater:** Built-in startup update checks, patch notes, and one-click installers across Host, Mac, X1, PC, Mobile, and CLI.

## Building from Source

### ATONIX Host / Mac / X1 (Tauri 2 + Rust + React)
```bash
npm install
npm run tauri build
```

### ATONIX Mobile / ATONIX PC (Flutter)
```bash
cd android_companion   # or cd atonix_pc
flutter pub get
flutter build apk --release   # or flutter build windows --release
```

### ATONIX CLI (Dart)
```bash
cd atonix_cli
dart pub get
dart compile exe bin/atonix.dart -o atonix.exe
```

## Developer & License

Developed and maintained by **Narotech India** — [atonix.narotech.in](https://atonix.narotech.in).  
Open-source software released under the [MIT License](LICENSE).
