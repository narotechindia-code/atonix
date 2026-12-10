# ATONIX — Agents, Hub, Memory & Devices Implementation Plan

## 1. Audit of Existing Backend & Frontend
- **Existing Database (`db.rs`)**: SQLite (`atonix.db` in `%APPDATA%\ATONIX`) with `models`, `devices`, `api_keys`, `request_logs`, `token_counters`, `settings`, `mcp_servers`.
- **Existing MCP (`mcp_manager.rs`)**: Spawns stdio MCP servers, sends JSON-RPC `initialize` + `tools/list`, captures tools and logs. Needs `tools/call` execution, tool descriptions/input schemas, and permission checks.
- **Existing API (`api_server.rs`)**: Axum HTTP server (`127.0.0.1:8080` or `0.0.0.0:8080`) proxying `/v1/models`, `/v1/chat/completions`, `/v1/completions` to `llama-server` (`127.0.0.1:8081`). Needs virtual Hub model routing (`atonix/<slug>`), `/v1/models` Hub listing, and central Memory injection.
- **Existing Devices (`db.rs`, `DevicesPage.tsx`)**: Currently stores `endpoint` (`client://<ip>`), `name`, `device_type`, `status`, `request_count`, `token_count`, `blocked`. Missing `device_model_number` (hardware model, separate from `active_ai_model`), stable `client_id`, and `memory_enabled`.

## 2. Database Entities (SQLite Migrations)
1. **`agents`**: `id`, `name`, `logo_path`, `description`, `category`, `work_instructions`, `skills_md`, `rule_preset`, `custom_rules`, `enabled`, `status`, `created_at`, `last_used`.
2. **`agent_mcp_associations`**: `agent_id`, `mcp_server_id`, `enabled`, `require_confirmation`, `allowed_tools_json`.
3. **`agent_logs`**: `id`, `agent_id`, `timestamp`, `status`, `summary`, `output`, `tools_used_json`, `duration_ms`.
4. **`hubs`**: `id`, `hub_model_id` (`atonix/<slug>`), `name`, `logo_path`, `description`, `base_model_id`, `execution_mode`, `rule_preset`, `custom_rules`, `thinking_level`, `created_at`, `updated_at`.
5. **`hub_agents`**: `hub_id`, `agent_id`, `role_name`, `exec_order`, `enabled`.
6. **`hub_documents`**: `id`, `hub_id`, `file_name`, `file_type`, `file_path`, `file_size`, `status`, `chunk_count`, `preview_text`, `created_at`.
7. **`hub_document_chunks`**: `id`, `document_id`, `hub_id`, `chunk_index`, `content`.
8. **`hub_runs`**: `id`, `hub_id`, `timestamp`, `prompt_preview`, `participating_agents_json`, `citations_json`, `duration_ms`, `tokens_used`.
9. **`memory_profiles`**: `id` (`client_id`), `device_id`, `label`, `enabled`, `paused`, `retention_days`, `created_at`, `updated_at`.
10. **`memory_entries`**: `id`, `profile_id`, `category`, `content_encrypted` (Windows DPAPI + Base64), `source_client`, `confidence_status` (`confirmed` | `inferred`), `created_at`, `updated_at`, `last_used`, `expires_at`.
11. **`memory_retrievals`**: `id`, `profile_id`, `model_id`, `query_preview`, `entries_used`, `timestamp`.
12. **`devices` (Migrated)**: Added `client_id`, `device_model_number`, `ip_address`, `active_ai_model`, `first_connected`.

## 3. Phased Implementation Order
1. **Phase 1**: Update `Cargo.toml` (`lopdf`, `zip`, `quick-xml`, `base64`, `Win32_Security_Cryptography`), `types.rs`, `crypto.rs` (DPAPI), and `db.rs` migrations.
2. **Phase 2–3**: `agents.rs` (CRUD, 10-agent backend limit, `SKILLS.md` validation/import/export, rules presets, real MCP `tools/list` with descriptions + `tools/call` + confirmation gate, real `llama-server` execution loop + status/log events).
3. **Phase 4–6**: `hub.rs` (PDF/DOCX/TXT/MD text extraction, chunking, local BM25/keyword RAG retrieval with citations, sequential/parallel/specialist-handoff orchestration, `atonix/<slug>` virtual model registration in `/v1/models` and `/v1/chat/completions`).
4. **Phase 7–8**: `memory.rs` (Central Memory Service with Windows DPAPI encryption, secret-filtering guardrails, relevance retrieval, cross-model prompt injection for both GGUF and Hub requests, strict client isolation, export/import).
5. **Phase 9**: Connected Devices corrections (8 required columns, separate `Device Model Number` vs `Active AI Model`, edit hardware model, view device memory profile & usage stats).
6. **Phase 10**: Frontend pages (`Header`, `AgentsPage`, `HubPage`, `MemoryPage`, `DevicesPage`), unit & integration tests (`cargo test`), `tsc && vite build`, `tauri build`, and `/release/` packaging.
