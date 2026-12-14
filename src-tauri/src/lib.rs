mod agents;
mod api_server;
mod browser;
mod chat;
mod crypto;
mod db;
mod db_chat;
mod db_ext;
mod gguf;
mod hub;
mod llama_manager;
mod logger;
mod mcp_manager;
mod telemetry;
mod types;
mod workspace;

use api_server::ApiServerManager;
use browser::BrowserController;
use chat::ChatStreamCancelMap;
use chrono::Utc;
use db::Database;
use llama_manager::LlamaManager;
use logger::DiagnosticLogger;
use mcp_manager::McpManager;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, RunEvent, State, WindowEvent,
};
use telemetry::TelemetryService;
use types::*;
use uuid::Uuid;

pub struct AppState {
    pub db: Arc<Database>,
    pub llama: Arc<LlamaManager>,
    pub api: Arc<ApiServerManager>,
    pub telemetry: Arc<TelemetryService>,
    pub mcp: Arc<McpManager>,
    pub logger: Arc<DiagnosticLogger>,
    pub browser: Arc<BrowserController>,
    pub chat_cancel: Arc<ChatStreamCancelMap>,
    pub hf_download_paused: Arc<std::sync::atomic::AtomicBool>,
}

// --- Model Commands ---

#[tauri::command]
fn list_models(state: State<'_, AppState>) -> Result<Vec<ModelProfile>, String> {
    state.db.list_models()
}

#[tauri::command]
fn import_model_file(state: State<'_, AppState>, file_path: String) -> Result<ModelProfile, String> {
    let path = PathBuf::from(&file_path);
    if path.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase()) != Some("gguf".to_string()) {
        return Err("Only .gguf model files are supported".to_string());
    }
    let canon = path.canonicalize().unwrap_or(path);
    let canon_raw = canon.to_string_lossy().to_string();
    let canon_str = canon_raw.strip_prefix(r"\\?\").unwrap_or(&canon_raw).to_string();

    let meta = gguf::parse_gguf_file(&canon)?;
    if let Some(existing_name) = state.db.find_duplicate_model(&canon_str, &meta.file_hash)? {
        return Err(format!("Duplicate model detected (already imported as '{existing_name}')"));
    }

    let file_name = canon
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("model.gguf")
        .to_string();
    let fallback_name = canon
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Model")
        .to_string();
    let display_name = meta.name.unwrap_or(fallback_name);

    let settings = state.db.get_settings().unwrap_or_default();
    let now = Utc::now().to_rfc3339();
    let existing_count = state.db.list_models().map(|v| v.len()).unwrap_or(0);

    let low_fn = file_name.to_lowercase();
    let detected_kind = if low_fn.contains("mmproj") || low_fn.contains("vision") || low_fn.contains("-vl") || low_fn.contains("llava") || low_fn.contains("minicpm-v") {
        "img_to_text".to_string()
    } else if low_fn.contains("stable-diffusion") || low_fn.contains("sdxl") || low_fn.contains("flux") || low_fn.contains("txt2img") {
        "txt_to_image".to_string()
    } else {
        "text_to_text".to_string()
    };

    let profile = ModelProfile {
        id: Uuid::new_v4().to_string(),
        file_path: canon_str,
        file_name,
        file_hash: meta.file_hash,
        file_size_bytes: meta.file_size_bytes,
        display_name,
        logo_path: None,
        description: format!("{} ({}) local GGUF model", meta.architecture, meta.quantization),
        category: "General".to_string(),
        tags: vec![meta.architecture.clone(), meta.quantization.clone()],
        architecture: meta.architecture,
        quantization: meta.quantization,
        parameter_label: meta.parameter_label,
        context_length: meta.context_length,
        default_context_window: if meta.context_length > 4096 {
            settings.default_context_window.min(meta.context_length).max(512)
        } else {
            settings.default_context_window.max(512)
        },
        default_gpu_layers: settings.default_gpu_layers,
        default_threads: settings.default_threads,
        default_temperature: settings.default_temperature,
        default_top_p: settings.default_top_p,
        default_max_tokens: settings.default_max_tokens,
        is_default: existing_count == 0,
        model_kind: detected_kind,
        paired_image_model_id: None,
        created_at: now.clone(),
        updated_at: now,
    };

    state.db.insert_model(&profile)?;
    Ok(profile)
}

#[tauri::command]
fn scan_model_directory(state: State<'_, AppState>, dir_path: String) -> Result<Vec<ModelProfile>, String> {
    let dir = PathBuf::from(&dir_path);
    if !dir.is_dir() {
        return Err("Selected path is not a directory".to_string());
    }
    let mut imported = Vec::new();
    let entries = std::fs::read_dir(&dir).map_err(|e| format!("Failed to read directory: {e}"))?;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() && p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("gguf")).unwrap_or(false) {
            if let Ok(model) = import_model_file(state.clone(), p.to_string_lossy().to_string()) {
                imported.push(model);
            }
        }
    }
    Ok(imported)
}

#[tauri::command]
fn update_model_profile(state: State<'_, AppState>, profile: ModelProfileUpdate) -> Result<ModelProfile, String> {
    state.db.update_model_profile(profile)
}

#[tauri::command]
fn remove_model(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let b = state.llama.get_state();
    if b.active_model_id.as_deref() == Some(id.as_str()) {
        let _ = state.llama.stop_model();
    }
    state.db.remove_model(&id)
}

#[tauri::command]
fn set_default_model(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.set_default_model(&id)
}

#[tauri::command]
fn open_model_location(file_path: String) -> Result<(), String> {
    let p = PathBuf::from(&file_path);
    if !p.exists() {
        return Err("Model file path no longer exists on disk".to_string());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{}", p.to_string_lossy()))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    Ok(())
}

// --- Backend / Llama Commands ---

#[tauri::command]
fn get_backend_state(state: State<'_, AppState>) -> BackendState {
    state.llama.get_state()
}

#[tauri::command]
async fn load_model(state: State<'_, AppState>, id: String) -> Result<BackendState, String> {
    let model = state
        .db
        .get_model(&id)?
        .ok_or_else(|| "Model not found".to_string())?;
    let paired = match model.paired_image_model_id.as_deref() {
        Some(pid) if !pid.is_empty() => state.db.get_model(pid).ok().flatten(),
        _ => None,
    };
    let settings = state.db.get_settings()?;
    state.llama.start_model(&model, paired.as_ref(), &settings).await
}

#[tauri::command]
fn unload_model(state: State<'_, AppState>) -> Result<BackendState, String> {
    state.llama.stop_model()
}

#[tauri::command]
async fn restart_backend(state: State<'_, AppState>) -> Result<BackendState, String> {
    let current = state.llama.get_state();
    if let Some(model_id) = current.active_model_id {
        let model = state
            .db
            .get_model(&model_id)?
            .ok_or_else(|| "Previously active model not found".to_string())?;
        let paired = match model.paired_image_model_id.as_deref() {
            Some(pid) if !pid.is_empty() => state.db.get_model(pid).ok().flatten(),
            _ => None,
        };
        let settings = state.db.get_settings()?;
        state.llama.start_model(&model, paired.as_ref(), &settings).await
    } else {
        state.llama.stop_model()
    }
}

#[tauri::command]
fn get_backend_logs(state: State<'_, AppState>) -> Vec<String> {
    state.llama.get_logs()
}

#[tauri::command]
async fn stream_inference_chat(
    state: State<'_, AppState>,
    request_id: String,
    messages: Vec<serde_json::Value>,
    temperature: f32,
    top_p: f32,
    top_k: u32,
    repeat_penalty: f32,
    max_tokens: u32,
) -> Result<(), String> {
    state
        .llama
        .stream_chat_completion(
            request_id,
            messages,
            temperature,
            top_p,
            top_k,
            repeat_penalty,
            max_tokens,
        )
        .await
}

#[tauri::command]
fn stop_inference(state: State<'_, AppState>) {
    state.llama.stop_inference();
}

#[tauri::command]
async fn test_inference_prompt(
    state: State<'_, AppState>,
    prompt: String,
) -> Result<serde_json::Value, String> {
    let backend = state.llama.get_state();
    if backend.status != BackendStatusState::Running {
        return Err("No model is currently running".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    let url = format!("http://127.0.0.1:{}/v1/chat/completions", backend.llama_port);
    let started = Instant::now();
    let resp = client
        .post(&url)
        .json(&serde_json::json!({
            "messages": [{ "role": "user", "content": prompt }],
            "max_tokens": 128,
            "temperature": 0.7
        }))
        .send()
        .await
        .map_err(|e| format!("Inference request failed: {e}"))?;

    let val: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let duration_ms = started.elapsed().as_millis() as u64;
    let content = val
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let (in_tok, out_tok, tps, _pps) = api_server::extract_usage_and_timings(&val, duration_ms);

    state
        .llama
        .update_inference_metrics(tps, Some(duration_ms), Some((in_tok + out_tok) as u32));

    Ok(serde_json::json!({
        "content": content,
        "tokensPerSec": tps,
        "responseTimeMs": duration_ms,
        "inputTokens": in_tok,
        "outputTokens": out_tok
    }))
}

// --- API Server & Keys ---

#[tauri::command]
fn get_api_status(state: State<'_, AppState>) -> ApiServerStatus {
    state.api.get_status()
}

#[tauri::command]
fn get_local_lan_ips() -> Vec<String> {
    let mut ips = Vec::new();
    if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                let ip = addr.ip().to_string();
                if !ip.starts_with("127.") {
                    ips.push(ip);
                }
            }
        }
    }
    ips
}

