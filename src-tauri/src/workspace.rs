use crate::db::Database;
use crate::types::{FileEditProposal, ProjectFileNode, TerminalRunResult, WorkProject};
use chrono::Utc;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

pub fn resolve_safe_project_path(root: &str, relative: &str) -> Result<PathBuf, String> {
    let root_path = Path::new(root);
    let canon_root = fs::canonicalize(root_path)
        .map_err(|e| format!("Invalid project root '{}': {e}", root))?;

    let rel_clean = relative.trim().trim_start_matches(['/', '\\']);
    let rel_path = Path::new(rel_clean);
    if rel_path.is_absolute() {
        return Err("Absolute paths are not allowed; use a path relative to the project root.".into());
    }
    for comp in rel_path.components() {
        match comp {
            Component::ParentDir | Component::Prefix(_) | Component::RootDir => {
                return Err("Path traversal outside project root is blocked.".into());
            }
            _ => {}
        }
    }

    let joined = canon_root.join(rel_path);
    if joined.exists() {
        let canon_target = fs::canonicalize(&joined)
            .map_err(|e| format!("Failed to resolve target path: {e}"))?;
        if !canon_target.starts_with(&canon_root) {
            return Err("Symlink or path escape outside project root is blocked.".into());
        }
        return Ok(canon_target);
    }

    // For new files/dirs, walk up to nearest existing ancestor and verify it stays inside canon_root
    let mut ancestor = joined.parent();
    while let Some(a) = ancestor {
        if a.exists() {
            let canon_anc = fs::canonicalize(a)
                .map_err(|e| format!("Failed to resolve parent directory: {e}"))?;
            if !canon_anc.starts_with(&canon_root) {
                return Err("Target parent directory escapes project root.".into());
            }
            break;
        }
        ancestor = a.parent();
    }
    Ok(joined)
}

pub fn list_project_tree(root: &str, max_depth: usize) -> Result<Vec<ProjectFileNode>, String> {
    let canon_root = fs::canonicalize(root)
        .map_err(|e| format!("Cannot open project root '{}': {e}", root))?;
    read_dir_nodes(&canon_root, &canon_root, 0, max_depth)
}

fn read_dir_nodes(
    canon_root: &Path,
    dir: &Path,
    depth: usize,
    max_depth: usize,
) -> Result<Vec<ProjectFileNode>, String> {
    if depth > max_depth {
        return Ok(vec![]);
    }
    let entries = fs::read_dir(dir).map_err(|e| format!("Failed to read directory: {e}"))?;
    let mut nodes = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".git" || name == "node_modules" || name == "target" || name == ".next" {
            continue;
        }
        let path = entry.path();
        // Skip symlinks pointing outside root
        if let Ok(canon) = fs::canonicalize(&path) {
            if !canon.starts_with(canon_root) {
                continue;
            }
        }
        let meta = entry.metadata().ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        let size_bytes = if is_dir {
            0
        } else {
            meta.as_ref().map(|m| m.len()).unwrap_or(0)
        };
        let rel = path
            .strip_prefix(canon_root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let children = if is_dir && depth < max_depth {
            read_dir_nodes(canon_root, &path, depth + 1, max_depth).unwrap_or_default()
        } else {
            vec![]
        };
        nodes.push(ProjectFileNode {
            name,
            relative_path: rel,
            is_dir,
            size_bytes,
            children,
        });
    }
    nodes.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    Ok(nodes)
}

pub fn read_project_file(root: &str, relative_path: &str) -> Result<String, String> {
    let target = resolve_safe_project_path(root, relative_path)?;
    if !target.is_file() {
        return Err(format!("'{}' is not a readable file.", relative_path));
    }
    let meta = fs::metadata(&target).map_err(|e| e.to_string())?;
    if meta.len() > 2 * 1024 * 1024 {
        return Err("File exceeds 2 MB preview limit.".into());
    }
    let bytes = fs::read(&target).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

pub fn search_project_files(root: &str, query: &str) -> Result<Vec<(String, usize, String)>, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(vec![]);
    }
    let canon_root = fs::canonicalize(root).map_err(|e| e.to_string())?;
    let mut matches = Vec::new();
    search_dir_recursive(&canon_root, &canon_root, &q, &mut matches, 0);
    Ok(matches)
}

