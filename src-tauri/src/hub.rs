use crate::agents::{build_agent_system_prompt, rule_preset_text};
use crate::db::Database;
use crate::llama_manager::LlamaManager;
use crate::logger::DiagnosticLogger;
use crate::mcp_manager::McpManager;
use crate::types::{BackendStatusState, HubDocument, HubProfile, HubRunRecord};
use chrono::Utc;
use futures_util::future::join_all;
use quick_xml::events::Event;
use quick_xml::Reader;
use serde_json::{json, Value};
use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

pub fn extract_text_from_file(path: &Path) -> Result<(String, String), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "txt" | "md" => {
            let text = std::fs::read_to_string(path).map_err(|e| format!("Failed reading text file: {e}"))?;
            Ok((ext.to_uppercase(), text))
        }
        "docx" => {
            let file = File::open(path).map_err(|e| format!("Failed opening DOCX: {e}"))?;
            let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("Invalid DOCX archive: {e}"))?;
            let mut xml_file = archive
                .by_name("word/document.xml")
                .map_err(|e| format!("Missing word/document.xml in DOCX: {e}"))?;
            let mut xml_str = String::new();
            xml_file
                .read_to_string(&mut xml_str)
                .map_err(|e| format!("Failed reading DOCX XML: {e}"))?;

            let mut reader = Reader::from_str(&xml_str);
            let mut out = String::new();
            let mut in_text = false;
            loop {
                match reader.read_event() {
                    Ok(Event::Start(e)) if e.name().as_ref().ends_with(b":t") || e.name().as_ref() == b"t" => {
                        in_text = true;
                    }
                    Ok(Event::End(e)) if e.name().as_ref().ends_with(b":t") || e.name().as_ref() == b"t" => {
                        in_text = false;
                    }
                    Ok(Event::End(e)) if e.name().as_ref().ends_with(b":p") || e.name().as_ref() == b"p" => {
                        out.push('\n');
                    }
                    Ok(Event::Text(e)) if in_text => {
                        if let Ok(t) = e.unescape() {
                            out.push_str(&t);
                        }
                    }
                    Ok(Event::Eof) => break,
                    Err(e) => return Err(format!("DOCX XML parse error: {e}")),
                    _ => {}
                }
            }
            Ok(("DOCX".to_string(), out))
        }
        "pdf" => {
            let doc = lopdf::Document::load(path).map_err(|e| format!("Failed opening PDF: {e}"))?;
            let pages: Vec<u32> = doc.get_pages().keys().copied().collect();
            let text = doc
                .extract_text(&pages)
                .map_err(|e| format!("PDF text extraction error: {e}"))?;
            Ok(("PDF".to_string(), text))
        }
        _ => Err(format!("Unsupported document format '.{ext}'. Supported: PDF, DOCX, TXT, MD")),
    }
}

pub fn chunk_text(text: &str, chunk_size: usize, overlap: usize) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    if chars.is_empty() {
        return vec![];
    }
    let mut chunks = Vec::new();
    let step = chunk_size.saturating_sub(overlap).max(100);
    let mut start = 0;
    while start < chars.len() {
        let end = (start + chunk_size).min(chars.len());
        let chunk: String = chars[start..end].iter().collect();
        let trimmed = chunk.trim().to_string();
        if !trimmed.is_empty() {
            chunks.push(trimmed);
        }
        if end == chars.len() {
            break;
        }
        start += step;
    }
    chunks
}

pub fn ingest_hub_document(
    app: Option<&AppHandle>,
    db: &Database,
    hub_id: &str,
    file_path: &str,
) -> Result<HubDocument, String> {
    let path = Path::new(file_path);
    if !path.is_file() {
        return Err(format!("Document not found: {file_path}"));
    }
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("document")
        .to_string();
    let file_size = path.metadata().map(|m| m.len()).unwrap_or(0);

    if let Some(a) = app {
        let _ = a.emit("hub-doc-progress", json!({ "hubId": hub_id, "fileName": file_name, "status": "indexing" }));
    }

    let (file_type, text) = extract_text_from_file(path)?;
    let chunks = chunk_text(&text, 900, 150);
    let preview_text: String = text.trim().chars().take(400).collect();

    let doc = HubDocument {
        id: Uuid::new_v4().to_string(),
        hub_id: hub_id.to_string(),
        file_name: file_name.clone(),
        file_type,
        file_path: file_path.to_string(),
        file_size,
        status: if chunks.is_empty() { "empty".to_string() } else { "indexed".to_string() },
        chunk_count: chunks.len() as u32,
        preview_text,
        created_at: Utc::now().to_rfc3339(),
    };

    db.insert_hub_document(&doc, &chunks)?;
    if let Some(a) = app {
        let _ = a.emit("hub-doc-progress", json!({ "hubId": hub_id, "fileName": file_name, "status": doc.status }));
    }
    Ok(doc)
}