#[tauri::command]
async fn start_api_server(state: State<'_, AppState>) -> Result<ApiServerStatus, String> {
    state
        .api
        .start(Arc::clone(&state.db), Arc::clone(&state.llama), Arc::clone(&state.mcp), Arc::clone(&state.logger))
        .await
}

#[tauri::command]
fn stop_api_server(state: State<'_, AppState>) -> ApiServerStatus {
    state.logger.info("API", "Local API server stopped");
    state.api.stop()
}

#[tauri::command]
async fn restart_api_server(state: State<'_, AppState>) -> Result<ApiServerStatus, String> {
    state
        .api
        .start(Arc::clone(&state.db), Arc::clone(&state.llama), Arc::clone(&state.mcp), Arc::clone(&state.logger))
        .await
}

#[tauri::command]
fn list_api_keys(state: State<'_, AppState>) -> Result<Vec<ApiKeyInfo>, String> {
    state.db.list_api_keys()
}

#[tauri::command]
fn generate_api_key(state: State<'_, AppState>, name: String) -> Result<GeneratedApiKey, String> {
    state.db.generate_api_key(&name)
}

#[tauri::command]
fn revoke_api_key(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.revoke_api_key(&id)
}

#[tauri::command]
fn get_token_stats(state: State<'_, AppState>) -> TokenStats {
    state.api.get_token_stats(&state.db)
}

#[tauri::command]
fn get_request_logs(state: State<'_, AppState>, limit: Option<usize>) -> Result<Vec<RequestLogEntry>, String> {
    state.db.get_request_logs(limit.unwrap_or(50))
}

#[tauri::command]
async fn test_api_connection(state: State<'_, AppState>, api_key: Option<String>) -> Result<serde_json::Value, String> {
    let status = state.api.get_status();
    if !status.running {
        return Ok(serde_json::json!({
            "ok": false,
            "statusCode": 0,
            "latencyMs": 0,
            "message": "API server is not running"
        }));
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| e.to_string())?;
    let host = if status.host == "0.0.0.0" { "127.0.0.1" } else { &status.host };
    let url = if api_key.is_some() {
        format!("http://{}:{}/v1/models", host, status.port)
    } else {
        format!("http://{}:{}/health", host, status.port)
    };
    let started = Instant::now();
    let mut req = client.get(&url);
    if let Some(k) = api_key {
        req = req.bearer_auth(k);
    }
    match req.send().await {
        Ok(resp) => {
            let code = resp.status().as_u16();
            Ok(serde_json::json!({
                "ok": resp.status().is_success(),
                "statusCode": code,
                "latencyMs": started.elapsed().as_millis() as u64,
                "message": if resp.status().is_success() { "Connected" } else { "Authentication or server error" }
            }))
        }
        Err(e) => Ok(serde_json::json!({
            "ok": false,
            "statusCode": 0,
            "latencyMs": started.elapsed().as_millis() as u64,
            "message": e.to_string()
        })),
    }
}

// --- Connected Devices ---

#[tauri::command]
fn list_devices(state: State<'_, AppState>) -> Result<Vec<ConnectedDevice>, String> {
    state.db.list_devices()
}

#[tauri::command]
fn add_device(state: State<'_, AppState>, input: DeviceInput) -> Result<ConnectedDevice, String> {
    state.db.upsert_device(input)
}

#[tauri::command]
fn update_device(state: State<'_, AppState>, input: DeviceInput) -> Result<ConnectedDevice, String> {
    state.db.upsert_device(input)
}

#[tauri::command]
async fn test_device(state: State<'_, AppState>, id: String) -> Result<ConnectedDevice, String> {
    let (dev, secret) = state.db.get_device_with_secret(&id)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| e.to_string())?;

    let started = Instant::now();
    let mut req = client.get(&dev.endpoint);
    if let Some(ref sec) = secret {
        if !sec.is_empty() {
            req = req.bearer_auth(sec);
        }
    }

    match req.send().await {
        Ok(resp) => {
            let ms = started.elapsed().as_millis() as u64;
            let code = resp.status().as_u16();
            if resp.status().is_success() {
                let now = Utc::now().to_rfc3339();
                state.db.update_device_status(
                    &id,
                    "connected",
                    if secret.is_some() { "authenticated" } else { "none" },
                    Some(now),
                    Some(ms),
                )
            } else if code == 401 || code == 403 {
                state.db.update_device_status(&id, "disconnected", "invalid", None, Some(ms))
            } else {
                state.db.update_device_status(&id, "unreachable", &dev.auth_status, None, Some(ms))
            }
        }
        Err(_) => state.db.update_device_status(&id, "unreachable", &dev.auth_status, None, None),
    }
}

#[tauri::command]
fn disconnect_device(state: State<'_, AppState>, id: String) -> Result<ConnectedDevice, String> {
    let (dev, _) = state.db.get_device_with_secret(&id)?;
    state.db.update_device_status(&id, "disconnected", &dev.auth_status, None, None)
}

#[tauri::command]
fn block_device(state: State<'_, AppState>, id: String, blocked: bool) -> Result<ConnectedDevice, String> {
    state.db.set_device_blocked(&id, blocked)
}

#[tauri::command]
fn remove_device(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.remove_device(&id)
}

// --- Hardware Telemetry ---

#[tauri::command]
fn get_hardware_telemetry(state: State<'_, AppState>) -> HardwareTelemetry {
    state.telemetry.poll_once(&state.llama)
}

// --- Settings & System ---

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.db.get_settings()
}

#[tauri::command]
async fn save_settings(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let prev = state.db.get_settings().ok();
    state.db.save_settings(&settings)?;
    #[cfg(windows)]
    apply_windows_startup(settings.start_with_windows);

    let mut models_updated = false;
    if let Some(ref p) = prev {
        if p.default_model_id != settings.default_model_id {
            if let Some(ref def_id) = settings.default_model_id {
                let _ = state.db.set_default_model(def_id);
                models_updated = true;
            }
        }
        let ctx_changed = p.default_context_window != settings.default_context_window;
        let gpu_changed = p.default_gpu_layers != settings.default_gpu_layers;
        let thr_changed = p.default_threads != settings.default_threads;
        let max_changed = p.default_max_tokens != settings.default_max_tokens;
        if ctx_changed || gpu_changed || thr_changed || max_changed {
            if let Ok(models) = state.db.list_models() {
                for m in models {
                    let sync_ctx = if ctx_changed && (m.default_context_window == p.default_context_window || m.default_context_window == 4096) {
                        Some(settings.default_context_window.max(512))
                    } else {
                        None
                    };
                    let sync_gpu = if gpu_changed && m.default_gpu_layers == p.default_gpu_layers {
                        Some(settings.default_gpu_layers.max(0))
                    } else {
                        None
                    };
                    let sync_thr = if thr_changed && m.default_threads == p.default_threads {
                        Some(settings.default_threads.max(1))
                    } else {
                        None
                    };
                    let sync_max = if max_changed && m.default_max_tokens == p.default_max_tokens {
                        Some(settings.default_max_tokens.max(1))
                    } else {
                        None
                    };
                    if sync_ctx.is_some() || sync_gpu.is_some() || sync_thr.is_some() || sync_max.is_some() {
                        let _ = state.db.update_model_profile(crate::types::ModelProfileUpdate {
                            id: m.id.clone(),
                            display_name: None,
                            logo_path: None,
                            description: None,
                            category: None,
                            tags: None,
                            default_context_window: sync_ctx,
                            default_gpu_layers: sync_gpu,
                            default_threads: sync_thr,
                            default_temperature: None,
                            default_top_p: None,
                            default_max_tokens: sync_max,
                            model_kind: None,
                            paired_image_model_id: None,
                        });
                        models_updated = true;
                    }
                }
            }
        }
    }

    if models_updated {
        let _ = app.emit("app-data-changed", "models");
    }

    // Immediately poll hardware telemetry if provider or interval changed
    if prev
        .as_ref()
        .map(|p| p.telemetry_provider != settings.telemetry_provider || p.telemetry_interval_ms != settings.telemetry_interval_ms)
        .unwrap_or(false)
    {
        let snap = state
            .telemetry
            .poll_once_with_provider(&state.llama, &settings.telemetry_provider);
        let _ = app.emit("hardware-telemetry", &snap);
    }

    let needs_model_reload = prev
        .as_ref()
        .map(|p| {
            p.default_context_window != settings.default_context_window
                || p.default_gpu_layers != settings.default_gpu_layers
                || p.default_threads != settings.default_threads
                || p.batch_size != settings.batch_size
                || p.ubatch_size != settings.ubatch_size
                || p.parallel_slots != settings.parallel_slots
                || p.flash_attention != settings.flash_attention
                || p.use_mmap != settings.use_mmap
                || p.use_mlock != settings.use_mlock
                || p.kv_cache_type != settings.kv_cache_type
                || p.hardware_acceleration != settings.hardware_acceleration
                || p.gpu_device_index != settings.gpu_device_index
                || p.llama_executable_path != settings.llama_executable_path
                || p.extra_backend_args != settings.extra_backend_args
                || p.kv_offload_to_gpu != settings.kv_offload_to_gpu
                || p.kv_unified != settings.kv_unified
                || p.vram_fit_mode != settings.vram_fit_mode
                || p.mmproj_offload_to_gpu != settings.mmproj_offload_to_gpu
        })
        .unwrap_or(false);

    if needs_model_reload {
        let bstate = state.llama.get_state();
        if bstate.status == BackendStatusState::Running {
            if let Some(ref mid) = bstate.active_model_id {
                if let Ok(Some(model)) = state.db.get_model(mid) {
                    let paired = match model.paired_image_model_id.as_deref() {
                        Some(pid) if !pid.is_empty() => state.db.get_model(pid).ok().flatten(),
                        _ => None,
                    };
                    let _ = state.llama.start_model(&model, paired.as_ref(), &settings).await;
                }
            }
        }
    }

    Ok(settings)
}