fn search_dir_recursive(
    canon_root: &Path,
    dir: &Path,
    q: &str,
    matches: &mut Vec<(String, usize, String)>,
    depth: usize,
) {
    if depth > 6 || matches.len() >= 60 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if matches.len() >= 60 {
            break;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".git" || name == "node_modules" || name == "target" || name == "dist" {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            search_dir_recursive(canon_root, &path, q, matches, depth + 1);
        } else if let Ok(meta) = entry.metadata() {
            if meta.len() <= 512 * 1024 {
                if let Ok(text) = fs::read_to_string(&path) {
                    let rel = path
                        .strip_prefix(canon_root)
                        .unwrap_or(&path)
                        .to_string_lossy()
                        .replace('\\', "/");
                    for (idx, line) in text.lines().enumerate() {
                        if line.to_lowercase().contains(q) {
                            matches.push((rel.clone(), idx + 1, line.chars().take(180).collect()));
                            if matches.len() >= 60 {
                                break;
                            }
                        }
                    }
                }
            }
        }
    }
}

pub fn compute_unified_diff(old: &str, new: &str) -> String {
    let old_lines: Vec<&str> = old.lines().collect();
    let new_lines: Vec<&str> = new.lines().collect();
    let mut out = Vec::new();
    let max_len = old_lines.len().max(new_lines.len());
    for i in 0..max_len {
        match (old_lines.get(i), new_lines.get(i)) {
            (Some(o), Some(n)) if o == n => out.push(format!("  {o}")),
            (Some(o), Some(n)) => {
                out.push(format!("- {o}"));
                out.push(format!("+ {n}"));
            }
            (Some(o), None) => out.push(format!("- {o}")),
            (None, Some(n)) => out.push(format!("+ {n}")),
            (None, None) => {}
        }
    }
    out.join("\n")
}

pub fn propose_file_edit(
    db: &Database,
    project: &WorkProject,
    conversation_id: &str,
    relative_path: &str,
    operation: &str,
    proposed_content: Option<String>,
) -> Result<FileEditProposal, String> {
    if project.permission_mode == "read_only" || project.permission_mode == "plan" {
        return Err("Project Access Level is set to Plan (Read Only). Switch to Ask, Review, or Write to edit files.".into());
    }
    let target = resolve_safe_project_path(&project.root_path, relative_path)?;
    let original_content = if target.is_file() {
        Some(fs::read_to_string(&target).map_err(|e| format!("Failed to read existing file: {e}"))?)
    } else {
        None
    };

    let diff_text = match operation {
        "delete" => {
            if target.is_dir() {
                format!("- [DIR] {}", relative_path)
            } else {
                compute_unified_diff(original_content.as_deref().unwrap_or(""), "")
            }
        }
        "mkdir" => format!("+ [DIR] {}", relative_path),
        "move" | "rename" => {
            let dest_rel = proposed_content.as_deref().unwrap_or("").trim();
            let _ = resolve_safe_project_path(&project.root_path, dest_rel)?;
            format!("- {}\n+ {}", relative_path.replace('\\', "/"), dest_rel.replace('\\', "/"))
        }
        _ => compute_unified_diff(
            original_content.as_deref().unwrap_or(""),
            proposed_content.as_deref().unwrap_or(""),
        ),
    };

    let auto_apply = project.permission_mode == "allow_project_edits" || project.permission_mode == "admin";
    let status = if auto_apply { "accepted" } else { "pending" };

    if auto_apply {
        apply_disk_operation(&project.root_path, &target, operation, proposed_content.as_deref())?;
    }

    let proposal = FileEditProposal {
        id: Uuid::new_v4().to_string(),
        project_id: project.id.clone(),
        conversation_id: conversation_id.to_string(),
        relative_path: relative_path.replace('\\', "/"),
        operation: operation.to_string(),
        original_content,
        proposed_content,
        diff_text,
        status: status.to_string(),
        created_at: Utc::now().to_rfc3339(),
    };
    db.insert_file_edit_proposal(&proposal)?;
    Ok(proposal)
}

