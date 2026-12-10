use crate::db::Database;
use crate::llama_manager::LlamaManager;
use crate::logger::DiagnosticLogger;
use crate::mcp_manager::McpManager;
use crate::types::{AgentExecutionLog, AgentProfile, BackendStatusState};
use chrono::Utc;
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

pub fn rule_preset_text(preset: &str, custom: &str) -> String {
    let base = match preset {
        "Coding Assistant" => "Write clean, idiomatic, production-ready code. Verify edge cases and avoid placeholders.",
        "Research Assistant" => "Synthesize findings systematically, cite provided sources, and distinguish facts from assumptions.",
        "Data Analysis" => "Analyze numerical and structured inputs rigorously; state methodology and highlight anomalies.",
        "Technical Support" => "Diagnose root causes step-by-step and provide clear, actionable remediation steps.",
        "Strict Instructions" => "Follow every instruction literally. Do not speculate or invent missing facts; report N/A if unknown.",
        "Custom Rules" => "",
        _ => "Provide clear, accurate, and concise assistance.",
    };
    if custom.trim().is_empty() {
        base.to_string()
    } else if base.is_empty() {
        custom.trim().to_string()
    } else {
        format!("{base}\n{}", custom.trim())
    }
}

pub fn build_agent_system_prompt(agent: &AgentProfile, available_tools: &[(String, String, String)]) -> String {
    let mut prompt = format!(
        "You are {}, an ATONIX AI Agent (Category: {}).\n\n## Work Instructions\n{}\n\n## Rules ({})\n{}",
        agent.name,
        agent.category,
        agent.work_instructions,
        agent.rule_preset,
        rule_preset_text(&agent.rule_preset, &agent.custom_rules)
    );

    if !agent.skills_md.trim().is_empty() {
        prompt.push_str("\n\n## Configured Skills (SKILLS.md)\n");
        prompt.push_str(agent.skills_md.trim());
    }

    if !available_tools.is_empty() {
        prompt.push_str("\n\n## Authorized MCP Tools\nTo invoke a tool, output a single line: [TOOL_CALL: server_id | tool_name | {\"arg\": \"value\"}]\nAvailable tools:\n");
        for (sid, tname, desc) in available_tools {
            prompt.push_str(&format!("- {sid} | {tname}: {desc}\n"));
        }
    }

    prompt
}