#[cfg(windows)]
fn apply_windows_startup(enabled: bool) {
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY_CURRENT_USER,
        KEY_SET_VALUE, REG_SZ,
    };

    let Ok(exe) = std::env::current_exe() else { return };
    let exe_str = format!("\"{}\"", exe.to_string_lossy());
    let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Run\0"
        .encode_utf16()
        .collect();
    let value_name: Vec<u16> = "ATONIX\0".encode_utf16().collect();

    unsafe {
        let mut hkey = Default::default();
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            0,
            KEY_SET_VALUE,
            &mut hkey,
        )
        .is_ok()
        {
            if enabled {
                let mut data: Vec<u16> = exe_str.encode_utf16().collect();
                data.push(0);
                let byte_slice = std::slice::from_raw_parts(data.as_ptr() as *const u8, data.len() * 2);
                let _ = RegSetValueExW(hkey, PCWSTR(value_name.as_ptr()), 0, REG_SZ, Some(byte_slice));
            } else {
                let _ = RegDeleteValueW(hkey, PCWSTR(value_name.as_ptr()));
            }
            let _ = RegCloseKey(hkey);
        }
        let _ = PWSTR::null();
    }
}

#[tauri::command]
fn get_data_directory(state: State<'_, AppState>) -> String {
    state.db.data_dir.to_string_lossy().to_string()
}