fn apply_disk_operation(root_path: &str, target: &Path, operation: &str, content: Option<&str>) -> Result<(), String> {
    match operation {
        "mkdir" => {
            fs::create_dir_all(target).map_err(|e| format!("Failed to create folder: {e}"))?;
        }
        "move" | "rename" => {
            let dest_rel = content.unwrap_or("").trim();
            let dest_target = resolve_safe_project_path(root_path, dest_rel)?;
            if let Some(parent) = dest_target.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("Failed to create destination folder: {e}"))?;
            }
            fs::rename(target, &dest_target).map_err(|e| format!("Failed to move/rename: {e}"))?;
        }
        "delete" => {
            if target.exists() {
                if target.is_dir() {
                    fs::remove_dir_all(target).map_err(|e| format!("Failed to remove folder: {e}"))?;
                } else {
                    fs::remove_file(target).map_err(|e| format!("Failed to delete file: {e}"))?;
                }
            }
        }
        _ => {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|e| format!("Failed to create parent dir: {e}"))?;
            }
            fs::write(target, content.unwrap_or("")).map_err(|e| format!("Failed to write file: {e}"))?;
        }
    }
    Ok(())
}

pub fn accept_file_edit(db: &Database, proposal_id: &str) -> Result<FileEditProposal, String> {
    let mut proposal = db
        .get_file_edit_proposal(proposal_id)?
        .ok_or_else(|| "Edit proposal not found".to_string())?;
    let project = db
        .get_project(&proposal.project_id)?
        .ok_or_else(|| "Project not found".to_string())?;
    let target = resolve_safe_project_path(&project.root_path, &proposal.relative_path)?;
    apply_disk_operation(&project.root_path, &target, &proposal.operation, proposal.proposed_content.as_deref())?;
    db.update_file_edit_proposal_status(proposal_id, "accepted")?;
    proposal.status = "accepted".to_string();
    Ok(proposal)
}

pub fn reject_file_edit(db: &Database, proposal_id: &str) -> Result<FileEditProposal, String> {
    let mut proposal = db
        .get_file_edit_proposal(proposal_id)?
        .ok_or_else(|| "Edit proposal not found".to_string())?;
    db.update_file_edit_proposal_status(proposal_id, "rejected")?;
    proposal.status = "rejected".to_string();
    Ok(proposal)
}

pub fn undo_file_edit(db: &Database, proposal_id: &str) -> Result<FileEditProposal, String> {
    let mut proposal = db
        .get_file_edit_proposal(proposal_id)?
        .ok_or_else(|| "Edit proposal not found".to_string())?;
    if proposal.status != "accepted" {
        return Err("Only accepted edits can be undone.".into());
    }
    let project = db
        .get_project(&proposal.project_id)?
        .ok_or_else(|| "Project not found".to_string())?;
    let target = resolve_safe_project_path(&project.root_path, &proposal.relative_path)?;
    match &proposal.original_content {
        Some(orig) => {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            fs::write(&target, orig).map_err(|e| format!("Failed to restore file: {e}"))?;
        }
        None => {
            if target.exists() {
                fs::remove_file(&target).map_err(|e| format!("Failed to remove created file: {e}"))?;
            }
        }
    }
    db.update_file_edit_proposal_status(proposal_id, "reverted")?;
    proposal.status = "reverted".to_string();
    Ok(proposal)
}

pub fn is_risky_command(cmd: &str) -> bool {
    let lower = cmd.to_lowercase();
    let patterns = [
        "rm -rf",
        "rmdir /s",
        "del /s",
        "format ",
        "diskpart",
        "reg add",
        "reg delete",
        "shutdown",
        "net user",
        "powershell -enc",
        "invoke-expression",
        "iex ",
        "curl ",
        "wget ",
        "sudo ",
        "takeown",
        "icacls",
    ];
    patterns.iter().any(|p| lower.contains(p))
}

