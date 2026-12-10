# ATONIX — Remaining Features Checklist

1. **Top Collapsible Hardware Telemetry Strip**: Compact real-time bar below the header showing GPU Util, Power, Temp, VRAM, CPU Util, RAM, with collapse/expand toggle and link to Hardware Monitor.
2. **Models Library Enhancements**:
   - Sort dropdown (Name, Size, Imported Date, Architecture, Quantization).
   - List / Grid view toggle.
   - Display original filename and imported date.
   - View Details modal and Open Model Location (`explorer /select`).
   - Confirmation dialog before removing a model.
3. **Inference Console (Models Workspace)**:
   - Sub-tab in `Models`: `Library` | `Inference Console`.
   - System prompt, multi-turn conversation, streaming SSE output, Stop Generation button, Clear, Copy response.
   - Real-time metrics: Input tokens, Output tokens, Total tokens, Tokens/sec, TTFT, Latency, Context utilization.
   - Parameters: Temperature, Top P, Top K, Repeat Penalty.
   - Console request history.
4. **Devices Enhancements**:
   - Quick presets (LM Studio, Open WebUI, VS Code, Custom OpenAI Client).
   - Connect / Disconnect / Reconnect / Test Connection.
   - Observed request count and token consumption tracking.
5. **API & Token Accounting Enhancements**:
   - Integrated Request Playground (endpoint selector, key selector, payload editor, response viewer with status & duration).
   - Failed requests count, average response delay, TTFT.
   - Enforce `max_input_tokens_limit`, `max_output_tokens_limit`, `session_token_limit`, `daily_token_limit`.
   - Approaching-limit warnings (>= 80%) and clear separation of Model Context Capacity vs Max Generation vs Consumed vs Remaining Configured Allowance.
6. **Hardware Monitor Enhancements**:
   - Real-time SVG charts for GPU Util, GPU Temp, VRAM Used, CPU Util, RAM Used.
   - Model Resource Allocation breakdown (weights, KV cache, compute buffers, GPU/CPU layers, total footprint) with Inactive/N/A state when unloaded.
7. **Settings, MCP & Structured Diagnostics**:
   - Complete `Model Defaults` (session/daily/input limits), `Runtime` (restart-required warning), `Appearance` (compact/comfortable density, animations toggle), `MCP` (JSON import, edit, enable/disable, logs), `Advanced` (clear cache/logs, reset settings, structured diagnostic log viewer with search/severity/component filter & export).