#[tauri::command]
fn export_config_json(state: State<'_, AppState>) -> Result<String, String> {
    let settings = state.db.get_settings()?;
    serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_config_json(state: State<'_, AppState>, json: String) -> Result<AppSettings, String> {
    let settings: AppSettings = serde_json::from_str(&json).map_err(|e| format!("Invalid config JSON: {e}"))?;
    state.db.save_settings(&settings)?;
    Ok(settings)
}

#[tauri::command]
fn detect_llama_binary(state: State<'_, AppState>) -> serde_json::Value {
    let settings = state.db.get_settings().unwrap_or_default();
    match state.llama.detect_binary(&settings.llama_executable_path) {
        Some(p) => serde_json::json!({
            "found": true,
            "path": p.to_string_lossy().to_string(),
            "version": "llama.cpp (Vulkan/CPU)"
        }),
        None => serde_json::json!({
            "found": false,
            "path": serde_json::Value::Null,
            "version": serde_json::Value::Null
        }),
    }
}

// --- MCP Commands ---

#[tauri::command]
fn list_mcp_servers(state: State<'_, AppState>) -> Result<Vec<McpServerConfig>, String> {
    state.mcp.list_with_status(&state.db)
}

#[tauri::command]
fn save_mcp_server(state: State<'_, AppState>, server: McpServerConfig) -> Result<McpServerConfig, String> {
    let id = if server.id.is_empty() {
        Uuid::new_v4().to_string()
    } else {
        server.id.clone()
    };
    state
        .db
        .save_mcp_server(&id, &server.name, &server.command, &server.args, server.enabled)?;
    state
        .mcp
        .list_with_status(&state.db)?
        .into_iter()
        .find(|s| s.id == id)
        .ok_or_else(|| "MCP server not found".to_string())
}

#[tauri::command]
fn start_mcp_server(state: State<'_, AppState>, id: String) -> Result<McpServerConfig, String> {
    state.mcp.start_server(&state.db, &id)
}

#[tauri::command]
fn stop_mcp_server(state: State<'_, AppState>, id: String) -> Result<McpServerConfig, String> {
    state.mcp.stop_server(&state.db, &id)
}

#[tauri::command]
fn remove_mcp_server(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let _ = state.mcp.stop_server(&state.db, &id);
    state.db.remove_mcp_server(&id)
}

#[tauri::command]
fn get_mcp_logs(state: State<'_, AppState>, id: String) -> Vec<String> {
    state.mcp.get_logs(&id)
}

#[tauri::command]
fn import_mcp_config_json(state: State<'_, AppState>, json: String) -> Result<Vec<McpServerConfig>, String> {
    let val: serde_json::Value = serde_json::from_str(&json).map_err(|e| format!("Invalid JSON: {e}"))?;
    let servers_obj = val
        .get("mcpServers")
        .and_then(|v| v.as_object())
        .or_else(|| val.as_object())
        .ok_or_else(|| "Expected {\"mcpServers\": { ... }} object".to_string())?;

    for (name, cfg) in servers_obj {
        let cmd = cfg
            .get("command")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if cmd.is_empty() {
            continue;
        }
        let args: Vec<String> = cfg
            .get("args")
            .and_then(|v| v.as_array())
            .map(|arr| arr.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
            .unwrap_or_default();
        let id = Uuid::new_v4().to_string();
        state.db.save_mcp_server(&id, name, &cmd, &args, true)?;
    }
    state.mcp.list_with_status(&state.db)
}

#[tauri::command]
fn get_diagnostic_logs(state: State<'_, AppState>) -> Vec<DiagnosticEntry> {
    state.logger.list()
}

#[tauri::command]
fn clear_diagnostic_logs(state: State<'_, AppState>) {
    state.logger.clear();
}

// --- AGENTS COMMANDS ---

#[tauri::command]
fn list_agents(state: State<'_, AppState>) -> Result<Vec<AgentProfile>, String> {
    state.db.list_agents()
}

#[tauri::command]
fn save_agent(state: State<'_, AppState>, input: AgentInput) -> Result<AgentProfile, String> {
    let saved = state.db.upsert_agent(input)?;
    state.logger.info("Agent", format!("Saved agent '{}'", saved.name));
    Ok(saved)
}

#[tauri::command]
fn duplicate_agent(state: State<'_, AppState>, id: String) -> Result<AgentProfile, String> {
    state.db.duplicate_agent(&id)
}

#[tauri::command]
fn delete_agent(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_agent(&id)
}

#[tauri::command]
async fn run_agent(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
    prompt: String,
    confirm_tools: Option<bool>,
) -> Result<AgentExecutionLog, String> {
    agents::execute_agent(
        Some(&app),
        &state.db,
        &state.llama,
        &state.mcp,
        &state.logger,
        &id,
        &prompt,
        confirm_tools.unwrap_or(false),
    )
    .await
}

#[tauri::command]
fn list_agent_logs(state: State<'_, AppState>, agent_id: Option<String>, limit: Option<usize>) -> Result<Vec<AgentExecutionLog>, String> {
    state.db.list_agent_logs(agent_id.as_deref(), limit.unwrap_or(50))
}

// --- HUB COMMANDS ---

#[tauri::command]
fn list_hubs(state: State<'_, AppState>) -> Result<Vec<HubProfile>, String> {
    state.db.list_hubs()
}

#[tauri::command]
fn save_hub(state: State<'_, AppState>, input: HubInput) -> Result<HubProfile, String> {
    let saved = state.db.upsert_hub(input)?;
    state.logger.info("Hub", format!("Saved Hub '{}' ({})", saved.name, saved.hub_model_id));
    Ok(saved)
}

#[tauri::command]
fn delete_hub(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_hub(&id)
}

#[tauri::command]
fn upload_hub_document(app: tauri::AppHandle, state: State<'_, AppState>, hub_id: String, file_path: String) -> Result<HubDocument, String> {
    hub::ingest_hub_document(Some(&app), &state.db, &hub_id, &file_path)
}

#[tauri::command]
fn delete_hub_document(state: State<'_, AppState>, doc_id: String) -> Result<(), String> {
    state.db.delete_hub_document(&doc_id)
}

#[tauri::command]
fn search_hub_documents(state: State<'_, AppState>, hub_id: String, query: String) -> Result<Vec<(String, String)>, String> {
    state.db.search_hub_chunks(&hub_id, &query, 8)
}

#[tauri::command]
fn list_hub_runs(state: State<'_, AppState>, hub_id: String) -> Result<Vec<HubRunRecord>, String> {
    state.db.list_hub_runs(&hub_id, 30)
}

#[tauri::command]
async fn run_hub_prompt(
    state: State<'_, AppState>,
    hub_id: String,
    prompt: String,
) -> Result<serde_json::Value, String> {
    let h = state
        .db
        .get_hub(&hub_id)?
        .ok_or_else(|| "Hub not found".to_string())?;
    let msgs = vec![serde_json::json!({ "role": "user", "content": prompt })];
    let (content, agents_used, citations, in_tok, out_tok) = hub::execute_hub(
        &state.db,
        &state.llama,
        &state.mcp,
        &state.logger,
        &h,
        &msgs,
        None,
    )
    .await?;
    Ok(serde_json::json!({
        "content": content,
        "agents": agents_used,
        "citations": citations,
        "inputTokens": in_tok,
        "outputTokens": out_tok
    }))
}

// --- MEMORY COMMANDS ---

#[tauri::command]
fn list_memory_profiles(state: State<'_, AppState>) -> Result<Vec<MemoryProfile>, String> {
    state.db.list_memory_profiles()
}

#[tauri::command]
fn ensure_memory_profile(state: State<'_, AppState>, client_id: String, device_id: Option<String>, label: String) -> Result<MemoryProfile, String> {
    state.db.ensure_memory_profile(&client_id, device_id.as_deref(), &label)
}

#[tauri::command]
fn update_memory_profile(state: State<'_, AppState>, profile_id: String, enabled: bool, paused: bool, retention_days: u32) -> Result<MemoryProfile, String> {
    state.db.update_memory_profile(&profile_id, enabled, paused, retention_days)
}

#[tauri::command]
fn list_memory_entries(state: State<'_, AppState>, profile_id: String) -> Result<Vec<MemoryEntry>, String> {
    state.db.list_memory_entries(&profile_id)
}

#[tauri::command]
fn add_memory_entry(
    state: State<'_, AppState>,
    profile_id: String,
    category: String,
    content: String,
    source_client: String,
    confidence_status: String,
) -> Result<MemoryEntry, String> {
    state.db.add_memory_entry(&profile_id, &category, &content, &source_client, &confidence_status)
}

#[tauri::command]
fn update_memory_entry(
    state: State<'_, AppState>,
    id: String,
    category: String,
    content: String,
    confidence_status: String,
) -> Result<(), String> {
    state.db.update_memory_entry(&id, &category, &content, &confidence_status)
}

#[tauri::command]
fn delete_memory_entry(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_memory_entry(&id)
}

#[tauri::command]
fn clear_profile_memory(state: State<'_, AppState>, profile_id: String) -> Result<(), String> {
    state.db.clear_profile_memory(&profile_id)
}

#[tauri::command]
fn list_memory_retrievals(state: State<'_, AppState>, profile_id: String) -> Result<Vec<MemoryRetrievalLog>, String> {
    state.db.list_memory_retrievals(&profile_id, 50)
}

#[tauri::command]
fn export_profile_memory(state: State<'_, AppState>, profile_id: String) -> Result<String, String> {
    let entries = state.db.list_memory_entries(&profile_id)?;
    serde_json::to_string_pretty(&entries).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_profile_memory(state: State<'_, AppState>, profile_id: String, json: String) -> Result<Vec<MemoryEntry>, String> {
    let items: Vec<MemoryEntry> = serde_json::from_str(&json).map_err(|e| format!("Invalid memory JSON: {e}"))?;
    for item in items {
        let _ = state.db.add_memory_entry(
            &profile_id,
            &item.category,
            &item.content,
            &item.source_client,
            &item.confidence_status,
        );
    }
    state.db.list_memory_entries(&profile_id)
}

#[tauri::command]
fn clear_request_logs(state: State<'_, AppState>) -> Result<(), String> {
    state.db.clear_request_logs()
}

#[tauri::command]
fn reset_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let s = state.db.reset_settings()?;
    state.logger.info("Settings", "Application settings reset to defaults");
    Ok(s)
}

#[tauri::command]
async fn run_api_playground(
    method: String,
    url: String,
    api_key: Option<String>,
    body: Option<String>,
) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    let started = Instant::now();
    let mut req = match method.to_uppercase().as_str() {
        "POST" => client.post(&url),
        _ => client.get(&url),
    };
    if let Some(k) = api_key {
        if !k.trim().is_empty() {
            req = req.bearer_auth(k.trim());
        }
    }
    if let Some(b) = body {
        if !b.trim().is_empty() && method.eq_ignore_ascii_case("POST") {
            let parsed: serde_json::Value = serde_json::from_str(&b).map_err(|e| format!("Invalid JSON body: {e}"))?;
            req = req.json(&parsed);
        }
    }
    match req.send().await {
        Ok(resp) => {
            let code = resp.status().as_u16();
            let text = resp.text().await.unwrap_or_default();
            Ok(serde_json::json!({
                "statusCode": code,
                "durationMs": started.elapsed().as_millis() as u64,
                "body": text
            }))
        }
        Err(e) => Err(format!("Request failed: {e}")),
    }
}

// --- Chat, Work Projects & Browser Commands ---

#[tauri::command]
fn list_chat_conversations(
    state: State<'_, AppState>,
    mode: String,
    search: Option<String>,
) -> Result<Vec<ChatConversation>, String> {
    state.db.list_conversations(&mode, search.as_deref())
}

#[tauri::command]
fn create_chat_conversation(
    state: State<'_, AppState>,
    mode: String,
    title: Option<String>,
    project_id: Option<String>,
    model_id: Option<String>,
) -> Result<ChatConversation, String> {
    state
        .db
        .create_conversation(&mode, title.as_deref(), project_id.as_deref(), model_id.as_deref())
}

#[tauri::command]
fn update_chat_conversation(
    state: State<'_, AppState>,
    id: String,
    title: Option<String>,
    pinned: Option<bool>,
    project_id: Option<Option<String>>,
    model_id: Option<Option<String>>,
    active_agent_id: Option<Option<String>>,
    active_hub_id: Option<Option<String>>,
    clear_agent: Option<bool>,
    clear_hub: Option<bool>,
    thinking_level: Option<String>,
) -> Result<ChatConversation, String> {
    let proj_ref = project_id.as_ref().map(|o| o.as_deref());
    let mod_ref = model_id.as_ref().map(|o| o.as_deref());
    let ag_ref = active_agent_id.as_ref().map(|o| o.as_deref());
    let hb_ref = active_hub_id.as_ref().map(|o| o.as_deref());
    state.db.update_conversation_with_flags(
        &id,
        title.as_deref(),
        pinned,
        proj_ref,
        mod_ref,
        ag_ref,
        hb_ref,
        clear_agent.unwrap_or(false),
        clear_hub.unwrap_or(false),
        thinking_level.as_deref(),
    )
}

#[tauri::command]
fn delete_chat_conversation(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_conversation(&id)
}

#[tauri::command]
fn list_chat_messages(state: State<'_, AppState>, conversation_id: String) -> Result<Vec<ChatMessage>, String> {
    state.db.list_messages(&conversation_id)
}

#[tauri::command]
async fn send_chat_message(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    conversation_id: String,
    content: String,
    attachments: Vec<ChatAttachmentInput>,
    thinking_level: String,
    memory_profile_id: Option<String>,
    access_level: Option<String>,
    uncensored: Option<bool>,
) -> Result<ChatMessage, String> {
    chat::send_chat_message(
        &app,
        &state.db,
        &state.llama,
        &state.browser,
        &state.chat_cancel,
        &state.mcp,
        &state.logger,
        conversation_id,
        content,
        attachments,
        thinking_level,
        memory_profile_id,
        access_level,
        uncensored.unwrap_or(false),
    )
    .await
}

#[tauri::command]
fn stop_chat_generation(state: State<'_, AppState>, conversation_id: String) -> Result<(), String> {
    state.chat_cancel.cancel(&conversation_id);
    Ok(())
}

#[tauri::command]
fn delete_chat_messages_after(
    state: State<'_, AppState>,
    conversation_id: String,
    message_id: String,
) -> Result<(), String> {
    state.db.delete_messages_after(&conversation_id, &message_id)
}

// Work Projects
#[tauri::command]
fn list_work_projects(state: State<'_, AppState>) -> Result<Vec<WorkProject>, String> {
    state.db.list_projects()
}

#[tauri::command]
fn create_or_open_work_project(
    state: State<'_, AppState>,
    name: String,
    root_path: String,
    description: String,
    permission_mode: String,
) -> Result<WorkProject, String> {
    let p = PathBuf::from(&root_path);
    if !p.exists() {
        std::fs::create_dir_all(&p).map_err(|e| format!("Failed to create directory: {e}"))?;
    }
    let canon = p.canonicalize().unwrap_or(p);
    let canon_str = canon.to_string_lossy().to_string();
    state
        .db
        .create_or_open_project(&name, &canon_str, &description, &permission_mode)
}

#[tauri::command]
fn update_work_project_permission(
    state: State<'_, AppState>,
    id: String,
    permission_mode: String,
) -> Result<WorkProject, String> {
    state.db.update_project_permission(&id, &permission_mode)
}

#[tauri::command]
fn list_work_project_tree(state: State<'_, AppState>, project_id: String) -> Result<Vec<ProjectFileNode>, String> {
    let proj = state
        .db
        .get_project(&project_id)?
        .ok_or_else(|| "Project not found".to_string())?;
    workspace::list_project_tree(&proj.root_path, 4)
}

#[tauri::command]
fn read_work_project_file(
    state: State<'_, AppState>,
    project_id: String,
    relative_path: String,
) -> Result<String, String> {
    let proj = state
        .db
        .get_project(&project_id)?
        .ok_or_else(|| "Project not found".to_string())?;
    workspace::read_project_file(&proj.root_path, &relative_path)
}

#[tauri::command]
fn search_work_project_files(
    state: State<'_, AppState>,
    project_id: String,
    query: String,
) -> Result<Vec<(String, usize, String)>, String> {
    let proj = state
        .db
        .get_project(&project_id)?
        .ok_or_else(|| "Project not found".to_string())?;
    workspace::search_project_files(&proj.root_path, &query)
}

#[tauri::command]
fn propose_work_file_edit(
    state: State<'_, AppState>,
    project_id: String,
    conversation_id: String,
    relative_path: String,
    operation: String,
    proposed_content: Option<String>,
) -> Result<FileEditProposal, String> {
    let proj = state
        .db
        .get_project(&project_id)?
        .ok_or_else(|| "Project not found".to_string())?;
    workspace::propose_file_edit(&state.db, &proj, &conversation_id, &relative_path, &operation, proposed_content)
}

#[tauri::command]
fn list_work_file_proposals(
    state: State<'_, AppState>,
    project_id: String,
) -> Result<Vec<FileEditProposal>, String> {
    state.db.list_file_edit_proposals(&project_id)
}

#[tauri::command]
fn accept_work_file_edit(state: State<'_, AppState>, proposal_id: String) -> Result<FileEditProposal, String> {
    workspace::accept_file_edit(&state.db, &proposal_id)
}

#[tauri::command]
fn reject_work_file_edit(state: State<'_, AppState>, proposal_id: String) -> Result<FileEditProposal, String> {
    workspace::reject_file_edit(&state.db, &proposal_id)
}

#[tauri::command]
fn undo_work_file_edit(state: State<'_, AppState>, proposal_id: String) -> Result<FileEditProposal, String> {
    workspace::undo_file_edit(&state.db, &proposal_id)
}

#[tauri::command]
async fn run_work_terminal_command(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    project_id: String,
    command: String,
    confirmed: bool,
) -> Result<TerminalRunResult, String> {
    let proj = state
        .db
        .get_project(&project_id)?
        .ok_or_else(|| "Project not found".to_string())?;
    let root = proj.root_path.clone();
    tokio::task::spawn_blocking(move || workspace::run_project_command(&app, &root, &command, confirmed))
        .await
        .map_err(|e| format!("Terminal task join error: {e}"))?
}

#[tauri::command]
async fn run_approved_terminal_command(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    conversation_id: String,
    project_id: Option<String>,
    command: String,
) -> Result<ChatMessage, String> {
    let cwd = if let Some(ref pid) = project_id {
        state
            .db
            .get_project(pid)?
            .map(|p| p.root_path)
            .unwrap_or_else(|| ".".to_string())
    } else {
        dirs::home_dir()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| ".".to_string())
    };
    let app_clone = app.clone();
    let cwd_clone = cwd.clone();
    let cmd_clone = command.clone();
    let res = tokio::task::spawn_blocking(move || {
        workspace::run_project_command(&app_clone, &cwd_clone, &cmd_clone, true)
    })
    .await
    .map_err(|e| format!("Terminal task join error: {e}"))??;

    let mut out_md = format!(
        "**Console Command Executed** (`{}` in `{}`)\nExit Code: `{}` · Duration: `{}ms`\n",
        res.command, res.cwd, res.exit_code, res.duration_ms
    );
    if !res.stdout.trim().is_empty() {
        out_md.push_str(&format!("\n```text\n{}\n```", res.stdout.trim_end()));
    }
    if !res.stderr.trim().is_empty() {
        out_md.push_str(&format!("\n**stderr:**\n```text\n{}\n```", res.stderr.trim_end()));
    }
    let msg = ChatMessage {
        id: Uuid::new_v4().to_string(),
        conversation_id,
        role: "tool".to_string(),
        content: out_md,
        model_id: None,
        agent_id: None,
        hub_id: None,
        thinking_level: "off".to_string(),
        thinking_summary: Some(format!("Executed: {}", res.command)),
        status: if res.exit_code == 0 {
            "completed".to_string()
        } else {
            "failed".to_string()
        },
        input_tokens: 0,
        output_tokens: 0,
        tokens_per_sec: None,
        latency_ms: Some(res.duration_ms),
        attachments: vec![],
        created_at: Utc::now().to_rfc3339(),
    };
    state.db.insert_message(&msg)?;
    Ok(msg)
}