pub fn run_project_command(
    app: &AppHandle,
    root_path: &str,
    command: &str,
    confirmed: bool,
) -> Result<TerminalRunResult, String> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err("Command cannot be empty.".into());
    }
    if is_risky_command(trimmed) && !confirmed {
        return Err("CONFIRM_REQUIRED: This command may modify system or project state destructively. Confirm to execute.".into());
    }
    let canon_root = fs::canonicalize(root_path)
        .map_err(|e| format!("Invalid project root '{}': {e}", root_path))?;

    let run_id = Uuid::new_v4().to_string();
    let started = Instant::now();

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("cmd");
        c.arg("/C").arg(trimmed);
        c
    };
    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        let mut c = Command::new("sh");
        c.arg("-c").arg(trimmed);
        c
    };
    cmd.current_dir(&canon_root)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn command: {e}"))?;
    let pid = child.id();
    let (tx, rx) = std::sync::mpsc::channel::<(bool, String)>();

    if let Some(stdout) = child.stdout.take() {
        let tx_out = tx.clone();
        let app_out = app.clone();
        let rid = run_id.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                let _ = app_out.emit(
                    "terminal-output",
                    serde_json::json!({ "runId": rid, "stream": "stdout", "line": line }),
                );
                let _ = tx_out.send((true, line));
            }
        });
    }
    if let Some(stderr) = child.stderr.take() {
        let tx_err = tx.clone();
        let app_err = app.clone();
        let rid = run_id.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().map_while(Result::ok) {
                let _ = app_err.emit(
                    "terminal-output",
                    serde_json::json!({ "runId": rid, "stream": "stderr", "line": line }),
                );
                let _ = tx_err.send((false, line));
            }
        });
    }
    drop(tx);

    let lower_cmd = trimmed.to_lowercase();
    let is_server_cmd = lower_cmd.contains("serve")
        || lower_cmd.contains("http.server")
        || lower_cmd.contains("run dev")
        || lower_cmd.contains("vite")
        || lower_cmd.contains("uvicorn")
        || lower_cmd.contains("flask run");
    let wait_limit = std::time::Duration::from_secs(if is_server_cmd { 3 } else { 25 });

    let mut stdout_buf = String::new();
    let mut stderr_buf = String::new();
    let mut exit_code_opt: Option<i32> = None;

    loop {
        while let Ok((is_out, line)) = rx.try_recv() {
            if is_out {
                stdout_buf.push_str(&line);
                stdout_buf.push('\n');
            } else {
                stderr_buf.push_str(&line);
                stderr_buf.push('\n');
            }
        }
        if let Ok(Some(status)) = child.try_wait() {
            // Drain any final buffered lines briefly
            std::thread::sleep(std::time::Duration::from_millis(60));
            while let Ok((is_out, line)) = rx.try_recv() {
                if is_out {
                    stdout_buf.push_str(&line);
                    stdout_buf.push('\n');
                } else {
                    stderr_buf.push_str(&line);
                    stderr_buf.push('\n');
                }
            }
            exit_code_opt = Some(status.code().unwrap_or(-1));
            break;
        }
        if started.elapsed() >= wait_limit {
            stdout_buf.push_str(&format!("\n[Process running in background — PID {pid}]"));
            exit_code_opt = Some(0);
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }

    Ok(TerminalRunResult {
        run_id,
        command: trimmed.to_string(),
        cwd: canon_root.to_string_lossy().to_string(),
        exit_code: exit_code_opt.unwrap_or(0),
        stdout: stdout_buf,
        stderr: stderr_buf,
        duration_ms: started.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_project_path_traversal_blocked() {
        let dir = std::env::temp_dir().join(format!("atonix_ws_test_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let root_str = dir.to_string_lossy().to_string();

        assert!(resolve_safe_project_path(&root_str, "../outside.txt").is_err());
        assert!(resolve_safe_project_path(&root_str, "C:\\Windows\\System32\\cmd.exe").is_err());
        assert!(resolve_safe_project_path(&root_str, "src/main.rs").is_ok());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_propose_edit_accept_and_undo() {
        let dir = std::env::temp_dir().join(format!("atonix_ws_edit_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("test.db");
        let db = Database::open_in_memory(&dir).unwrap();
        let proj = db
            .create_or_open_project("TestProj", &dir.to_string_lossy(), "desc", "ask_before_edit")
            .unwrap();
        fs::write(dir.join("hello.txt"), "hello v1\n").unwrap();

        let prop = propose_file_edit(
            &db,
            &proj,
            "conv-1",
            "hello.txt",
            "edit",
            Some("hello v2\n".into()),
        )
        .unwrap();
        assert_eq!(prop.status, "pending");
        assert_eq!(fs::read_to_string(dir.join("hello.txt")).unwrap(), "hello v1\n");

        accept_file_edit(&db, &prop.id).unwrap();
        assert_eq!(fs::read_to_string(dir.join("hello.txt")).unwrap(), "hello v2\n");

        undo_file_edit(&db, &prop.id).unwrap();
        assert_eq!(fs::read_to_string(dir.join("hello.txt")).unwrap(), "hello v1\n");

        let _ = fs::remove_dir_all(&dir);
    }
}
