export type NavTab = 'home' | 'chat' | 'models' | 'agents' | 'hub' | 'memory' | 'devices' | 'api' | 'settings' | 'monitor';

export interface ModelProfile {
  id: string;
  filePath: string;
  fileName: string;
  fileHash: string;
  fileSizeBytes: number;
  displayName: string;
  logoPath: string | null;
  description: string;
  category: string;
  tags: string[];
  architecture: string;
  quantization: string;
  parameterLabel: string;
  contextLength: number;
  defaultContextWindow: number;
  defaultGpuLayers: number;
  defaultThreads: number;
  defaultTemperature: number;
  defaultTopP: number;
  defaultMaxTokens: number;
  isDefault: boolean;
  modelKind?: 'text_to_text' | 'img_to_text' | 'txt_to_image' | string;
  pairedImageModelId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type BackendStatusState = 'stopped' | 'loading' | 'running' | 'error';

export interface BackendState {
  status: BackendStatusState;
  activeModelId: string | null;
  activeModelName: string | null;
  activePairedModelName?: string | null;
  llamaPort: number;
  loadProgress: number;
  loadMessage: string;
  lastError: string | null;
  tokensPerSec: number | null;
  responseTimeMs: number | null;
  vramUsedMb: number | null;
  contextUsedTokens: number | null;
  contextTotalTokens: number | null;
  activeRequests: number;
  gpuOffloadedLayers: number | null;
  cpuOffloadedLayers: number | null;
  pid: number | null;
}

export interface ConnectedDevice {
  id: string;
  clientId: string;
  name: string;
  deviceModelNumber: string;
  deviceType: 'Client' | 'Extension' | 'Local App' | 'MCP' | 'Custom HTTP';
  endpoint: string;
  ipAddress: string;
  activeAiModel: string;
  status: 'connected' | 'disconnected' | 'unreachable' | 'blocked';
  authStatus: 'authenticated' | 'none' | 'invalid';
  hasSecret: boolean;
  firstConnected: string | null;
  lastActive: string | null;
  lastChecked: string | null;
  latencyMs: number | null;
  requestCount: number;
  tokenCount: number;
  blocked: boolean;
}

export interface ApiKeyInfo {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
}

export interface ApiServerStatus {
  running: boolean;
  host: string;
  port: number;
  allowExternal: boolean;
  activeConnections: number;
  lastError: string | null;
}

export interface TokenStats {
  sessionInputTokens: number;
  sessionOutputTokens: number;
  sessionTotalTokens: number;
  sessionRequests: number;
  sessionFailedRequests: number;
  avgResponseMs: number | null;
  dailyTokensUsed: number;
  lifetimeInputTokens: number;
  lifetimeOutputTokens: number;
  lifetimeTotalTokens: number;
  lifetimeRequests: number;
  lastTokensPerSec: number | null;
  lastPromptPerSec: number | null;
  lastTtftMs: number | null;
}

export interface RequestLogEntry {
  id: string;
  timestamp: string;
  endpoint: string;
  model: string;
  statusCode: number;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  tokensPerSec: number | null;
  success: boolean;
  clientIp: string;
  errorMessage: string | null;
}

export interface MetricValue {
  value: number | null;
  unit: string;
  source: string;
}

export interface HardwareTelemetry {
  timestamp: string;
  gpuName: string;
  gpuProviderStatus: string;
  gpuUtilization: MetricValue;
  gpuPowerWatts: MetricValue;
  gpuCoreClockMhz: MetricValue;
  gpuMemClockMhz: MetricValue;
  gpuMemoryUtilization: MetricValue;
  vramUsedMb: MetricValue;
  vramTotalMb: MetricValue;
  gpuTempC: MetricValue;
  gpuHotspotTempC: MetricValue;
  gpuFanRpm: MetricValue;
  cpuName: string;
  cpuUtilization: MetricValue;
  cpuClockMhz: MetricValue;
  cpuTempC: MetricValue;
  ramTotalMb: MetricValue;
  ramUsedMb: MetricValue;
  ramAvailableMb: MetricValue;
  modelRamMb: MetricValue;
  modelVramMb: MetricValue;
  rtssConnected: boolean;
  adlConnected: boolean;
  nvmlConnected: boolean;
}

export interface AppSettings {
  startWithWindows: boolean;
  minimizeToTray: boolean;
  defaultModelDir: string;
  defaultModelId: string | null;
  theme: 'light' | 'dark';
  density: 'comfortable' | 'compact';
  animationsEnabled: boolean;
  accentColor: string;
  showTelemetryStrip: boolean;
  autoLoadDefaultModel: boolean;
  autoStartApi: boolean;
  autoTrackDevices: boolean;
  notifications: boolean;
  defaultContextWindow: number;
  defaultGpuLayers: number;
  defaultThreads: number;
  defaultTemperature: number;
  defaultTopP: number;
  defaultTopK: number;
  defaultRepeatPenalty: number;
  defaultSystemPrompt: string;
  defaultMaxTokens: number;
  llamaExecutablePath: string;
  sdExecutablePath?: string;
  sdVaePath?: string;
  sdClipLPath?: string;
  sdT5xxlPath?: string;
  extraBackendArgs: string;
  apiHost: string;
  apiPort: number;
  apiAllowExternal: boolean;
  hardwareAcceleration: 'auto' | 'vulkan' | 'cpu';
  gpuDeviceIndex: number;
  requestTimeoutSec: number;
  useMmap: boolean;
  useMlock: boolean;
  flashAttention: boolean;
  batchSize: number;
  ubatchSize: number;
  parallelSlots: number;
  kvCacheType: string;
  kvOffloadToGpu?: boolean;
  kvUnified?: boolean;
  vramFitMode?: boolean;
  mmprojOffloadToGpu?: boolean;
  ramOffloadLimitMb?: number;
  maxVramShareMb?: number;
  maxInputTokensLimit: number;
  maxOutputTokensLimit: number;
  dailyTokenLimit: number;
  sessionTokenLimit: number;
  telemetryProvider: 'auto' | 'adl' | 'nvml' | 'dxgi' | 'rtss';
  telemetryIntervalMs: number;
  onboardingCompleted?: boolean;
}

export interface McpToolInfo {
  name: string;
  description: string;
}

export interface McpServerConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  enabled: boolean;
  status: 'stopped' | 'running' | 'error';
  tools: string[];
  toolDetails?: McpToolInfo[];
  lastError: string | null;
}

