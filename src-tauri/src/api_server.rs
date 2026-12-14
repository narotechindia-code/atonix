use crate::db::Database;
use crate::hub;
use crate::llama_manager::LlamaManager;
use crate::logger::DiagnosticLogger;
use crate::mcp_manager::McpManager;
use crate::types::{ApiServerStatus, BackendStatusState, RequestLogEntry, TokenStats};
use axum::{
    body::Body,
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::Utc;
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tokio::sync::oneshot;
use tower_http::cors::{Any, CorsLayer};
use uuid::Uuid;

#[derive(Clone)]
pub struct ApiProxyState {
    pub db: Arc<Database>,
    pub llama: Arc<LlamaManager>,
    pub mcp: Arc<McpManager>,
    pub logger: Arc<DiagnosticLogger>,
    pub session_stats: Arc<Mutex<TokenStats>>,
    pub total_duration_ms: Arc<Mutex<u64>>,
    pub client: reqwest::Client,
}

pub struct ApiServerManager {
    status: Arc<Mutex<ApiServerStatus>>,
    shutdown_tx: Arc<Mutex<Option<oneshot::Sender<()>>>>,
    pub session_stats: Arc<Mutex<TokenStats>>,
    pub total_duration_ms: Arc<Mutex<u64>>,
}

impl ApiServerManager {
    pub fn new() -> Self {
        Self {
            status: Arc::new(Mutex::new(ApiServerStatus {
                running: false,
                host: "127.0.0.1".to_string(),
                port: 8080,
                allow_external: false,
                active_connections: 0,
                last_error: None,
            })),
            shutdown_tx: Arc::new(Mutex::new(None)),
            session_stats: Arc::new(Mutex::new(TokenStats::default())),
            total_duration_ms: Arc::new(Mutex::new(0)),
        }
    }

    pub fn get_status(&self) -> ApiServerStatus {
        self.status.lock().map(|s| s.clone()).unwrap_or(ApiServerStatus {
            running: false,
            host: "127.0.0.1".to_string(),
            port: 8080,
            allow_external: false,
            active_connections: 0,
            last_error: None,
        })
    }

    pub fn get_token_stats(&self, db: &Database) -> TokenStats {
        let mut stats = self.session_stats.lock().map(|s| s.clone()).unwrap_or_default();
        if let Ok((li, lo, lr, daily)) = db.get_lifetime_counters() {
            stats.lifetime_input_tokens = li;
            stats.lifetime_output_tokens = lo;
            stats.lifetime_total_tokens = li + lo;
            stats.lifetime_requests = lr;
            stats.daily_tokens_used = daily;
        }
        stats
    }

    pub fn stop(&self) -> ApiServerStatus {
        if let Ok(mut tx_guard) = self.shutdown_tx.lock() {
            if let Some(tx) = tx_guard.take() {
                let _ = tx.send(());
            }
        }
        if let Ok(mut st) = self.status.lock() {
            st.running = false;
            st.active_connections = 0;
        }
        self.get_status()
    }

    pub async fn start(
        &self,
        db: Arc<Database>,
        llama: Arc<LlamaManager>,
        mcp: Arc<McpManager>,
        logger: Arc<DiagnosticLogger>,
    ) -> Result<ApiServerStatus, String> {
        self.stop();

        let settings = db.get_settings()?;
        let host = if settings.api_allow_external {
            if db.count_active_api_keys()? == 0 {
                return Err("External network binding requires at least one active API key.".to_string());
            }
            if settings.api_host.trim().is_empty() || settings.api_host == "127.0.0.1" {
                "0.0.0.0".to_string()
            } else {
                settings.api_host.clone()
            }
        } else {
            "127.0.0.1".to_string()
        };
        let port = settings.api_port;
        let bind_addr: SocketAddr = format!("{host}:{port}")
            .parse()
            .map_err(|e| format!("Invalid API bind address {host}:{port}: {e}"))?;

        let proxy_state = ApiProxyState {
            db,
            llama,
            mcp,
            logger: Arc::clone(&logger),
            session_stats: Arc::clone(&self.session_stats),
            total_duration_ms: Arc::clone(&self.total_duration_ms),
            client: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(300))
                .build()
                .map_err(|e| e.to_string())?,
        };

        let cors = CorsLayer::new()
            .allow_origin(Any)
            .allow_methods(Any)
            .allow_headers(Any);

        let app = Router::new()
            .route("/health", get(handle_health))
            .route("/v1/models", get(handle_models))
            .route("/models", get(handle_models))
            .route("/v1/chat/completions", post(handle_chat_completions))
            .route("/chat/completions", post(handle_chat_completions))
            .route("/v1/completions", post(handle_completions))
            .route("/completions", post(handle_completions))
            .layer(axum::extract::DefaultBodyLimit::max(64 * 1024 * 1024))
            .layer(cors)
            .with_state(proxy_state);

        let mut bound_port = port;
        let mut bound_listener = None;
        let mut last_err = None;
        for candidate_port in port..=port.saturating_add(10) {
            let candidate_addr: SocketAddr = format!("{host}:{candidate_port}")
                .parse()
                .map_err(|e| format!("Invalid API bind address {host}:{candidate_port}: {e}"))?;
            match tokio::net::TcpListener::bind(candidate_addr).await {
                Ok(l) => {
                    bound_port = candidate_port;
                    bound_listener = Some(l);
                    break;
                }
                Err(e) => {
                    last_err = Some(e);
                }
            }
        }
        let listener = match bound_listener {
            Some(l) => l,
            None => {
                let err_detail = last_err
                    .map(|e| e.to_string())
                    .unwrap_or_else(|| "Address already in use".to_string());
                let msg = format!(
                    "Port {port} is already in use (another ATONIX Host / tray window or app is using it). Close the other instance or change the API port. ({err_detail})"
                );
                logger.error("API", &msg);
                if let Ok(mut st) = self.status.lock() {
                    st.running = false;
                    st.last_error = Some(msg.clone());
                }
                return Err(msg);
            }
        };
        if bound_port != port {
            logger.warn(
                "API",
                format!("Port {port} was already in use; API server bound on http://{host}:{bound_port} instead"),
            );
        } else {
            logger.info("API", format!("Local API server listening on http://{host}:{bound_port}"));
        }
        let port = bound_port;

        let (tx, rx) = oneshot::channel::<()>();
        {
            let mut tx_guard = self.shutdown_tx.lock().map_err(|e| e.to_string())?;
            *tx_guard = Some(tx);
        }
        {
            let mut st = self.status.lock().map_err(|e| e.to_string())?;
            st.running = true;
            st.host = host;
            st.port = port;
            st.allow_external = settings.api_allow_external;
            st.last_error = None;
        }

        let status_ref = Arc::clone(&self.status);
        tokio::spawn(async move {
            let server = axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
                .with_graceful_shutdown(async {
                    let _ = rx.await;
                });
            if let Err(e) = server.await {
                if let Ok(mut st) = status_ref.lock() {
                    st.running = false;
                    st.last_error = Some(format!("API server error: {e}"));
                }
            }
        });

        Ok(self.get_status())
    }
}

