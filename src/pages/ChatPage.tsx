import React, { useEffect, useMemo, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import {
  Bot,
  Check,
  Copy,
  Edit3,
  FileText,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Layers,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/tauriClient';
import { AtonixLogoLoader, ChatEmptyState } from '../components/AtonixLogoLoader';
import { BrowserArtifactPanel } from '../components/BrowserArtifactPanel';
import { MarkdownView } from '../components/MarkdownView';
import { WorkProjectDrawer } from '../components/WorkProjectDrawer';
import type {
  AgentProfile,
  AskFormQuestionEvent,
  AskUserQuestionEvent,
  BackendState,
  BrowserState,
  ChatAttachmentInput,
  ChatConversation,
  ChatMessage,
  ChatStreamEvent,
  HubProfile,
  MemoryProfile,
  ModelProfile,
  TerminalPermissionRequest,
  ThinkingLevel,
  WorkProject,
} from '../types/atonix';

interface ChatPageProps {
  isActiveTab: boolean;
  models: ModelProfile[];
  agents: AgentProfile[];
  hubs: HubProfile[];
  memoryProfiles: MemoryProfile[];
  backend: BackendState;
  onLoadModel: (modelId: string) => Promise<void>;
  onNotify: (msg: string, kind?: 'success' | 'error') => void;
}

const THINKING_LEVELS: { id: ThinkingLevel; label: string; bars: number }[] = [
  { id: 'off', label: 'Off', bars: 0 },
  { id: 'low', label: 'Low', bars: 1 },
  { id: 'medium', label: 'Medium', bars: 2 },
  { id: 'high', label: 'High', bars: 3 },
  { id: 'maximum', label: 'Maximum', bars: 4 },
];

const SLASH_COMMANDS = [
  { cmd: '/agents', desc: 'Select and invoke a custom ATONIX Agent in this chat' },
  { cmd: '/hub', desc: 'Select a multi-agent Hub virtual model for this chat' },
  { cmd: '/browser', desc: 'Open the embedded WebView2 Browser Artifact panel' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ChatPage: React.FC<ChatPageProps> = ({
  isActiveTab,
  models,
  agents,
  hubs,
  memoryProfiles,
  backend,
  onLoadModel,
  onNotify,
}) => {
  const [mode, setMode] = useState<'casual' | 'work'>('casual');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [casualSearch, setCasualSearch] = useState('');
  const [workSearch, setWorkSearch] = useState('');
  const [casualConversations, setCasualConversations] = useState<ChatConversation[]>([]);
  const [workConversations, setWorkConversations] = useState<ChatConversation[]>([]);
  const [activeCasualId, setActiveCasualId] = useState<string | null>(null);
  const [activeWorkId, setActiveWorkId] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sending, setSending] = useState(false);
  const [streamStatus, setStreamStatus] = useState<string>('');
  const [switchingModel, setSwitchingModel] = useState(false);

  // Work projects
  const [projects, setProjects] = useState<WorkProject[]>([]);
  const [activeProject, setActiveProject] = useState<WorkProject | null>(null);
  const [showWorkPanel, setShowWorkPanel] = useState(false);

  // Composer state
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachmentInput[]>([]);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>('off');
  const [workAccessLevel, setWorkAccessLevel] = useState<WorkProject['permissionMode']>('ask_before_edit');
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(null);
  const memoryInitDoneRef = useRef(false);

  // Slash commands & pickers
  const [slashIndex, setSlashIndex] = useState(0);
  const [showAgentPicker, setShowAgentPicker] = useState(false);
  const [showHubPicker, setShowHubPicker] = useState(false);

  // Context menu / Rename / Delete modals
  const [menuConvId, setMenuConvId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<ChatConversation | null>(null);
  const [renameText, setRenameText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ChatConversation | null>(null);
  const [pendingCmdQueue, setPendingCmdQueue] = useState<TerminalPermissionRequest[]>([]);
  const [askQuestion, setAskQuestion] = useState<AskUserQuestionEvent | null>(null);
  const [askReplyText, setAskReplyText] = useState('');
  const [askForm, setAskForm] = useState<AskFormQuestionEvent | null>(null);
  const [askFormValues, setAskFormValues] = useState<Record<string, string>>({});
  const [uncensored, setUncensored] = useState(false);

  // Browser artifact
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserWidth, setBrowserWidth] = useState(460);
  const [browserState, setBrowserState] = useState<BrowserState>({
    open: false,
    url: 'https://duckduckgo.com',
    title: 'ATONIX Browser',
    loading: false,
    controlMode: 'ready',
    pendingApprovalAction: null,
    lastError: null,
    profileDir: '',
  });

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const conversations = mode === 'casual' ? casualConversations : workConversations;
  const activeConvId = mode === 'casual' ? activeCasualId : activeWorkId;
  const setActiveConvId = mode === 'casual' ? setActiveCasualId : setActiveWorkId;
  const searchTerm = mode === 'casual' ? casualSearch : workSearch;
  const setSearchTerm = mode === 'casual' ? setCasualSearch : setWorkSearch;

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) ?? null,
    [conversations, activeConvId]
  );

  const pinnedList = useMemo(() => conversations.filter((c) => c.pinned), [conversations]);
  const recentList = useMemo(() => conversations.filter((c) => !c.pinned), [conversations]);

  const loadConversationsForMode = async (targetMode: 'casual' | 'work', q: string) => {
    try {
      const list = await api.listChatConversations(targetMode, q);
      if (targetMode === 'casual') setCasualConversations(list);
      else setWorkConversations(list);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const loadProjects = async () => {
    try {
      const list = await api.listWorkProjects();
      setProjects(list);
      if (!activeProject && list.length > 0) {
        setActiveProject(list[0]);
      }
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  useEffect(() => {
    void loadConversationsForMode('casual', casualSearch);
  }, [casualSearch]);

  useEffect(() => {
    void loadConversationsForMode('work', workSearch);
  }, [workSearch]);

  useEffect(() => {
    void loadProjects();
    void api.browserGetState().then(setBrowserState).catch(() => {});

    const unlistenStream = listen<ChatStreamEvent>('chat-stream', (ev) => {
      const p = ev.payload;
      setStreamStatus(p.status);
      setMessages((prev) => {
        const hasExact = prev.some((m) => m.id === p.messageId);
        return prev.map((m) => {
          const isMatch = hasExact
            ? m.id === p.messageId
            : m.id.startsWith('opt-asst-') && m.conversationId === p.conversationId;
          if (!isMatch) return m;
          return {
            ...m,
            id: p.messageId,
            content: p.done && p.delta && !m.content ? p.delta : m.content + (p.done ? '' : p.delta),
            status: p.status as ChatMessage['status'],
            thinkingSummary: p.thinkingSummary ?? m.thinkingSummary,
            inputTokens: p.inputTokens || m.inputTokens,
            outputTokens: p.outputTokens || m.outputTokens,
            tokensPerSec: p.tokensPerSec ?? m.tokensPerSec,
            latencyMs: p.latencyMs || m.latencyMs,
          };
        });
      });
      if (p.done) {
        setSending(false);
        setStreamStatus('');
      }
    });

    const unlistenBrowser = listen<BrowserState>('browser-state', (ev) => {
      setBrowserState(ev.payload);
    });

    const unlistenBrowserOpenReq = listen<{ url: string }>('browser-open-request', (ev) => {
      const targetUrl = ev.payload?.url;
      if (targetUrl) {
        setBrowserState((prev) => ({ ...prev, url: targetUrl }));
      }
      setBrowserOpen(true);
    });

    const unlistenTermPerm = listen<TerminalPermissionRequest>('terminal-permission-request', (ev) => {
      setPendingCmdQueue((prev) => [...prev, ev.payload]);
    });

    const unlistenAskUser = listen<AskUserQuestionEvent>('ask-user-question', (ev) => {
      setAskQuestion(ev.payload);
    });

    const unlistenAskForm = listen<AskFormQuestionEvent>('ask-form-question', (ev) => {
      const initVals: Record<string, string> = {};
      for (const q of ev.payload.questions || []) {
        initVals[q.id] = q.defaultValue || q.options?.[0] || '';
      }
      setAskFormValues(initVals);
      setAskForm(ev.payload);
    });

    const unlistenToolMsg = listen<ChatMessage>('chat-tool-message', (ev) => {
      setMessages((prev) => [...prev, ev.payload]);
    });

    return () => {
      unlistenStream.then((u) => u());
      unlistenBrowser.then((u) => u());
      unlistenBrowserOpenReq.then((u) => u());
      unlistenTermPerm.then((u) => u());
      unlistenAskUser.then((u) => u());
      unlistenAskForm.then((u) => u());
      unlistenToolMsg.then((u) => u());
    };
  }, []);

  useEffect(() => {
    if (!memoryInitDoneRef.current && memoryProfiles.length > 0) {
      memoryInitDoneRef.current = true;
      const activeProf = memoryProfiles.find((m) => m.enabled && !m.paused);
      if (activeProf) setSelectedMemoryId(activeProf.id);
    }
  }, [memoryProfiles]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    setLoadingHistory(true);
    void api
      .listChatMessages(activeConvId)
      .then((msgs) => {
        setMessages(msgs);
        const conv = conversations.find((c) => c.id === activeConvId);
        if (conv) {
          setThinkingLevel((conv.thinkingLevel as ThinkingLevel) || 'off');
          if (mode === 'work' && conv.projectId) {
            const proj = projects.find((p) => p.id === conv.projectId);
            if (proj) setActiveProject(proj);
          }
        }
      })
      .catch((err) => onNotify(String(err), 'error'))
      .finally(() => setLoadingHistory(false));
  }, [activeConvId, mode]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: sending ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [messages, streamStatus, sending]);

  // Slash command matching
  const slashMatches = useMemo(() => {
    if (!input.startsWith('/')) return [];
    const firstWord = input.split(/\s+/)[0].toLowerCase();
    if (input.includes(' ') && firstWord !== '/agents' && firstWord !== '/hub') return [];
    return SLASH_COMMANDS.filter((c) => c.cmd.startsWith(firstWord));
  }, [input]);

  useEffect(() => {
    const closeMenus = () => {
      setMenuConvId(null);
      setPlusMenuOpen(false);
    };
    window.addEventListener('click', closeMenus);
    return () => window.removeEventListener('click', closeMenus);
  }, []);

  useEffect(() => {
    if (activeProject) {
      setWorkAccessLevel(activeProject.permissionMode);
    }
  }, [activeProject]);

  const handleNewChat = async () => {
    try {
      const created = await api.createChatConversation(
        mode,
        mode === 'work' ? 'New Work Chat' : 'New Chat',
        mode === 'work' ? activeProject?.id ?? null : null,
        backend.activeModelId ?? null
      );
      await loadConversationsForMode(mode, searchTerm);
      setActiveConvId(created.id);
      setMessages([]);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const ensureActiveConversation = async (): Promise<string | null> => {
    if (activeConvId) return activeConvId;
    const created = await api.createChatConversation(
      mode,
      mode === 'work' ? 'New Work Chat' : 'New Chat',
      mode === 'work' ? activeProject?.id ?? null : null,
      backend.activeModelId ?? null
    );
    await loadConversationsForMode(mode, searchTerm);
    setActiveConvId(created.id);
    return created.id;
  };

  const handleSlashSelect = async (cmd: string) => {
    setInput('');
    if (cmd === '/browser') {
      setBrowserOpen(true);
      return;
    }
    if (cmd === '/agents') {
      setShowAgentPicker(true);
      return;
    }
    if (cmd === '/hub') {
      setShowHubPicker(true);
      return;
    }
  };

  const handleSelectAgent = async (agent: AgentProfile) => {
    setShowAgentPicker(false);
    const cid = await ensureActiveConversation();
    if (!cid) return;
    await api.updateChatConversation({ id: cid, activeAgentId: agent.id, clearHub: true });
    await loadConversationsForMode(mode, searchTerm);
    onNotify(`Agent "${agent.name}" active in this chat`);
  };

  const handleSelectHub = async (hub: HubProfile) => {
    setShowHubPicker(false);
    const cid = await ensureActiveConversation();
    if (!cid) return;
    await api.updateChatConversation({ id: cid, activeHubId: hub.id, clearAgent: true });
    await loadConversationsForMode(mode, searchTerm);
    onNotify(`Hub "${hub.name}" (${hub.hubModelId}) active in this chat`);
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed && attachments.length === 0) return;

    // Handle typed slash command execution directly
    if (trimmed === '/browser') {
      setInput('');
      setBrowserOpen(true);
      return;
    }
    if (trimmed.startsWith('/agents')) {
      const arg = trimmed.slice(7).trim().toLowerCase();
      setInput('');
      if (arg) {
        const matched = agents.find((a) => a.name.toLowerCase().includes(arg));
        if (matched) {
          await handleSelectAgent(matched);
          return;
        }
      }
      setShowAgentPicker(true);
      return;
    }
    if (trimmed.startsWith('/hub')) {
      const arg = trimmed.slice(4).trim().toLowerCase();
      setInput('');
      if (arg) {
        const matched = hubs.find((h) => h.name.toLowerCase().includes(arg));
        if (matched) {
          await handleSelectHub(matched);
          return;
        }
      }
      setShowHubPicker(true);
      return;
    }

    const cid = await ensureActiveConversation();
    if (!cid) return;

    const outgoingText = trimmed;
    const outgoingAtts = [...attachments];
    const nowIso = new Date().toISOString();
    const optUserId = `opt-user-${Date.now()}`;
    const optAsstId = `opt-asst-${Date.now()}`;

    setInput('');
    setAttachments([]);
    setAskQuestion(null);
    setAskReplyText('');
    setSending(true);
    setStreamStatus('preparing');

    setMessages((prev) => [
      ...prev,
      {
        id: optUserId,
        conversationId: cid,
        role: 'user',
        content: outgoingText,
        modelId: backend.activeModelId,
        agentId: activeConversation?.activeAgentId ?? null,
        hubId: activeConversation?.activeHubId ?? null,
        thinkingLevel,
        thinkingSummary: null,
        status: 'completed',
        inputTokens: 0,
        outputTokens: 0,
        tokensPerSec: null,
        latencyMs: null,
        attachments: outgoingAtts.map((a, idx) => ({
          id: `opt-att-${idx}`,
          messageId: optUserId,
          fileName: a.fileName,
          filePath: a.filePath,
          fileType: a.fileName.split('.').pop() || '',
          mimeType: a.mimeType,
          fileSize: a.fileSize,
          isImage: a.isImage,
          previewDataUrl: a.isImage && a.base64Data ? a.base64Data : null,
          extractedText: null,
        })),
        createdAt: nowIso,
      },
      {
        id: optAsstId,
        conversationId: cid,
        role: 'assistant',
        content: '',
        modelId: backend.activeModelId,
        agentId: activeConversation?.activeAgentId ?? null,
        hubId: activeConversation?.activeHubId ?? null,
        thinkingLevel,
        thinkingSummary: null,
        status: 'preparing',
        inputTokens: 0,
        outputTokens: 0,
        tokensPerSec: null,
        latencyMs: null,
        attachments: [],
        createdAt: nowIso,
      },
    ]);

    try {
      await api.sendChatMessage(
        cid,
        outgoingText,
        outgoingAtts,
        thinkingLevel,
        selectedMemoryId,
        mode === 'work' ? workAccessLevel : 'ask_before_edit',
        uncensored
      );
      const updatedMsgs = await api.listChatMessages(cid);
      setMessages(updatedMsgs);
      await loadConversationsForMode(mode, searchTerm);
    } catch (err) {
      onNotify(String(err), 'error');
      const updatedMsgs = await api.listChatMessages(cid).catch(() => []);
      setMessages(updatedMsgs);
    } finally {
      setSending(false);
      setStreamStatus('');
    }
  };

  const handleStop = async () => {
    if (!activeConvId) return;
    await api.stopChatGeneration(activeConvId);
    setSending(false);
    setStreamStatus('stopped');
  };

  const handleRegenerate = async (assistantMsgId: string) => {
    if (!activeConvId || sending) return;
    const idx = messages.findIndex((m) => m.id === assistantMsgId);
    if (idx <= 0) return;
    const prevUser = [...messages.slice(0, idx)].reverse().find((m) => m.role === 'user');
    if (!prevUser) return;
    await api.deleteChatMessagesAfter(activeConvId, prevUser.id);
    setMessages(await api.listChatMessages(activeConvId));
    setInput(prevUser.content);
    textareaRef.current?.focus();
  };

  const handleEditAndResend = async (userMsg: ChatMessage) => {
    if (!activeConvId || sending) return;
    await api.deleteChatMessagesAfter(activeConvId, userMsg.id);
    setMessages(await api.listChatMessages(activeConvId));
    setInput(userMsg.content);
    textareaRef.current?.focus();
  };

  const handlePickFiles = async (imagesOnly: boolean) => {
    setPlusMenuOpen(false);
    try {
      const selected = await open({
        multiple: true,
        title: imagesOnly ? 'Select Images or Videos' : 'Select Files',
        filters: imagesOnly
          ? [{ name: 'Images & Videos', extensions: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm', 'mov'] }]
          : [
              {
                name: 'Documents & Code',
                extensions: [
                  'pdf', 'docx', 'txt', 'md', 'csv', 'json',
                  'ts', 'tsx', 'js', 'jsx', 'py', 'rs', 'go', 'java', 'c', 'cpp', 'html', 'css',
                ],
              },
            ],
      });
      const paths = Array.isArray(selected) ? selected : selected ? [selected] : [];
      if (paths.length === 0) return;
      const newAtts: ChatAttachmentInput[] = paths.map((p) => {
        const name = p.split(/[\\/]/).pop() || 'file';
        const ext = (name.split('.').pop() || '').toLowerCase();
        return {
          fileName: name,
          filePath: p,
          mimeType: imagesOnly ? `image/${ext === 'jpg' ? 'jpeg' : ext}` : 'text/plain',
          fileSize: 1024,
          isImage: imagesOnly,
          base64Data: null,
        };
      });
      setAttachments((prev) => [...prev, ...newAtts]);
    } catch (err) {
      onNotify(String(err), 'error');
    }
  };

  const handleWebFileDropOrPaste = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const isImg = ['png', 'jpg', 'jpeg', 'webp'].includes(ext) || file.type.startsWith('image/');
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === 'string' ? reader.result : '';
        const b64 = res.includes(',') ? res.split(',')[1] : res;
        setAttachments((prev) => [
          ...prev,
          {
            fileName: file.name || `pasted.${ext || 'png'}`,
            filePath: null,
            mimeType: file.type || (isImg ? 'image/png' : 'text/plain'),
            fileSize: file.size,
            isImage: isImg,
            base64Data: isImg ? res : b64,
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handlePinToggle = async (conv: ChatConversation) => {
    setMenuConvId(null);
    await api.updateChatConversation({ id: conv.id, pinned: !conv.pinned });
    await loadConversationsForMode(mode, searchTerm);
  };

  const handleConfirmRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameText.trim()) return;
    await api.updateChatConversation({ id: renameTarget.id, title: renameText.trim() });
    setRenameTarget(null);
    await loadConversationsForMode(mode, searchTerm);
    onNotify('Conversation renamed');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    await api.deleteChatConversation(id);
    setDeleteTarget(null);
    if (activeConvId === id) {
      setActiveConvId(null);
      setMessages([]);
    }
    await loadConversationsForMode(mode, searchTerm);
    onNotify('Conversation deleted');
  };

  const activeAgentObj = activeConversation?.activeAgentId
    ? agents.find((a) => a.id === activeConversation.activeAgentId) ?? null
    : null;
  const activeHubObj = activeConversation?.activeHubId
    ? hubs.find((h) => h.id === activeConversation.activeHubId) ?? null
    : null;

  const isAnyLoading = loadingHistory || switchingModel || sending;
  const loadingText = switchingModel
    ? 'Switching model in llama.cpp...'
    : sending
    ? streamStatus === 'thinking'
      ? 'Thinking...'
      : streamStatus === 'waiting_for_tool'
      ? 'Running agent / tool...'
      : streamStatus === 'preparing'
      ? 'Preparing context...'
      : 'Generating response...'
    : loadingHistory
    ? 'Loading conversation...'
    : undefined;

  return (
    <div className="chat-workspace-shell">
      {/* Top Mode Segmented Control & Model/Browser Bar */}
      <div className="chat-top-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setSidebarOpen((v) => !v)}
            title={sidebarOpen ? 'Collapse Chat Sidebar' : 'Expand Chat Sidebar'}
          >
            {sidebarOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </button>

          <div className="mode-segmented-control" role="tablist" aria-label="Chat Mode">
            <div
              className="mode-segment-slider"
              style={{ transform: mode === 'work' ? 'translateX(100%)' : 'translateX(0%)' }}
            />
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'casual'}
              className={`mode-segment-btn ${mode === 'casual' ? 'active' : ''}`}
              onClick={() => setMode('casual')}
            >
              CASUAL
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'work'}
              className={`mode-segment-btn ${mode === 'work' ? 'active' : ''}`}
              onClick={() => setMode('work')}
            >
              WORK
            </button>
          </div>
        </div>

        <div className="chat-top-controls">
          <select
            className="inline-select"
            value={
              activeHubObj
                ? `hub:${activeHubObj.id}`
                : backend.activeModelId
                ? `model:${backend.activeModelId}`
                : ''
            }
            onChange={async (e) => {
              const val = e.target.value;
              if (val.startsWith('hub:')) {
                const h = hubs.find((x) => x.id === val.slice(4));
                if (h) await handleSelectHub(h);
              } else if (val.startsWith('model:')) {
                const mid = val.slice(6);
                setSwitchingModel(true);
                try {
                  if (activeConvId) {
                    await api.updateChatConversation({ id: activeConvId, modelId: mid, activeHubId: null });
                  }
                  if (backend.activeModelId !== mid || backend.status !== 'running') {
                    await onLoadModel(mid);
                  }
                } finally {
                  setSwitchingModel(false);
                }
              }
            }}
            title="Select GGUF Model or Virtual Hub"
          >
            <option value="" disabled>
              Select Model / Hub...
            </option>
            {models.length > 0 && (
              <optgroup label="GGUF Models">
                {models.map((m) => (
                  <option key={m.id} value={`model:${m.id}`}>
                    {m.displayName} {backend.activeModelId === m.id && backend.status === 'running' ? '(Loaded)' : ''}
                  </option>
                ))}
              </optgroup>
            )}
            {hubs.length > 0 && (
              <optgroup label="Virtual Hub Models">
                {hubs.map((h) => (
                  <option key={h.id} value={`hub:${h.id}`}>
                    {h.hubModelId} — {h.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          {memoryProfiles.length > 0 && (
            <select
              className="inline-select"
              value={selectedMemoryId || ''}
              onChange={(e) => setSelectedMemoryId(e.target.value || null)}
              title="Shared Memory Profile"
            >
              <option value="">Memory: Off</option>
              {memoryProfiles.map((mp) => (
                <option key={mp.id} value={mp.id}>
                  Memory: {mp.label}
                </option>
              ))}
            </select>
          )}

          <label className="uncensor-check-pill" title="Uncensor AI responses">
            <input
              type="checkbox"
              checked={uncensored}
              onChange={(e) => setUncensored(e.target.checked)}
            />
            <span>Uncensor</span>
          </label>

          {mode === 'work' && (
            <button
              type="button"
              className={`btn-secondary btn-xs ${showWorkPanel ? 'active-pill-btn' : ''}`}
              onClick={() => setShowWorkPanel((v) => !v)}
            >
              <FolderOpen size={13} /> {activeProject ? activeProject.name : 'Project'}
            </button>
          )}

          <button
            type="button"
            className={`btn-secondary btn-xs ${browserOpen ? 'active-pill-btn' : ''}`}
            onClick={() => setBrowserOpen((v) => !v)}
          >
            <Globe size={13} /> Browser
          </button>
        </div>
      </div>

      {/* Main 3-Column Workspace: Left Sidebar | Center Chat | Right Browser */}
      <div className="chat-main-columns">
        {/* LEFT SIDEBAR */}
        <aside className={`chat-sidebar ${sidebarOpen ? 'open' : 'collapsed'}`}>
          <div className="chat-sidebar-inner">
            <div className="chat-sidebar-actions">
              <button type="button" className="btn-primary sidebar-new-btn" onClick={handleNewChat}>
                <Plus size={14} /> {mode === 'work' ? 'New Work Chat' : 'New Chat'}
              </button>
              <label className="uncensor-check-pill" title="Uncensor AI responses">
            <input
              type="checkbox"
              checked={uncensored}
              onChange={(e) => setUncensored(e.target.checked)}
            />
            <span>Uncensor</span>
          </label>

          {mode === 'work' && (
                <button
                  type="button"
                  className="btn-secondary sidebar-new-btn"
                  onClick={() => setShowWorkPanel(true)}
                >
                  <FolderOpen size={14} /> Select Project
                </button>
              )}
            </div>

            <div className="sidebar-search-box">
              <Search size={13} className="search-icon" />
              <input
                type="text"
                className="text-input search-input"
                placeholder={mode === 'work' ? 'Search work chats & projects...' : 'Search casual chats...'}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              {searchTerm && (
                <button
                  type="button"
                  className="icon-btn sidebar-clear-search"
                  onClick={() => setSearchTerm('')}
                  title="Clear search"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <div className="sidebar-scroll-area">
              {pinnedList.length > 0 && (
                <div className="sidebar-section">
                  <div className="sidebar-section-label">PINNED</div>
                  {pinnedList.map((c) => (
                    <ConversationRow
                      key={c.id}
                      conv={c}
                      active={c.id === activeConvId}
                      menuOpen={menuConvId === c.id}
                      onSelect={() => setActiveConvId(c.id)}
                      onToggleMenu={() => setMenuConvId(menuConvId === c.id ? null : c.id)}
                      onPin={() => void handlePinToggle(c)}
                      onRename={() => {
                        setMenuConvId(null);
                        setRenameTarget(c);
                        setRenameText(c.title);
                      }}
                      onDelete={() => {
                        setMenuConvId(null);
                        setDeleteTarget(c);
                      }}
                    />
                  ))}
                </div>
              )}

              <div className="sidebar-section">
                <div className="sidebar-section-label">RECENT</div>
                {recentList.length === 0 ? (
                  <p className="sidebar-empty-hint">
                    {searchTerm ? 'No matching conversations.' : `No ${mode} chats yet.`}
                  </p>
                ) : (
                  recentList.map((c) => (
                    <ConversationRow
                      key={c.id}
                      conv={c}
                      active={c.id === activeConvId}
                      menuOpen={menuConvId === c.id}
                      onSelect={() => setActiveConvId(c.id)}
                      onToggleMenu={() => setMenuConvId(menuConvId === c.id ? null : c.id)}
                      onPin={() => void handlePinToggle(c)}
                      onRename={() => {
                        setMenuConvId(null);
                        setRenameTarget(c);
                        setRenameText(c.title);
                      }}
                      onDelete={() => {
                        setMenuConvId(null);
                        setDeleteTarget(c);
                      }}
                    />
                  ))
                )}
              </div>

              {mode === 'casual' ? (
                <>
                  <div className="sidebar-section">
                    <div className="sidebar-section-label">AGENTS</div>
                    {agents.length === 0 ? (
                      <p className="sidebar-empty-hint">No custom agents created.</p>
                    ) : (
                      agents.map((ag) => (
                        <button
                          key={ag.id}
                          type="button"
                          className={`sidebar-item-btn ${activeConversation?.activeAgentId === ag.id ? 'active' : ''}`}
                          onClick={() => void handleSelectAgent(ag)}
                        >
                          <Bot size={13} />
                          <span className="truncate-cell">{ag.name}</span>
                          <span className={`mini-status-dot status-${ag.status}`} />
                        </button>
                      ))
                    )}
                  </div>

                  <div className="sidebar-section">
                    <div className="sidebar-section-label">HUBS</div>
                    {hubs.length === 0 ? (
                      <p className="sidebar-empty-hint">No Hubs configured.</p>
                    ) : (
                      hubs.map((hb) => (
                        <button
                          key={hb.id}
                          type="button"
                          className={`sidebar-item-btn ${activeConversation?.activeHubId === hb.id ? 'active' : ''}`}
                          onClick={() => void handleSelectHub(hb)}
                        >
                          <Layers size={13} />
                          <span className="truncate-cell">{hb.name}</span>
                        </button>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div className="sidebar-section">
                  <div className="sidebar-section-label">ACTIVE PROJECT</div>
                  {activeProject ? (
                    <div className="sidebar-project-card" onClick={() => setShowWorkPanel(true)}>
                      <strong>{activeProject.name}</strong>
                      <small>{activeProject.rootPath}</small>
                    </div>
                  ) : (
                    <p className="sidebar-empty-hint">No project selected.</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* CENTER CONVERSATION & WORK WORKSPACE */}
        <section
          className="chat-center-col"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleWebFileDropOrPaste(e.dataTransfer.files);
          }}
        >
          {mode === 'work' && showWorkPanel && (
            <WorkProjectDrawer
              projects={projects}
              activeProject={activeProject}
              activeConversationId={activeConvId}
              defaultPermissionMode={workAccessLevel}
              onClose={() => setShowWorkPanel(false)}
              onSelectProject={async (proj) => {
                setActiveProject(proj);
                setShowWorkPanel(false);
                if (activeConvId) {
                  await api.updateChatConversation({ id: activeConvId, projectId: proj.id });
                  await loadConversationsForMode('work', workSearch);
                }
              }}
              onProjectsChanged={loadProjects}
              onNotify={onNotify}
              onInsertFileContext={(path, content) => {
                setInput((prev) => `${prev}\n[File: ${path}]\n\`\`\`\n${content.slice(0, 3500)}\n\`\`\``);
                textareaRef.current?.focus();
              }}
            />
          )}

          {/* Active Agent / Hub Pill Banner */}
          {(activeAgentObj || activeHubObj) && (
            <div className="active-orchestrator-banner">
              {activeAgentObj && (
                <span>
                  <Bot size={14} /> Active Agent: <strong>{activeAgentObj.name}</strong>
                </span>
              )}
              {activeHubObj && (
                <span>
                  <Layers size={14} /> Active Hub: <strong>{activeHubObj.name}</strong> ({activeHubObj.hubModelId})
                </span>
              )}
              <button
                type="button"
                className="btn-secondary btn-xs"
                onClick={async () => {
                  if (activeConvId) {
                    await api.updateChatConversation({
                      id: activeConvId,
                      clearAgent: true,
                      clearHub: true,
                    });
                    await loadConversationsForMode(mode, searchTerm);
                    onNotify('Cleared active Agent / Hub');
                  }
                }}
              >
                Clear
              </button>
            </div>
          )}

          {/* Conversation Messages or Empty State */}
          <div className="chat-messages-scroll">
            {messages.length === 0 ? (
              <ChatEmptyState
                mode={mode}
                loading={isAnyLoading}
                loadingLabel={loadingText}
                projectName={activeProject?.name}
              />
            ) : (
              <div className="chat-messages-list">
                {messages.map((m) => (
                  <div key={m.id} className={`chat-msg-row role-${m.role}`}>
                    <div className={`chat-bubble role-${m.role}`}>
                      {m.role === 'assistant' && m.thinkingSummary && (
                        <div className="msg-thinking-summary">{m.thinkingSummary}</div>
                      )}

                      {m.attachments.length > 0 && (
                        <div className="msg-attachments-row">
                          {m.attachments.map((att) =>
                            att.isImage && att.previewDataUrl ? (
                              <img
                                key={att.id}
                                src={att.previewDataUrl}
                                alt={att.fileName}
                                className="msg-image-preview"
                              />
                            ) : (
                              <span key={att.id} className="tag-chip">
                                <FileText size={12} /> {att.fileName}
                              </span>
                            )
                          )}
                        </div>
                      )}

                      {m.role === 'assistant' || m.role === 'tool' ? (
                        m.content ? (
                          <div>
                            <MarkdownView content={m.content} />
                            {m.status === 'generating' && <span className="chat-stream-cursor" />}
                          </div>
                        ) : (
                          <div className="msg-loading-inline">
                            <AtonixLogoLoader spinning size={18} label={loadingText || 'Working...'} />
                          </div>
                        )
                      ) : (
                        <div className="msg-user-text">{m.content}</div>
                      )}

                      <div className="msg-footer-meta">
                        <span>{new Date(m.createdAt).toLocaleTimeString()}</span>
                        {m.role === 'assistant' && m.outputTokens > 0 && (
                          <span>
                            {m.outputTokens} tok
                            {m.tokensPerSec ? ` · ${m.tokensPerSec.toFixed(1)} tok/s` : ''}
                          </span>
                        )}
                        <div className="msg-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Copy"
                            onClick={() => {
                              void navigator.clipboard.writeText(m.content);
                              onNotify('Copied to clipboard');
                            }}
                          >
                            <Copy size={12} />
                          </button>
                          {m.role === 'user' && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Edit & Resend"
                              onClick={() => void handleEditAndResend(m)}
                            >
                              <Edit3 size={12} />
                            </button>
                          )}
                          {m.role === 'assistant' && m.status !== 'generating' && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Regenerate"
                              onClick={() => void handleRegenerate(m.id)}
                            >
                              <RefreshCw size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* COMPOSER */}
          <div className="chat-composer-wrap">
            {isAnyLoading && (
              <div className="composer-status-strip">
                <AtonixLogoLoader spinning size={15} label={loadingText} />
              </div>
            )}

            {attachments.length > 0 && (
              <div className="composer-attachments-bar">
                {attachments.map((att, idx) => (
                  <div key={idx} className="attachment-chip">
                    {att.isImage && att.base64Data ? (
                      <img src={att.base64Data} alt={att.fileName} className="att-thumb" />
                    ) : (
                      <Paperclip size={12} />
                    )}
                    <span>{att.fileName}</span>
                    <small>{formatBytes(att.fileSize)}</small>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {askForm && (
              <form
                className="ask-form-card"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const cid = askForm.conversationId || (await ensureActiveConversation());
                  const summary = askForm.questions
                    .map((q) => `${q.question}: ${askFormValues[q.id] || 'N/A'}`)
                    .join('\n');
                  setAskForm(null);
                  if (!cid || !summary.trim()) return;
                  setSending(true);
                  setStreamStatus('preparing');
                  try {
                    await api.sendChatMessage(
                      cid,
                      summary,
                      [],
                      thinkingLevel,
                      selectedMemoryId,
                      mode === 'work' ? workAccessLevel : 'ask_before_edit',
                      uncensored
                    );
                    setMessages(await api.listChatMessages(cid));
                  } finally {
                    setSending(false);
                    setStreamStatus('');
                  }
                }}
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-lg)',
                  padding: 16,
                  marginBottom: 10,
                  display: 'grid',
                  gap: 14,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Quick Clarifications
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setAskForm(null)}
                    title="Dismiss form"
                  >
                    <X size={13} />
                  </button>
                </div>
                {askForm.questions.map((q) => (
                  <div key={q.id} style={{ display: 'grid', gap: 8 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                      {q.question}
                    </div>
                    {q.fieldType === 'date' ? (
                      <input
                        type="date"
                        className="input"
                        value={askFormValues[q.id] || ''}
                        onChange={(e) =>
                          setAskFormValues((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                      />
                    ) : q.fieldType === 'radio' && q.options.length > 0 ? (
                      <div style={{ display: 'grid', gap: 6 }}>
                        {q.options.map((opt) => {
                          const checked = (askFormValues[q.id] || '') === opt;
                          return (
                            <label
                              key={opt}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                cursor: 'pointer',
                                fontSize: 13.5,
                                color: 'var(--text-primary)',
                                padding: '4px 6px',
                                borderRadius: 'var(--radius-sm)',
                                backgroundColor: checked ? 'var(--bg-active-pill)' : 'transparent',
                              }}
                            >
                              <input
                                type="radio"
                                name={`ask-form-${q.id}`}
                                checked={checked}
                                onChange={() =>
                                  setAskFormValues((prev) => ({ ...prev, [q.id]: opt }))
                                }
                                style={{ accentColor: 'var(--accent)', width: 16, height: 16 }}
                              />
                              <span>{opt}</span>
                            </label>
                          );
                        })}
                      </div>
                    ) : (
                      <input
                        type="text"
                        className="input"
                        placeholder="Type your answer..."
                        value={askFormValues[q.id] || ''}
                        onChange={(e) =>
                          setAskFormValues((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                      />
                    )}
                  </div>
                ))}
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ width: '100%', justifyContent: 'center', borderRadius: 999, padding: '10px 16px', fontWeight: 700 }}
                >
                  Continue
                </button>
              </form>
            )}

            {askQuestion && (
              <div className="ask-user-card">
                <div className="ask-user-header">
                  <strong>{askQuestion.question}</strong>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => {
                      setAskQuestion(null);
                      setAskReplyText('');
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
                {askQuestion.options.length > 0 && (
                  <div className="ask-user-options">
                    {askQuestion.options.map((opt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className="btn-secondary btn-xs"
                        onClick={async () => {
                          const cid = askQuestion.conversationId || (await ensureActiveConversation());
                          setAskQuestion(null);
                          setAskReplyText('');
                          if (!cid) return;
                          setSending(true);
                          setStreamStatus('preparing');
                          try {
                            await api.sendChatMessage(
                              cid,
                              opt,
                              [],
                              thinkingLevel,
                              selectedMemoryId,
                              mode === 'work' ? workAccessLevel : 'ask_before_edit',
                              uncensored
                            );
                            setMessages(await api.listChatMessages(cid));
                          } finally {
                            setSending(false);
                            setStreamStatus('');
                          }
                        }}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                )}
                <form
                  className="ask-user-input-row"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const ans = askReplyText.trim();
                    if (!ans) return;
                    const cid = askQuestion.conversationId || (await ensureActiveConversation());
                    setAskQuestion(null);
                    setAskReplyText('');
                    if (!cid) return;
                    setSending(true);
                    setStreamStatus('preparing');
                    try {
                      await api.sendChatMessage(
                        cid,
                        ans,
                        [],
                        thinkingLevel,
                        selectedMemoryId,
                        mode === 'work' ? workAccessLevel : 'ask_before_edit',
                        uncensored
                      );
                      setMessages(await api.listChatMessages(cid));
                    } finally {
                      setSending(false);
                      setStreamStatus('');
                    }
                  }}
                >
                  <input
                    type="text"
                    className="text-input"
                    placeholder="Type your answer..."
                    value={askReplyText}
                    onChange={(e) => setAskReplyText(e.target.value)}
                  />
                  <button type="submit" className="btn-primary btn-xs" disabled={!askReplyText.trim()}>
                    Reply
                  </button>
                </form>
              </div>
            )}

            {/* Slash Command Autocomplete */}
            {slashMatches.length > 0 && (
              <div className="slash-dropdown">
                {slashMatches.map((sc, i) => (
                  <button
                    key={sc.cmd}
                    type="button"
                    className={`slash-item ${i === slashIndex ? 'active' : ''}`}
                    onClick={() => void handleSlashSelect(sc.cmd)}
                  >
                    <strong>{sc.cmd}</strong>
                    <span>{sc.desc}</span>
                  </button>
                ))}
              </div>
            )}

            {attachments.length > 0 && (
              <div className="composer-attachments-bar">
                {attachments.map((att, idx) => (
                  <div key={`${att.fileName}-${idx}`} className="composer-att-chip">
                    {att.isImage && att.base64Data ? (
                      <img src={att.base64Data} alt={att.fileName} className="composer-att-thumb" />
                    ) : (
                      <FileText size={18} style={{ flexShrink: 0, color: 'var(--accent)' }} />
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {att.fileName}
                      </div>
                      <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                        {att.isImage ? 'Image' : 'File'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Remove attachment"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="chat-composer-box">
              {/* LEFT: Plus (+) Attachment Button (ONLY Add Files & Add Images) */}
              <div className="composer-plus-wrap">
                <button
                  type="button"
                  className="composer-plus-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPlusMenuOpen((v) => !v);
                  }}
                  title="Attach Files or Images"
                  aria-label="Add attachment"
                >
                  <Plus size={18} />
                </button>
                {plusMenuOpen && (
                  <div className="composer-plus-menu" onMouseLeave={() => setPlusMenuOpen(false)}>
                    <button type="button" className="dropdown-item" onClick={() => void handlePickFiles(false)}>
                      <FileText size={14} /> Add Files
                    </button>
                    <button type="button" className="dropdown-item" onClick={() => void handlePickFiles(true)}>
                      <ImageIcon size={14} /> Add Images
                    </button>
                  </div>
                )}
              </div>

              {/* CENTER: Multiline Input */}
              <textarea
                ref={textareaRef}
                className="composer-textarea"
                rows={1}
                placeholder={
                  mode === 'work'
                    ? 'Ask about project files, propose edits, or type /agents, /hub, /browser...'
                    : 'Message ATONIX... (Type / for /agents, /hub, /browser)'
                }
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  setSlashIndex(0);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`;
                }}
                onPaste={(e) => {
                  if (e.clipboardData.files.length > 0) {
                    handleWebFileDropOrPaste(e.clipboardData.files);
                  }
                }}
                onKeyDown={(e) => {
                  if (slashMatches.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setSlashIndex((i) => (i + 1) % slashMatches.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
                      return;
                    }
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSlashSelect(slashMatches[slashIndex].cmd);
                      return;
                    }
                    if (e.key === 'Escape') {
                      setInput('');
                      return;
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (!sending) void handleSend();
                  }
                }}
              />

              {/* RIGHT: Work Access Level (Work Mode Only) + Thinking Effort Control + Green Send/Stop Button */}
              <div className="composer-right-controls">
                <label className="uncensor-check-pill" title="Uncensor AI responses">
            <input
              type="checkbox"
              checked={uncensored}
              onChange={(e) => setUncensored(e.target.checked)}
            />
            <span>Uncensor</span>
          </label>

          {mode === 'work' && (
                  <div className="thinking-control" title="Work Folder Access Level">
                    <Shield size={13} className="accent-icon" />
                    <select
                      className="thinking-select"
                      value={workAccessLevel}
                      onChange={async (e) => {
                        const nextMode = e.target.value as WorkProject['permissionMode'];
                        setWorkAccessLevel(nextMode);
                        const labelMap: Record<string, string> = {
                          ask_before_edit: 'Ask',
                          allow_project_edits: 'Write',
                          review: 'Review',
                          plan: 'Plan',
                          admin: 'Admin',
                          read_only: 'Plan',
                        };
                        if (!activeProject) {
                          onNotify(`Access Level set to ${labelMap[nextMode] || nextMode} (will apply when a project is opened)`);
                          return;
                        }
                        try {
                          const upd = await api.updateWorkProjectPermission(activeProject.id, nextMode);
                          setActiveProject(upd);
                          setProjects((prev) => prev.map((p) => (p.id === upd.id ? upd : p)));
                          onNotify(`Access Level set to ${labelMap[nextMode] || nextMode}`);
                        } catch (err) {
                          onNotify(String(err), 'error');
                        }
                      }}
                      aria-label="Work Access Level"
                    >
                      <option value="ask_before_edit">Ask</option>
                      <option value="allow_project_edits">Write</option>
                      <option value="review">Review</option>
                      <option value="plan">Plan</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                )}

                <div className="thinking-control" title="Thinking / Reasoning Effort">
                  <div className="thinking-meter" aria-hidden="true">
                    {[1, 2, 3, 4].map((bar) => {
                      const activeBars = THINKING_LEVELS.find((t) => t.id === thinkingLevel)?.bars ?? 0;
                      return (
                        <span
                          key={bar}
                          className={`meter-bar ${bar <= activeBars ? 'on' : ''}`}
                          style={{ height: 4 + bar * 2 }}
                        />
                      );
                    })}
                  </div>
                  <select
                    className="thinking-select"
                    value={thinkingLevel}
                    onChange={(e) => setThinkingLevel(e.target.value as ThinkingLevel)}
                    aria-label="Thinking effort"
                  >
                    {THINKING_LEVELS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                {sending ? (
                  <button
                    type="button"
                    className="composer-send-btn stopping"
                    onClick={handleStop}
                    title="Stop generation"
                    aria-label="Stop generation"
                  >
                    <Square size={14} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="composer-send-btn"
                    onClick={() => void handleSend()}
                    disabled={!input.trim() && attachments.length === 0}
                    title="Send message"
                    aria-label="Send message"
                  >
                    <Send size={15} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT: EMBEDDED BROWSER ARTIFACT */}
        <BrowserArtifactPanel
          open={browserOpen}
          isActiveTab={isActiveTab}
          browserState={browserState}
          width={browserWidth}
          onResizeWidth={setBrowserWidth}
          onClose={() => setBrowserOpen(false)}
          onNotify={onNotify}
        />
      </div>

      {/* Agent Picker Modal (/agents) */}
      {showAgentPicker && (
        <div className="modal-backdrop" onClick={() => setShowAgentPicker(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Invoke Agent in Chat</h3>
            {agents.length === 0 ? (
              <p className="empty-desc">No custom agents created yet. Create one in the Agents tab.</p>
            ) : (
              <div className="picker-list">
                {agents.map((ag) => (
                  <button
                    key={ag.id}
                    type="button"
                    className="picker-item-card"
                    onClick={() => void handleSelectAgent(ag)}
                  >
                    <div>
                      <strong>{ag.name}</strong>
                      <p className="muted-text">{ag.description || ag.category}</p>
                      <small className="muted-text">
                        MCP Servers: {ag.mcpAssociations.filter((m) => m.enabled).length} · Status: {ag.status}
                      </small>
                    </div>
                    <Check size={16} className="accent-icon" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Hub Picker Modal (/hub) */}
      {showHubPicker && (
        <div className="modal-backdrop" onClick={() => setShowHubPicker(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Select Virtual Hub Model</h3>
            {hubs.length === 0 ? (
              <p className="empty-desc">No Hubs created yet. Build one in the Hub tab.</p>
            ) : (
              <div className="picker-list">
                {hubs.map((hb) => (
                  <button
                    key={hb.id}
                    type="button"
                    className="picker-item-card"
                    onClick={() => void handleSelectHub(hb)}
                  >
                    <div>
                      <strong>{hb.name}</strong> <code>{hb.hubModelId}</code>
                      <p className="muted-text">{hb.description}</p>
                      <small className="muted-text">
                        Agents: {hb.agents.length} · Documents: {hb.documents.length}
                      </small>
                    </div>
                    <Check size={16} className="accent-icon" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Rename Conversation Modal */}
      {renameTarget && (
        <div className="modal-backdrop" onClick={() => setRenameTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Rename Conversation</h3>
            <form onSubmit={handleConfirmRename} className="modal-form">
              <input
                type="text"
                className="text-input"
                value={renameText}
                onChange={(e) => setRenameText(e.target.value)}
                autoFocus
                required
              />
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setRenameTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary">
                  Save Title
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="modal-backdrop" onClick={() => setDeleteTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Delete Conversation?</h3>
            <p className="empty-desc" style={{ textAlign: 'left', marginBottom: 14 }}>
              Deleting "{deleteTarget.title}" permanently removes its stored conversation history.
              Associated project files, Agents, Hubs, and shared Memory entries will NOT be deleted.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button type="button" className="btn-danger-outline" onClick={() => void handleConfirmDelete()}>
                Delete Conversation
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Terminal Command Permission Popup */}
      {pendingCmdQueue.length > 0 && (
        <div className="modal-backdrop">
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <Terminal size={18} className="accent-icon" />
              <h3 className="modal-title" style={{ margin: 0 }}>
                Permission Required: Run Console Command
              </h3>
            </div>
            <p className="empty-desc" style={{ textAlign: 'left', marginBottom: 12 }}>
              ATONIX AI is requesting permission to execute the following command on your PC:
            </p>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
              Working Directory: <code>{pendingCmdQueue[0].cwd}</code>
            </div>
            {pendingCmdQueue[0].isRisky && (
              <div className="browser-approval-banner" style={{ borderRadius: 8, marginBottom: 10 }}>
                <span>This command may install software or modify files/system state. Review carefully.</span>
              </div>
            )}
            <input
              type="text"
              className="text-input"
              style={{ fontFamily: 'monospace', marginBottom: 14 }}
              value={pendingCmdQueue[0].command}
              onChange={(e) => {
                const val = e.target.value;
                setPendingCmdQueue((prev) =>
                  prev.map((item, idx) => (idx === 0 ? { ...item, command: val } : item))
                );
              }}
            />
            <div className="modal-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setPendingCmdQueue((prev) => prev.slice(1));
                  onNotify('Console command denied');
                }}
              >
                Deny
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!pendingCmdQueue[0].command.trim()}
                onClick={async () => {
                  const req = pendingCmdQueue[0];
                  setPendingCmdQueue((prev) => prev.slice(1));
                  onNotify(`Running: ${req.command}`);
                  try {
                    const toolMsg = await api.runApprovedTerminalCommand(
                      req.conversationId,
                      req.projectId,
                      req.command
                    );
                    if (req.conversationId === activeConvId) {
                      setMessages((prev) => [...prev, toolMsg]);
                    }
                    onNotify('Command executed');
                  } catch (err) {
                    onNotify(String(err), 'error');
                  }
                }}
              >
                Allow & Run
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface ConversationRowProps {
  conv: ChatConversation;
  active: boolean;
  menuOpen: boolean;
  onSelect: () => void;
  onToggleMenu: () => void;
  onPin: () => void;
  onRename: () => void;
  onDelete: () => void;
}

const ConversationRow: React.FC<ConversationRowProps> = ({
  conv,
  active,
  menuOpen,
  onSelect,
  onToggleMenu,
  onPin,
  onRename,
  onDelete,
}) => {
  return (
    <div
      className={`sidebar-conv-row ${active ? 'active' : ''}`}
      onContextMenu={(e) => {
        e.preventDefault();
        onToggleMenu();
      }}
    >
      <button type="button" className="sidebar-conv-open-btn" onClick={onSelect}>
        {conv.pinned && <Pin size={11} className="accent-icon" />}
        <span className="truncate-cell">{conv.title}</span>
      </button>
      <button
        type="button"
        className="icon-btn sidebar-conv-menu-btn"
        onClick={(e) => {
          e.stopPropagation();
          onToggleMenu();
        }}
        aria-label="Conversation options"
      >
        <MoreHorizontal size={14} />
      </button>
      {menuOpen && (
        <div className="dropdown-menu sidebar-conv-dropdown">
          <button type="button" className="dropdown-item" onClick={onPin}>
            {conv.pinned ? <PinOff size={13} /> : <Pin size={13} />}
            <span>{conv.pinned ? 'Unpin' : 'Pin'}</span>
          </button>
          <button type="button" className="dropdown-item" onClick={onRename}>
            <Edit3 size={13} />
            <span>Rename</span>
          </button>
          <button type="button" className="dropdown-item danger" onClick={onDelete}>
            <Trash2 size={13} />
            <span>Delete</span>
          </button>
        </div>
      )}
    </div>
  );
};