export interface AgentMcpAssociation {
  mcpServerId: string;
  enabled: boolean;
  requireConfirmation: boolean;
  allowedTools: string[];
}

export interface AgentProfile {
  id: string;
  name: string;
  logoPath: string | null;
  description: string;
  category: string;
  workInstructions: string;
  skillsMd: string;
  rulePreset: string;
  customRules: string;
  enabled: boolean;
  status: 'idle' | 'initializing' | 'running' | 'waiting_for_tool' | 'completed' | 'failed';
  mcpAssociations: AgentMcpAssociation[];
  createdAt: string;
  lastUsed: string | null;
}

export interface AgentInput {
  id?: string;
  name: string;
  logoPath: string | null;
  description: string;
  category: string;
  workInstructions: string;
  skillsMd: string;
  rulePreset: string;
  customRules: string;
  enabled: boolean;
  mcpAssociations: AgentMcpAssociation[];
}

export interface AgentExecutionLog {
  id: string;
  agentId: string;
  timestamp: string;
  status: string;
  summary: string;
  output: string;
  toolsUsed: string[];
  durationMs: number;
}

export interface HubAgentLink {
  agentId: string;
  roleName: string;
  execOrder: number;
  enabled: boolean;
}

export interface HubDocument {
  id: string;
  hubId: string;
  fileName: string;
  fileType: string;
  filePath: string;
  fileSize: number;
  status: string;
  chunkCount: number;
  previewText: string;
  createdAt: string;
}

export interface HubProfile {
  id: string;
  hubModelId: string;
  name: string;
  logoPath: string | null;
  description: string;
  baseModelId: string;
  executionMode: 'sequential' | 'parallel' | 'specialist_handoff';
  rulePreset: string;
  customRules: string;
  thinkingLevel: 'low' | 'medium' | 'high' | 'maximum';
  agents: HubAgentLink[];
  documents: HubDocument[];
  createdAt: string;
  updatedAt: string;
}

export interface HubInput {
  id?: string;
  name: string;
  logoPath: string | null;
  description: string;
  baseModelId: string;
  executionMode: 'sequential' | 'parallel' | 'specialist_handoff';
  rulePreset: string;
  customRules: string;
  thinkingLevel: 'low' | 'medium' | 'high' | 'maximum';
  agents: HubAgentLink[];
}

export interface HubRunRecord {
  id: string;
  hubId: string;
  timestamp: string;
  promptPreview: string;
  participatingAgents: string[];
  citations: string[];
  durationMs: number;
  tokensUsed: number;
}