fn extract_bearer_token(headers: &HeaderMap) -> Option<String> {
    if let Some(auth) = headers.get("authorization").and_then(|v| v.to_str().ok()) {
        let trimmed = auth.trim();
        if let Some(rest) = trimmed.strip_prefix("Bearer ").or_else(|| trimmed.strip_prefix("bearer ")) {
            return Some(rest.trim().to_string());
        }
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    if let Some(x_key) = headers.get("x-api-key").and_then(|v| v.to_str().ok()) {
        let trimmed = x_key.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    None
}

fn authenticate_request(headers: &HeaderMap, db: &Database) -> Result<(), (StatusCode, Json<Value>)> {
    let token = extract_bearer_token(headers).ok_or_else(|| {
        (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": { "message": "Missing Authorization: Bearer <API_KEY> header", "type": "auth_error" } })),
        )
    })?;

    match db.verify_api_key(&token) {
        Ok(true) => Ok(()),
        _ => Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": { "message": "Invalid or revoked API key", "type": "auth_error" } })),
        )),
    }
}

async fn handle_health(State(state): State<ApiProxyState>) -> impl IntoResponse {
    let backend = state.llama.get_state();
    Json(json!({
        "status": "ok",
        "backend_status": backend.status,
        "active_model": backend.active_model_name,
        "active_paired_model": backend.active_paired_model_name
    }))
}