// Browser Controller
#[tauri::command]
fn browser_get_state(state: State<'_, AppState>) -> BrowserState {
    state.browser.get_state()
}

#[tauri::command]
async fn browser_open(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    url: Option<String>,
) -> Result<BrowserState, String> {
    state.browser.open_or_focus(&app, x, y, width, height, url.as_deref())
}

#[tauri::command]
async fn browser_set_bounds(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    visible: bool,
) -> Result<(), String> {
    state.browser.set_bounds(&app, x, y, width, height, visible)
}

#[tauri::command]
async fn browser_navigate(app: tauri::AppHandle, state: State<'_, AppState>, url: String) -> Result<BrowserState, String> {
    state.browser.navigate(&app, &url)
}

#[tauri::command]
fn browser_back(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.browser.back(&app)
}

#[tauri::command]
fn browser_forward(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.browser.forward(&app)
}

#[tauri::command]
fn browser_reload(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.browser.reload(&app)
}

#[tauri::command]
fn browser_home(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<BrowserState, String> {
    state.browser.home(&app)
}

#[tauri::command]
fn browser_set_control_mode(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    mode: String,
) -> BrowserState {
    state.browser.set_control_mode(&app, &mode, None)
}

#[tauri::command]
async fn browser_inspect_dom(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<BrowserDomSnapshot, String> {
    state.browser.inspect_dom(&app).await
}

#[tauri::command]
async fn browser_perform_action(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    action: String,
    selector: Option<String>,
    value: Option<String>,
    confirmed: bool,
) -> Result<String, String> {
    state
        .browser
        .perform_action(&app, &action, selector.as_deref(), value.as_deref(), confirmed)
        .await
}

#[tauri::command]
async fn browser_capture_screenshot(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<String, String> {
    state.browser.capture_screenshot(&app).await
}

#[tauri::command]
fn list_browser_history(state: State<'_, AppState>) -> Result<Vec<BrowserHistoryEntry>, String> {
    state.db.list_browser_history()
}

#[tauri::command]
fn browser_new_tab(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    url: Option<String>,
) -> Result<BrowserState, String> {
    state.browser.new_tab(&app, url.as_deref())
}

#[tauri::command]
fn browser_switch_tab(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    tab_id: String,
) -> Result<BrowserState, String> {
    state.browser.switch_tab(&app, &tab_id)
}

#[tauri::command]
fn browser_close_tab(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    tab_id: String,
) -> Result<BrowserState, String> {
    state.browser.close_tab(&app, &tab_id)
}

#[tauri::command]
async fn browser_inspect_all_tabs(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<(BrowserTabInfo, BrowserDomSnapshot)>, String> {
    state.browser.inspect_all_tabs(&app).await
}

#[tauri::command]
fn get_user_profile(state: State<'_, AppState>) -> Result<Option<UserAccountProfile>, String> {
    state.db.get_user_profile().map(Some)
}

#[tauri::command]
fn save_user_profile(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    profile: UserAccountProfile,
) -> Result<UserAccountProfile, String> {
    let saved = state.db.save_user_profile(profile.clone())?;
    // Also mirror key profile facts into default memory profile so Memory stays in sync
    if let Ok(mem_prof) = state
        .db
        .ensure_memory_profile("default-user", None, "Default User Profile")
    {
        let mut summary_parts = Vec::new();
        if !saved.name.trim().is_empty() { summary_parts.push(format!("Name: {}", saved.name.trim())); }
        if !saved.nation.trim().is_empty() { summary_parts.push(format!("Nation: {}", saved.nation.trim())); }
        if !saved.state.trim().is_empty() { summary_parts.push(format!("State: {}", saved.state.trim())); }
        if !saved.languages.trim().is_empty() { summary_parts.push(format!("Languages: {}", saved.languages.trim())); }
        if !saved.occupation.trim().is_empty() { summary_parts.push(format!("Occupation: {}", saved.occupation.trim())); }
        if !saved.response_style.trim().is_empty() { summary_parts.push(format!("Preferred Style: {}", saved.response_style.trim())); }
        if !summary_parts.is_empty() {
            let content = format!("User Account Profile — {}", summary_parts.join(", "));
            let existing = state.db.list_memory_entries(&mem_prof.id).unwrap_or_default();
            if let Some(prev) = existing.iter().find(|e| e.source_client == "ATONIX User Profile") {
                let _ = state.db.update_memory_entry(&prev.id, &content, "Personal Preferences", "confirmed");
            } else {
                let _ = state.db.add_memory_entry(
                    &mem_prof.id,
                    "Personal Preferences",
                    &content,
                    "ATONIX User Profile",
                    "confirmed",
                );
            }
            let _ = app.emit("app-data-changed", "memory");
        }
    }
    let _ = app.emit("app-data-changed", "profile");
    Ok(saved)
}

#[tauri::command]
async fn search_huggingface_models(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<HuggingFaceModelInfo>, String> {
    let snap = state.telemetry.poll_once(&state.llama);
    let ram_mb = snap.ram_total_mb.value.unwrap_or(16384.0);
    let vram_mb = snap.vram_total_mb.value.unwrap_or(0.0);
    let max_compatible_bytes = (((ram_mb + vram_mb * 0.5) * 0.72) * 1024.0 * 1024.0) as u64;

    let q = query.trim();
    let encoded_q: String = q
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            b' ' => "+".to_string(),
            _ => format!("%{:02X}", b),
        })
        .collect();
    let url = if encoded_q.is_empty() {
        "https://huggingface.co/api/models?filter=gguf&sort=downloads&direction=-1&limit=25&full=true".to_string()
    } else {
        format!(
            "https://huggingface.co/api/models?search={}&filter=gguf&sort=downloads&direction=-1&limit=25&full=true",
            encoded_q
        )
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("ATONIX/1.0")
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Failed to reach Hugging Face: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Hugging Face API returned {}", resp.status()));
    }

    let items: Vec<serde_json::Value> = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse Hugging Face response: {e}"))?;

    let mut models = Vec::new();
    for item in items {
        let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if id.is_empty() {
            continue;
        }
        let pipeline_tag = item.get("pipeline_tag").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
        if matches!(
            pipeline_tag.as_str(),
            "text-to-image" | "image-to-image" | "automatic-speech-recognition" | "text-to-speech" | "feature-extraction" | "sentence-similarity"
        ) {
            continue;
        }
        let author = item.get("author").and_then(|v| v.as_str()).map(|s| s.to_string());
        let downloads = item.get("downloads").and_then(|v| v.as_u64()).unwrap_or(0);
        let likes = item.get("likes").and_then(|v| v.as_u64()).unwrap_or(0);
        let tags = item
            .get("tags")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|t| t.as_str().map(|s| s.to_string()))
                    .take(8)
                    .collect()
            })
            .unwrap_or_default();

        let mut gguf_files = Vec::new();
        if let Some(siblings) = item.get("siblings").and_then(|v| v.as_array()) {
            for sib in siblings {
                if let Some(fname) = sib.get("rfilename").and_then(|v| v.as_str()) {
                    let low = fname.to_lowercase();
                    if !low.ends_with(".gguf") {
                        continue;
                    }
                    // Exclude obsolete ARM quantizations, split multi-file shards, and non-LLM auxiliary files
                    let allow_mmproj = q.to_lowercase().contains("mmproj") || q.to_lowercase().contains("vision");
                    if low.contains("q4_0_4_4")
                        || low.contains("q4_0_4_8")
                        || low.contains("q4_0_8_8")
                        || low.contains("q4_0_128")
                        || low.contains("-0000")
                        || low.contains("-of-000")
                        || (!allow_mmproj && low.contains("mmproj"))
                        || low.contains("imatrix")
                    {
                        continue;
                    }
                    let size = sib.get("size").and_then(|v| v.as_u64());
                    if let Some(sz) = size {
                        if sz > max_compatible_bytes {
                            continue;
                        }
                    } else if low.contains("bf16") || low.contains("f16") || low.contains("f32") {
                        // Skip unquantized full-precision files when size is unknown
                        continue;
                    }
                    gguf_files.push(HuggingFaceFileInfo {
                        rfilename: fname.to_string(),
                        size,
                    });
                }
            }
        }
        if gguf_files.is_empty() {
            continue;
        }
        // Sort popular single-file desktop quantizations first, split shards last
        gguf_files.sort_by_key(|f| {
            let low = f.rfilename.to_lowercase();
            if low.contains("-0000") {
                99
            } else if low.contains("q4_k_m") {
                0
            } else if low.contains("q5_k_m") {
                1
            } else if low.contains("q4_k_s") {
                2
            } else if low.contains("q6_k") {
                3
            } else if low.contains("q8_0") {
                4
            } else if low.contains("q4_0") {
                5
            } else {
                10
            }
        });
        models.push(HuggingFaceModelInfo {
            id,
            author,
            downloads,
            likes,
            tags,
            gguf_files,
        });
    }
    Ok(models)
}

