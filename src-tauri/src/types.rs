use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelProfile {
    pub id: String,
    pub file_path: String,
    pub file_name: String,
    pub file_hash: String,
    pub file_size_bytes: u64,
    pub display_name: String,
    pub logo_path: Option<String>,
    pub description: String,
    pub category: String,
    pub tags: Vec<String>,
    pub architecture: String,
    pub quantization: String,
    pub parameter_label: String,
    pub context_length: u32,
    pub default_context_window: u32,
    pub default_gpu_layers: i32,
    pub default_threads: u32,
    pub default_temperature: f32,
    pub default_top_p: f32,
    pub default_max_tokens: u32,
    pub is_default: bool,
    #[serde(default = "default_model_kind")]
    pub model_kind: String,
    #[serde(default)]
    pub paired_image_model_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

fn default_model_kind() -> String {
    "text_to_text".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelProfileUpdate {
    pub id: String,
    pub display_name: Option<String>,
    pub logo_path: Option<Option<String>>,
    pub description: Option<String>,
    pub category: Option<String>,
    pub tags: Option<Vec<String>>,
    pub default_context_window: Option<u32>,
    pub default_gpu_layers: Option<i32>,
    pub default_threads: Option<u32>,
    pub default_temperature: Option<f32>,
    pub default_top_p: Option<f32>,
    pub default_max_tokens: Option<u32>,
    #[serde(default)]
    pub model_kind: Option<String>,
    #[serde(default)]
    pub paired_image_model_id: Option<Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum BackendStatusState {
    Stopped,
    Loading,
    Running,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendState {
    pub status: BackendStatusState,
    pub active_model_id: Option<String>,
    pub active_model_name: Option<String>,
    #[serde(default)]
    pub active_model_kind: Option<String>,
    #[serde(default)]
    pub active_paired_model_id: Option<String>,
    #[serde(default)]
    pub active_paired_model_name: Option<String>,
    #[serde(default)]
    pub active_paired_model_kind: Option<String>,
    pub llama_port: u16,
    pub load_progress: u8,
    pub load_message: String,
    pub last_error: Option<String>,
    pub tokens_per_sec: Option<f64>,
    pub response_time_ms: Option<u64>,
    pub vram_used_mb: Option<f64>,
    pub context_used_tokens: Option<u32>,
    pub context_total_tokens: Option<u32>,
    pub active_requests: u32,
    pub gpu_offloaded_layers: Option<i32>,
    pub cpu_offloaded_layers: Option<i32>,
    pub pid: Option<u32>,
}

impl Default for BackendState {
    fn default() -> Self {
        Self {
            status: BackendStatusState::Stopped,
            active_model_id: None,
            active_model_name: None,
            active_model_kind: None,
            active_paired_model_id: None,
            active_paired_model_name: None,
            active_paired_model_kind: None,
            llama_port: 8081,
            load_progress: 0,
            load_message: "Idle".to_string(),
            last_error: None,
            tokens_per_sec: None,
            response_time_ms: None,
            vram_used_mb: None,
            context_used_tokens: None,
            context_total_tokens: None,
            active_requests: 0,
            gpu_offloaded_layers: None,
            cpu_offloaded_layers: None,
            pid: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectedDevice {
    pub id: String,
    #[serde(default)]
    pub client_id: String,
    pub name: String,
    #[serde(default)]
    pub device_model_number: String,
    pub device_type: String,
    pub endpoint: String,
    #[serde(default)]
    pub ip_address: String,
    #[serde(default)]
    pub active_ai_model: String,
    pub status: String,
    pub auth_status: String,
    pub has_secret: bool,
    #[serde(default)]
    pub first_connected: Option<String>,
    pub last_active: Option<String>,
    pub last_checked: Option<String>,
    pub latency_ms: Option<u64>,
    #[serde(default)]
    pub request_count: u64,
    #[serde(default)]
    pub token_count: u64,
    #[serde(default)]
    pub blocked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInput {
    pub id: Option<String>,
    pub name: String,
    pub device_model_number: Option<String>,
    pub device_type: String,
    pub endpoint: String,
    pub secret: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyInfo {
    pub id: String,
    pub name: String,
    pub prefix: String,
    pub created_at: String,
    pub last_used_at: Option<String>,
    pub revoked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedApiKey {
    pub info: ApiKeyInfo,
    pub plaintext_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiServerStatus {
    pub running: bool,
    pub host: String,
    pub port: u16,
    pub allow_external: bool,
    pub active_connections: u32,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TokenStats {
    pub session_input_tokens: u64,
    pub session_output_tokens: u64,
    pub session_total_tokens: u64,
    pub session_requests: u64,
    pub session_failed_requests: u64,
    pub avg_response_ms: Option<f64>,
    pub daily_tokens_used: u64,
    pub lifetime_input_tokens: u64,
    pub lifetime_output_tokens: u64,
    pub lifetime_total_tokens: u64,
    pub lifetime_requests: u64,
    pub last_tokens_per_sec: Option<f64>,
    pub last_prompt_per_sec: Option<f64>,
    pub last_ttft_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestLogEntry {
    pub id: String,
    pub timestamp: String,
    pub endpoint: String,
    pub model: String,
    pub status_code: u16,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub duration_ms: u64,
    pub tokens_per_sec: Option<f64>,
    pub success: bool,
    pub client_ip: String,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricValue {
    pub value: Option<f64>,
    pub unit: String,
    pub source: String,
}

impl MetricValue {
    pub fn unavailable(unit: &str, source: &str) -> Self {
        Self {
            value: None,
            unit: unit.to_string(),
            source: source.to_string(),
        }
    }

    pub fn some(value: f64, unit: &str, source: &str) -> Self {
        Self {
            value: Some(value),
            unit: unit.to_string(),
            source: source.to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareTelemetry {
    pub timestamp: String,
    pub gpu_name: String,
    pub gpu_provider_status: String,
    pub gpu_utilization: MetricValue,
    pub gpu_power_watts: MetricValue,
    pub gpu_core_clock_mhz: MetricValue,
    pub gpu_mem_clock_mhz: MetricValue,
    pub gpu_memory_utilization: MetricValue,
    pub vram_used_mb: MetricValue,
    pub vram_total_mb: MetricValue,
    pub gpu_temp_c: MetricValue,
    pub gpu_hotspot_temp_c: MetricValue,
    pub gpu_fan_rpm: MetricValue,
    pub cpu_name: String,
    pub cpu_utilization: MetricValue,
    pub cpu_clock_mhz: MetricValue,
    pub cpu_temp_c: MetricValue,
    pub ram_total_mb: MetricValue,
    pub ram_used_mb: MetricValue,
    pub ram_available_mb: MetricValue,
    pub model_ram_mb: MetricValue,
    pub model_vram_mb: MetricValue,
    pub rtss_connected: bool,
    pub adl_connected: bool,
    pub nvml_connected: bool,
}

fn default_density() -> String {
    "comfortable".to_string()
}

fn default_true() -> bool {
    true
}

fn default_accent() -> String {
    "#5ed321".to_string()
}

fn default_system_prompt() -> String {
    "You are a helpful, concise local AI assistant.".to_string()
}

fn default_top_k() -> u32 {
    40
}

fn default_repeat_penalty() -> f32 {
    1.1
}

fn default_timeout_sec() -> u64 {
    180
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub start_with_windows: bool,
    pub minimize_to_tray: bool,
    pub default_model_dir: String,
    pub default_model_id: Option<String>,
    pub theme: String,
    #[serde(default = "default_density")]
    pub density: String,
    #[serde(default = "default_true")]
    pub animations_enabled: bool,
    #[serde(default = "default_accent")]
    pub accent_color: String,
    #[serde(default = "default_true")]
    pub show_telemetry_strip: bool,
    #[serde(default)]
    pub auto_load_default_model: bool,
    #[serde(default = "default_true")]
    pub auto_start_api: bool,
    #[serde(default = "default_true")]
    pub auto_track_devices: bool,
    pub notifications: bool,
    pub default_context_window: u32,
    pub default_gpu_layers: i32,
    pub default_threads: u32,
    pub default_temperature: f32,
    pub default_top_p: f32,
    #[serde(default = "default_top_k")]
    pub default_top_k: u32,
    #[serde(default = "default_repeat_penalty")]
    pub default_repeat_penalty: f32,
    #[serde(default = "default_system_prompt")]
    pub default_system_prompt: String,
    pub default_max_tokens: u32,
    pub llama_executable_path: String,
    #[serde(default)]
    pub sd_executable_path: String,
    #[serde(default)]
    pub sd_vae_path: String,
    #[serde(default)]
    pub sd_clip_l_path: String,
    #[serde(default)]
    pub sd_t5xxl_path: String,
    pub extra_backend_args: String,
    pub api_host: String,
    pub api_port: u16,
    pub api_allow_external: bool,
    pub hardware_acceleration: String,
    #[serde(default)]
    pub gpu_device_index: u32,
    #[serde(default = "default_timeout_sec")]
    pub request_timeout_sec: u64,
    pub use_mmap: bool,
    pub use_mlock: bool,
    pub flash_attention: bool,
    pub batch_size: u32,
    pub ubatch_size: u32,
    pub parallel_slots: u32,
    pub kv_cache_type: String,
    #[serde(default = "default_true")]
    pub kv_offload_to_gpu: bool,
    #[serde(default = "default_true")]
    pub kv_unified: bool,
    #[serde(default)]
    pub vram_fit_mode: bool,
    #[serde(default = "default_true")]
    pub mmproj_offload_to_gpu: bool,
    #[serde(default)]
    pub ram_offload_limit_mb: u32,
    #[serde(default)]
    pub max_vram_share_mb: u32,
    pub max_input_tokens_limit: u32,
    pub max_output_tokens_limit: u32,
    pub daily_token_limit: u64,
    pub session_token_limit: u64,
    pub telemetry_provider: String,
    pub telemetry_interval_ms: u64,
    #[serde(default)]
    pub onboarding_completed: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            start_with_windows: false,
            minimize_to_tray: true,
            default_model_dir: String::new(),
            default_model_id: None,
            theme: "light".to_string(),
            density: "comfortable".to_string(),
            animations_enabled: true,
            accent_color: "#5ed321".to_string(),
            show_telemetry_strip: true,
            auto_load_default_model: false,
            auto_start_api: true,
            auto_track_devices: true,
            notifications: true,
            default_context_window: 4096,
            default_gpu_layers: 99,
            default_threads: 6,
            default_temperature: 0.7,
            default_top_p: 0.9,
            default_top_k: 40,
            default_repeat_penalty: 1.1,
            default_system_prompt: "You are a helpful, concise local AI assistant.".to_string(),
            default_max_tokens: 2048,
            llama_executable_path: String::new(),
            sd_executable_path: String::new(),
            sd_vae_path: String::new(),
            sd_clip_l_path: String::new(),
            sd_t5xxl_path: String::new(),
            extra_backend_args: String::new(),
            api_host: "127.0.0.1".to_string(),
            api_port: 8080,
            api_allow_external: false,
            hardware_acceleration: "auto".to_string(),
            gpu_device_index: 0,
            request_timeout_sec: 180,
            use_mmap: false,
            use_mlock: false,
            flash_attention: true,
            batch_size: 512,
            ubatch_size: 512,
            parallel_slots: 1,
            kv_cache_type: "q8_0".to_string(),
            kv_offload_to_gpu: true,
            kv_unified: true,
            vram_fit_mode: false,
            mmproj_offload_to_gpu: true,
            ram_offload_limit_mb: 0,
            max_vram_share_mb: 0,
            max_input_tokens_limit: 0,
            max_output_tokens_limit: 0,
            daily_token_limit: 0,
            session_token_limit: 0,
            telemetry_provider: "auto".to_string(),
            telemetry_interval_ms: 1000,
            onboarding_completed: false,
        }
    }
}

fn default_mcp_status() -> String {
    "stopped".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpToolInfo {
    pub name: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfig {
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_mcp_status")]
    pub status: String,
    #[serde(default)]
    pub tools: Vec<String>,
    #[serde(default)]
    pub tool_details: Vec<McpToolInfo>,
    #[serde(default)]
    pub last_error: Option<String>,
}

// --- AGENTS ---

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentMcpAssociation {
    pub mcp_server_id: String,
    pub enabled: bool,
    pub require_confirmation: bool,
    pub allowed_tools: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentProfile {
    pub id: String,
    pub name: String,
    pub logo_path: Option<String>,
    pub description: String,
    pub category: String,
    pub work_instructions: String,
    pub skills_md: String,
    pub rule_preset: String,
    pub custom_rules: String,
    pub enabled: bool,
    pub status: String,
    pub mcp_associations: Vec<AgentMcpAssociation>,
    pub created_at: String,
    pub last_used: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInput {
    pub id: Option<String>,
    pub name: String,
    pub logo_path: Option<String>,
    pub description: String,
    pub category: String,
    pub work_instructions: String,
    pub skills_md: String,
    pub rule_preset: String,
    pub custom_rules: String,
    pub enabled: bool,
    pub mcp_associations: Vec<AgentMcpAssociation>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentExecutionLog {
    pub id: String,
    pub agent_id: String,
    pub timestamp: String,
    pub status: String,
    pub summary: String,
    pub output: String,
    pub tools_used: Vec<String>,
    pub duration_ms: u64,
}

// --- HUB ---

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubAgentLink {
    pub agent_id: String,
    pub role_name: String,
    pub exec_order: i32,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubDocument {
    pub id: String,
    pub hub_id: String,
    pub file_name: String,
    pub file_type: String,
    pub file_path: String,
    pub file_size: u64,
    pub status: String,
    pub chunk_count: u32,
    pub preview_text: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubProfile {
    pub id: String,
    pub hub_model_id: String,
    pub name: String,
    pub logo_path: Option<String>,
    pub description: String,
    pub base_model_id: String,
    pub execution_mode: String,
    pub rule_preset: String,
    pub custom_rules: String,
    pub thinking_level: String,
    pub agents: Vec<HubAgentLink>,
    pub documents: Vec<HubDocument>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubInput {
    pub id: Option<String>,
    pub name: String,
    pub logo_path: Option<String>,
    pub description: String,
    pub base_model_id: String,
    pub execution_mode: String,
    pub rule_preset: String,
    pub custom_rules: String,
    pub thinking_level: String,
    pub agents: Vec<HubAgentLink>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubRunRecord {
    pub id: String,
    pub hub_id: String,
    pub timestamp: String,
    pub prompt_preview: String,
    pub participating_agents: Vec<String>,
    pub citations: Vec<String>,
    pub duration_ms: u64,
    pub tokens_used: u64,
}

// --- MEMORY ---

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryProfile {
    pub id: String,
    pub device_id: Option<String>,
    pub label: String,
    pub enabled: bool,
    pub paused: bool,
    pub retention_days: u32,
    pub entry_count: u64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEntry {
    pub id: String,
    pub profile_id: String,
    pub category: String,
    pub content: String,
    pub source_client: String,
    pub confidence_status: String,
    pub created_at: String,
    pub updated_at: String,
    pub last_used: Option<String>,
    pub expires_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryRetrievalLog {
    pub id: String,
    pub profile_id: String,
    pub model_id: String,
    pub query_preview: String,
    pub entries_used: u32,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticEntry {
    pub id: String,
    pub timestamp: String,
    pub severity: String,
    pub component: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InferenceStreamEvent {
    pub request_id: String,
    pub delta: String,
    pub done: bool,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub tokens_per_sec: Option<f64>,
    pub ttft_ms: Option<u64>,
    pub latency_ms: u64,
    pub error: Option<String>,
}

// --- CHAT, WORKSPACE & BROWSER ---

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatAttachment {
    pub id: String,
    pub message_id: String,
    pub file_name: String,
    pub file_path: Option<String>,
    pub file_type: String,
    pub mime_type: String,
    pub file_size: u64,
    pub is_image: bool,
    pub preview_data_url: Option<String>,
    pub extracted_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatAttachmentInput {
    pub file_name: String,
    pub file_path: Option<String>,
    pub mime_type: String,
    pub file_size: u64,
    pub is_image: bool,
    pub base64_data: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: String,
    pub conversation_id: String,
    pub role: String, // "user" | "assistant" | "system" | "tool"
    pub content: String,
    pub model_id: Option<String>,
    pub agent_id: Option<String>,
    pub hub_id: Option<String>,
    pub thinking_level: String,
    pub thinking_summary: Option<String>,
    pub status: String, // "preparing" | "thinking" | "generating" | "waiting_for_tool" | "completed" | "failed" | "stopped"
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub tokens_per_sec: Option<f64>,
    pub latency_ms: Option<u64>,
    pub attachments: Vec<ChatAttachment>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatConversation {
    pub id: String,
    pub mode: String, // "casual" | "work"
    pub title: String,
    pub pinned: bool,
    pub project_id: Option<String>,
    pub model_id: Option<String>,
    pub active_agent_id: Option<String>,
    pub active_hub_id: Option<String>,
    pub thinking_level: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkProject {
    pub id: String,
    pub name: String,
    pub root_path: String,
    pub description: String,
    pub permission_mode: String, // "read_only" | "ask_before_edit" | "allow_project_edits"
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileNode {
    pub name: String,
    pub relative_path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub children: Vec<ProjectFileNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEditProposal {
    pub id: String,
    pub project_id: String,
    pub conversation_id: String,
    pub relative_path: String,
    pub operation: String, // "edit" | "create" | "delete" | "rename"
    pub original_content: Option<String>,
    pub proposed_content: Option<String>,
    pub diff_text: String,
    pub status: String, // "pending" | "accepted" | "rejected" | "reverted"
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalRunResult {
    pub run_id: String,
    pub command: String,
    pub cwd: String,
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserState {
    pub open: bool,
    pub url: String,
    pub title: String,
    pub loading: bool,
    pub control_mode: String, // "ready" | "navigating" | "ai_controlling" | "waiting_for_approval" | "user_controlling" | "error"
    pub pending_approval_action: Option<String>,
    pub last_error: Option<String>,
    pub profile_dir: String,
    #[serde(default)]
    pub tabs: Vec<BrowserTabInfo>,
    #[serde(default)]
    pub active_tab_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserHistoryEntry {
    pub id: String,
    pub url: String,
    pub title: String,
    pub visited_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserDomSnapshot {
    pub url: String,
    pub title: String,
    pub visible_text: String,
    pub elements: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatStreamEvent {
    pub conversation_id: String,
    pub message_id: String,
    pub status: String,
    pub delta: String,
    pub thinking_summary: Option<String>,
    pub done: bool,
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub tokens_per_sec: Option<f64>,
    pub latency_ms: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalPermissionRequest {
    pub id: String,
    pub conversation_id: String,
    pub project_id: Option<String>,
    pub command: String,
    pub cwd: String,
    pub is_risky: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskUserQuestionEvent {
    pub id: String,
    pub conversation_id: String,
    pub question: String,
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserAccountProfile {
    pub id: String,
    pub name: String,
    pub avatar_data_url: Option<String>,
    pub date_of_birth: String,
    pub nation: String,
    pub state: String,
    pub languages: String,
    pub occupation: String,
    pub timezone: String,
    pub bio: String,
    pub response_style: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserTabInfo {
    pub id: String,
    pub label: String,
    pub url: String,
    pub title: String,
    pub loading: bool,
}

fn default_ask_field_type() -> String {
    "text".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AskFormQuestion {
    pub id: String,
    pub question: String,
    #[serde(default = "default_ask_field_type")]
    pub field_type: String, // "radio" | "date" | "text"
    #[serde(default)]
    pub options: Vec<String>,
    #[serde(default)]
    pub default_value: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HuggingFaceFileInfo {
    pub rfilename: String,
    pub size: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HuggingFaceModelInfo {
    pub id: String,
    pub author: Option<String>,
    pub downloads: u64,
    pub likes: u64,
    pub tags: Vec<String>,
    pub gguf_files: Vec<HuggingFaceFileInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfDownloadProgressEvent {
    pub repo_id: String,
    pub filename: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub done: bool,
    pub paused: bool,
    pub error: Option<String>,
    pub saved_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadDiskInfo {
    pub available_bytes: u64,
    pub total_bytes: u64,
    pub target_dir: String,
}