async fn handle_models(
    State(state): State<ApiProxyState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, (StatusCode, Json<Value>)> {
    let ip = addr.ip().to_string();
    if state.db.is_client_ip_blocked(&ip) {
        return Err((
            StatusCode::FORBIDDEN,
            Json(json!({ "error": { "message": "This device is blocked in ATONIX Devices", "type": "access_denied" } })),
        ));
    }
    authenticate_request(&headers, &state.db)?;
    let settings = state.db.get_settings().unwrap_or_default();
    if settings.auto_track_devices {
        let ua = headers.get("user-agent").and_then(|v| v.to_str().ok());
        let cid = headers.get("x-atonix-client-id").and_then(|v| v.to_str().ok());
        state.db.record_observed_client(cid, &ip, ua, None, 0);
    }
    let models = state.db.list_models().unwrap_or_default();
    let hubs = state.db.list_hubs().unwrap_or_default();
    let backend = state.llama.get_state();

    let mut data: Vec<Value> = models
        .iter()
        .map(|m| {
            json!({
                "id": m.display_name,
                "object": "model",
                "owned_by": "atonix-local",
                "type": "gguf",
                "model_kind": m.model_kind,
                "paired_image_model_id": m.paired_image_model_id,
                "supports_vision": m.model_kind == "img_to_text" || m.paired_image_model_id.is_some() || m.architecture.to_lowercase().contains("vl") || m.architecture.to_lowercase().contains("gemma4"),
                "active": backend.active_model_id.as_deref() == Some(m.id.as_str()),
                "quantization": m.quantization,
                "architecture": m.architecture,
                "context_length": m.default_context_window
            })
        })
        .collect();

    for h in hubs {
        data.push(json!({
            "id": h.hub_model_id,
            "object": "model",
            "owned_by": "atonix-hub",
            "type": "hub",
            "name": h.name,
            "description": h.description,
            "thinking_level": h.thinking_level
        }));
    }

    Ok(Json(json!({
        "object": "list",
        "data": data
    })))
}

async fn handle_chat_completions(
    State(state): State<ApiProxyState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    proxy_llama_completion(state, addr, headers, body, "/v1/chat/completions").await
}

async fn handle_completions(
    State(state): State<ApiProxyState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    proxy_llama_completion(state, addr, headers, body, "/v1/completions").await
}

async fn proxy_llama_completion(
    state: ApiProxyState,
    addr: SocketAddr,
    headers: HeaderMap,
    mut body: Value,
    endpoint: &str,
) -> Response {
    let client_ip = addr.ip().to_string();
    if state.db.is_client_ip_blocked(&client_ip) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({ "error": { "message": "This device is blocked in ATONIX Devices", "type": "access_denied" } })),
        )
            .into_response();
    }
    if let Err(err_resp) = authenticate_request(&headers, &state.db) {
        return err_resp.into_response();
    }

    let backend = state.llama.get_state();
    if backend.status != BackendStatusState::Running {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": { "message": "No model is currently running in ATONIX", "type": "backend_unavailable" } })),
        )
            .into_response();
    }

    let requested_model = body
        .get("model")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let settings = state.db.get_settings().unwrap_or_default();
    let cid_hdr = headers.get("x-atonix-client-id").and_then(|v| v.to_str().ok());
    let ua_hdr = headers.get("user-agent").and_then(|v| v.to_str().ok());
    let tracked_id = if settings.auto_track_devices {
        state.db.record_observed_client(cid_hdr, &client_ip, ua_hdr, Some(&requested_model), 0)
    } else {
        cid_hdr.map(|s| s.to_string()).unwrap_or_else(|| format!("ip:{client_ip}"))
    };

    // Ensure client memory profile & retrieve relevant cross-model memory
    let prompt_text = extract_prompt_text(&body);
    let _ = state.db.ensure_memory_profile(&tracked_id, Some(&tracked_id), &format!("Client ({client_ip})"));
    let relevant_memories = state
        .db
        .retrieve_relevant_memories(&tracked_id, &prompt_text, &requested_model, 6);
    let memory_context = if relevant_memories.is_empty() {
        None
    } else {
        let lines: Vec<String> = relevant_memories
            .iter()
            .map(|m| format!("- [{}] {}", m.category, m.content))
            .collect();
        Some(lines.join("\n"))
    };

    // Standalone Txt-to-Image model active: generate image via stable-diffusion.cpp
    if backend.active_model_kind.as_deref() == Some("txt_to_image") {
        let model_id = backend.active_model_id.clone().unwrap_or_default();
        let img_model = match state.db.get_model(&model_id) {
            Ok(Some(m)) => m,
            _ => {
                return (
                    StatusCode::NOT_FOUND,
                    Json(json!({ "error": { "message": "Active image model not found", "type": "not_found" } })),
                )
                    .into_response();
            }
        };
        let out_dir = std::env::temp_dir().join("atonix_generated_images");
        return match state.llama.generate_image(&img_model, &prompt_text, &settings, &out_dir).await {
            Ok((_path, b64)) => {
                let md = format!("![Generated Image](data:image/png;base64,{b64})");
                let is_stream = body.get("stream").and_then(|v| v.as_bool()).unwrap_or(false);
                if is_stream {
                    let chunk = json!({
                        "id": format!("chatcmpl-{}", uuid::Uuid::new_v4()),
                        "object": "chat.completion.chunk",
                        "model": img_model.display_name,
                        "choices": [{ "index": 0, "delta": { "content": md }, "finish_reason": "stop" }]
                    });
                    let sse = format!("data: {}\n\ndata: [DONE]\n\n", chunk);
                    axum::response::Response::builder()
                        .status(StatusCode::OK)
                        .header("Content-Type", "text/event-stream")
                        .body(axum::body::Body::from(sse))
                        .unwrap()
                } else {
                    Json(json!({
                        "id": format!("chatcmpl-{}", uuid::Uuid::new_v4()),
                        "object": "chat.completion",
                        "model": img_model.display_name,
                        "choices": [{ "index": 0, "message": { "role": "assistant", "content": md }, "finish_reason": "stop" }]
                    }))
                    .into_response()
                }
            }
            Err(e) => (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": { "message": e, "type": "image_generation_error" } })),
            )
                .into_response(),
        };
    }

    // Check if request targets a Virtual Hub Model (e.g. "atonix/research-assistant")
    if !requested_model.is_empty() {
        if let Ok(Some(hub_profile)) = state.db.get_hub_by_model_id(&requested_model) {
            let started = Instant::now();
            let msgs = body
                .get("messages")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_else(|| vec![json!({ "role": "user", "content": prompt_text })]);

            return match hub::execute_hub(
                &state.db,
                &state.llama,
                &state.mcp,
                &state.logger,
                &hub_profile,
                &msgs,
                memory_context.as_deref(),
            )
            .await
            {
                Ok((content, agents_used, citations, in_tok, out_tok)) => {
                    let duration_ms = started.elapsed().as_millis() as u64;
                    record_accounting(
                        &state,
                        endpoint,
                        &hub_profile.hub_model_id,
                        StatusCode::OK,
                        in_tok,
                        out_tok,
                        duration_ms,
                        None,
                        None,
                        &addr,
                    );
                    (
                        StatusCode::OK,
                        Json(json!({
                            "id": format!("chatcmpl-{}", Uuid::new_v4()),
                            "object": "chat.completion",
                            "created": Utc::now().timestamp(),
                            "model": hub_profile.hub_model_id,
                            "choices": [{
                                "index": 0,
                                "message": { "role": "assistant", "content": content },
                                "finish_reason": "stop"
                            }],
                            "usage": {
                                "prompt_tokens": in_tok,
                                "completion_tokens": out_tok,
                                "total_tokens": in_tok + out_tok
                            },
                            "atonix_hub": {
                                "agents": agents_used,
                                "citations": citations,
                                "memory_entries_used": relevant_memories.len()
                            }
                        })),
                    )
                        .into_response()
                }
                Err(e) => (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({ "error": { "message": e, "type": "hub_execution_error" } })),
                )
                    .into_response(),
            };
        }
    }

    // Inject cross-model memory context into standard GGUF request if relevant memories exist
    if let Some(ref mem_ctx) = memory_context {
        if let Some(msgs) = body.get_mut("messages").and_then(|v| v.as_array_mut()) {
            msgs.insert(
                0,
                json!({
                    "role": "system",
                    "content": format!("Relevant saved user context across sessions:\n{mem_ctx}")
                }),
            );
        }
    }

    // Enforce session and daily token limits if configured (> 0)
    if settings.session_token_limit > 0 {
        let sess_total = state.session_stats.lock().map(|s| s.session_total_tokens).unwrap_or(0);
        if sess_total >= settings.session_token_limit {
            return (
                StatusCode::TOO_MANY_REQUESTS,
                Json(json!({ "error": { "message": "Session token limit reached", "type": "rate_limit_exceeded" } })),
            )
                .into_response();
        }
    }
    if settings.daily_token_limit > 0 {
        if let Ok((_, _, _, daily)) = state.db.get_lifetime_counters() {
            if daily >= settings.daily_token_limit {
                return (
                    StatusCode::TOO_MANY_REQUESTS,
                    Json(json!({ "error": { "message": "Daily token limit reached", "type": "rate_limit_exceeded" } })),
                )
                    .into_response();
            }
        }
    }

    // Enforce max_input_tokens_limit if configured (> 0)
    if settings.max_input_tokens_limit > 0 {
        let prompt_text = extract_prompt_text(&body);
        if !prompt_text.is_empty() {
            let tok_url = format!("http://127.0.0.1:{}/tokenize", backend.llama_port);
            if let Ok(tok_resp) = state
                .client
                .post(&tok_url)
                .json(&json!({ "content": prompt_text }))
                .send()
                .await
            {
                if let Ok(tok_json) = tok_resp.json::<Value>().await {
                    let count = tok_json
                        .get("tokens")
                        .and_then(|t| t.as_array())
                        .map(|a| a.len() as u32)
                        .unwrap_or(0);
                    if count > settings.max_input_tokens_limit {
                        state.logger.warn(
                            "API",
                            format!("Rejected request: {count} input tokens exceeds limit of {}", settings.max_input_tokens_limit),
                        );
                        return (
                            StatusCode::BAD_REQUEST,
                            Json(json!({
                                "error": {
                                    "message": format!("Input token count ({count}) exceeds configured limit ({})", settings.max_input_tokens_limit),
                                    "type": "invalid_request_error"
                                }
                            })),
                        )
                            .into_response();
                    }
                }
            }
        }
    }

    // Enforce max_tokens output limit if configured
    if settings.max_output_tokens_limit > 0 {
        if let Some(obj) = body.as_object_mut() {
            let requested = obj.get("max_tokens").and_then(|v| v.as_u64()).unwrap_or(settings.max_output_tokens_limit as u64);
            let clamped = requested.min(settings.max_output_tokens_limit as u64);
            obj.insert("max_tokens".to_string(), json!(clamped));
        }
    }

    let is_stream = body.get("stream").and_then(|v| v.as_bool()).unwrap_or(false);
    if is_stream {
        if let Some(obj) = body.as_object_mut() {
            obj.insert("stream_options".to_string(), json!({ "include_usage": true }));
        }
    }

    let model_name = backend.active_model_name.unwrap_or_else(|| "local-gguf".to_string());
    let target_url = format!("http://127.0.0.1:{}{}", backend.llama_port, endpoint);
    let started = Instant::now();
    state.llama.increment_active_requests(1);

    let upstream = state.client.post(&target_url).json(&body).send().await;
    let resp = match upstream {
        Ok(r) => r,
        Err(e) => {
            state.llama.increment_active_requests(-1);
            let _ = state.db.record_request(&RequestLogEntry {
                id: Uuid::new_v4().to_string(),
                timestamp: Utc::now().to_rfc3339(),
                endpoint: endpoint.to_string(),
                model: model_name,
                status_code: 502,
                input_tokens: 0,
                output_tokens: 0,
                duration_ms: started.elapsed().as_millis() as u64,
                tokens_per_sec: None,
                success: false,
                client_ip: addr.ip().to_string(),
                error_message: Some(e.to_string()),
            });
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": { "message": format!("Upstream llama-server error: {e}"), "type": "upstream_error" } })),
            )
                .into_response();
        }
    };

    let status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::OK);

    if !is_stream {
        let json_val: Value = match resp.json().await {
            Ok(v) => v,
            Err(e) => {
                state.llama.increment_active_requests(-1);
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({ "error": { "message": format!("Invalid upstream JSON: {e}") } })),
                )
                    .into_response();
            }
        };
        let duration_ms = started.elapsed().as_millis() as u64;
        state.llama.increment_active_requests(-1);

        let (in_tok, out_tok, tps, pps) = extract_usage_and_timings(&json_val, duration_ms);
        record_accounting(&state, endpoint, &model_name, status, in_tok, out_tok, duration_ms, tps, pps, &addr);

        return (status, Json(json_val)).into_response();
    }

    // Streaming SSE passthrough with accounting on stream end
    let state_clone = state.clone();
    let endpoint_str = endpoint.to_string();
    let ip_str = addr.ip().to_string();
    let mut byte_stream = resp.bytes_stream();

    let stream = async_stream_bytes(move |tx| async move {
        let mut last_in = 0u64;
        let mut last_out = 0u64;
        let mut last_tps: Option<f64> = None;
        let mut last_pps: Option<f64> = None;

        while let Some(chunk_res) = byte_stream.next().await {
            match chunk_res {
                Ok(bytes) => {
                    if let Ok(text) = std::str::from_utf8(&bytes) {
                        for line in text.lines() {
                            if let Some(data) = line.strip_prefix("data: ") {
                                if data != "[DONE]" {
                                    if let Ok(val) = serde_json::from_str::<Value>(data) {
                                        let (i, o, t, p) = extract_usage_and_timings(&val, started.elapsed().as_millis() as u64);
                                        if i > 0 { last_in = i; }
                                        if o > 0 { last_out = o; }
                                        if t.is_some() { last_tps = t; }
                                        if p.is_some() { last_pps = p; }
                                    }
                                }
                            }
                        }
                    }
                    if tx.send(Ok::<bytes::Bytes, std::io::Error>(bytes)).await.is_err() {
                        break;
                    }
                }
                Err(e) => {
                    let _ = tx.send(Err(std::io::Error::new(std::io::ErrorKind::Other, e))).await;
                    break;
                }
            }
        }

        let duration_ms = started.elapsed().as_millis() as u64;
        state_clone.llama.increment_active_requests(-1);
        record_accounting(
            &state_clone,
            &endpoint_str,
            &model_name,
            status,
            last_in,
            last_out,
            duration_ms,
            last_tps,
            last_pps,
            &SocketAddr::new(ip_str.parse().unwrap_or(addr.ip()), addr.port()),
        );
    });

    Response::builder()
        .status(status)
        .header("content-type", "text/event-stream")
        .header("cache-control", "no-cache")
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn async_stream_bytes<F, Fut>(f: F) -> impl futures_util::Stream<Item = Result<bytes::Bytes, std::io::Error>>
where
    F: FnOnce(tokio::sync::mpsc::Sender<Result<bytes::Bytes, std::io::Error>>) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = ()> + Send + 'static,
{
    let (tx, mut rx) = tokio::sync::mpsc::channel(32);
    tokio::spawn(async move {
        f(tx).await;
    });
    futures_util::stream::poll_fn(move |cx| rx.poll_recv(cx))
}