fn resolve_hf_target_dir(state: &State<'_, AppState>, dest_dir: Option<String>) -> Result<PathBuf, String> {
    let settings = state.db.get_settings()?;
    Ok(if let Some(d) = dest_dir.filter(|s| !s.trim().is_empty()) {
        PathBuf::from(d)
    } else if !settings.default_model_dir.trim().is_empty() {
        PathBuf::from(&settings.default_model_dir)
    } else {
        dirs::download_dir()
            .or_else(dirs::home_dir)
            .unwrap_or_else(|| PathBuf::from("."))
            .join("ATONIX-Models")
    })
}

#[tauri::command]
fn get_download_disk_info(
    state: State<'_, AppState>,
    dest_dir: Option<String>,
) -> Result<DownloadDiskInfo, String> {
    let target_dir = resolve_hf_target_dir(&state, dest_dir)?;
    let _ = std::fs::create_dir_all(&target_dir);
    let canon = target_dir.canonicalize().unwrap_or_else(|_| target_dir.clone());
    let canon_raw = canon.to_string_lossy().to_lowercase();
    let canon_str = canon_raw.strip_prefix(r"\\?\").unwrap_or(&canon_raw).to_string();

    let disks = sysinfo::Disks::new_with_refreshed_list();
    let mut best_mount_len = 0usize;
    let mut available_bytes = 0u64;
    let mut total_bytes = 0u64;
    for disk in disks.list() {
        let mnt = disk.mount_point().to_string_lossy().to_lowercase();
        if canon_str.starts_with(&mnt) && mnt.len() >= best_mount_len {
            best_mount_len = mnt.len();
            available_bytes = disk.available_space();
            total_bytes = disk.total_space();
        }
    }
    Ok(DownloadDiskInfo {
        available_bytes,
        total_bytes,
        target_dir: target_dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
async fn get_hf_file_size(repo_id: String, filename: String) -> Result<Option<u64>, String> {
    let clean_repo = repo_id.trim().trim_matches('/');
    let clean_file = filename.trim().trim_start_matches('/');
    if clean_repo.is_empty() || clean_file.is_empty() {
        return Ok(None);
    }
    let url = format!("https://huggingface.co/{clean_repo}/resolve/main/{clean_file}");
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .user_agent("ATONIX/1.0")
        .build()
        .map_err(|e| e.to_string())?;
    if let Ok(resp) = client.head(&url).send().await {
        if let Some(len) = resp.content_length() {
            return Ok(Some(len));
        }
    }
    Ok(None)
}

#[tauri::command]
fn pause_huggingface_download(state: State<'_, AppState>) -> Result<(), String> {
    state
        .hf_download_paused
        .store(true, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
async fn cancel_and_delete_hf_download(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    repo_id: String,
    filename: String,
    dest_dir: Option<String>,
) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    state.hf_download_paused.store(true, Ordering::SeqCst);
    tokio::time::sleep(std::time::Duration::from_millis(120)).await;

    let target_dir = resolve_hf_target_dir(&state, dest_dir)?;
    let safe_name = PathBuf::from(filename.trim())
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "model.gguf".to_string());
    let part_path = target_dir.join(format!("{safe_name}.part"));
    let dest_path = target_dir.join(&safe_name);
    if part_path.exists() {
        let _ = std::fs::remove_file(&part_path);
    }
    if dest_path.exists() {
        let _ = std::fs::remove_file(&dest_path);
    }
    let _ = app.emit(
        "hf-download-progress",
        HfDownloadProgressEvent {
            repo_id,
            filename: safe_name,
            downloaded_bytes: 0,
            total_bytes: None,
            done: true,
            paused: false,
            error: None,
            saved_path: None,
        },
    );
    Ok(())
}

#[tauri::command]
async fn download_huggingface_model(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    repo_id: String,
    filename: String,
    dest_dir: Option<String>,
) -> Result<ModelProfile, String> {
    use futures_util::StreamExt;
    use std::sync::atomic::Ordering;
    use tokio::io::AsyncWriteExt;

    let clean_repo = repo_id.trim().trim_matches('/');
    let clean_file = filename.trim().trim_start_matches('/');
    if clean_repo.is_empty() || clean_file.is_empty() || !clean_file.to_lowercase().ends_with(".gguf") {
        return Err("Invalid repository ID or GGUF filename.".into());
    }

    state.hf_download_paused.store(false, Ordering::SeqCst);

    let target_dir = resolve_hf_target_dir(&state, dest_dir)?;
    std::fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to create download directory '{}': {e}", target_dir.display()))?;

    let safe_name = PathBuf::from(clean_file)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "model.gguf".to_string());
    let dest_path = target_dir.join(&safe_name);
    let part_path = target_dir.join(format!("{safe_name}.part"));
    let url = format!("https://huggingface.co/{clean_repo}/resolve/main/{clean_file}");

    let existing_bytes = tokio::fs::metadata(&part_path)
        .await
        .map(|m| m.len())
        .unwrap_or(0);

    let client = reqwest::Client::builder()
        .user_agent("ATONIX/1.0")
        .build()
        .map_err(|e| e.to_string())?;
    let mut req = client.get(&url);
    if existing_bytes > 0 {
        req = req.header(reqwest::header::RANGE, format!("bytes={existing_bytes}-"));
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("Download request failed: {e}"))?;

    if !resp.status().is_success() {
        let msg = format!("Download failed with HTTP {}", resp.status());
        let _ = app.emit(
            "hf-download-progress",
            HfDownloadProgressEvent {
                repo_id: clean_repo.to_string(),
                filename: safe_name.clone(),
                downloaded_bytes: existing_bytes,
                total_bytes: None,
                done: true,
                paused: false,
                error: Some(msg.clone()),
                saved_path: None,
            },
        );
        return Err(msg);
    }

    let is_partial = resp.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    let resume_offset = if is_partial { existing_bytes } else { 0 };
    let total_bytes = resp.content_length().map(|len| len + resume_offset);

    let mut file = if is_partial && resume_offset > 0 {
        tokio::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part_path)
            .await
            .map_err(|e| format!("Failed to open '{}': {e}", part_path.display()))?
    } else {
        tokio::fs::File::create(&part_path)
            .await
            .map_err(|e| format!("Failed to create '{}': {e}", part_path.display()))?
    };

    let mut downloaded: u64 = resume_offset;
    let mut last_emit: u64 = resume_offset;
    let _ = app.emit(
        "hf-download-progress",
        HfDownloadProgressEvent {
            repo_id: clean_repo.to_string(),
            filename: safe_name.clone(),
            downloaded_bytes: downloaded,
            total_bytes,
            done: false,
            paused: false,
            error: None,
            saved_path: None,
        },
    );

    let mut stream = resp.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        if state.hf_download_paused.load(Ordering::SeqCst) {
            let _ = file.flush().await;
            let _ = app.emit(
                "hf-download-progress",
                HfDownloadProgressEvent {
                    repo_id: clean_repo.to_string(),
                    filename: safe_name.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    done: false,
                    paused: true,
                    error: None,
                    saved_path: None,
                },
            );
            return Err("PAUSED".into());
        }
        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                let msg = format!("Download stream error: {e}");
                let _ = app.emit(
                    "hf-download-progress",
                    HfDownloadProgressEvent {
                        repo_id: clean_repo.to_string(),
                        filename: safe_name.clone(),
                        downloaded_bytes: downloaded,
                        total_bytes,
                        done: true,
                        paused: false,
                        error: Some(msg.clone()),
                        saved_path: None,
                    },
                );
                return Err(msg);
            }
        };
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Disk write error: {e}"))?;
        downloaded += chunk.len() as u64;
        if downloaded - last_emit >= 512 * 1024 {
            last_emit = downloaded;
            let _ = app.emit(
                "hf-download-progress",
                HfDownloadProgressEvent {
                    repo_id: clean_repo.to_string(),
                    filename: safe_name.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    done: false,
                    paused: false,
                    error: None,
                    saved_path: None,
                },
            );
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);

    if dest_path.exists() {
        let _ = tokio::fs::remove_file(&dest_path).await;
    }
    tokio::fs::rename(&part_path, &dest_path)
        .await
        .map_err(|e| format!("Failed to finalize downloaded model file: {e}"))?;

    let saved_raw = dest_path.to_string_lossy().to_string();
    let saved_str = saved_raw.strip_prefix(r"\\?\").unwrap_or(&saved_raw).to_string();
    let _ = app.emit(
        "hf-download-progress",
        HfDownloadProgressEvent {
            repo_id: clean_repo.to_string(),
            filename: safe_name.clone(),
            downloaded_bytes: downloaded,
            total_bytes,
            done: true,
            paused: false,
            error: None,
            saved_path: Some(saved_str.clone()),
        },
    );

    let record = match import_model_file(state.clone(), saved_str.clone()) {
        Ok(r) => r,
        Err(e) if e.contains("Duplicate model") => {
            state
                .db
                .list_models()?
                .into_iter()
                .find(|m| m.file_name.eq_ignore_ascii_case(&safe_name) || m.file_path == saved_str)
                .ok_or(e)?
        }
        Err(e) => return Err(e),
    };
    let _ = app.emit("app-data-changed", "models");
    Ok(record)
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_date: String,
    pub notes: String,
    pub download_url: String,
    pub file_name: String,
    pub html_url: String,
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    let parse = |s: &str| -> Vec<u64> {
        s.trim()
            .trim_start_matches(['v', 'V'])
            .split(['.', '-', '+'])
            .filter_map(|p| p.parse::<u64>().ok())
            .collect()
    };
    let l = parse(latest);
    let c = parse(current);
    let max_len = l.len().max(c.len());
    for i in 0..max_len {
        let lv = *l.get(i).unwrap_or(&0);
        let cv = *c.get(i).unwrap_or(&0);
        if lv > cv {
            return true;
        }
        if lv < cv {
            return false;
        }
    }
    false
}

const APP_DISPLAY_VERSION: &str = "26.12.14.3";

#[tauri::command]
async fn check_for_updates() -> Result<AppUpdateInfo, String> {
    let current_version = APP_DISPLAY_VERSION.to_string();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("ATONIX-Updater/1.0")
        .build()
        .map_err(|e| e.to_string())?;

    let platform_key = if cfg!(target_os = "windows") {
        "windows-host"
    } else if cfg!(target_os = "macos") {
        "macos-arm64"
    } else {
        "linux-x64"
    };

    // 1. Try GitHub Releases API
    if let Ok(resp) = client
        .get("https://api.github.com/repos/narotechindia-code/atonix/releases/latest")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                let tag = json["tag_name"].as_str().unwrap_or(&current_version);
                let latest_ver = tag.trim_start_matches(['v', 'V']).to_string();
                let notes = json["body"]
                    .as_str()
                    .unwrap_or("Bug fixes and performance improvements.")
                    .to_string();
                let release_date = json["published_at"].as_str().unwrap_or("").to_string();
                let html_url = json["html_url"]
                    .as_str()
                    .unwrap_or("https://github.com/narotechindia-code/atonix/releases/latest")
                    .to_string();

                let mut dl_url = String::new();
                let mut dl_name = String::new();
                if let Some(assets) = json["assets"].as_array() {
                    for a in assets {
                        let name = a["name"].as_str().unwrap_or("");
                        let url = a["browser_download_url"].as_str().unwrap_or("");
                        let matched = if cfg!(target_os = "windows") {
                            name.contains("Host") && name.ends_with(".exe")
                        } else if cfg!(target_os = "macos") {
                            name.ends_with(".dmg")
                        } else {
                            name.ends_with(".AppImage") || name.ends_with(".deb")
                        };
                        if matched && !url.is_empty() {
                            dl_url = url.to_string();
                            dl_name = name.to_string();
                            break;
                        }
                    }
                }

                return Ok(AppUpdateInfo {
                    current_version: current_version.clone(),
                    latest_version: latest_ver.clone(),
                    update_available: is_newer_version(&latest_ver, &current_version),
                    release_date,
                    notes,
                    download_url: dl_url,
                    file_name: dl_name,
                    html_url,
                });
            }
        }
    }

    // 2. Fallback to https://atonix.narotech.in/updates.json
    let resp = client
        .get("https://atonix.narotech.in/updates.json")
        .send()
        .await
        .map_err(|e| format!("Failed to check for updates: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Update server returned HTTP {}", resp.status()));
    }
    let json = resp
        .json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid update manifest: {e}"))?;
    let latest_ver = json["version"]
        .as_str()
        .unwrap_or(&current_version)
        .trim_start_matches(['v', 'V'])
        .to_string();
    let notes = json["notes"]
        .as_str()
        .unwrap_or("Latest ATONIX release.")
        .to_string();
    let release_date = json["releaseDate"].as_str().unwrap_or("").to_string();
    let plat = &json["platforms"][platform_key];
    let raw_url = plat["url"].as_str().unwrap_or("");
    let dl_url = if raw_url.starts_with("./") {
        format!("https://atonix.narotech.in/{}", raw_url.trim_start_matches("./"))
    } else {
        raw_url.to_string()
    };
    let dl_name = plat["fileName"].as_str().unwrap_or("").to_string();

    Ok(AppUpdateInfo {
        current_version: current_version.clone(),
        latest_version: latest_ver.clone(),
        update_available: is_newer_version(&latest_ver, &current_version),
        release_date,
        notes,
        download_url: dl_url,
        file_name: dl_name,
        html_url: "https://atonix.narotech.in".to_string(),
    })
}

