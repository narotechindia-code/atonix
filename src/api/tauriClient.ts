import { invoke } from '@tauri-apps/api/core';
import type {
  AgentExecutionLog,
  AgentInput,
  AgentProfile,
  ApiKeyInfo,
  ApiServerStatus,
  AppSettings,
  BackendState,
  BrowserDomSnapshot,
  BrowserHistoryEntry,
  BrowserState,
  BrowserTabInfo,
  ChatAttachmentInput,
  ChatConversation,
  ChatMessage,
  ConnectedDevice,
  DiagnosticEntry,
  FileEditProposal,
  HardwareTelemetry,
  HubDocument,
  HubInput,
  HubProfile,
  HubRunRecord,
  HuggingFaceModelInfo,
  McpServerConfig,
  MemoryEntry,
  MemoryProfile,
  MemoryRetrievalLog,
  ModelProfile,
  ProjectFileNode,
  RequestLogEntry,
  TerminalRunResult,
  TokenStats,
  UserAccountProfile,
  WorkProject,
} from '../types/atonix';

export const api = {
  // Models
  listModels: () => invoke<ModelProfile[]>('list_models'),
  importModelFile: (filePath: string) => invoke<ModelProfile>('import_model_file', { filePath }),
  scanModelDirectory: (dirPath: string) => invoke<ModelProfile[]>('scan_model_directory', { dirPath }),
  updateModelProfile: (profile: Partial<ModelProfile> & { id: string }) =>
    invoke<ModelProfile>('update_model_profile', { profile }),
  removeModel: (id: string) => invoke<void>('remove_model', { id }),
  setDefaultModel: (id: string) => invoke<void>('set_default_model', { id }),
  openModelLocation: (filePath: string) => invoke<void>('open_model_location', { filePath }),

  // Backend / Inference hosting
  getBackendState: () => invoke<BackendState>('get_backend_state'),
  loadModel: (id: string) => invoke<BackendState>('load_model', { id }),
  unloadModel: () => invoke<BackendState>('unload_model'),
  restartBackend: () => invoke<BackendState>('restart_backend'),
  getBackendLogs: () => invoke<string[]>('get_backend_logs'),
  streamInferenceChat: (params: {
    requestId: string;
    messages: { role: string; content: string }[];
    temperature: number;
    topP: number;
    topK: number;
    repeatPenalty: number;
    maxTokens: number;
  }) => invoke<void>('stream_inference_chat', params),
  stopInference: () => invoke<void>('stop_inference'),
  testInferencePrompt: (prompt: string) =>
    invoke<{ content: string; tokensPerSec: number | null; responseTimeMs: number; inputTokens: number; outputTokens: number }>(
      'test_inference_prompt',
      { prompt }
    ),

  // API Server & Keys
  getApiStatus: () => invoke<ApiServerStatus>('get_api_status'),
  getLocalLanIps: () => invoke<string[]>('get_local_lan_ips'),
  startApiServer: () => invoke<ApiServerStatus>('start_api_server'),
  stopApiServer: () => invoke<ApiServerStatus>('stop_api_server'),
  restartApiServer: () => invoke<ApiServerStatus>('restart_api_server'),
  listApiKeys: () => invoke<ApiKeyInfo[]>('list_api_keys'),
  generateApiKey: (name: string) => invoke<{ info: ApiKeyInfo; plaintextKey: string }>('generate_api_key', { name }),
  revokeApiKey: (id: string) => invoke<void>('revoke_api_key', { id }),
  getTokenStats: () => invoke<TokenStats>('get_token_stats'),
  getRequestLogs: (limit = 50) => invoke<RequestLogEntry[]>('get_request_logs', { limit }),
  clearRequestLogs: () => invoke<void>('clear_request_logs'),
  testApiConnection: (apiKey?: string) =>
    invoke<{ ok: boolean; statusCode: number; latencyMs: number; message: string }>('test_api_connection', { apiKey }),
  runApiPlayground: (params: { method: string; url: string; apiKey?: string; body?: string }) =>
    invoke<{ statusCode: number; durationMs: number; body: string }>('run_api_playground', params),

  // Connected Devices
  listDevices: () => invoke<ConnectedDevice[]>('list_devices'),
  addDevice: (input: { name: string; deviceModelNumber?: string; deviceType: ConnectedDevice['deviceType']; endpoint: string; secret?: string }) =>
    invoke<ConnectedDevice>('add_device', { input }),
  updateDevice: (input: { id: string; name: string; deviceModelNumber?: string; deviceType: ConnectedDevice['deviceType']; endpoint: string; secret?: string }) =>
    invoke<ConnectedDevice>('update_device', { input }),
  testDevice: (id: string) => invoke<ConnectedDevice>('test_device', { id }),
  disconnectDevice: (id: string) => invoke<ConnectedDevice>('disconnect_device', { id }),
  blockDevice: (id: string, blocked: boolean) => invoke<ConnectedDevice>('block_device', { id, blocked }),
  removeDevice: (id: string) => invoke<void>('remove_device', { id }),

  // Hardware Telemetry
  getHardwareTelemetry: () => invoke<HardwareTelemetry>('get_hardware_telemetry'),

  // Settings & System
  getSettings: () => invoke<AppSettings>('get_settings'),
  saveSettings: (settings: AppSettings) => invoke<AppSettings>('save_settings', { settings }),
  resetSettings: () => invoke<AppSettings>('reset_settings'),
  getDataDirectory: () => invoke<string>('get_data_directory'),
  exportConfigJson: () => invoke<string>('export_config_json'),
  importConfigJson: (json: string) => invoke<AppSettings>('import_config_json', { json }),
  detectLlamaBinary: () => invoke<{ found: boolean; path: string | null; version: string | null }>('detect_llama_binary'),

  // MCP
  listMcpServers: () => invoke<McpServerConfig[]>('list_mcp_servers'),
  saveMcpServer: (server: Omit<McpServerConfig, 'status' | 'tools' | 'toolDetails' | 'lastError'>) =>
    invoke<McpServerConfig>('save_mcp_server', {
      server: { ...server, status: 'stopped', tools: [], toolDetails: [], lastError: null },
    }),
  startMcpServer: (id: string) => invoke<McpServerConfig>('start_mcp_server', { id }),
  stopMcpServer: (id: string) => invoke<McpServerConfig>('stop_mcp_server', { id }),
  removeMcpServer: (id: string) => invoke<void>('remove_mcp_server', { id }),
  getMcpLogs: (id: string) => invoke<string[]>('get_mcp_logs', { id }),
  importMcpConfigJson: (json: string) => invoke<McpServerConfig[]>('import_mcp_config_json', { json }),

  // Diagnostics
  getDiagnosticLogs: () => invoke<DiagnosticEntry[]>('get_diagnostic_logs'),
  clearDiagnosticLogs: () => invoke<void>('clear_diagnostic_logs'),

  // Agents
  listAgents: () => invoke<AgentProfile[]>('list_agents'),
  saveAgent: (input: AgentInput) => invoke<AgentProfile>('save_agent', { input }),
  duplicateAgent: (id: string) => invoke<AgentProfile>('duplicate_agent', { id }),
  deleteAgent: (id: string) => invoke<void>('delete_agent', { id }),
  runAgent: (id: string, prompt: string, confirmTools = false) =>
    invoke<AgentExecutionLog>('run_agent', { id, prompt, confirmTools }),
  listAgentLogs: (agentId?: string, limit = 50) =>
    invoke<AgentExecutionLog[]>('list_agent_logs', { agentId, limit }),

  // Hub
  listHubs: () => invoke<HubProfile[]>('list_hubs'),
  saveHub: (input: HubInput) => invoke<HubProfile>('save_hub', { input }),
  deleteHub: (id: string) => invoke<void>('delete_hub', { id }),
  uploadHubDocument: (hubId: string, filePath: string) =>
    invoke<HubDocument>('upload_hub_document', { hubId, filePath }),
  deleteHubDocument: (docId: string) => invoke<void>('delete_hub_document', { docId }),
  searchHubDocuments: (hubId: string, query: string) =>
    invoke<[string, string][]>('search_hub_documents', { hubId, query }),
  listHubRuns: (hubId: string) => invoke<HubRunRecord[]>('list_hub_runs', { hubId }),
  runHubPrompt: (hubId: string, prompt: string) =>
    invoke<{ content: string; agents: string[]; citations: string[]; inputTokens: number; outputTokens: number }>(
      'run_hub_prompt',
      { hubId, prompt }
    ),

  // Memory
  listMemoryProfiles: () => invoke<MemoryProfile[]>('list_memory_profiles'),
  ensureMemoryProfile: (clientId: string, deviceId: string | null, label: string) =>
    invoke<MemoryProfile>('ensure_memory_profile', { clientId, deviceId, label }),
  updateMemoryProfile: (profileId: string, enabled: boolean, paused: boolean, retentionDays: number) =>
    invoke<MemoryProfile>('update_memory_profile', { profileId, enabled, paused, retentionDays }),
  listMemoryEntries: (profileId: string) => invoke<MemoryEntry[]>('list_memory_entries', { profileId }),
  addMemoryEntry: (
    profileId: string,
    category: string,
    content: string,
    sourceClient: string,
    confidenceStatus: 'confirmed' | 'inferred'
  ) => invoke<MemoryEntry>('add_memory_entry', { profileId, category, content, sourceClient, confidenceStatus }),
  updateMemoryEntry: (id: string, category: string, content: string, confidenceStatus: 'confirmed' | 'inferred') =>
    invoke<void>('update_memory_entry', { id, category, content, confidenceStatus }),
  deleteMemoryEntry: (id: string) => invoke<void>('delete_memory_entry', { id }),
  clearProfileMemory: (profileId: string) => invoke<void>('clear_profile_memory', { profileId }),
  listMemoryRetrievals: (profileId: string) => invoke<MemoryRetrievalLog[]>('list_memory_retrievals', { profileId }),
  exportProfileMemory: (profileId: string) => invoke<string>('export_profile_memory', { profileId }),
  importProfileMemory: (profileId: string, json: string) =>
    invoke<MemoryEntry[]>('import_profile_memory', { profileId, json }),

  // Chat Workspace
  listChatConversations: (mode: 'casual' | 'work', search?: string) =>
    invoke<ChatConversation[]>('list_chat_conversations', { mode, search: search || null }),
  createChatConversation: (
    mode: 'casual' | 'work',
    title?: string | null,
    projectId?: string | null,
    modelId?: string | null
  ) => invoke<ChatConversation>('create_chat_conversation', { mode, title: title ?? null, projectId: projectId ?? null, modelId: modelId ?? null }),
  updateChatConversation: (params: {
    id: string;
    title?: string;
    pinned?: boolean;
    projectId?: string | null;
    modelId?: string | null;
    activeAgentId?: string | null;
    activeHubId?: string | null;
    clearAgent?: boolean;
    clearHub?: boolean;
    thinkingLevel?: string;
  }) => invoke<ChatConversation>('update_chat_conversation', params),
  deleteChatConversation: (id: string) => invoke<void>('delete_chat_conversation', { id }),
  listChatMessages: (conversationId: string) =>
    invoke<ChatMessage[]>('list_chat_messages', { conversationId }),
  sendChatMessage: (
    conversationId: string,
    content: string,
    attachments: ChatAttachmentInput[],
    thinkingLevel: string,
    memoryProfileId?: string | null,
    accessLevel?: string | null,
    uncensored?: boolean
  ) =>
    invoke<ChatMessage>('send_chat_message', {
      conversationId,
      content,
      attachments,
      thinkingLevel,
      memoryProfileId: memoryProfileId ?? null,
      accessLevel: accessLevel ?? null,
      uncensored: uncensored ?? false,
    }),
  stopChatGeneration: (conversationId: string) =>
    invoke<void>('stop_chat_generation', { conversationId }),
  deleteChatMessagesAfter: (conversationId: string, messageId: string) =>
    invoke<void>('delete_chat_messages_after', { conversationId, messageId }),

  // Work Projects & Terminal
  listWorkProjects: () => invoke<WorkProject[]>('list_work_projects'),
  createOrOpenWorkProject: (
    name: string,
    rootPath: string,
    description: string,
    permissionMode: WorkProject['permissionMode']
  ) => invoke<WorkProject>('create_or_open_work_project', { name, rootPath, description, permissionMode }),
  updateWorkProjectPermission: (id: string, permissionMode: WorkProject['permissionMode']) =>
    invoke<WorkProject>('update_work_project_permission', { id, permissionMode }),
  listWorkProjectTree: (projectId: string) =>
    invoke<ProjectFileNode[]>('list_work_project_tree', { projectId }),
  readWorkProjectFile: (projectId: string, relativePath: string) =>
    invoke<string>('read_work_project_file', { projectId, relativePath }),
  searchWorkProjectFiles: (projectId: string, query: string) =>
    invoke<[string, number, string][]>('search_work_project_files', { projectId, query }),
  proposeWorkFileEdit: (
    projectId: string,
    conversationId: string,
    relativePath: string,
    operation: FileEditProposal['operation'],
    proposedContent: string | null
  ) =>
    invoke<FileEditProposal>('propose_work_file_edit', {
      projectId,
      conversationId,
      relativePath,
      operation,
      proposedContent,
    }),
  listWorkFileProposals: (projectId: string) =>
    invoke<FileEditProposal[]>('list_work_file_proposals', { projectId }),
  acceptWorkFileEdit: (proposalId: string) =>
    invoke<FileEditProposal>('accept_work_file_edit', { proposalId }),
  rejectWorkFileEdit: (proposalId: string) =>
    invoke<FileEditProposal>('reject_work_file_edit', { proposalId }),
  undoWorkFileEdit: (proposalId: string) =>
    invoke<FileEditProposal>('undo_work_file_edit', { proposalId }),
  runWorkTerminalCommand: (projectId: string, command: string, confirmed = false) =>
    invoke<TerminalRunResult>('run_work_terminal_command', { projectId, command, confirmed }),
  runApprovedTerminalCommand: (
    conversationId: string,
    projectId: string | null,
    command: string
  ) =>
    invoke<ChatMessage>('run_approved_terminal_command', {
      conversationId,
      projectId,
      command,
    }),

  // Embedded WebView2 Browser
  browserGetState: () => invoke<BrowserState>('browser_get_state'),
  browserOpen: (x: number, y: number, width: number, height: number, url?: string) =>
    invoke<BrowserState>('browser_open', { x, y, width, height, url: url ?? null }),
  browserSetBounds: (x: number, y: number, width: number, height: number, visible: boolean) =>
    invoke<void>('browser_set_bounds', { x, y, width, height, visible }),
  browserNavigate: (url: string) => invoke<BrowserState>('browser_navigate', { url }),
  browserBack: () => invoke<void>('browser_back'),
  browserForward: () => invoke<void>('browser_forward'),
  browserReload: () => invoke<void>('browser_reload'),
  browserHome: () => invoke<BrowserState>('browser_home'),
  browserSetControlMode: (mode: string) => invoke<BrowserState>('browser_set_control_mode', { mode }),
  browserInspectDom: () => invoke<BrowserDomSnapshot>('browser_inspect_dom'),
  browserPerformAction: (
    action: string,
    selector?: string,
    value?: string,
    confirmed = false
  ) =>
    invoke<string>('browser_perform_action', {
      action,
      selector: selector ?? null,
      value: value ?? null,
      confirmed,
    }),
  browserCaptureScreenshot: () => invoke<string>('browser_capture_screenshot'),
  listBrowserHistory: () => invoke<BrowserHistoryEntry[]>('list_browser_history'),
  browserNewTab: (url?: string) => invoke<BrowserState>('browser_new_tab', { url: url ?? null }),
  browserSwitchTab: (tabId: string) => invoke<BrowserState>('browser_switch_tab', { tabId }),
  browserCloseTab: (tabId: string) => invoke<BrowserState>('browser_close_tab', { tabId }),
  browserInspectAllTabs: () =>
    invoke<Array<[BrowserTabInfo, BrowserDomSnapshot]>>('browser_inspect_all_tabs'),

  // User Account Profile & Hugging Face Model Search/Download
  getUserProfile: () => invoke<UserAccountProfile | null>('get_user_profile'),
  saveUserProfile: (profile: UserAccountProfile) =>
    invoke<UserAccountProfile>('save_user_profile', { profile }),
  searchHuggingFaceModels: (query: string) =>
    invoke<HuggingFaceModelInfo[]>('search_huggingface_models', { query }),
  getDownloadDiskInfo: (destDir?: string | null) =>
    invoke<import('../types/atonix').DownloadDiskInfo>('get_download_disk_info', {
      destDir: destDir ?? null,
    }),
  getHfFileSize: (repoId: string, filename: string) =>
    invoke<number | null>('get_hf_file_size', { repoId, filename }),
  pauseHuggingFaceDownload: () =>
    invoke<void>('pause_huggingface_download'),
  cancelAndDeleteHfDownload: (repoId: string, filename: string, destDir?: string | null) =>
    invoke<void>('cancel_and_delete_hf_download', {
      repoId,
      filename,
      destDir: destDir ?? null,
    }),
  downloadHuggingFaceModel: (repoId: string, filename: string, destDir?: string | null) =>
    invoke<ModelProfile>('download_huggingface_model', {
      repoId,
      filename,
      destDir: destDir ?? null,
    }),
  checkForUpdates: () =>
    invoke<{
      currentVersion: string;
      latestVersion: string;
      updateAvailable: boolean;
      releaseDate: string;
      notes: string;
      downloadUrl: string;
      fileName: string;
      htmlUrl: string;
    }>('check_for_updates'),
  downloadAndInstallUpdate: (downloadUrl: string, fileName: string) =>
    invoke<string>('download_and_install_update', { downloadUrl, fileName }),
};