pub fn extract_usage_and_timings(val: &Value, duration_ms: u64) -> (u64, u64, Option<f64>, Option<f64>) {
    let usage = val.get("usage");
    let in_tok = usage
        .and_then(|u| u.get("prompt_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let out_tok = usage
        .and_then(|u| u.get("completion_tokens"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);

    let timings = val.get("timings");
    let tps = timings
        .and_then(|t| t.get("predicted_per_second"))
        .and_then(|v| v.as_f64())
        .or_else(|| {
            if out_tok > 0 && duration_ms > 0 {
                Some((out_tok as f64) / (duration_ms as f64 / 1000.0))
            } else {
                None
            }
        });
    let pps = timings
        .and_then(|t| t.get("prompt_per_second"))
        .and_then(|v| v.as_f64());

    (in_tok, out_tok, tps, pps)
}

fn extract_prompt_text(body: &Value) -> String {
    if let Some(prompt) = body.get("prompt").and_then(|v| v.as_str()) {
        return prompt.to_string();
    }
    if let Some(msgs) = body.get("messages").and_then(|v| v.as_array()) {
        let mut out = String::new();
        for m in msgs {
            if let Some(c) = m.get("content").and_then(|v| v.as_str()) {
                out.push_str(c);
                out.push('\n');
            }
        }
        return out;
    }
    String::new()
}

fn record_accounting(
    state: &ApiProxyState,
    endpoint: &str,
    model_name: &str,
    status: StatusCode,
    in_tok: u64,
    out_tok: u64,
    duration_ms: u64,
    tps: Option<f64>,
    pps: Option<f64>,
    addr: &SocketAddr,
) {
    let success = status.is_success();
    let total_dur = if let Ok(mut td) = state.total_duration_ms.lock() {
        *td += duration_ms;
        *td
    } else {
        duration_ms
    };

    if let Ok(mut st) = state.session_stats.lock() {
        st.session_input_tokens += in_tok;
        st.session_output_tokens += out_tok;
        st.session_total_tokens += in_tok + out_tok;
        st.session_requests += 1;
        if !success {
            st.session_failed_requests += 1;
        }
        st.avg_response_ms = Some(total_dur as f64 / st.session_requests.max(1) as f64);
        if tps.is_some() {
            st.last_tokens_per_sec = tps;
        }
        if pps.is_some() {
            st.last_prompt_per_sec = pps;
        }
        st.last_ttft_ms = Some(duration_ms);
    }

    state
        .llama
        .update_inference_metrics(tps, Some(duration_ms), Some((in_tok + out_tok) as u32));

    let _ = state.db.record_request(&RequestLogEntry {
        id: Uuid::new_v4().to_string(),
        timestamp: Utc::now().to_rfc3339(),
        endpoint: endpoint.to_string(),
        model: model_name.to_string(),
        status_code: status.as_u16(),
        input_tokens: in_tok,
        output_tokens: out_tok,
        duration_ms,
        tokens_per_sec: tps,
        success,
        client_ip: addr.ip().to_string(),
        error_message: if success { None } else { Some(format!("HTTP {status}")) },
    });
    if state.db.get_settings().map(|s| s.auto_track_devices).unwrap_or(true) {
        state.db.record_observed_client(None, &addr.ip().to_string(), None, Some(model_name), in_tok + out_tok);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_usage_and_timings_from_llama_response() {
        let payload = json!({
            "usage": { "prompt_tokens": 120, "completion_tokens": 45, "total_tokens": 165 },
            "timings": { "predicted_per_second": 64.8, "prompt_per_second": 410.2 }
        });
        let (i, o, tps, pps) = extract_usage_and_timings(&payload, 700);
        assert_eq!(i, 120);
        assert_eq!(o, 45);
        assert_eq!(tps, Some(64.8));
        assert_eq!(pps, Some(410.2));
    }

    #[test]
    fn authenticates_bearer_header() {
        let db = Database::open_in_memory(std::path::Path::new(".")).unwrap();
        let gen = db.generate_api_key("test").unwrap();

        let mut headers = HeaderMap::new();
        assert!(authenticate_request(&headers, &db).is_err());

        headers.insert("authorization", format!("Bearer {}", gen.plaintext_key).parse().unwrap());
        assert!(authenticate_request(&headers, &db).is_ok());
    }
}
