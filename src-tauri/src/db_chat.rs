use crate::db::Database;
use crate::types::{
    BrowserHistoryEntry, ChatAttachment, ChatConversation, ChatMessage, FileEditProposal, WorkProject,
};
use chrono::Utc;
use rusqlite::params;
use uuid::Uuid;

impl Database {
    // --- WORK PROJECTS ---

    pub fn list_projects(&self) -> Result<Vec<WorkProject>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, root_path, description, permission_mode, created_at, updated_at
                 FROM work_projects ORDER BY updated_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(WorkProject {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    root_path: r.get(2)?,
                    description: r.get(3)?,
                    permission_mode: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn get_project(&self, id: &str) -> Result<Option<WorkProject>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, root_path, description, permission_mode, created_at, updated_at
                 FROM work_projects WHERE id=?1",
            )
            .map_err(|e| e.to_string())?;
        let mut rows = stmt
            .query_map(params![id], |r| {
                Ok(WorkProject {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    root_path: r.get(2)?,
                    description: r.get(3)?,
                    permission_mode: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        match rows.next() {
            Some(Ok(p)) => Ok(Some(p)),
            Some(Err(e)) => Err(e.to_string()),
            None => Ok(None),
        }
    }

    pub fn create_or_open_project(
        &self,
        name: &str,
        root_path: &str,
        description: &str,
        permission_mode: &str,
    ) -> Result<WorkProject, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM work_projects WHERE root_path=?1",
                params![root_path],
                |r| r.get(0),
            )
            .ok();
        let id = if let Some(eid) = existing {
            conn.execute(
                "UPDATE work_projects SET name=?2, description=?3, updated_at=?4 WHERE id=?1",
                params![eid, name, description, now],
            )
            .map_err(|e| e.to_string())?;
            eid
        } else {
            let new_id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO work_projects (id, name, root_path, description, permission_mode, created_at, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7)",
                params![new_id, name, root_path, description, permission_mode, now, now],
            )
            .map_err(|e| e.to_string())?;
            new_id
        };
        drop(conn);
        self.get_project(&id)?
            .ok_or_else(|| "Project not found after save".to_string())
    }

    pub fn update_project_permission(&self, id: &str, permission_mode: &str) -> Result<WorkProject, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE work_projects SET permission_mode=?2, updated_at=?3 WHERE id=?1",
            params![id, permission_mode, now],
        )
        .map_err(|e| e.to_string())?;
        drop(conn);
        self.get_project(id)?
            .ok_or_else(|| "Project not found".to_string())
    }

    pub fn delete_project_record(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM work_projects WHERE id=?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    // --- CHAT CONVERSATIONS (CASUAL / WORK SEPARATED) ---

    pub fn list_conversations(&self, mode: &str, search: Option<&str>) -> Result<Vec<ChatConversation>, String> {
        let normalized_mode = if mode == "work" { "work" } else { "casual" };
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let query_str = search.unwrap_or("").trim().to_lowercase();

        let mut stmt = if query_str.is_empty() {
            conn.prepare(
                "SELECT id, mode, title, pinned, project_id, model_id, active_agent_id, active_hub_id, thinking_level, created_at, updated_at
                 FROM chat_conversations
                 WHERE mode=?1
                 ORDER BY pinned DESC, updated_at DESC",
            )
            .map_err(|e| e.to_string())?
        } else {
            conn.prepare(
                "SELECT DISTINCT c.id, c.mode, c.title, c.pinned, c.project_id, c.model_id, c.active_agent_id, c.active_hub_id, c.thinking_level, c.created_at, c.updated_at
                 FROM chat_conversations c
                 LEFT JOIN chat_messages m ON m.conversation_id = c.id
                 LEFT JOIN work_projects p ON p.id = c.project_id
                 WHERE c.mode=?1
                   AND (
                     LOWER(c.title) LIKE ?2
                     OR LOWER(COALESCE(m.content, '')) LIKE ?2
                     OR (c.mode = 'work' AND LOWER(COALESCE(p.name, '')) LIKE ?2)
                   )
                 ORDER BY c.pinned DESC, c.updated_at DESC",
            )
            .map_err(|e| e.to_string())?
        };

        let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<ChatConversation> {
            Ok(ChatConversation {
                id: r.get(0)?,
                mode: r.get(1)?,
                title: r.get(2)?,
                pinned: r.get::<_, i64>(3)? != 0,
                project_id: r.get(4)?,
                model_id: r.get(5)?,
                active_agent_id: r.get(6)?,
                active_hub_id: r.get(7)?,
                thinking_level: r.get(8)?,
                created_at: r.get(9)?,
                updated_at: r.get(10)?,
            })
        };

        let rows = if query_str.is_empty() {
            stmt.query_map(params![normalized_mode], map_row)
        } else {
            let pattern = format!("%{query_str}%");
            stmt.query_map(params![normalized_mode, pattern], map_row)
        }
        .map_err(|e| e.to_string())?;

        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn get_conversation(&self, id: &str) -> Result<Option<ChatConversation>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, mode, title, pinned, project_id, model_id, active_agent_id, active_hub_id, thinking_level, created_at, updated_at
                 FROM chat_conversations WHERE id=?1",
            )
            .map_err(|e| e.to_string())?;
        let mut rows = stmt
            .query_map(params![id], |r| {
                Ok(ChatConversation {
                    id: r.get(0)?,
                    mode: r.get(1)?,
                    title: r.get(2)?,
                    pinned: r.get::<_, i64>(3)? != 0,
                    project_id: r.get(4)?,
                    model_id: r.get(5)?,
                    active_agent_id: r.get(6)?,
                    active_hub_id: r.get(7)?,
                    thinking_level: r.get(8)?,
                    created_at: r.get(9)?,
                    updated_at: r.get(10)?,
                })
            })
            .map_err(|e| e.to_string())?;
        match rows.next() {
            Some(Ok(c)) => Ok(Some(c)),
            Some(Err(e)) => Err(e.to_string()),
            None => Ok(None),
        }
    }

    pub fn create_conversation(
        &self,
        mode: &str,
        title: Option<&str>,
        project_id: Option<&str>,
        model_id: Option<&str>,
    ) -> Result<ChatConversation, String> {
        let normalized_mode = if mode == "work" { "work" } else { "casual" };
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        let default_title = if normalized_mode == "work" {
            "New Work Chat"
        } else {
            "New Chat"
        };
        let final_title = title.filter(|t| !t.trim().is_empty()).unwrap_or(default_title);
        conn.execute(
            "INSERT INTO chat_conversations (id, mode, title, pinned, project_id, model_id, active_agent_id, active_hub_id, thinking_level, created_at, updated_at)
             VALUES (?1,?2,?3,0,?4,?5,NULL,NULL,'off',?6,?7)",
            params![id, normalized_mode, final_title, project_id, model_id, now, now],
        )
        .map_err(|e| e.to_string())?;
        drop(conn);
        self.get_conversation(&id)?
            .ok_or_else(|| "Conversation creation failed".to_string())
    }

    pub fn update_conversation_with_flags(
        &self,
        id: &str,
        title: Option<&str>,
        pinned: Option<bool>,
        project_id: Option<Option<&str>>,
        model_id: Option<Option<&str>>,
        active_agent_id: Option<Option<&str>>,
        active_hub_id: Option<Option<&str>>,
        clear_agent: bool,
        clear_hub: bool,
        thinking_level: Option<&str>,
    ) -> Result<ChatConversation, String> {
        let existing = self
            .get_conversation(id)?
            .ok_or_else(|| "Conversation not found".to_string())?;
        let new_title = title.unwrap_or(&existing.title).trim().to_string();
        let new_pinned = pinned.unwrap_or(existing.pinned);
        let new_project = match project_id {
            Some(p) => p.map(|s| s.to_string()),
            None => existing.project_id,
        };
        let new_model = match model_id {
            Some(m) => m.map(|s| s.to_string()),
            None => existing.model_id,
        };
        let new_agent = if clear_agent {
            None
        } else {
            match active_agent_id {
                Some(a) => a.map(|s| s.to_string()),
                None => existing.active_agent_id,
            }
        };
        let new_hub = if clear_hub {
            None
        } else {
            match active_hub_id {
                Some(h) => h.map(|s| s.to_string()),
                None => existing.active_hub_id,
            }
        };
        let new_thinking = thinking_level.unwrap_or(&existing.thinking_level).to_string();
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE chat_conversations
             SET title=?2, pinned=?3, project_id=?4, model_id=?5, active_agent_id=?6, active_hub_id=?7, thinking_level=?8, updated_at=?9
             WHERE id=?1",
            params![
                id,
                if new_title.is_empty() { existing.title } else { new_title },
                if new_pinned { 1 } else { 0 },
                new_project,
                new_model,
                new_agent,
                new_hub,
                new_thinking,
                now
            ],
        )
        .map_err(|e| e.to_string())?;
        drop(conn);
        self.get_conversation(id)?
            .ok_or_else(|| "Conversation not found".to_string())
    }

    pub fn delete_conversation(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM chat_conversations WHERE id=?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    // --- MESSAGES & ATTACHMENTS ---

    pub fn list_messages(&self, conversation_id: &str) -> Result<Vec<ChatMessage>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, conversation_id, role, content, model_id, agent_id, hub_id, thinking_level, thinking_summary, status, input_tokens, output_tokens, tokens_per_sec, latency_ms, created_at
                 FROM chat_messages WHERE conversation_id=?1 ORDER BY created_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let mut msgs = stmt
            .query_map(params![conversation_id], |r| {
                Ok(ChatMessage {
                    id: r.get(0)?,
                    conversation_id: r.get(1)?,
                    role: r.get(2)?,
                    content: r.get(3)?,
                    model_id: r.get(4)?,
                    agent_id: r.get(5)?,
                    hub_id: r.get(6)?,
                    thinking_level: r.get(7)?,
                    thinking_summary: r.get(8)?,
                    status: r.get(9)?,
                    input_tokens: r.get::<_, i64>(10)? as u64,
                    output_tokens: r.get::<_, i64>(11)? as u64,
                    tokens_per_sec: r.get(12)?,
                    latency_ms: r.get::<_, Option<i64>>(13)?.map(|v| v as u64),
                    attachments: vec![],
                    created_at: r.get(14)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        let mut att_stmt = conn
            .prepare(
                "SELECT id, message_id, file_name, file_path, file_type, mime_type, file_size, is_image, preview_data_url, extracted_text
                 FROM chat_attachments WHERE message_id=?1",
            )
            .map_err(|e| e.to_string())?;

        for msg in &mut msgs {
            let atts = att_stmt
                .query_map(params![msg.id], |r| {
                    Ok(ChatAttachment {
                        id: r.get(0)?,
                        message_id: r.get(1)?,
                        file_name: r.get(2)?,
                        file_path: r.get(3)?,
                        file_type: r.get(4)?,
                        mime_type: r.get(5)?,
                        file_size: r.get::<_, i64>(6)? as u64,
                        is_image: r.get::<_, i64>(7)? != 0,
                        preview_data_url: r.get(8)?,
                        extracted_text: r.get(9)?,
                    })
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            msg.attachments = atts;
        }
        Ok(msgs)
    }

    pub fn insert_message(&self, msg: &ChatMessage) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO chat_messages (id, conversation_id, role, content, model_id, agent_id, hub_id, thinking_level, thinking_summary, status, input_tokens, output_tokens, tokens_per_sec, latency_ms, created_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
            params![
                msg.id,
                msg.conversation_id,
                msg.role,
                msg.content,
                msg.model_id,
                msg.agent_id,
                msg.hub_id,
                msg.thinking_level,
                msg.thinking_summary,
                msg.status,
                msg.input_tokens as i64,
                msg.output_tokens as i64,
                msg.tokens_per_sec,
                msg.latency_ms.map(|v| v as i64),
                msg.created_at
            ],
        )
        .map_err(|e| e.to_string())?;

        for att in &msg.attachments {
            conn.execute(
                "INSERT INTO chat_attachments (id, message_id, file_name, file_path, file_type, mime_type, file_size, is_image, preview_data_url, extracted_text)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
                params![
                    att.id,
                    msg.id,
                    att.file_name,
                    att.file_path,
                    att.file_type,
                    att.mime_type,
                    att.file_size as i64,
                    if att.is_image { 1 } else { 0 },
                    att.preview_data_url,
                    att.extracted_text
                ],
            )
            .map_err(|e| e.to_string())?;
        }
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE chat_conversations SET updated_at=?2 WHERE id=?1",
            params![msg.conversation_id, now],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn update_message_result(
        &self,
        id: &str,
        content: &str,
        thinking_summary: Option<&str>,
        status: &str,
        input_tokens: u64,
        output_tokens: u64,
        tokens_per_sec: Option<f64>,
        latency_ms: Option<u64>,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE chat_messages
             SET content=?2, thinking_summary=?3, status=?4, input_tokens=?5, output_tokens=?6, tokens_per_sec=?7, latency_ms=?8
             WHERE id=?1",
            params![
                id,
                content,
                thinking_summary,
                status,
                input_tokens as i64,
                output_tokens as i64,
                tokens_per_sec,
                latency_ms.map(|v| v as i64)
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_messages_after(&self, conversation_id: &str, inclusive_message_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let ts: Option<String> = conn
            .query_row(
                "SELECT created_at FROM chat_messages WHERE id=?1 AND conversation_id=?2",
                params![inclusive_message_id, conversation_id],
                |r| r.get(0),
            )
            .ok();
        if let Some(created_at) = ts {
            conn.execute(
                "DELETE FROM chat_messages WHERE conversation_id=?1 AND created_at >= ?2",
                params![conversation_id, created_at],
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    // --- FILE EDIT PROPOSALS ---

    pub fn insert_file_edit_proposal(&self, p: &FileEditProposal) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO file_edit_proposals (id, project_id, conversation_id, relative_path, operation, original_content, proposed_content, diff_text, status, created_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            params![
                p.id,
                p.project_id,
                p.conversation_id,
                p.relative_path,
                p.operation,
                p.original_content,
                p.proposed_content,
                p.diff_text,
                p.status,
                p.created_at
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_file_edit_proposals(&self, project_id: &str) -> Result<Vec<FileEditProposal>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, project_id, conversation_id, relative_path, operation, original_content, proposed_content, diff_text, status, created_at
                 FROM file_edit_proposals WHERE project_id=?1 ORDER BY created_at DESC LIMIT 100",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![project_id], |r| {
                Ok(FileEditProposal {
                    id: r.get(0)?,
                    project_id: r.get(1)?,
                    conversation_id: r.get(2)?,
                    relative_path: r.get(3)?,
                    operation: r.get(4)?,
                    original_content: r.get(5)?,
                    proposed_content: r.get(6)?,
                    diff_text: r.get(7)?,
                    status: r.get(8)?,
                    created_at: r.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn get_file_edit_proposal(&self, id: &str) -> Result<Option<FileEditProposal>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, project_id, conversation_id, relative_path, operation, original_content, proposed_content, diff_text, status, created_at
                 FROM file_edit_proposals WHERE id=?1",
            )
            .map_err(|e| e.to_string())?;
        let mut rows = stmt
            .query_map(params![id], |r| {
                Ok(FileEditProposal {
                    id: r.get(0)?,
                    project_id: r.get(1)?,
                    conversation_id: r.get(2)?,
                    relative_path: r.get(3)?,
                    operation: r.get(4)?,
                    original_content: r.get(5)?,
                    proposed_content: r.get(6)?,
                    diff_text: r.get(7)?,
                    status: r.get(8)?,
                    created_at: r.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?;
        match rows.next() {
            Some(Ok(p)) => Ok(Some(p)),
            Some(Err(e)) => Err(e.to_string()),
            None => Ok(None),
        }
    }

    pub fn update_file_edit_proposal_status(&self, id: &str, status: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE file_edit_proposals SET status=?2 WHERE id=?1",
            params![id, status],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    // --- BROWSER HISTORY ---

    pub fn record_browser_history(&self, url: &str, title: &str) -> Result<(), String> {
        if url.trim().is_empty() || url == "about:blank" {
            return Ok(());
        }
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO browser_history (id, url, title, visited_at) VALUES (?1,?2,?3,?4)",
            params![id, url, title, now],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_browser_history(&self) -> Result<Vec<BrowserHistoryEntry>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, url, title, visited_at FROM browser_history ORDER BY visited_at DESC LIMIT 100")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(BrowserHistoryEntry {
                    id: r.get(0)?,
                    url: r.get(1)?,
                    title: r.get(2)?,
                    visited_at: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_db(name: &str) -> Database {
        let p = std::env::temp_dir().join(format!("atonix_chat_test_{}_{}", name, Uuid::new_v4()));
        let _ = std::fs::create_dir_all(&p);
        Database::open_in_memory(&p).expect("db")
    }

    #[test]
    fn test_casual_work_history_isolation_and_pin_rename_delete() {
        let db = temp_db("isolation");
        let proj = db
            .create_or_open_project("AlphaRepo", "C:\\temp\\alpha", "desc", "ask_before_edit")
            .unwrap();

        let casual = db.create_conversation("casual", Some("Casual Topic"), None, None).unwrap();
        let work = db
            .create_conversation("work", Some("Work Topic"), Some(&proj.id), None)
            .unwrap();

        db.insert_message(&ChatMessage {
            id: Uuid::new_v4().to_string(),
            conversation_id: casual.id.clone(),
            role: "user".into(),
            content: "Secret casual recipe".into(),
            model_id: None,
            agent_id: None,
            hub_id: None,
            thinking_level: "off".into(),
            thinking_summary: None,
            status: "completed".into(),
            input_tokens: 5,
            output_tokens: 0,
            tokens_per_sec: None,
            latency_ms: None,
            attachments: vec![],
            created_at: Utc::now().to_rfc3339(),
        })
        .unwrap();

        db.insert_message(&ChatMessage {
            id: Uuid::new_v4().to_string(),
            conversation_id: work.id.clone(),
            role: "user".into(),
            content: "Refactor AlphaRepo Cargo.toml".into(),
            model_id: None,
            agent_id: None,
            hub_id: None,
            thinking_level: "medium".into(),
            thinking_summary: None,
            status: "completed".into(),
            input_tokens: 8,
            output_tokens: 0,
            tokens_per_sec: None,
            latency_ms: None,
            attachments: vec![],
            created_at: Utc::now().to_rfc3339(),
        })
        .unwrap();

        // Mode-scoped listing & search
        let casual_list = db.list_conversations("casual", None).unwrap();
        assert_eq!(casual_list.len(), 1);
        assert_eq!(casual_list[0].id, casual.id);

        let work_search_casual_term = db.list_conversations("work", Some("recipe")).unwrap();
        assert!(work_search_casual_term.is_empty());

        let work_search_proj_name = db.list_conversations("work", Some("AlphaRepo")).unwrap();
        assert_eq!(work_search_proj_name.len(), 1);

        // Pin & Rename preserve messages
        let updated = db
            .update_conversation(&casual.id, Some("Pinned Casual"), Some(true), None, None, None, None, None)
            .unwrap();
        assert!(updated.pinned);
        assert_eq!(updated.title, "Pinned Casual");
        assert_eq!(db.list_messages(&casual.id).unwrap().len(), 1);

        // Deleting work conversation preserves work project
        db.delete_conversation(&work.id).unwrap();
        assert!(db.list_conversations("work", None).unwrap().is_empty());
        assert!(db.get_project(&proj.id).unwrap().is_some());
    }
}

impl Database {
    pub fn update_conversation(
        &self,
        id: &str,
        title: Option<&str>,
        pinned: Option<bool>,
        project_id: Option<Option<&str>>,
        model_id: Option<Option<&str>>,
        active_agent_id: Option<Option<&str>>,
        active_hub_id: Option<Option<&str>>,
        thinking_level: Option<&str>,
    ) -> Result<ChatConversation, String> {
        self.update_conversation_with_flags(
            id,
            title,
            pinned,
            project_id,
            model_id,
            active_agent_id,
            active_hub_id,
            false,
            false,
            thinking_level,
        )
    }

    pub fn get_user_profile(&self) -> Result<crate::types::UserAccountProfile, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let row = conn.query_row(
            "SELECT id, name, avatar_data_url, date_of_birth, nation, state, languages, occupation, timezone, bio, response_style, updated_at
             FROM user_profile WHERE id='default'",
            [],
            |r| {
                Ok(crate::types::UserAccountProfile {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    avatar_data_url: r.get(2)?,
                    date_of_birth: r.get(3)?,
                    nation: r.get(4)?,
                    state: r.get(5)?,
                    languages: r.get(6)?,
                    occupation: r.get(7)?,
                    timezone: r.get(8)?,
                    bio: r.get(9)?,
                    response_style: r.get(10)?,
                    updated_at: r.get(11)?,
                })
            },
        );
        match row {
            Ok(p) => Ok(p),
            Err(_) => Ok(crate::types::UserAccountProfile {
                id: "default".to_string(),
                name: "".to_string(),
                avatar_data_url: None,
                date_of_birth: "".to_string(),
                nation: "".to_string(),
                state: "".to_string(),
                languages: "".to_string(),
                occupation: "".to_string(),
                timezone: "".to_string(),
                bio: "".to_string(),
                response_style: "Clear & Concise".to_string(),
                updated_at: Utc::now().to_rfc3339(),
            }),
        }
    }

    pub fn save_user_profile(
        &self,
        mut profile: crate::types::UserAccountProfile,
    ) -> Result<crate::types::UserAccountProfile, String> {
        profile.id = "default".to_string();
        profile.updated_at = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO user_profile (id, name, avatar_data_url, date_of_birth, nation, state, languages, occupation, timezone, bio, response_style, updated_at)
             VALUES ('default',?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)
             ON CONFLICT(id) DO UPDATE SET
               name=?1, avatar_data_url=?2, date_of_birth=?3, nation=?4, state=?5,
               languages=?6, occupation=?7, timezone=?8, bio=?9, response_style=?10, updated_at=?11",
            params![
                profile.name,
                profile.avatar_data_url,
                profile.date_of_birth,
                profile.nation,
                profile.state,
                profile.languages,
                profile.occupation,
                profile.timezone,
                profile.bio,
                profile.response_style,
                profile.updated_at
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(profile)
    }
}
