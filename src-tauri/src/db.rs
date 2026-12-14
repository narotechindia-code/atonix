use crate::types::{
    ApiKeyInfo, AppSettings, ConnectedDevice, DeviceInput, GeneratedApiKey, McpServerConfig,
    ModelProfile, ModelProfileUpdate, RequestLogEntry,
};
use chrono::Utc;
use rand::RngCore;
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use uuid::Uuid;

pub struct Database {
    pub(crate) conn: Mutex<Connection>,
    pub data_dir: PathBuf,
}

impl Database {
    pub fn open(data_dir: PathBuf) -> Result<Self, String> {
        std::fs::create_dir_all(&data_dir).map_err(|e| format!("Failed to create data dir: {e}"))?;
        let db_path = data_dir.join("atonix.db");
        let conn = Connection::open(&db_path).map_err(|e| format!("Failed to open SQLite DB: {e}"))?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
            .map_err(|e| format!("Failed to configure SQLite: {e}"))?;

        let db = Self {
            conn: Mutex::new(conn),
            data_dir,
        };
        db.migrate()?;
        Ok(db)
    }

    pub fn open_in_memory(data_dir: &Path) -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| format!("In-memory SQLite error: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
            data_dir: data_dir.to_path_buf(),
        };
        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS models (
                id TEXT PRIMARY KEY,
                file_path TEXT NOT NULL UNIQUE,
                file_name TEXT NOT NULL,
                file_hash TEXT NOT NULL,
                file_size_bytes INTEGER NOT NULL,
                display_name TEXT NOT NULL,
                logo_path TEXT,
                description TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT 'General',
                tags_json TEXT NOT NULL DEFAULT '[]',
                architecture TEXT NOT NULL,
                quantization TEXT NOT NULL,
                parameter_label TEXT NOT NULL,
                context_length INTEGER NOT NULL,
                default_context_window INTEGER NOT NULL,
                default_gpu_layers INTEGER NOT NULL,
                default_threads INTEGER NOT NULL,
                default_temperature REAL NOT NULL,
                default_top_p REAL NOT NULL,
                default_max_tokens INTEGER NOT NULL,
                is_default INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS devices (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                device_type TEXT NOT NULL,
                endpoint TEXT NOT NULL,
                secret TEXT,
                status TEXT NOT NULL DEFAULT 'disconnected',
                auth_status TEXT NOT NULL DEFAULT 'none',
                last_active TEXT,
                last_checked TEXT,
                latency_ms INTEGER,
                request_count INTEGER NOT NULL DEFAULT 0,
                token_count INTEGER NOT NULL DEFAULT 0,
                blocked INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS api_keys (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                prefix TEXT NOT NULL,
                key_hash TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL,
                last_used_at TEXT,
                revoked INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS request_logs (
                id TEXT PRIMARY KEY,
                timestamp TEXT NOT NULL,
                endpoint TEXT NOT NULL,
                model TEXT NOT NULL,
                status_code INTEGER NOT NULL,
                input_tokens INTEGER NOT NULL,
                output_tokens INTEGER NOT NULL,
                duration_ms INTEGER NOT NULL,
                tokens_per_sec REAL,
                success INTEGER NOT NULL,
                client_ip TEXT NOT NULL,
                error_message TEXT
            );

            CREATE TABLE IF NOT EXISTS token_counters (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                lifetime_input_tokens INTEGER NOT NULL DEFAULT 0,
                lifetime_output_tokens INTEGER NOT NULL DEFAULT 0,
                lifetime_requests INTEGER NOT NULL DEFAULT 0,
                daily_date TEXT NOT NULL DEFAULT '',
                daily_tokens INTEGER NOT NULL DEFAULT 0
            );

            INSERT OR IGNORE INTO token_counters (id, lifetime_input_tokens, lifetime_output_tokens, lifetime_requests, daily_date, daily_tokens)
            VALUES (1, 0, 0, 0, '', 0);

            CREATE TABLE IF NOT EXISTS settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                json TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS mcp_servers (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                command TEXT NOT NULL,
                args_json TEXT NOT NULL DEFAULT '[]',
                enabled INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS agents (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                logo_path TEXT,
                description TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT 'General',
                work_instructions TEXT NOT NULL DEFAULT '',
                skills_md TEXT NOT NULL DEFAULT '',
                rule_preset TEXT NOT NULL DEFAULT 'General Assistant',
                custom_rules TEXT NOT NULL DEFAULT '',
                enabled INTEGER NOT NULL DEFAULT 1,
                status TEXT NOT NULL DEFAULT 'idle',
                created_at TEXT NOT NULL,
                last_used TEXT
            );

            CREATE TABLE IF NOT EXISTS agent_mcp_associations (
                agent_id TEXT NOT NULL,
                mcp_server_id TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                require_confirmation INTEGER NOT NULL DEFAULT 1,
                allowed_tools_json TEXT NOT NULL DEFAULT '[]',
                PRIMARY KEY (agent_id, mcp_server_id),
                FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS agent_logs (
                id TEXT PRIMARY KEY,
                agent_id TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                status TEXT NOT NULL,
                summary TEXT NOT NULL,
                output TEXT NOT NULL,
                tools_used_json TEXT NOT NULL DEFAULT '[]',
                duration_ms INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS hubs (
                id TEXT PRIMARY KEY,
                hub_model_id TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                logo_path TEXT,
                description TEXT NOT NULL DEFAULT '',
                base_model_id TEXT NOT NULL,
                execution_mode TEXT NOT NULL DEFAULT 'sequential',
                rule_preset TEXT NOT NULL DEFAULT 'General',
                custom_rules TEXT NOT NULL DEFAULT '',
                thinking_level TEXT NOT NULL DEFAULT 'medium',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS hub_agents (
                hub_id TEXT NOT NULL,
                agent_id TEXT NOT NULL,
                role_name TEXT NOT NULL DEFAULT 'Specialist',
                exec_order INTEGER NOT NULL DEFAULT 0,
                enabled INTEGER NOT NULL DEFAULT 1,
                PRIMARY KEY (hub_id, agent_id),
                FOREIGN KEY (hub_id) REFERENCES hubs(id) ON DELETE CASCADE,
                FOREIGN KEY (agent_id) REFERENCES agents(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS hub_documents (
                id TEXT PRIMARY KEY,
                hub_id TEXT NOT NULL,
                file_name TEXT NOT NULL,
                file_type TEXT NOT NULL,
                file_path TEXT NOT NULL,
                file_size INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'indexed',
                chunk_count INTEGER NOT NULL DEFAULT 0,
                preview_text TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                FOREIGN KEY (hub_id) REFERENCES hubs(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS hub_document_chunks (
                id TEXT PRIMARY KEY,
                document_id TEXT NOT NULL,
                hub_id TEXT NOT NULL,
                chunk_index INTEGER NOT NULL,
                content TEXT NOT NULL,
                FOREIGN KEY (document_id) REFERENCES hub_documents(id) ON DELETE CASCADE,
                FOREIGN KEY (hub_id) REFERENCES hubs(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS hub_runs (
                id TEXT PRIMARY KEY,
                hub_id TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                prompt_preview TEXT NOT NULL,
                participating_agents_json TEXT NOT NULL DEFAULT '[]',
                citations_json TEXT NOT NULL DEFAULT '[]',
                duration_ms INTEGER NOT NULL DEFAULT 0,
                tokens_used INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (hub_id) REFERENCES hubs(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS memory_profiles (
                id TEXT PRIMARY KEY,
                device_id TEXT,
                label TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                paused INTEGER NOT NULL DEFAULT 0,
                retention_days INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS memory_entries (
                id TEXT PRIMARY KEY,
                profile_id TEXT NOT NULL,
                category TEXT NOT NULL,
                content_encrypted TEXT NOT NULL,
                source_client TEXT NOT NULL,
                confidence_status TEXT NOT NULL DEFAULT 'confirmed',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                last_used TEXT,
                expires_at TEXT,
                FOREIGN KEY (profile_id) REFERENCES memory_profiles(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS memory_retrievals (
                id TEXT PRIMARY KEY,
                profile_id TEXT NOT NULL,
                model_id TEXT NOT NULL,
                query_preview TEXT NOT NULL,
                entries_used INTEGER NOT NULL DEFAULT 0,
                timestamp TEXT NOT NULL,
                FOREIGN KEY (profile_id) REFERENCES memory_profiles(id) ON DELETE CASCADE
            );
            ",
        )
        .map_err(|e| format!("Migration failed: {e}"))?;
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN request_count INTEGER NOT NULL DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN token_count INTEGER NOT NULL DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN client_id TEXT NOT NULL DEFAULT ''", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN device_model_number TEXT NOT NULL DEFAULT 'N/A'", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN ip_address TEXT NOT NULL DEFAULT ''", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN active_ai_model TEXT NOT NULL DEFAULT ''", []);
        let _ = conn.execute("ALTER TABLE devices ADD COLUMN first_connected TEXT", []);
        let _ = conn.execute("ALTER TABLE models ADD COLUMN model_kind TEXT NOT NULL DEFAULT 'text_to_text'", []);
        let _ = conn.execute("ALTER TABLE models ADD COLUMN paired_image_model_id TEXT", []);
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS work_projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                root_path TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                permission_mode TEXT NOT NULL DEFAULT 'ask_before_edit',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS chat_conversations (
                id TEXT PRIMARY KEY,
                mode TEXT NOT NULL,
                title TEXT NOT NULL,
                pinned INTEGER NOT NULL DEFAULT 0,
                project_id TEXT,
                model_id TEXT,
                active_agent_id TEXT,
                active_hub_id TEXT,
                thinking_level TEXT NOT NULL DEFAULT 'off',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS chat_messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                model_id TEXT,
                agent_id TEXT,
                hub_id TEXT,
                thinking_level TEXT NOT NULL DEFAULT 'off',
                thinking_summary TEXT,
                status TEXT NOT NULL DEFAULT 'completed',
                input_tokens INTEGER NOT NULL DEFAULT 0,
                output_tokens INTEGER NOT NULL DEFAULT 0,
                tokens_per_sec REAL,
                latency_ms INTEGER,
                created_at TEXT NOT NULL,
                FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS chat_attachments (
                id TEXT PRIMARY KEY,
                message_id TEXT NOT NULL,
                file_name TEXT NOT NULL,
                file_path TEXT,
                file_type TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                file_size INTEGER NOT NULL DEFAULT 0,
                is_image INTEGER NOT NULL DEFAULT 0,
                preview_data_url TEXT,
                extracted_text TEXT,
                FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS file_edit_proposals (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                conversation_id TEXT NOT NULL,
                relative_path TEXT NOT NULL,
                operation TEXT NOT NULL,
                original_content TEXT,
                proposed_content TEXT,
                diff_text TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS browser_history (
                id TEXT PRIMARY KEY,
                url TEXT NOT NULL,
                title TEXT NOT NULL,
                visited_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS user_profile (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL DEFAULT '',
                avatar_data_url TEXT,
                date_of_birth TEXT NOT NULL DEFAULT '',
                nation TEXT NOT NULL DEFAULT '',
                state TEXT NOT NULL DEFAULT '',
                languages TEXT NOT NULL DEFAULT '',
                occupation TEXT NOT NULL DEFAULT '',
                timezone TEXT NOT NULL DEFAULT '',
                bio TEXT NOT NULL DEFAULT '',
                response_style TEXT NOT NULL DEFAULT 'Clear & Concise',
                updated_at TEXT NOT NULL DEFAULT ''
            );
            ",
        )
        .map_err(|e| format!("Chat migration failed: {e}"))?;
        Ok(())
    }

    pub fn list_models(&self) -> Result<Vec<ModelProfile>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, file_path, file_name, file_hash, file_size_bytes, display_name, logo_path,
                        description, category, tags_json, architecture, quantization, parameter_label,
                        context_length, default_context_window, default_gpu_layers, default_threads,
                        default_temperature, default_top_p, default_max_tokens, is_default, created_at, updated_at,
                        model_kind, paired_image_model_id
                 FROM models ORDER BY is_default DESC, created_at DESC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |r| {
                let tags_json: String = r.get(9)?;
                let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
                Ok(ModelProfile {
                    id: r.get(0)?,
                    file_path: r.get(1)?,
                    file_name: r.get(2)?,
                    file_hash: r.get(3)?,
                    file_size_bytes: r.get::<_, i64>(4)? as u64,
                    display_name: r.get(5)?,
                    logo_path: r.get(6)?,
                    description: r.get(7)?,
                    category: r.get(8)?,
                    tags,
                    architecture: r.get(10)?,
                    quantization: r.get(11)?,
                    parameter_label: r.get(12)?,
                    context_length: r.get::<_, i64>(13)? as u32,
                    default_context_window: r.get::<_, i64>(14)? as u32,
                    default_gpu_layers: r.get(15)?,
                    default_threads: r.get::<_, i64>(16)? as u32,
                    default_temperature: r.get(17)?,
                    default_top_p: r.get(18)?,
                    default_max_tokens: r.get::<_, i64>(19)? as u32,
                    is_default: r.get::<_, i64>(20)? != 0,
                    created_at: r.get(21)?,
                    updated_at: r.get(22)?,
                    model_kind: r.get::<_, Option<String>>(23)?.unwrap_or_else(|| "text_to_text".to_string()),
                    paired_image_model_id: r.get(24)?,
                })
            })
            .map_err(|e| e.to_string())?;

        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn get_model(&self, id: &str) -> Result<Option<ModelProfile>, String> {
        let models = self.list_models()?;
        Ok(models.into_iter().find(|m| m.id == id))
    }

    pub fn find_duplicate_model(&self, file_path: &str, file_hash: &str) -> Result<Option<String>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let existing: Option<String> = conn
            .query_row(
                "SELECT display_name FROM models WHERE file_path = ?1 OR file_hash = ?2 LIMIT 1",
                params![file_path, file_hash],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        Ok(existing)
    }

    pub fn insert_model(&self, m: &ModelProfile) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tags_json = serde_json::to_string(&m.tags).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            "INSERT INTO models (
                id, file_path, file_name, file_hash, file_size_bytes, display_name, logo_path,
                description, category, tags_json, architecture, quantization, parameter_label,
                context_length, default_context_window, default_gpu_layers, default_threads,
                default_temperature, default_top_p, default_max_tokens, is_default, created_at, updated_at,
                model_kind, paired_image_model_id
             ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25)",
            params![
                m.id,
                m.file_path,
                m.file_name,
                m.file_hash,
                m.file_size_bytes as i64,
                m.display_name,
                m.logo_path,
                m.description,
                m.category,
                tags_json,
                m.architecture,
                m.quantization,
                m.parameter_label,
                m.context_length as i64,
                m.default_context_window as i64,
                m.default_gpu_layers,
                m.default_threads as i64,
                m.default_temperature,
                m.default_top_p,
                m.default_max_tokens as i64,
                if m.is_default { 1 } else { 0 },
                m.created_at,
                m.updated_at,
                m.model_kind,
                m.paired_image_model_id,
            ],
        )
        .map_err(|e| format!("Failed to save model: {e}"))?;
        Ok(())
    }

    pub fn update_model_profile(&self, upd: ModelProfileUpdate) -> Result<ModelProfile, String> {
        let mut model = self
            .get_model(&upd.id)?
            .ok_or_else(|| "Model not found".to_string())?;

        if let Some(v) = upd.display_name {
            let trimmed = v.trim();
            if trimmed.is_empty() {
                return Err("Display name cannot be empty".to_string());
            }
            model.display_name = trimmed.to_string();
        }
        if let Some(lp) = upd.logo_path {
            model.logo_path = lp;
        }
        if let Some(v) = upd.description {
            model.description = v;
        }
        if let Some(v) = upd.category {
            model.category = v;
        }
        if let Some(v) = upd.tags {
            model.tags = v;
        }
        if let Some(v) = upd.default_context_window {
            model.default_context_window = v.max(256);
        }
        if let Some(v) = upd.default_gpu_layers {
            model.default_gpu_layers = v.max(0);
        }
        if let Some(v) = upd.default_threads {
            model.default_threads = v.max(1);
        }
        if let Some(v) = upd.default_temperature {
            model.default_temperature = v.clamp(0.0, 2.0);
        }
        if let Some(v) = upd.default_top_p {
            model.default_top_p = v.clamp(0.0, 1.0);
        }
        if let Some(v) = upd.default_max_tokens {
            model.default_max_tokens = v.max(1);
        }
        if let Some(v) = upd.model_kind {
            model.model_kind = v;
        }
        if let Some(v) = upd.paired_image_model_id {
            model.paired_image_model_id = v.filter(|s| !s.trim().is_empty());
        }
        model.updated_at = Utc::now().to_rfc3339();

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tags_json = serde_json::to_string(&model.tags).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            "UPDATE models SET display_name=?1, logo_path=?2, description=?3, category=?4, tags_json=?5,
             default_context_window=?6, default_gpu_layers=?7, default_threads=?8, default_temperature=?9,
             default_top_p=?10, default_max_tokens=?11, updated_at=?12, model_kind=?13, paired_image_model_id=?14 WHERE id=?15",
            params![
                model.display_name,
                model.logo_path,
                model.description,
                model.category,
                tags_json,
                model.default_context_window as i64,
                model.default_gpu_layers,
                model.default_threads as i64,
                model.default_temperature,
                model.default_top_p,
                model.default_max_tokens as i64,
                model.updated_at,
                model.model_kind,
                model.paired_image_model_id,
                model.id,
            ],
        )
        .map_err(|e| format!("Failed to update model profile: {e}"))?;

        Ok(model)
    }

    pub fn remove_model(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM models WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn set_default_model(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("UPDATE models SET is_default = 0", [])
            .map_err(|e| e.to_string())?;
        conn.execute("UPDATE models SET is_default = 1 WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    // API Keys
    fn hash_key(raw: &str) -> String {
        let mut hasher = Sha256::new();
        hasher.update(raw.as_bytes());
        hex::encode(hasher.finalize())
    }

    pub fn generate_api_key(&self, name: &str) -> Result<GeneratedApiKey, String> {
        let mut bytes = [0u8; 24];
        rand::rngs::OsRng.fill_bytes(&mut bytes);
        let raw_key = format!("atonix_{}", hex::encode(bytes));
        let prefix = format!("{}...", &raw_key[..14]);
        let key_hash = Self::hash_key(&raw_key);
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO api_keys (id, name, prefix, key_hash, created_at, revoked) VALUES (?1, ?2, ?3, ?4, ?5, 0)",
            params![id, name.trim(), prefix, key_hash, now],
        )
        .map_err(|e| format!("Failed to create API key: {e}"))?;

        Ok(GeneratedApiKey {
            info: ApiKeyInfo {
                id,
                name: name.trim().to_string(),
                prefix,
                created_at: now,
                last_used_at: None,
                revoked: false,
            },
            plaintext_key: raw_key,
        })
    }

    pub fn list_api_keys(&self) -> Result<Vec<ApiKeyInfo>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, name, prefix, created_at, last_used_at, revoked FROM api_keys ORDER BY created_at DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ApiKeyInfo {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    prefix: r.get(2)?,
                    created_at: r.get(3)?,
                    last_used_at: r.get(4)?,
                    revoked: r.get::<_, i64>(5)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn verify_api_key(&self, raw_key: &str) -> Result<bool, String> {
        let key_hash = Self::hash_key(raw_key);
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let found: Option<String> = conn
            .query_row(
                "SELECT id FROM api_keys WHERE key_hash = ?1 AND revoked = 0",
                params![key_hash],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        if let Some(id) = found {
            let now = Utc::now().to_rfc3339();
            let _ = conn.execute("UPDATE api_keys SET last_used_at = ?1 WHERE id = ?2", params![now, id]);
            return Ok(true);
        }
        Ok(false)
    }

    pub fn revoke_api_key(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("UPDATE api_keys SET revoked = 1 WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn count_active_api_keys(&self) -> Result<usize, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM api_keys WHERE revoked = 0", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        Ok(count as usize)
    }

    // Request Logs & Lifetime Token Counters
    pub fn record_request(&self, entry: &RequestLogEntry) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO request_logs (id, timestamp, endpoint, model, status_code, input_tokens, output_tokens, duration_ms, tokens_per_sec, success, client_ip, error_message)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
            params![
                entry.id,
                entry.timestamp,
                entry.endpoint,
                entry.model,
                entry.status_code as i64,
                entry.input_tokens as i64,
                entry.output_tokens as i64,
                entry.duration_ms as i64,
                entry.tokens_per_sec,
                if entry.success { 1 } else { 0 },
                entry.client_ip,
                entry.error_message,
            ],
        )
        .map_err(|e| e.to_string())?;

        let today = Utc::now().format("%Y-%m-%d").to_string();
        let total_req_tokens = (entry.input_tokens + entry.output_tokens) as i64;
        let current_date: String = conn
            .query_row("SELECT daily_date FROM token_counters WHERE id = 1", [], |r| r.get(0))
            .unwrap_or_default();

        if current_date == today {
            conn.execute(
                "UPDATE token_counters SET
                 lifetime_input_tokens = lifetime_input_tokens + ?1,
                 lifetime_output_tokens = lifetime_output_tokens + ?2,
                 lifetime_requests = lifetime_requests + 1,
                 daily_tokens = daily_tokens + ?3
                 WHERE id = 1",
                params![entry.input_tokens as i64, entry.output_tokens as i64, total_req_tokens],
            )
            .map_err(|e| e.to_string())?;
        } else {
            conn.execute(
                "UPDATE token_counters SET
                 lifetime_input_tokens = lifetime_input_tokens + ?1,
                 lifetime_output_tokens = lifetime_output_tokens + ?2,
                 lifetime_requests = lifetime_requests + 1,
                 daily_date = ?3,
                 daily_tokens = ?4
                 WHERE id = 1",
                params![entry.input_tokens as i64, entry.output_tokens as i64, today, total_req_tokens],
            )
            .map_err(|e| e.to_string())?;
        }

        Ok(())
    }

    pub fn get_lifetime_counters(&self) -> Result<(u64, u64, u64, u64), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let today = Utc::now().format("%Y-%m-%d").to_string();
        let row = conn
            .query_row(
                "SELECT lifetime_input_tokens, lifetime_output_tokens, lifetime_requests, daily_date, daily_tokens FROM token_counters WHERE id = 1",
                [],
                |r| {
                    let li: i64 = r.get(0)?;
                    let lo: i64 = r.get(1)?;
                    let lr: i64 = r.get(2)?;
                    let dd: String = r.get(3)?;
                    let dt: i64 = r.get(4)?;
                    let daily = if dd == today { dt as u64 } else { 0 };
                    Ok((li as u64, lo as u64, lr as u64, daily))
                },
            )
            .map_err(|e| e.to_string())?;
        Ok(row)
    }

    pub fn get_request_logs(&self, limit: usize) -> Result<Vec<RequestLogEntry>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, timestamp, endpoint, model, status_code, input_tokens, output_tokens, duration_ms, tokens_per_sec, success, client_ip, error_message
                 FROM request_logs ORDER BY timestamp DESC LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![limit as i64], |r| {
                Ok(RequestLogEntry {
                    id: r.get(0)?,
                    timestamp: r.get(1)?,
                    endpoint: r.get(2)?,
                    model: r.get(3)?,
                    status_code: r.get::<_, i64>(4)? as u16,
                    input_tokens: r.get::<_, i64>(5)? as u64,
                    output_tokens: r.get::<_, i64>(6)? as u64,
                    duration_ms: r.get::<_, i64>(7)? as u64,
                    tokens_per_sec: r.get(8)?,
                    success: r.get::<_, i64>(9)? != 0,
                    client_ip: r.get(10)?,
                    error_message: r.get(11)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    // Connected Devices
    pub fn list_devices(&self) -> Result<Vec<ConnectedDevice>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, name, device_type, endpoint, secret, status, auth_status, last_active, last_checked, latency_ms, request_count, token_count, blocked, client_id, device_model_number, ip_address, active_ai_model, first_connected FROM devices ORDER BY last_active DESC, name ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                let secret: Option<String> = r.get(4)?;
                let id: String = r.get(0)?;
                let cid: String = r.get::<_, String>(13).unwrap_or_default();
                let model_num: String = r.get::<_, String>(14).unwrap_or_else(|_| "N/A".to_string());
                Ok(ConnectedDevice {
                    id: id.clone(),
                    client_id: if cid.is_empty() { id } else { cid },
                    name: r.get(1)?,
                    device_model_number: if model_num.is_empty() { "N/A".to_string() } else { model_num },
                    device_type: r.get(2)?,
                    endpoint: r.get(3)?,
                    ip_address: r.get::<_, String>(15).unwrap_or_default(),
                    active_ai_model: r.get::<_, String>(16).unwrap_or_default(),
                    status: r.get(5)?,
                    auth_status: r.get(6)?,
                    has_secret: secret.map(|s| !s.is_empty()).unwrap_or(false),
                    first_connected: r.get(17).unwrap_or(None),
                    last_active: r.get(7)?,
                    last_checked: r.get(8)?,
                    latency_ms: r.get::<_, Option<i64>>(9)?.map(|v| v as u64),
                    request_count: r.get::<_, i64>(10).unwrap_or(0) as u64,
                    token_count: r.get::<_, i64>(11).unwrap_or(0) as u64,
                    blocked: r.get::<_, i64>(12).unwrap_or(0) != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn upsert_device(&self, input: DeviceInput) -> Result<ConnectedDevice, String> {
        let id = input.id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let conn = self.conn.lock().map_err(|e| e.to_string())?;

        let existing_secret: Option<String> = conn
            .query_row("SELECT secret FROM devices WHERE id = ?1", params![id], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?
            .flatten();

        let secret = match input.secret {
            Some(s) if !s.trim().is_empty() => Some(s),
            _ => existing_secret,
        };
        let auth_status = if secret.as_ref().map(|s| !s.is_empty()).unwrap_or(false) {
            "authenticated"
        } else {
            "none"
        };
        let hw_model = input
            .device_model_number
            .map(|s| if s.trim().is_empty() { "N/A".to_string() } else { s.trim().to_string() })
            .unwrap_or_else(|| "N/A".to_string());
        let now = Utc::now().to_rfc3339();

        conn.execute(
            "INSERT INTO devices (id, client_id, name, device_model_number, device_type, endpoint, secret, status, auth_status, first_connected)
             VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?6, 'disconnected', ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET name=?2, device_model_number=?3, device_type=?4, endpoint=?5, secret=?6, auth_status=?7",
            params![id, input.name.trim(), hw_model, input.device_type, input.endpoint.trim(), secret, auth_status, now],
        )
        .map_err(|e| format!("Failed to save device: {e}"))?;

        drop(conn);
        self.list_devices()?
            .into_iter()
            .find(|d| d.id == id)
            .ok_or_else(|| "Device not found after save".to_string())
    }

    pub fn get_device_with_secret(&self, id: &str) -> Result<(ConnectedDevice, Option<String>), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.query_row(
            "SELECT id, name, device_type, endpoint, secret, status, auth_status, last_active, last_checked, latency_ms, request_count, token_count, blocked, client_id, device_model_number, ip_address, active_ai_model, first_connected FROM devices WHERE id = ?1",
            params![id],
            |r| {
                let secret: Option<String> = r.get(4)?;
                let rid: String = r.get(0)?;
                let cid: String = r.get::<_, String>(13).unwrap_or_default();
                let model_num: String = r.get::<_, String>(14).unwrap_or_else(|_| "N/A".to_string());
                let dev = ConnectedDevice {
                    id: rid.clone(),
                    client_id: if cid.is_empty() { rid } else { cid },
                    name: r.get(1)?,
                    device_model_number: if model_num.is_empty() { "N/A".to_string() } else { model_num },
                    device_type: r.get(2)?,
                    endpoint: r.get(3)?,
                    ip_address: r.get::<_, String>(15).unwrap_or_default(),
                    active_ai_model: r.get::<_, String>(16).unwrap_or_default(),
                    status: r.get(5)?,
                    auth_status: r.get(6)?,
                    has_secret: secret.as_ref().map(|s| !s.is_empty()).unwrap_or(false),
                    first_connected: r.get(17).unwrap_or(None),
                    last_active: r.get(7)?,
                    last_checked: r.get(8)?,
                    latency_ms: r.get::<_, Option<i64>>(9)?.map(|v| v as u64),
                    request_count: r.get::<_, i64>(10).unwrap_or(0) as u64,
                    token_count: r.get::<_, i64>(11).unwrap_or(0) as u64,
                    blocked: r.get::<_, i64>(12).unwrap_or(0) != 0,
                };
                Ok((dev, secret))
            },
        )
        .map_err(|e| format!("Device not found: {e}"))
    }

    pub fn is_client_ip_blocked(&self, client_ip: &str) -> bool {
        let Ok(conn) = self.conn.lock() else { return false };
        let endpoint_key = format!("client://{client_ip}");
        conn.query_row(
            "SELECT blocked FROM devices WHERE endpoint = ?1 OR endpoint LIKE ?2 LIMIT 1",
            params![endpoint_key, format!("%{client_ip}%")],
            |r| r.get::<_, i64>(0),
        )
        .map(|b| b != 0)
        .unwrap_or(false)
    }

    pub fn record_observed_client(
        &self,
        client_id_hdr: Option<&str>,
        client_ip: &str,
        user_agent: Option<&str>,
        active_model: Option<&str>,
        tokens: u64,
    ) -> String {
        let Ok(conn) = self.conn.lock() else { return client_ip.to_string() };
        let now = Utc::now().to_rfc3339();
        let stable_cid = client_id_hdr
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("ip:{client_ip}"));
        let endpoint_key = format!("client://{client_ip}");

        let existing: Option<(String, i64)> = conn
            .query_row(
                "SELECT id, blocked FROM devices WHERE client_id = ?1 OR endpoint = ?2 LIMIT 1",
                params![stable_cid, endpoint_key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .unwrap_or(None);

        let model_str = active_model.unwrap_or("");

        if let Some((id, blocked)) = existing {
            let status = if blocked != 0 { "blocked" } else { "connected" };
            let _ = conn.execute(
                "UPDATE devices SET status=?1, auth_status='authenticated', ip_address=?2, active_ai_model=CASE WHEN ?3 != '' THEN ?3 ELSE active_ai_model END, last_active=?4, last_checked=?4, request_count=request_count+1, token_count=token_count+?5 WHERE id=?6",
                params![status, client_ip, model_str, now, tokens as i64, id],
            );
            id
        } else {
            let id = Uuid::new_v4().to_string();
            let ua_lower = user_agent.unwrap_or("").to_lowercase();
            let (name, dtype) = if ua_lower.contains("dart") || ua_lower.contains("flutter") || ua_lower.contains("android") || !client_ip.starts_with("127.") {
                (format!("Mobile / LAN Client ({client_ip})"), "Client")
            } else {
                (format!("Local Client ({client_ip})"), "Local App")
            };
            let _ = conn.execute(
                "INSERT INTO devices (id, client_id, name, device_model_number, device_type, endpoint, ip_address, active_ai_model, secret, status, auth_status, first_connected, last_active, last_checked, request_count, token_count, blocked)
                 VALUES (?1, ?2, ?3, 'N/A', ?4, ?5, ?6, ?7, NULL, 'connected', 'authenticated', ?8, ?8, ?8, 1, ?9, 0)",
                params![id, stable_cid, name, dtype, endpoint_key, client_ip, model_str, now, tokens as i64],
            );
            id
        }
    }

    pub fn set_device_blocked(&self, id: &str, blocked: bool) -> Result<ConnectedDevice, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let next_status = if blocked { "blocked" } else { "disconnected" };
        conn.execute(
            "UPDATE devices SET blocked=?1, status=?2 WHERE id=?3",
            params![if blocked { 1 } else { 0 }, next_status, id],
        )
        .map_err(|e| e.to_string())?;
        drop(conn);
        self.list_devices()?
            .into_iter()
            .find(|d| d.id == id)
            .ok_or_else(|| "Device not found".to_string())
    }

    pub fn update_device_status(
        &self,
        id: &str,
        status: &str,
        auth_status: &str,
        last_active: Option<String>,
        latency_ms: Option<u64>,
    ) -> Result<ConnectedDevice, String> {
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE devices SET status=?1, auth_status=?2, last_active=COALESCE(?3, last_active), last_checked=?4, latency_ms=?5 WHERE id=?6",
            params![status, auth_status, last_active, now, latency_ms.map(|v| v as i64), id],
        )
        .map_err(|e| e.to_string())?;
        drop(conn);
        self.list_devices()?
            .into_iter()
            .find(|d| d.id == id)
            .ok_or_else(|| "Device not found".to_string())
    }

    pub fn remove_device(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM devices WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn clear_request_logs(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM request_logs", [])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn reset_settings(&self) -> Result<AppSettings, String> {
        let def = AppSettings::default();
        self.save_settings(&def)?;
        Ok(def)
    }

    // Settings
    pub fn get_settings(&self) -> Result<AppSettings, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let json: Option<String> = conn
            .query_row("SELECT json FROM settings WHERE id = 1", [], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;

        match json {
            Some(j) => Ok(serde_json::from_str(&j).unwrap_or_default()),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), String> {
        let json = serde_json::to_string(settings).map_err(|e| e.to_string())?;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO settings (id, json) VALUES (1, ?1) ON CONFLICT(id) DO UPDATE SET json = ?1",
            params![json],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    // MCP Servers
    pub fn list_mcp_servers(&self) -> Result<Vec<McpServerConfig>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, name, command, args_json, enabled FROM mcp_servers ORDER BY name ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                let args_json: String = r.get(3)?;
                let args: Vec<String> = serde_json::from_str(&args_json).unwrap_or_default();
                Ok(McpServerConfig {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    command: r.get(2)?,
                    args,
                    enabled: r.get::<_, i64>(4)? != 0,
                    status: "stopped".to_string(),
                    tools: vec![],
                    tool_details: vec![],
                    last_error: None,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn save_mcp_server(&self, id: &str, name: &str, command: &str, args: &[String], enabled: bool) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let args_json = serde_json::to_string(args).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            "INSERT INTO mcp_servers (id, name, command, args_json, enabled) VALUES (?1,?2,?3,?4,?5)
             ON CONFLICT(id) DO UPDATE SET name=?2, command=?3, args_json=?4, enabled=?5",
            params![id, name, command, args_json, if enabled { 1 } else { 0 }],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn remove_mcp_server(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM mcp_servers WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_key_hashing_and_revocation() {
        let db = Database::open_in_memory(Path::new(".")).unwrap();
        let gen = db.generate_api_key("Test Key").unwrap();
        assert!(gen.plaintext_key.starts_with("atonix_"));
        assert!(db.verify_api_key(&gen.plaintext_key).unwrap());
        assert!(!db.verify_api_key("atonix_invalid").unwrap());

        db.revoke_api_key(&gen.info.id).unwrap();
        assert!(!db.verify_api_key(&gen.plaintext_key).unwrap());
    }

    #[test]
    fn settings_persist_roundtrip() {
        let db = Database::open_in_memory(Path::new(".")).unwrap();
        let mut s = AppSettings::default();
        s.api_port = 9090;
        s.default_gpu_layers = 42;
        db.save_settings(&s).unwrap();
        let loaded = db.get_settings().unwrap();
        assert_eq!(loaded.api_port, 9090);
        assert_eq!(loaded.default_gpu_layers, 42);
    }
}
