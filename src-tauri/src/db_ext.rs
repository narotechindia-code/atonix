use crate::crypto::{contains_sensitive_secret, decrypt_secret, encrypt_secret};
use crate::db::Database;
use crate::types::{
    AgentExecutionLog, AgentInput, AgentMcpAssociation, AgentProfile, HubAgentLink, HubDocument,
    HubInput, HubProfile, HubRunRecord, MemoryEntry, MemoryProfile, MemoryRetrievalLog,
};
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use uuid::Uuid;

impl Database {
    // =========================================================================
    // AGENTS (Max 10 enforced in backend)
    // =========================================================================

    pub fn list_agents(&self) -> Result<Vec<AgentProfile>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, logo_path, description, category, work_instructions, skills_md, rule_preset, custom_rules, enabled, status, created_at, last_used
                 FROM agents ORDER BY created_at DESC",
            )
            .map_err(|e| e.to_string())?;

        let agents: Vec<AgentProfile> = stmt
            .query_map([], |r| {
                Ok(AgentProfile {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    logo_path: r.get(2)?,
                    description: r.get(3)?,
                    category: r.get(4)?,
                    work_instructions: r.get(5)?,
                    skills_md: r.get(6)?,
                    rule_preset: r.get(7)?,
                    custom_rules: r.get(8)?,
                    enabled: r.get::<_, i64>(9)? != 0,
                    status: r.get(10)?,
                    mcp_associations: vec![],
                    created_at: r.get(11)?,
                    last_used: r.get(12)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        drop(stmt);
        let mut result = Vec::with_capacity(agents.len());
        for mut a in agents {
            let mut astmt = conn
                .prepare("SELECT mcp_server_id, enabled, require_confirmation, allowed_tools_json FROM agent_mcp_associations WHERE agent_id = ?1")
                .map_err(|e| e.to_string())?;
            let assocs = astmt
                .query_map(params![a.id], |r| {
                    let tools_json: String = r.get(3)?;
                    Ok(AgentMcpAssociation {
                        mcp_server_id: r.get(0)?,
                        enabled: r.get::<_, i64>(1)? != 0,
                        require_confirmation: r.get::<_, i64>(2)? != 0,
                        allowed_tools: serde_json::from_str(&tools_json).unwrap_or_default(),
                    })
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            a.mcp_associations = assocs;
            result.push(a);
        }
        Ok(result)
    }

    pub fn get_agent(&self, id: &str) -> Result<Option<AgentProfile>, String> {
        Ok(self.list_agents()?.into_iter().find(|a| a.id == id))
    }

    pub fn upsert_agent(&self, input: AgentInput) -> Result<AgentProfile, String> {
        let name = input.name.trim();
        if name.is_empty() {
            return Err("Agent name cannot be empty".to_string());
        }
        if !input.skills_md.trim().is_empty() && !input.skills_md.contains('#') {
            return Err("SKILLS.md must contain at least one Markdown heading (#)".to_string());
        }

        let is_new = input.id.as_ref().map(|s| s.is_empty()).unwrap_or(true);
        let id = if is_new {
            Uuid::new_v4().to_string()
        } else {
            input.id.unwrap()
        };

        {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            if is_new {
                let count: i64 = conn
                    .query_row("SELECT COUNT(*) FROM agents", [], |r| r.get(0))
                    .map_err(|e| e.to_string())?;
                if count >= 10 {
                    return Err("Maximum limit of 10 custom agents reached. Delete or edit an existing agent.".to_string());
                }
            }

            let now = Utc::now().to_rfc3339();
            conn.execute(
                "INSERT INTO agents (id, name, logo_path, description, category, work_instructions, skills_md, rule_preset, custom_rules, enabled, status, created_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,'idle',?11)
                 ON CONFLICT(id) DO UPDATE SET name=?2, logo_path=?3, description=?4, category=?5, work_instructions=?6, skills_md=?7, rule_preset=?8, custom_rules=?9, enabled=?10",
                params![
                    id,
                    name,
                    input.logo_path,
                    input.description,
                    input.category,
                    input.work_instructions,
                    input.skills_md,
                    input.rule_preset,
                    input.custom_rules,
                    if input.enabled { 1 } else { 0 },
                    now
                ],
            )
            .map_err(|e| format!("Failed to save agent: {e}"))?;

            conn.execute("DELETE FROM agent_mcp_associations WHERE agent_id = ?1", params![id])
                .map_err(|e| e.to_string())?;

            for assoc in &input.mcp_associations {
                let tools_json = serde_json::to_string(&assoc.allowed_tools).unwrap_or_else(|_| "[]".to_string());
                conn.execute(
                    "INSERT INTO agent_mcp_associations (agent_id, mcp_server_id, enabled, require_confirmation, allowed_tools_json)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![
                        id,
                        assoc.mcp_server_id,
                        if assoc.enabled { 1 } else { 0 },
                        if assoc.require_confirmation { 1 } else { 0 },
                        tools_json
                    ],
                )
                .map_err(|e| e.to_string())?;
            }
        }

        self.get_agent(&id)?
            .ok_or_else(|| "Agent not found after save".to_string())
    }

    pub fn duplicate_agent(&self, id: &str) -> Result<AgentProfile, String> {
        let orig = self
            .get_agent(id)?
            .ok_or_else(|| "Agent not found".to_string())?;
        self.upsert_agent(AgentInput {
            id: None,
            name: format!("{} (Copy)", orig.name),
            logo_path: orig.logo_path,
            description: orig.description,
            category: orig.category,
            work_instructions: orig.work_instructions,
            skills_md: orig.skills_md,
            rule_preset: orig.rule_preset,
            custom_rules: orig.custom_rules,
            enabled: orig.enabled,
            mcp_associations: orig.mcp_associations,
        })
    }

    pub fn delete_agent(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM agents WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn set_agent_status(&self, id: &str, status: &str, touch_last_used: bool) {
        let Ok(conn) = self.conn.lock() else { return };
        if touch_last_used {
            let now = Utc::now().to_rfc3339();
            let _ = conn.execute(
                "UPDATE agents SET status = ?1, last_used = ?2 WHERE id = ?3",
                params![status, now, id],
            );
        } else {
            let _ = conn.execute("UPDATE agents SET status = ?1 WHERE id = ?2", params![status, id]);
        }
    }

    pub fn record_agent_log(&self, log: &AgentExecutionLog) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tools_json = serde_json::to_string(&log.tools_used).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            "INSERT INTO agent_logs (id, agent_id, timestamp, status, summary, output, tools_used_json, duration_ms)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
            params![
                log.id,
                log.agent_id,
                log.timestamp,
                log.status,
                log.summary,
                log.output,
                tools_json,
                log.duration_ms as i64
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_agent_logs(&self, agent_id: Option<&str>, limit: usize) -> Result<Vec<AgentExecutionLog>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let sql = if agent_id.is_some() {
            "SELECT id, agent_id, timestamp, status, summary, output, tools_used_json, duration_ms FROM agent_logs WHERE agent_id = ?1 ORDER BY timestamp DESC LIMIT ?2"
        } else {
            "SELECT id, agent_id, timestamp, status, summary, output, tools_used_json, duration_ms FROM agent_logs ORDER BY timestamp DESC LIMIT ?1"
        };
        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let mapper = |r: &rusqlite::Row| -> rusqlite::Result<AgentExecutionLog> {
            let tools_json: String = r.get(6)?;
            Ok(AgentExecutionLog {
                id: r.get(0)?,
                agent_id: r.get(1)?,
                timestamp: r.get(2)?,
                status: r.get(3)?,
                summary: r.get(4)?,
                output: r.get(5)?,
                tools_used: serde_json::from_str(&tools_json).unwrap_or_default(),
                duration_ms: r.get::<_, i64>(7)? as u64,
            })
        };
        let rows = if let Some(aid) = agent_id {
            stmt.query_map(params![aid, limit as i64], mapper)
        } else {
            stmt.query_map(params![limit as i64], mapper)
        }
        .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    // =========================================================================
    // HUBS & DOCUMENTS
    // =========================================================================

    fn slugify_hub(name: &str) -> String {
        let mut s = String::new();
        let mut prev_dash = false;
        for ch in name.trim().to_lowercase().chars() {
            if ch.is_ascii_alphanumeric() {
                s.push(ch);
                prev_dash = false;
            } else if !prev_dash && !s.is_empty() {
                s.push('-');
                prev_dash = true;
            }
        }
        let trimmed = s.trim_matches('-').to_string();
        if trimmed.is_empty() {
            "custom-hub".to_string()
        } else {
            trimmed
        }
    }

    pub fn list_hubs(&self) -> Result<Vec<HubProfile>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, hub_model_id, name, logo_path, description, base_model_id, execution_mode, rule_preset, custom_rules, thinking_level, created_at, updated_at
                 FROM hubs ORDER BY updated_at DESC",
            )
            .map_err(|e| e.to_string())?;

        let hubs: Vec<HubProfile> = stmt
            .query_map([], |r| {
                Ok(HubProfile {
                    id: r.get(0)?,
                    hub_model_id: r.get(1)?,
                    name: r.get(2)?,
                    logo_path: r.get(3)?,
                    description: r.get(4)?,
                    base_model_id: r.get(5)?,
                    execution_mode: r.get(6)?,
                    rule_preset: r.get(7)?,
                    custom_rules: r.get(8)?,
                    thinking_level: r.get(9)?,
                    agents: vec![],
                    documents: vec![],
                    created_at: r.get(10)?,
                    updated_at: r.get(11)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        drop(stmt);
        let mut out = Vec::with_capacity(hubs.len());
        for mut h in hubs {
            let mut astmt = conn
                .prepare("SELECT agent_id, role_name, exec_order, enabled FROM hub_agents WHERE hub_id = ?1 ORDER BY exec_order ASC")
                .map_err(|e| e.to_string())?;
            h.agents = astmt
                .query_map(params![h.id], |r| {
                    Ok(HubAgentLink {
                        agent_id: r.get(0)?,
                        role_name: r.get(1)?,
                        exec_order: r.get(2)?,
                        enabled: r.get::<_, i64>(3)? != 0,
                    })
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;

            let mut dstmt = conn
                .prepare("SELECT id, hub_id, file_name, file_type, file_path, file_size, status, chunk_count, preview_text, created_at FROM hub_documents WHERE hub_id = ?1 ORDER BY created_at DESC")
                .map_err(|e| e.to_string())?;
            h.documents = dstmt
                .query_map(params![h.id], |r| {
                    Ok(HubDocument {
                        id: r.get(0)?,
                        hub_id: r.get(1)?,
                        file_name: r.get(2)?,
                        file_type: r.get(3)?,
                        file_path: r.get(4)?,
                        file_size: r.get::<_, i64>(5)? as u64,
                        status: r.get(6)?,
                        chunk_count: r.get::<_, i64>(7)? as u32,
                        preview_text: r.get(8)?,
                        created_at: r.get(9)?,
                    })
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;

            out.push(h);
        }
        Ok(out)
    }

    pub fn get_hub(&self, id: &str) -> Result<Option<HubProfile>, String> {
        Ok(self.list_hubs()?.into_iter().find(|h| h.id == id))
    }

    pub fn get_hub_by_model_id(&self, model_id: &str) -> Result<Option<HubProfile>, String> {
        Ok(self
            .list_hubs()?
            .into_iter()
            .find(|h| h.hub_model_id.eq_ignore_ascii_case(model_id) || h.name.eq_ignore_ascii_case(model_id)))
    }

    pub fn upsert_hub(&self, input: HubInput) -> Result<HubProfile, String> {
        let name = input.name.trim();
        if name.is_empty() {
            return Err("Hub name cannot be empty".to_string());
        }
        if input.base_model_id.trim().is_empty() {
            return Err("Hub requires a base GGUF model".to_string());
        }
        if input.agents.len() > 10 {
            return Err("A Hub supports up to 10 selected agents".to_string());
        }

        let is_new = input.id.as_ref().map(|s| s.is_empty()).unwrap_or(true);
        let id = if is_new {
            Uuid::new_v4().to_string()
        } else {
            input.id.unwrap()
        };
        let hub_model_id = format!("atonix/{}", Self::slugify_hub(name));
        let now = Utc::now().to_rfc3339();

        {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            conn.execute(
                "INSERT INTO hubs (id, hub_model_id, name, logo_path, description, base_model_id, execution_mode, rule_preset, custom_rules, thinking_level, created_at, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?11)
                 ON CONFLICT(id) DO UPDATE SET hub_model_id=?2, name=?3, logo_path=?4, description=?5, base_model_id=?6, execution_mode=?7, rule_preset=?8, custom_rules=?9, thinking_level=?10, updated_at=?11",
                params![
                    id,
                    hub_model_id,
                    name,
                    input.logo_path,
                    input.description,
                    input.base_model_id,
                    input.execution_mode,
                    input.rule_preset,
                    input.custom_rules,
                    input.thinking_level,
                    now
                ],
            )
            .map_err(|e| format!("Failed to save Hub: {e}"))?;

            conn.execute("DELETE FROM hub_agents WHERE hub_id = ?1", params![id])
                .map_err(|e| e.to_string())?;

            for (idx, a) in input.agents.iter().enumerate() {
                conn.execute(
                    "INSERT INTO hub_agents (hub_id, agent_id, role_name, exec_order, enabled) VALUES (?1,?2,?3,?4,?5)",
                    params![id, a.agent_id, a.role_name, idx as i32, if a.enabled { 1 } else { 0 }],
                )
                .map_err(|e| e.to_string())?;
            }
        }

        self.get_hub(&id)?
            .ok_or_else(|| "Hub not found after save".to_string())
    }

    pub fn delete_hub(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM hubs WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn insert_hub_document(&self, doc: &HubDocument, chunks: &[String]) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO hub_documents (id, hub_id, file_name, file_type, file_path, file_size, status, chunk_count, preview_text, created_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            params![
                doc.id,
                doc.hub_id,
                doc.file_name,
                doc.file_type,
                doc.file_path,
                doc.file_size as i64,
                doc.status,
                chunks.len() as i64,
                doc.preview_text,
                doc.created_at
            ],
        )
        .map_err(|e| e.to_string())?;

        for (idx, c) in chunks.iter().enumerate() {
            conn.execute(
                "INSERT INTO hub_document_chunks (id, document_id, hub_id, chunk_index, content) VALUES (?1,?2,?3,?4,?5)",
                params![Uuid::new_v4().to_string(), doc.id, doc.hub_id, idx as i64, c],
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn delete_hub_document(&self, doc_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM hub_documents WHERE id = ?1", params![doc_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn search_hub_chunks(&self, hub_id: &str, query: &str, limit: usize) -> Result<Vec<(String, String)>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT d.file_name, c.content FROM hub_document_chunks c
                 JOIN hub_documents d ON d.id = c.document_id
                 WHERE c.hub_id = ?1",
            )
            .map_err(|e| e.to_string())?;

        let terms: Vec<String> = query
            .to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|t| t.len() >= 2)
            .map(|s| s.to_string())
            .collect();

        let rows = stmt
            .query_map(params![hub_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut scored: Vec<(usize, String, String)> = rows
            .into_iter()
            .map(|(fname, text)| {
                let lower = text.to_lowercase();
                let score = if terms.is_empty() {
                    1
                } else {
                    terms.iter().filter(|t| lower.contains(t.as_str())).count()
                };
                (score, fname, text)
            })
            .filter(|(s, _, _)| *s > 0)
            .collect();

        scored.sort_by(|a, b| b.0.cmp(&a.0));
        Ok(scored.into_iter().take(limit).map(|(_, f, t)| (f, t)).collect())
    }

    pub fn record_hub_run(&self, run: &HubRunRecord) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let agents_json = serde_json::to_string(&run.participating_agents).unwrap_or_else(|_| "[]".to_string());
        let cit_json = serde_json::to_string(&run.citations).unwrap_or_else(|_| "[]".to_string());
        conn.execute(
            "INSERT INTO hub_runs (id, hub_id, timestamp, prompt_preview, participating_agents_json, citations_json, duration_ms, tokens_used)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
            params![
                run.id,
                run.hub_id,
                run.timestamp,
                run.prompt_preview,
                agents_json,
                cit_json,
                run.duration_ms as i64,
                run.tokens_used as i64
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_hub_runs(&self, hub_id: &str, limit: usize) -> Result<Vec<HubRunRecord>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, hub_id, timestamp, prompt_preview, participating_agents_json, citations_json, duration_ms, tokens_used
                 FROM hub_runs WHERE hub_id = ?1 ORDER BY timestamp DESC LIMIT ?2",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![hub_id, limit as i64], |r| {
                let ag: String = r.get(4)?;
                let ct: String = r.get(5)?;
                Ok(HubRunRecord {
                    id: r.get(0)?,
                    hub_id: r.get(1)?,
                    timestamp: r.get(2)?,
                    prompt_preview: r.get(3)?,
                    participating_agents: serde_json::from_str(&ag).unwrap_or_default(),
                    citations: serde_json::from_str(&ct).unwrap_or_default(),
                    duration_ms: r.get::<_, i64>(6)? as u64,
                    tokens_used: r.get::<_, i64>(7)? as u64,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    // =========================================================================
    // MEMORY SERVICE (DPAPI Encrypted, Client-Isolated, Cross-Model)
    // =========================================================================

    pub fn ensure_memory_profile(&self, client_id: &str, device_id: Option<&str>, label: &str) -> Result<MemoryProfile, String> {
        let now = Utc::now().to_rfc3339();
        {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            let exists: Option<String> = conn
                .query_row("SELECT id FROM memory_profiles WHERE id = ?1", params![client_id], |r| r.get(0))
                .optional()
                .map_err(|e| e.to_string())?;
            if exists.is_none() {
                conn.execute(
                    "INSERT INTO memory_profiles (id, device_id, label, enabled, paused, retention_days, created_at, updated_at)
                     VALUES (?1,?2,?3,1,0,0,?4,?4)",
                    params![client_id, device_id, label, now],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        self.list_memory_profiles()?
            .into_iter()
            .find(|p| p.id == client_id)
            .ok_or_else(|| "Memory profile error".to_string())
    }

    pub fn list_memory_profiles(&self) -> Result<Vec<MemoryProfile>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT p.id, p.device_id, p.label, p.enabled, p.paused, p.retention_days, p.created_at, p.updated_at,
                        (SELECT COUNT(*) FROM memory_entries e WHERE e.profile_id = p.id) as cnt
                 FROM memory_profiles p ORDER BY p.updated_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(MemoryProfile {
                    id: r.get(0)?,
                    device_id: r.get(1)?,
                    label: r.get(2)?,
                    enabled: r.get::<_, i64>(3)? != 0,
                    paused: r.get::<_, i64>(4)? != 0,
                    retention_days: r.get::<_, i64>(5)? as u32,
                    created_at: r.get(6)?,
                    updated_at: r.get(7)?,
                    entry_count: r.get::<_, i64>(8)? as u64,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn update_memory_profile(&self, profile_id: &str, enabled: bool, paused: bool, retention_days: u32) -> Result<MemoryProfile, String> {
        let now = Utc::now().to_rfc3339();
        {
            let conn = self.conn.lock().map_err(|e| e.to_string())?;
            conn.execute(
                "UPDATE memory_profiles SET enabled=?1, paused=?2, retention_days=?3, updated_at=?4 WHERE id=?5",
                params![if enabled { 1 } else { 0 }, if paused { 1 } else { 0 }, retention_days as i64, now, profile_id],
            )
            .map_err(|e| e.to_string())?;
        }
        self.list_memory_profiles()?
            .into_iter()
            .find(|p| p.id == profile_id)
            .ok_or_else(|| "Memory profile not found".to_string())
    }

    pub fn add_memory_entry(
        &self,
        profile_id: &str,
        category: &str,
        content: &str,
        source_client: &str,
        confidence_status: &str,
    ) -> Result<MemoryEntry, String> {
        let clean = content.trim();
        if clean.is_empty() {
            return Err("Memory content cannot be empty".to_string());
        }
        if contains_sensitive_secret(clean) {
            return Err("Refused to store sensitive secret, API key, or password in Memory".to_string());
        }

        let enc = encrypt_secret(clean)?;
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO memory_entries (id, profile_id, category, content_encrypted, source_client, confidence_status, created_at, updated_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?7)",
            params![id, profile_id, category, enc, source_client, confidence_status, now],
        )
        .map_err(|e| e.to_string())?;
        let _ = conn.execute("UPDATE memory_profiles SET updated_at=?1 WHERE id=?2", params![now, profile_id]);

        Ok(MemoryEntry {
            id,
            profile_id: profile_id.to_string(),
            category: category.to_string(),
            content: clean.to_string(),
            source_client: source_client.to_string(),
            confidence_status: confidence_status.to_string(),
            created_at: now.clone(),
            updated_at: now,
            last_used: None,
            expires_at: None,
        })
    }

    pub fn list_memory_entries(&self, profile_id: &str) -> Result<Vec<MemoryEntry>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, profile_id, category, content_encrypted, source_client, confidence_status, created_at, updated_at, last_used, expires_at
                 FROM memory_entries WHERE profile_id = ?1 ORDER BY updated_at DESC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![profile_id], |r| {
                let enc: String = r.get(3)?;
                let dec = decrypt_secret(&enc).unwrap_or_else(|_| "[Encrypted]".to_string());
                Ok(MemoryEntry {
                    id: r.get(0)?,
                    profile_id: r.get(1)?,
                    category: r.get(2)?,
                    content: dec,
                    source_client: r.get(4)?,
                    confidence_status: r.get(5)?,
                    created_at: r.get(6)?,
                    updated_at: r.get(7)?,
                    last_used: r.get(8)?,
                    expires_at: r.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn update_memory_entry(&self, id: &str, category: &str, content: &str, confidence_status: &str) -> Result<(), String> {
        let clean = content.trim();
        if clean.is_empty() {
            return Err("Memory content cannot be empty".to_string());
        }
        if contains_sensitive_secret(clean) {
            return Err("Refused to store sensitive secret in Memory".to_string());
        }
        let enc = encrypt_secret(clean)?;
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE memory_entries SET category=?1, content_encrypted=?2, confidence_status=?3, updated_at=?4 WHERE id=?5",
            params![category, enc, confidence_status, now, id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_memory_entry(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM memory_entries WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn clear_profile_memory(&self, profile_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM memory_entries WHERE profile_id = ?1", params![profile_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn retrieve_relevant_memories(&self, profile_id: &str, query: &str, model_id: &str, limit: usize) -> Vec<MemoryEntry> {
        let Ok(profiles) = self.list_memory_profiles() else { return vec![] };
        let Some(prof) = profiles.into_iter().find(|p| p.id == profile_id) else { return vec![] };
        if !prof.enabled || prof.paused {
            return vec![];
        }
        let Ok(entries) = self.list_memory_entries(profile_id) else { return vec![] };
        if entries.is_empty() {
            return vec![];
        }

        let terms: Vec<String> = query
            .to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|t| t.len() >= 3)
            .map(|s| s.to_string())
            .collect();

        let mut scored: Vec<(usize, MemoryEntry)> = entries
            .into_iter()
            .map(|e| {
                let lower = format!("{} {}", e.category.to_lowercase(), e.content.to_lowercase());
                let mut score = if e.confidence_status == "confirmed" { 2 } else { 1 };
                for t in &terms {
                    if lower.contains(t.as_str()) {
                        score += 3;
                    }
                }
                if e.category == "Explicit Instructions" || e.category == "Communication Style" {
                    score += 1;
                }
                (score, e)
            })
            .collect();

        scored.sort_by(|a, b| b.0.cmp(&a.0));
        let chosen: Vec<MemoryEntry> = scored.into_iter().take(limit).map(|(_, e)| e).collect();

        if !chosen.is_empty() {
            let now = Utc::now().to_rfc3339();
            if let Ok(conn) = self.conn.lock() {
                for e in &chosen {
                    let _ = conn.execute("UPDATE memory_entries SET last_used=?1 WHERE id=?2", params![now, e.id]);
                }
                let preview: String = query.chars().take(80).collect();
                let _ = conn.execute(
                    "INSERT INTO memory_retrievals (id, profile_id, model_id, query_preview, entries_used, timestamp) VALUES (?1,?2,?3,?4,?5,?6)",
                    params![Uuid::new_v4().to_string(), profile_id, model_id, preview, chosen.len() as i64, now],
                );
            }
        }
        chosen
    }

    pub fn list_memory_retrievals(&self, profile_id: &str, limit: usize) -> Result<Vec<MemoryRetrievalLog>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, profile_id, model_id, query_preview, entries_used, timestamp FROM memory_retrievals WHERE profile_id = ?1 ORDER BY timestamp DESC LIMIT ?2")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![profile_id, limit as i64], |r| {
                Ok(MemoryRetrievalLog {
                    id: r.get(0)?,
                    profile_id: r.get(1)?,
                    model_id: r.get(2)?,
                    query_preview: r.get(3)?,
                    entries_used: r.get::<_, i64>(4)? as u32,
                    timestamp: r.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn enforces_10_agent_limit_in_backend() {
        let db = Database::open_in_memory(Path::new(".")).unwrap();
        for i in 1..=10 {
            let res = db.upsert_agent(AgentInput {
                id: None,
                name: format!("Agent {i}"),
                logo_path: None,
                description: "desc".into(),
                category: "General".into(),
                work_instructions: "Be helpful".into(),
                skills_md: "# Skill\nDo work".into(),
                rule_preset: "General Assistant".into(),
                custom_rules: String::new(),
                enabled: true,
                mcp_associations: vec![],
            });
            assert!(res.is_ok());
        }
        let eleventh = db.upsert_agent(AgentInput {
            id: None,
            name: "Agent 11".into(),
            logo_path: None,
            description: "desc".into(),
            category: "General".into(),
            work_instructions: "Be helpful".into(),
            skills_md: "# Skill\nDo work".into(),
            rule_preset: "General Assistant".into(),
            custom_rules: String::new(),
            enabled: true,
            mcp_associations: vec![],
        });
        assert!(eleventh.is_err());
    }

    #[test]
    fn memory_isolates_clients_and_blocks_secrets() {
        let db = Database::open_in_memory(Path::new(".")).unwrap();
        db.ensure_memory_profile("client-a", None, "Client A").unwrap();
        db.ensure_memory_profile("client-b", None, "Client B").unwrap();

        assert!(db
            .add_memory_entry("client-a", "Explicit Instructions", "My key is atonix_12345", "Client A", "confirmed")
            .is_err());

        db.add_memory_entry("client-a", "Technical Preferences", "Prefers Rust and Tauri 2", "Client A", "confirmed")
            .unwrap();

        let a_res = db.retrieve_relevant_memories("client-a", "Rust project", "model-1", 5);
        let b_res = db.retrieve_relevant_memories("client-b", "Rust project", "model-2", 5);
        assert_eq!(a_res.len(), 1);
        assert!(b_res.is_empty());
    }
}
