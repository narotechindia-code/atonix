use crate::db::Database;
use crate::types::{McpServerConfig, McpToolInfo};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Mutex;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

struct RunningMcp {
    child: Child,
    stdin: Option<ChildStdin>,
    stdout: Option<BufReader<ChildStdout>>,
    tools: Vec<String>,
    tool_details: Vec<McpToolInfo>,
}

pub struct McpManager {
    running: Mutex<HashMap<String, RunningMcp>>,
    logs: Mutex<HashMap<String, Vec<String>>>,
    next_id: AtomicI64,
}

impl McpManager {
    pub fn new() -> Self {
        Self {
            running: Mutex::new(HashMap::new()),
            logs: Mutex::new(HashMap::new()),
            next_id: AtomicI64::new(10),
        }
    }

    pub fn get_logs(&self, id: &str) -> Vec<String> {
        self.logs
            .lock()
            .ok()
            .and_then(|m| m.get(id).cloned())
            .unwrap_or_default()
    }

    fn push_log(&self, id: &str, msg: String) {
        if let Ok(mut m) = self.logs.lock() {
            let entry = m.entry(id.to_string()).or_default();
            if entry.len() >= 200 {
                entry.remove(0);
            }
            entry.push(msg);
        }
    }

    pub fn list_with_status(&self, db: &Database) -> Result<Vec<McpServerConfig>, String> {
        let mut list = db.list_mcp_servers()?;
        let guard = self.running.lock().map_err(|e| e.to_string())?;
        for item in &mut list {
            if let Some(r) = guard.get(&item.id) {
                item.status = "running".to_string();
                item.tools = r.tools.clone();
                item.tool_details = r.tool_details.clone();
            }
        }
        Ok(list)
    }