export interface MemoryProfile {
  id: string;
  deviceId: string | null;
  label: string;
  enabled: boolean;
  paused: boolean;
  retentionDays: number;
  entryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryEntry {
  id: string;
  profileId: string;
  category: string;
  content: string;
  sourceClient: string;
  confidenceStatus: 'confirmed' | 'inferred';
  createdAt: string;
  updatedAt: string;
  lastUsed: string | null;
  expiresAt: string | null;
}

export interface MemoryRetrievalLog {
  id: string;
  profileId: string;
  modelId: string;
  queryPreview: string;
  entriesUsed: number;
  timestamp: string;
}

export interface DiagnosticEntry {
  id: string;
  timestamp: string;
  severity: 'INFO' | 'WARN' | 'ERROR';
  component: string;
  message: string;
}

export interface InferenceStreamEvent {
  requestId: string;
  delta: string;
  done: boolean;
  inputTokens: number;
  outputTokens: number;
  tokensPerSec: number | null;
  ttftMs: number | null;
  latencyMs: number;
  error: string | null;
}

// --- CHAT, WORKSPACE & BROWSER ---

export interface ChatAttachment {
  id: string;
  messageId: string;
  fileName: string;
  filePath: string | null;
  fileType: string;
  mimeType: string;
  fileSize: number;
  isImage: boolean;
  previewDataUrl: string | null;
  extractedText: string | null;
}

export interface ChatAttachmentInput {
  fileName: string;
  filePath: string | null;
  mimeType: string;
  fileSize: number;
  isImage: boolean;
  base64Data: string | null;
}

export type ThinkingLevel = 'off' | 'low' | 'medium' | 'high' | 'maximum';

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  modelId: string | null;
  agentId: string | null;
  hubId: string | null;
  thinkingLevel: ThinkingLevel | string;
  thinkingSummary: string | null;
  status: 'preparing' | 'thinking' | 'generating' | 'waiting_for_tool' | 'completed' | 'failed' | 'stopped';
  inputTokens: number;
  outputTokens: number;
  tokensPerSec: number | null;
  latencyMs: number | null;
  attachments: ChatAttachment[];
  createdAt: string;
}

export interface ChatConversation {
  id: string;
  mode: 'casual' | 'work';
  title: string;
  pinned: boolean;
  projectId: string | null;
  modelId: string | null;
  activeAgentId: string | null;
  activeHubId: string | null;
  thinkingLevel: ThinkingLevel | string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkProject {
  id: string;
  name: string;
  rootPath: string;
  description: string;
  permissionMode: 'ask_before_edit' | 'allow_project_edits' | 'review' | 'plan' | 'admin' | 'read_only';
  createdAt: string;
  updatedAt: string;
}

export interface ProjectFileNode {
  name: string;
  relativePath: string;
  isDir: boolean;
  sizeBytes: number;
  children: ProjectFileNode[];
}

export interface FileEditProposal {
  id: string;
  projectId: string;
  conversationId: string;
  relativePath: string;
  operation: 'edit' | 'create' | 'delete' | 'rename';
  originalContent: string | null;
  proposedContent: string | null;
  diffText: string;
  status: 'pending' | 'accepted' | 'rejected' | 'reverted';
  createdAt: string;
}

export interface TerminalRunResult {
  runId: string;
  command: string;
  cwd: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface BrowserTabInfo {
  id: string;
  label: string;
  url: string;
  title: string;
  loading: boolean;
}

export interface BrowserState {
  open: boolean;
  url: string;
  title: string;
  loading: boolean;
  controlMode: 'ready' | 'navigating' | 'ai_controlling' | 'waiting_for_approval' | 'user_controlling' | 'error';
  pendingApprovalAction: string | null;
  lastError: string | null;
  profileDir: string;
  tabs?: BrowserTabInfo[];
  activeTabId?: string;
}

export interface BrowserHistoryEntry {
  id: string;
  url: string;
  title: string;
  visitedAt: string;
}

export interface BrowserDomSnapshot {
  url: string;
  title: string;
  visibleText: string;
  elements: Array<{ tag: string; role: string; text: string; href: string; selector: string }>;
}

export interface ChatStreamEvent {
  conversationId: string;
  messageId: string;
  status: string;
  delta: string;
  thinkingSummary: string | null;
  done: boolean;
  inputTokens: number;
  outputTokens: number;
  tokensPerSec: number | null;
  latencyMs: number;
  error: string | null;
}

export interface TerminalPermissionRequest {
  id: string;
  conversationId: string;
  projectId: string | null;
  command: string;
  cwd: string;
  isRisky: boolean;
}

export interface AskUserQuestionEvent {
  id: string;
  conversationId: string;
  question: string;
  options: string[];
}

export interface AskFormQuestion {
  id: string;
  question: string;
  fieldType: 'radio' | 'date' | 'text';
  options: string[];
  defaultValue?: string | null;
}

export interface AskFormQuestionEvent {
  id: string;
  conversationId: string;
  questions: AskFormQuestion[];
}

export interface UserAccountProfile {
  id: string;
  name: string;
  avatarDataUrl: string | null;
  dateOfBirth: string;
  nation: string;
  state: string;
  languages: string;
  occupation: string;
  timezone: string;
  bio: string;
  responseStyle: string;
  updatedAt: string;
}

export interface HuggingFaceFileInfo {
  rfilename: string;
  size: number | null;
}

export interface HuggingFaceModelInfo {
  id: string;
  author: string | null;
  downloads: number;
  likes: number;
  tags: string[];
  ggufFiles: HuggingFaceFileInfo[];
}

export interface HfDownloadProgressEvent {
  repoId: string;
  filename: string;
  downloadedBytes: number;
  totalBytes: number | null;
  done: boolean;
  paused?: boolean;
  error: string | null;
  savedPath: string | null;
}

export interface DownloadDiskInfo {
  availableBytes: number;
  totalBytes: number;
  targetDir: string;
}