#[tauri::command]
async fn download_and_install_update(
    app: tauri::AppHandle,
    download_url: String,
    file_name: String,
) -> Result<String, String> {
    if download_url.trim().is_empty() {
        return Err("No installer download URL found for this platform.".into());
    }
    let safe_name = std::path::Path::new(&file_name)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("ATONIX-Update")
        .to_string();
    let dest_dir = dirs::download_dir().unwrap_or_else(std::env::temp_dir);
    let dest_path = dest_dir.join(&safe_name);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(600))
        .user_agent("ATONIX-Updater/1.0")
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| format!("Download failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Download failed with HTTP {}", resp.status()));
    }
    let total_bytes = resp.content_length();
    let mut stream = resp.bytes_stream();
    let mut file = tokio::fs::File::create(&dest_path)
        .await
        .map_err(|e| format!("Cannot create installer file: {e}"))?;
    let mut downloaded: u64 = 0;
    let mut last_emit = std::time::Instant::now();
    use futures_util::StreamExt;
    use tokio::io::AsyncWriteExt;

    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| format!("Stream error: {e}"))?;
        file.write_all(&bytes)
            .await
            .map_err(|e| format!("Write error: {e}"))?;
        downloaded += bytes.len() as u64;
        if last_emit.elapsed().as_millis() >= 200 {
            let _ = app.emit(
                "app-update-progress",
                serde_json::json!({
                    "downloadedBytes": downloaded,
                    "totalBytes": total_bytes,
                    "done": false
                }),
            );
            last_emit = std::time::Instant::now();
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);

    let _ = app.emit(
        "app-update-progress",
        serde_json::json!({
            "downloadedBytes": downloaded,
            "totalBytes": total_bytes,
            "done": true
        }),
    );

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let path_str = dest_path.to_string_lossy().to_string();
        let ps_arg = format!("Start-Process -FilePath '{}'", path_str.replace('\'', "''"));
        std::process::Command::new("powershell")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_arg])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to launch installer: {e}"))?;
        let app_exit = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(600));
            let state = app_exit.state::<AppState>();
            let _ = state.llama.stop_model();
            state.api.stop();
            state.mcp.stop_all();
            app_exit.exit(0);
        });
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&dest_path)
            .spawn()
            .map_err(|e| format!("Failed to open DMG: {e}"))?;
    }
    #[cfg(target_os = "linux")]
    {
        if safe_name.ends_with(".AppImage") {
            let _ = std::process::Command::new("chmod")
                .args(["+x", &dest_path.to_string_lossy()])
                .status();
            std::process::Command::new(&dest_path)
                .spawn()
                .map_err(|e| format!("Failed to launch AppImage: {e}"))?;
        } else {
            let launched = std::process::Command::new("xdg-open").arg(&dest_path).spawn().is_ok()
                || std::process::Command::new("gio").args(["open", &dest_path.to_string_lossy()]).spawn().is_ok();
            if !launched {
                return Err(format!("Saved update to {}, please open it to install.", dest_path.display()));
            }
        }
    }

    Ok(dest_path.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_dir = dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("ATONIX");

    let logger = DiagnosticLogger::new();
    let db = Arc::new(Database::open(data_dir.clone()).expect("Failed to initialize ATONIX database"));
    let llama = Arc::new(LlamaManager::new(Arc::clone(&logger)));
    let api = Arc::new(ApiServerManager::new());
    let telemetry = Arc::new(TelemetryService::new());
    let mcp = Arc::new(McpManager::new());
    let browser = Arc::new(BrowserController::new(Arc::clone(&db), data_dir));
    let chat_cancel = Arc::new(ChatStreamCancelMap::default());

    let state = AppState {
        db: Arc::clone(&db),
        llama: Arc::clone(&llama),
        api: Arc::clone(&api),
        telemetry: Arc::clone(&telemetry),
        mcp: Arc::clone(&mcp),
        logger: Arc::clone(&logger),
        browser: Arc::clone(&browser),
        chat_cancel: Arc::clone(&chat_cancel),
        hf_download_paused: Arc::new(std::sync::atomic::AtomicBool::new(false)),
    };

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .manage(state)
        .setup(move |app| {
            let handle = app.handle().clone();
            llama.set_app_handle(handle.clone());
            logger.set_app_handle(handle.clone());
            logger.info("System", "ATONIX desktop application started");

            // Tray setup
            let show_item = MenuItem::with_id(app, "show", "Open ATONIX", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit ATONIX", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .tooltip("ATONIX Local AI Host")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        ..
                    } = event
                    {
                        if let Some(w) = tray.app_handle().get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                })
                .build(app)?;

            // Start local API server automatically on launch if enabled
            let startup_settings = db.get_settings().unwrap_or_default();
            if startup_settings.auto_start_api {
                let db_api = Arc::clone(&db);
                let llama_api = Arc::clone(&llama);
                let api_srv = Arc::clone(&api);
                let mcp_api = Arc::clone(&mcp);
                let logger_api = Arc::clone(&logger);
                tauri::async_runtime::spawn(async move {
                    let _ = api_srv.start(db_api, llama_api, mcp_api, logger_api).await;
                });
            }

            // Auto-load default model on startup if enabled
            if startup_settings.auto_load_default_model {
                if let Ok(models) = db.list_models() {
                    if let Some(def_model) = startup_settings
                        .default_model_id
                        .as_ref()
                        .and_then(|id| models.iter().find(|m| &m.id == id))
                        .or_else(|| models.iter().find(|m| m.is_default))
                        .cloned()
                    {
                        let paired = match def_model.paired_image_model_id.as_deref() {
                            Some(pid) if !pid.is_empty() => db.get_model(pid).ok().flatten(),
                            _ => None,
                        };
                        let llama_boot = Arc::clone(&llama);
                        let s_boot = startup_settings.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = llama_boot.start_model(&def_model, paired.as_ref(), &s_boot).await;
                        });
                    }
                }
            }

            // Independent hardware telemetry polling thread
            let db_tel = Arc::clone(&db);
            let llama_tel = Arc::clone(&llama);
            let tel_svc = Arc::clone(&telemetry);
            let handle_tel = handle.clone();
            std::thread::spawn(move || loop {
                let s_tel = db_tel.get_settings().ok();
                let interval = s_tel
                    .as_ref()
                    .map(|s| s.telemetry_interval_ms.clamp(500, 10000))
                    .unwrap_or(1000);
                let provider = s_tel
                    .as_ref()
                    .map(|s| s.telemetry_provider.as_str())
                    .unwrap_or("auto");
                let snap = tel_svc.poll_once_with_provider(&llama_tel, provider);
                let _ = handle_tel.emit("hardware-telemetry", &snap);
                std::thread::sleep(Duration::from_millis(interval));
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                let minimize = state.db.get_settings().map(|s| s.minimize_to_tray).unwrap_or(false);
                if minimize {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_models,
            import_model_file,
            scan_model_directory,
            update_model_profile,
            remove_model,
            set_default_model,
            open_model_location,
            get_backend_state,
            load_model,
            unload_model,
            restart_backend,
            get_backend_logs,
            stream_inference_chat,
            stop_inference,
            test_inference_prompt,
            get_api_status,
            get_local_lan_ips,
            start_api_server,
            stop_api_server,
            restart_api_server,
            list_api_keys,
            generate_api_key,
            revoke_api_key,
            get_token_stats,
            get_request_logs,
            clear_request_logs,
            test_api_connection,
            run_api_playground,
            list_devices,
            add_device,
            update_device,
            test_device,
            disconnect_device,
            block_device,
            remove_device,
            get_hardware_telemetry,
            get_settings,
            save_settings,
            reset_settings,
            get_data_directory,
            export_config_json,
            import_config_json,
            detect_llama_binary,
            list_mcp_servers,
            save_mcp_server,
            start_mcp_server,
            stop_mcp_server,
            remove_mcp_server,
            get_mcp_logs,
            import_mcp_config_json,
            get_diagnostic_logs,
            clear_diagnostic_logs,
            list_agents,
            save_agent,
            duplicate_agent,
            delete_agent,
            run_agent,
            list_agent_logs,
            list_hubs,
            save_hub,
            delete_hub,
            upload_hub_document,
            delete_hub_document,
            search_hub_documents,
            list_hub_runs,
            run_hub_prompt,
            list_memory_profiles,
            ensure_memory_profile,
            update_memory_profile,
            list_memory_entries,
            add_memory_entry,
            update_memory_entry,
            delete_memory_entry,
            clear_profile_memory,
            list_memory_retrievals,
            export_profile_memory,
            import_profile_memory,
            list_chat_conversations,
            create_chat_conversation,
            update_chat_conversation,
            delete_chat_conversation,
            list_chat_messages,
            send_chat_message,
            stop_chat_generation,
            delete_chat_messages_after,
            list_work_projects,
            create_or_open_work_project,
            update_work_project_permission,
            list_work_project_tree,
            read_work_project_file,
            search_work_project_files,
            propose_work_file_edit,
            list_work_file_proposals,
            accept_work_file_edit,
            reject_work_file_edit,
            undo_work_file_edit,
            run_work_terminal_command,
            run_approved_terminal_command,
            browser_get_state,
            browser_open,
            browser_set_bounds,
            browser_navigate,
            browser_back,
            browser_forward,
            browser_reload,
            browser_home,
            browser_set_control_mode,
            browser_inspect_dom,
            browser_perform_action,
            browser_capture_screenshot,
            list_browser_history,
            browser_new_tab,
            browser_switch_tab,
            browser_close_tab,
            browser_inspect_all_tabs,
            get_user_profile,
            save_user_profile,
            search_huggingface_models,
            get_download_disk_info,
            get_hf_file_size,
            pause_huggingface_download,
            cancel_and_delete_hf_download,
            download_huggingface_model,
            check_for_updates,
            download_and_install_update,
        ])
        .build(tauri::generate_context!())
        .expect("error while building ATONIX");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<AppState>();
            let _ = state.llama.stop_model();
            state.api.stop();
            state.mcp.stop_all();
        }
    });
}