pub async fn execute_hub(
    db: &Database,
    llama: &LlamaManager,
    mcp: &McpManager,
    logger: &DiagnosticLogger,
    hub: &HubProfile,
    user_messages: &[Value],
    memory_context: Option<&str>,
) -> Result<(String, Vec<String>, Vec<String>, u64, u64), String> {
    let started = Instant::now();
    let settings = db.get_settings().unwrap_or_default();

    // Ensure the Hub's underlying GGUF base model is loaded
    let mut backend = llama.get_state();
    if backend.status != BackendStatusState::Running
        || backend.active_model_id.as_deref() != Some(hub.base_model_id.as_str())
    {
        let base_model = db
            .get_model(&hub.base_model_id)?
            .ok_or_else(|| format!("Hub base model '{}' not found in library", hub.base_model_id))?;
        backend = llama.start_model(&base_model, None, &settings).await?;
    }

    let latest_user_prompt = user_messages
        .iter()
        .rev()
        .find(|m| m.get("role").and_then(|r| r.as_str()) == Some("user"))
        .and_then(|m| m.get("content").and_then(|c| c.as_str()))
        .unwrap_or("")
        .to_string();

    let (top_k, max_tokens_scale) = match hub.thinking_level.as_str() {
        "low" => (2usize, 0.75f32),
        "high" => (6usize, 1.25f32),
        "maximum" => (8usize, 1.5f32),
        _ => (4usize, 1.0f32),
    };
    let max_tokens = ((settings.default_max_tokens as f32) * max_tokens_scale).round() as u32;

    // 1. Local RAG retrieval
    let retrieved = db
        .search_hub_chunks(&hub.id, &latest_user_prompt, top_k)
        .unwrap_or_default();
    let mut citations: Vec<String> = Vec::new();
    let mut rag_block = String::new();
    if !retrieved.is_empty() {
        rag_block.push_str("\n\n## Retrieved Hub Documents\n");
        for (idx, (fname, chunk)) in retrieved.iter().enumerate() {
            if !citations.contains(fname) {
                citations.push(fname.clone());
            }
            rag_block.push_str(&format!("[Doc {}: {}]\n{}\n\n", idx + 1, fname, chunk));
        }
    }

    // 2. Hub Rules (priority over individual agent rules)
    let hub_rules = format!(
        "## Hub Primary Rules ({} | Thinking: {})\n{}",
        hub.rule_preset,
        hub.thinking_level,
        rule_preset_text(&hub.rule_preset, &hub.custom_rules)
    );

    let mem_block = memory_context
        .map(|m| format!("\n\n## Shared Client Memory\n{m}"))
        .unwrap_or_default();

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(settings.request_timeout_sec.max(30)))
        .build()
        .map_err(|e| e.to_string())?;
    let url = format!("http://127.0.0.1:{}/v1/chat/completions", backend.llama_port);

    let all_agents = db.list_agents().unwrap_or_default();
    let mcp_list = mcp.list_with_status(db).unwrap_or_default();
    let enabled_links: Vec<_> = hub.agents.iter().filter(|a| a.enabled).collect();

    let mut participating_agents: Vec<String> = Vec::new();
    let mut total_in = 0u64;
    let mut total_out = 0u64;
    let final_answer: String;

    if enabled_links.is_empty() {
        let sys = format!(
            "You are {}, a composed ATONIX Hub model.\n{}\n{}{}{}",
            hub.name, hub.description, hub_rules, rag_block, mem_block
        );
        let mut msgs = vec![json!({ "role": "system", "content": sys })];
        msgs.extend_from_slice(user_messages);
        let (txt, i, o) = call_llama_once(&client, &url, &msgs, settings.default_temperature, max_tokens).await?;
        total_in += i;
        total_out += o;
        final_answer = txt;
    } else if hub.execution_mode == "parallel" {
        let futs = enabled_links.iter().filter_map(|link| {
            let ag = all_agents.iter().find(|a| a.id == link.agent_id && a.enabled)?;
            let mut tools = Vec::new();
            for assoc in &ag.mcp_associations {
                if assoc.enabled {
                    if let Some(srv) = mcp_list.iter().find(|s| s.id == assoc.mcp_server_id && s.status == "running") {
                        for td in &srv.tool_details {
                            tools.push((srv.id.clone(), td.name.clone(), td.description.clone()));
                        }
                    }
                }
            }
            let ag_sys = format!(
                "{}\n\nRole in Hub '{}': {}\n{}{}{}",
                build_agent_system_prompt(ag, &tools),
                hub.name,
                link.role_name,
                hub_rules,
                rag_block,
                mem_block
            );
            let mut msgs = vec![json!({ "role": "system", "content": ag_sys })];
            msgs.extend_from_slice(user_messages);
            let c_clone = client.clone();
            let u_clone = url.clone();
            let ag_name = ag.name.clone();
            Some(async move {
                let res = call_llama_once(&c_clone, &u_clone, &msgs, settings.default_temperature, max_tokens).await;
                (ag_name, res)
            })
        });

        let results = join_all(futs).await;
        let mut drafts = Vec::new();
        for (ag_name, res) in results {
            if let Ok((txt, i, o)) = res {
                participating_agents.push(ag_name.clone());
                total_in += i;
                total_out += o;
                drafts.push(format!("### {ag_name}\n{txt}"));
            }
        }

        let synth_sys = format!(
            "You are the synthesizer for Hub '{}'. Combine the specialist agent outputs below into one cohesive, accurate response. Respect Hub Rules:\n{}{}",
            hub.name, hub_rules, rag_block
        );
        let synth_msgs = vec![
            json!({ "role": "system", "content": synth_sys }),
            json!({ "role": "user", "content": format!("User Request:\n{}\n\nSpecialist Outputs:\n{}", latest_user_prompt, drafts.join("\n\n")) }),
        ];
        let (txt, i, o) = call_llama_once(&client, &url, &synth_msgs, settings.default_temperature, max_tokens).await?;
        total_in += i;
        total_out += o;
        final_answer = txt;
    } else {
        // Sequential or Specialist Handoff
        let mut running_context = String::new();
        let mut last_output = String::new();
        for link in &enabled_links {
            let Some(ag) = all_agents.iter().find(|a| a.id == link.agent_id && a.enabled) else {
                continue;
            };
            participating_agents.push(ag.name.clone());
            let ag_sys = format!(
                "{}\n\nRole in Hub '{}': {}\n{}{}{}",
                build_agent_system_prompt(ag, &[]),
                hub.name,
                link.role_name,
                hub_rules,
                rag_block,
                mem_block
            );
            let mut msgs = vec![json!({ "role": "system", "content": ag_sys })];
            if running_context.is_empty() {
                msgs.extend_from_slice(user_messages);
            } else {
                msgs.push(json!({
                    "role": "user",
                    "content": format!("Original Request:\n{}\n\nPrevious Agent Contribution:\n{}", latest_user_prompt, running_context)
                }));
            }
            let (txt, i, o) = call_llama_once(&client, &url, &msgs, settings.default_temperature, max_tokens).await?;
            total_in += i;
            total_out += o;
            running_context.push_str(&format!("\n[{} ({})]: {}\n", ag.name, link.role_name, txt));
            last_output = txt;
        }
        final_answer = if last_output.is_empty() {
            "No enabled agents produced output.".to_string()
        } else {
            last_output
        };
    }

    let mut decorated = final_answer;
    if !citations.is_empty() {
        decorated.push_str(&format!("\n\n---\nSources: {}", citations.join(", ")));
    }
    if !participating_agents.is_empty() {
        decorated.push_str(&format!("\nAgents: {}", participating_agents.join(" → ")));
    }

    let duration_ms = started.elapsed().as_millis() as u64;
    let preview: String = latest_user_prompt.chars().take(120).collect();
    let _ = db.record_hub_run(&HubRunRecord {
        id: Uuid::new_v4().to_string(),
        hub_id: hub.id.clone(),
        timestamp: Utc::now().to_rfc3339(),
        prompt_preview: preview,
        participating_agents: participating_agents.clone(),
        citations: citations.clone(),
        duration_ms,
        tokens_used: total_in + total_out,
    });
    logger.info("Hub", format!("Executed Hub '{}' ({} ms, {} tokens)", hub.hub_model_id, duration_ms, total_in + total_out));

    Ok((decorated, participating_agents, citations, total_in, total_out))
}

async fn call_llama_once(
    client: &reqwest::Client,
    url: &str,
    messages: &[Value],
    temperature: f32,
    max_tokens: u32,
) -> Result<(String, u64, u64), String> {
    let resp = client
        .post(url)
        .json(&json!({
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens
        }))
        .send()
        .await
        .map_err(|e| format!("Hub inference failed: {e}"))?;

    let val: Value = resp.json().await.map_err(|e| e.to_string())?;
    let content = val
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let in_tok = val.pointer("/usage/prompt_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
    let out_tok = val.pointer("/usage/completion_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
    Ok((content, in_tok, out_tok))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunks_text_with_overlap() {
        let sample = "a".repeat(2000);
        let chunks = chunk_text(&sample, 900, 150);
        assert!(chunks.len() >= 3);
        assert_eq!(chunks[0].len(), 900);
    }
}
