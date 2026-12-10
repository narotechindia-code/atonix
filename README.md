<div align="center">
  <img src="Assets/Logo/Logo.png" alt="ATONIX LLM Logo" width="96" />
  <h1>ATONIX LLM</h1>
  <p><strong>Open-Source Local AI Software System by Narotech India</strong></p>
  <p>
    <a href="https://atonix.narotech.in">Website</a> ·
    <a href="https://atonix.narotech.in/web/">ATONIX Web</a> ·
    <a href="https://github.com/narotechindia-code/atonix/releases/latest">Latest Release</a> ·
    <a href="LICENSE">MIT License</a>
  </p>
</div>

---

**ATONIX LLM** is a complete open-source software system developed by **Narotech India** to import, host, manage, and run local GGUF language models privately across desktop, mobile, web, and terminal environments.

## Ecosystem — 7 Platforms

| Platform | Target | Description |
| :--- | :--- | :--- |
| **ATONIX Host** | Windows 10/11 (x64) | Flagship local GGUF workstation (Rust, Tauri 2, llama.cpp) with Agents, Virtual Hubs, Cross-Model Memory, Embedded WebView2 AI Browser, OpenAI-compatible LAN API (`:8080`), and live AMD/NVIDIA telemetry |
| **ATONIX PC** | Windows 10/11 (x64) | Native Flutter desktop chat client with collapsible sidebar, Markdown/table rendering, live web search, and keyboard shortcuts |
| **ATONIX Mobile** | Android (`.apk`) | ChatGPT-style Android companion with animated Voice Mode wave orb, speech-to-text, live web search, and real-time reply notifications |
| **ATONIX Web** | PC & Mobile Browsers | Zero-install responsive web client hosted at [atonix.narotech.in/web](https://atonix.narotech.in/web/) |
| **ATONIX CLI** | Terminal | Standalone terminal Host & Chat (`atonix serve`, `atonix chat`, `atonix update`) |
| **ATONIX Mac** | macOS Apple Silicon | Native macOS Host build with WKWebView and Apple Metal GPU acceleration (`.dmg`) |
| **ATONIX X1** | Linux (amd64) | Native Linux Host build with WebKitGTK (`.AppImage` & `.deb`) |

## Key Capabilities

- **Zero-Copy GGUF Library & Editable Profiles:** Parse GGUF headers directly, customize logos/tags/context windows without altering weights, and search/download models from Hugging Face with Pause/Resume/Cancel/Delete and disk-space checks.
- **Custom Agents & Virtual Hubs:** Create up to 10 custom agents with `SKILLS.md`, rules, and real MCP servers; compose multiple agents + local RAG documents (PDF/DOCX/TXT/MD) into addressable Virtual Hub models.
- **Cross-Model Shared Memory:** Persistent, client-isolated memory profiles shared seamlessly across different GGUF models and connected devices.
- **AI-Controlled Embedded Browser:** Native WebView2 browser artifact with multi-tab research, DOM inspection, form filling, clicking, scrolling, highlighting, and manual Take Control takeover.
- **Built-in Auto-Updater:** Automatic startup update checks, in-app **Update Available** pop-ups with patch notes, and **Check for Updates** in Settings across all platforms via GitHub Releases.

## Building from Source

### ATONIX Host (Tauri 2 + Rust + React)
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

## Developer

Developed & maintained by **Narotech India** — [atonix.narotech.in](https://atonix.narotech.in).  
Released under the [MIT License](LICENSE).