    pub fn start_server(&self, db: &Database, id: &str) -> Result<McpServerConfig, String> {
        let servers = db.list_mcp_servers()?;
        let mut cfg = servers
            .into_iter()
            .find(|s| s.id == id)
            .ok_or_else(|| "MCP server not found".to_string())?;

        self.stop_server(db, id)?;

        #[cfg(windows)]
        let mut cmd = {
            let trimmed_cmd = cfg.command.trim();
            let mut effective_cmd = trimmed_cmd.to_string();
            let mut effective_args: Vec<String> = Vec::new();
            if cfg.args.is_empty()
                && trimmed_cmd.contains(' ')
                && !std::path::Path::new(trimmed_cmd).exists()
            {
                let mut parts = trimmed_cmd.split_whitespace();
                if let Some(first) = parts.next() {
                    effective_cmd = first.to_string();
                    effective_args.extend(parts.map(|s| s.to_string()));
                }
            }
            effective_args.extend(cfg.args.iter().cloned());

            let low = effective_cmd.to_lowercase();
            if low == "npx" && std::path::Path::new(r"C:\Program Files\nodejs\npx.cmd").exists() {
                effective_cmd = r"C:\Program Files\nodejs\npx.cmd".to_string();
            } else if low == "npm" && std::path::Path::new(r"C:\Program Files\nodejs\npm.cmd").exists() {
                effective_cmd = r"C:\Program Files\nodejs\npm.cmd".to_string();
            }

            let eff_low = effective_cmd.to_lowercase();
            if matches!(eff_low.as_str(), "npx" | "uvx" | "npm" | "pnpm" | "yarn")
                || eff_low.ends_with(".cmd")
                || eff_low.ends_with(".bat")
            {
                let mut c = Command::new("cmd");
                c.arg("/C").arg(&effective_cmd).args(&effective_args);
                c
            } else {
                let mut c = Command::new(&effective_cmd);
                c.args(&effective_args);
                c
            }
        };
        #[cfg(not(windows))]
        let mut cmd = {
            let mut c = Command::new(&cfg.command);
            c.args(&cfg.args);
            c
        };
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd.spawn().map_err(|e| {
            let err = format!("Failed to start MCP server '{}': {e}", cfg.name);
            self.push_log(id, err.clone());
            err
        })?;
        self.push_log(id, format!("Started '{}' ({})", cfg.name, cfg.command));

        let mut stdin = child.stdin.take();
        let mut stdout_reader = child.stdout.take().map(BufReader::new);
        let mut tools = Vec::new();
        let mut tool_details = Vec::new();

        if let (Some(ref mut sin), Some(ref mut reader)) = (&mut stdin, &mut stdout_reader) {
            let init_req = json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {},
                    "clientInfo": { "name": "ATONIX", "version": "1.0.0" }
                }
            });
            let _ = writeln!(sin, "{}", init_req);
            let _ = writeln!(sin, "{}", json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }));
            let _ = writeln!(sin, "{}", json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }));
            let _ = sin.flush();

            for _ in 0..15 {
                let mut line = String::new();
                if reader.read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                }
                if let Ok(val) = serde_json::from_str::<Value>(&line) {
                    if val.get("id").and_then(|v| v.as_i64()) == Some(2) {
                        if let Some(arr) = val.pointer("/result/tools").and_then(|v| v.as_array()) {
                            for t in arr {
                                if let Some(name) = t.get("name").and_then(|n| n.as_str()) {
                                    let desc = t.get("description").and_then(|d| d.as_str()).unwrap_or("").to_string();
                                    tools.push(name.to_string());
                                    tool_details.push(McpToolInfo {
                                        name: name.to_string(),
                                        description: desc,
                                    });
                                }
                            }
                        }
                        break;
                    }
                }
            }
        }

        cfg.status = "running".to_string();
        cfg.tools = tools.clone();
        cfg.tool_details = tool_details.clone();
        self.push_log(id, format!("Discovered {} tool(s): {}", tools.len(), tools.join(", ")));

        let mut guard = self.running.lock().map_err(|e| e.to_string())?;
        guard.insert(
            id.to_string(),
            RunningMcp {
                child,
                stdin,
                stdout: stdout_reader,
                tools,
                tool_details,
            },
        );
        Ok(cfg)
    }

    pub fn call_tool(&self, server_id: &str, tool_name: &str, arguments: Value) -> Result<String, String> {
        let req_id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let mut guard = self.running.lock().map_err(|e| e.to_string())?;
        let srv = guard
            .get_mut(server_id)
            .ok_or_else(|| format!("MCP server '{server_id}' is not running"))?;

        let sin = srv.stdin.as_mut().ok_or_else(|| "MCP stdin unavailable".to_string())?;
        let reader = srv.stdout.as_mut().ok_or_else(|| "MCP stdout unavailable".to_string())?;

        let req = json!({
            "jsonrpc": "2.0",
            "id": req_id,
            "method": "tools/call",
            "params": {
                "name": tool_name,
                "arguments": arguments
            }
        });
        writeln!(sin, "{}", req).map_err(|e| format!("Failed writing to MCP server: {e}"))?;
        sin.flush().map_err(|e| format!("Failed flushing MCP stdin: {e}"))?;

        for _ in 0..10 {
            let mut line = String::new();
            let n = reader.read_line(&mut line).map_err(|e| format!("Failed reading MCP stdout: {e}"))?;
            if n == 0 {
                return Err("MCP server closed stdout unexpectedly".to_string());
            }
            if let Ok(val) = serde_json::from_str::<Value>(&line) {
                if val.get("id").and_then(|v| v.as_i64()) == Some(req_id) {
                    if let Some(err) = val.get("error") {
                        let msg = format!("MCP tool error: {err}");
                        self.push_log(server_id, msg.clone());
                        return Err(msg);
                    }
                    let text = val
                        .pointer("/result/content/0/text")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                        .unwrap_or_else(|| val.get("result").map(|r| r.to_string()).unwrap_or_default());
                    self.push_log(server_id, format!("Executed tool '{tool_name}'"));
                    return Ok(text);
                }
            }
        }
        Err("Timed out waiting for MCP tool response".to_string())
    }

    pub fn stop_server(&self, db: &Database, id: &str) -> Result<McpServerConfig, String> {
        if let Ok(mut guard) = self.running.lock() {
            if let Some(mut r) = guard.remove(id) {
                let _ = r.child.kill();
                let _ = r.child.wait();
                self.push_log(id, "Stopped MCP server".to_string());
            }
        }
        let servers = db.list_mcp_servers()?;
        servers
            .into_iter()
            .find(|s| s.id == id)
            .ok_or_else(|| "MCP server not found".to_string())
    }

    pub fn stop_all(&self) {
        if let Ok(mut guard) = self.running.lock() {
            for (_, mut r) in guard.drain() {
                let _ = r.child.kill();
                let _ = r.child.wait();
            }
        }
    }
}