pub async fn execute_agent(
    app: Option<&AppHandle>,
    db: &Database,
    llama: &LlamaManager,
    mcp: &McpManager,
    logger: &DiagnosticLogger,
    agent_id: &str,
    user_input: &str,
    confirmed_tools: bool,
) -> Result<AgentExecutionLog, String> {
    let agent = db
        .get_agent(agent_id)?
        .ok_or_else(|| "Agent not found".to_string())?;
    if !agent.enabled {
        return Err(format!("Agent '{}' is disabled", agent.name));
    }

    let backend = llama.get_state();
    if backend.status != BackendStatusState::Running {
        return Err("No GGUF model is currently running. Load a model in Models first.".to_string());
    }

    let emit_status = |st: &str| {
        db.set_agent_status(agent_id, st, false);
        if let Some(a) = app {
            let _ = a.emit("agent-status", json!({ "agentId": agent_id, "status": st }));
        }
    };

    emit_status("initializing");
    let started = Instant::now();

    // Gather authorized running MCP tools (auto-starting enabled assigned servers if stopped)
    let mut mcp_list = mcp.list_with_status(db).unwrap_or_default();
    let mut available_tools: Vec<(String, String, String)> = Vec::new();
    let mut server_name_to_id: Vec<(String, String)> = Vec::new();
    for assoc in &agent.mcp_associations {
        if !assoc.enabled {
            continue;
        }
        if let Some(srv) = mcp_list.iter().find(|s| s.id == assoc.mcp_server_id) {
            server_name_to_id.push((srv.name.to_lowercase(), srv.id.clone()));
            let running_srv = if srv.status != "running" && srv.enabled {
                mcp.start_server(db, &srv.id).ok()
            } else {
                None
            };
            let target = running_srv.as_ref().unwrap_or(srv);
            if target.status == "running" {
                for td in &target.tool_details {
                    if assoc.allowed_tools.is_empty() || assoc.allowed_tools.contains(&td.name) {
                        available_tools.push((target.id.clone(), td.name.clone(), td.description.clone()));
                    }
                }
            }
        }
    }
    let _ = &mut mcp_list;

    emit_status("running");
    let sys_prompt = build_agent_system_prompt(&agent, &available_tools);

    let settings = db.get_settings().unwrap_or_default();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(settings.request_timeout_sec.max(30)))
        .build()
        .map_err(|e| e.to_string())?;
    let url = format!("http://127.0.0.1:{}/v1/chat/completions", backend.llama_port);

    let mut messages = vec![
        json!({ "role": "system", "content": sys_prompt }),
        json!({ "role": "user", "content": user_input }),
    ];

    let resp = client
        .post(&url)
        .json(&json!({
            "messages": messages,
            "temperature": settings.default_temperature,
            "top_p": settings.default_top_p,
            "max_tokens": settings.default_max_tokens
        }))
        .send()
        .await
        .map_err(|e| {
            emit_status("failed");
            logger.error("Agent", format!("Agent '{}' request failed: {e}", agent.name));
            format!("Agent inference failed: {e}")
        })?;

    let val: Value = resp.json().await.map_err(|e| {
        emit_status("failed");
        e.to_string()
    })?;
    let mut output = val
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let mut tools_used = Vec::new();

    // Check for [TOOL_CALL: server_id_or_name | tool_name | {...}] directives (up to 3 rounds)
    for _round in 0..3 {
        let Some(start_idx) = output.find("[TOOL_CALL:") else { break };
        let after = &output[start_idx + 11..];
        let Some(end_idx) = after.find(']') else { break };
        let inner = after[..end_idx].trim();
        let parts: Vec<&str> = inner.splitn(3, '|').map(|s| s.trim()).collect();
        if parts.len() < 2 {
            break;
        }
        let raw_sid = parts[0];
        let sid = server_name_to_id
            .iter()
            .find(|(name_low, id)| id == raw_sid || name_low == &raw_sid.to_lowercase())
            .map(|(_, id)| id.as_str())
            .unwrap_or(raw_sid);
        let tname = parts[1];
        let args: Value = parts.get(2).and_then(|s| serde_json::from_str(s).ok()).unwrap_or_else(|| json!({}));

        if let Some(assoc) = agent.mcp_associations.iter().find(|a| a.mcp_server_id == sid && a.enabled) {
            if assoc.require_confirmation && !confirmed_tools {
                emit_status("waiting_for_tool");
                return Err(format!("CONFIRMATION_REQUIRED: Agent wants to execute MCP tool '{tname}' on server '{sid}'. Re-run with confirmation enabled."));
            }
            emit_status("waiting_for_tool");
            match mcp.call_tool(sid, tname, args) {
                Ok(tool_out) => {
                    tools_used.push(format!("{sid}:{tname}"));
                    emit_status("running");
                    messages.push(json!({ "role": "assistant", "content": output }));
                    messages.push(json!({ "role": "user", "content": format!("Tool '{tname}' output:\n{tool_out}\n\nContinue and provide the final answer.") }));
                    if let Ok(r2) = client
                        .post(&url)
                        .json(&json!({ "messages": messages, "max_tokens": settings.default_max_tokens }))
                        .send()
                        .await
                    {
                        if let Ok(v2) = r2.json::<Value>().await {
                            if let Some(final_txt) = v2.pointer("/choices/0/message/content").and_then(|v| v.as_str()) {
                                output = final_txt.to_string();
                                continue;
                            }
                        }
                    }
                }
                Err(e) => {
                    output.push_str(&format!("\n\n[Tool Error: {e}]"));
                }
            }
        }
        break;
    }

    let duration_ms = started.elapsed().as_millis() as u64;
    db.set_agent_status(agent_id, "completed", true);
    if let Some(a) = app {
        let _ = a.emit("agent-status", json!({ "agentId": agent_id, "status": "completed" }));
    }

    let log = AgentExecutionLog {
        id: Uuid::new_v4().to_string(),
        agent_id: agent_id.to_string(),
        timestamp: Utc::now().to_rfc3339(),
        status: "completed".to_string(),
        summary: format!("Ran '{}' ({} ms)", agent.name, duration_ms),
        output,
        tools_used,
        duration_ms,
    };
    db.record_agent_log(&log)?;
    logger.info("Agent", format!("Executed agent '{}' in {} ms", agent.name, duration_ms));
    Ok(log)
}
