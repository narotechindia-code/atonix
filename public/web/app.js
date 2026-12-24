document.addEventListener('contextmenu', (e) => e.preventDefault());
const STORE_KEY = 'atonix_web_lumi_v1';
const THEMES = [
  { id: 'grey_dark', label: 'Grey Dark' },
  { id: 'snow_white', label: 'Snow White' },
];
const THINK_LABELS = ['Off', 'Low', 'Medium', 'High', 'Max'];

const state = {
  host: 'http://127.0.0.1:8080',
  apiKey: '',
  theme: 'grey_dark',
  thinking: 0,
  uncensor: false,
  webSearch: false,
  tempChat: false,
  models: [],
  selectedModel: null,
  connected: false,
  threads: [],
  activeThreadId: null,
  memories: [],
  streaming: false,
  abortCtrl: null,
  activePage: 'chat',
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) Object.assign(state, JSON.parse(raw));
  } catch {}
  if (state.theme === 'lumi_dark') state.theme = 'grey_dark';
  document.body.dataset.theme = state.theme || 'grey_dark';
}
function saveState() {
  if (state.tempChat) return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      host: state.host,
      apiKey: state.apiKey,
      theme: state.theme,
      threads: state.threads,
      activeThreadId: state.activeThreadId,
      memories: state.memories,
      selectedModel: state.selectedModel,
    }));
  } catch {}
}

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 2400);
}

function getHeaders() {
  const h = { 'Content-Type': 'application/json', 'X-Atonix-Client': 'ATONIX Web' };
  if (state.apiKey.trim()) h['Authorization'] = `Bearer ${state.apiKey.trim()}`;
  return h;
}

async function checkHost(silent = true) {
  const base = state.host.replace(/\/$/, '');
  try {
    const r = await fetch(`${base}/v1/models`, { headers: getHeaders() });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    state.models = (data.data || []).map((m) => m.id).filter(Boolean);
    if (!state.selectedModel && state.models.length) state.selectedModel = state.models[0];
    state.connected = true;
    if (!silent) toast(`Connected (${state.models.length} models)`);
  } catch (e) {
    state.connected = false;
    if (!silent) toast(`Connection failed: ${e.message}`);
  }
  renderHeader();
  if (state.activePage === 'models') renderModels();
}

function renderMd(md) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let out = esc(md);
  out = out.replace(/```([\s\S]*?)```/g, (_, c) => `<pre><code>${c.trim()}</code></pre>`);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  out = out.replace(/^### (.+)$/gm, '<h4>$1</h4>').replace(/^## (.+)$/gm, '<h3>$1</h3>').replace(/^# (.+)$/gm, '<h2>$1</h2>');
  out = out.replace(/(\|.+\|\n\|[-| :]+\|\n(?:\|.+\|\n?)+)/g, (tbl) => {
    const rows = tbl.trim().split('\n');
    const parseRow = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    const head = parseRow(rows[0]).map((c) => `<th>${c}</th>`).join('');
    const body = rows.slice(2).map((r) => `<tr>${parseRow(r).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');
    return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
  });
  return out.replace(/\n/g, '<br/>');
}

function activeThread() {
  return state.threads.find((t) => t.id === state.activeThreadId) || null;
}

function renderHeader() {
  document.getElementById('statusDot').classList.toggle('online', state.connected);
  document.getElementById('headerTitle').textContent = state.selectedModel || (state.connected ? 'Loaded' : 'Offline');
  document.getElementById('hostChipStatus').textContent = state.connected ? 'Connected' : 'Offline · Tap to set IP';
  const sidebar = document.getElementById('sidebar');
  const isMobile = window.innerWidth <= 820;
  document.getElementById('btnOpenSidebar').classList.toggle('hidden', !isMobile && !sidebar.classList.contains('collapsed'));
  document.getElementById('btnBack').classList.toggle('hidden', state.activePage === 'chat');
  const lbl = document.getElementById('pageTitleLabel');
  lbl.classList.toggle('hidden', state.activePage === 'chat');
  if (state.activePage !== 'chat') {
    lbl.textContent = state.activePage === 'models' ? 'Models' : state.activePage === 'memory' ? 'Memory' : 'Settings';
  }
}

function renderSidebar() {
  const q = document.getElementById('sidebarSearch').value.trim().toLowerCase();
  const list = document.getElementById('chatList');
  list.innerHTML = '';
  state.threads
    .filter((t) => !q || t.title.toLowerCase().includes(q))
    .forEach((t) => {
      const div = document.createElement('div');
      div.className = `chat-item ${t.id === state.activeThreadId ? 'active' : ''}`;
      div.innerHTML = `<span>${t.title}</span><button class="del-btn" title="Delete">✕</button>`;
      div.onclick = () => { state.activeThreadId = t.id; setPage('chat'); closeDrawer(); renderMessages(); renderSidebar(); };
      div.querySelector('.del-btn').onclick = (e) => {
        e.stopPropagation();
        if (!confirm('Delete this conversation?')) return;
        state.threads = state.threads.filter((x) => x.id !== t.id);
        if (state.activeThreadId === t.id) state.activeThreadId = state.threads[0]?.id || null;
        saveState(); renderSidebar(); renderMessages();
      };
      list.appendChild(div);
    });
}

function renderMessages() {
  const pageChat = document.getElementById('pageChat');
  const wrap = document.getElementById('messagesWrap');
  const empty = document.getElementById('emptyState');
  const t = activeThread();
  wrap.innerHTML = '';
  if (!t || !t.messages.length) {
    pageChat.classList.remove('has-messages');
    empty.classList.remove('hidden');
    wrap.classList.add('hidden');
    return;
  }
  pageChat.classList.add('has-messages');
  empty.classList.add('hidden');
  wrap.classList.remove('hidden');
  t.messages.forEach((m) => {
    const el = document.createElement('div');
    if (m.role === 'user') {
      el.className = 'msg-user';
      el.textContent = m.content;
    } else {
      el.className = 'msg-asst';
      el.innerHTML = `<div class="msg-meta"><img src="../logo.png" width="15" height="15"/><span>${m.model || 'ATONIX'}</span></div><div>${renderMd(m.content || 'Thinking...')}</div>`;
    }
    wrap.appendChild(el);
  });
  const sc = document.getElementById('chatScroll');
  sc.scrollTop = sc.scrollHeight;
}

function updateComposerButtons() {
  const hasText = document.getElementById('chatInput').value.trim().length > 0;
  document.getElementById('btnSend').classList.toggle('hidden', !hasText && !state.streaming);
  document.getElementById('btnMic').classList.toggle('hidden', hasText || state.streaming);
  document.getElementById('optDot').classList.toggle('hidden', !(state.webSearch || state.thinking > 0 || state.uncensor));
}

async function sendMessage() {
  if (state.streaming) { state.abortCtrl?.abort(); return; }
  const input = document.getElementById('chatInput');
  const text = input.value.trim();
  if (!text) return;
  if (!state.connected) { toast('Connect to ATONIX Host or CLI in Settings first.'); setPage('settings'); return; }

  let t = activeThread();
  if (!t) {
    t = { id: String(Date.now()), title: text.slice(0, 32) || 'New chat', messages: [] };
    state.threads.unshift(t);
    state.activeThreadId = t.id;
  }
  t.messages.push({ role: 'user', content: text });
  const asstMsg = { role: 'assistant', content: '', model: state.selectedModel || 'local' };
  t.messages.push(asstMsg);
  input.value = '';
  updateComposerButtons();
  renderSidebar();
  renderMessages();

  state.streaming = true;
  state.abortCtrl = new AbortController();
  const btn = document.getElementById('btnSend');
  btn.textContent = '■'; btn.classList.add('stop');
  updateComposerButtons();

  try {
    const base = state.host.replace(/\/$/, '');
    const msgs = t.messages.slice(0, -1).map((m, idx) => {
      if (idx === 0 && m.role === 'user' && state.memories.length) {
        return { role: 'user', content: `[Saved Memory]\n${state.memories.map((x) => '- ' + x).join('\n')}\n\n${m.content}` };
      }
      return { role: m.role, content: m.content };
    });
    const resp = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: getHeaders(),
      signal: state.abortCtrl.signal,
      body: JSON.stringify({ model: state.selectedModel, messages: msgs, stream: true }),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const reader = resp.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const d = line.slice(5).trim();
        if (d === '[DONE]') break;
        try {
          const tok = JSON.parse(d).choices?.[0]?.delta?.content;
          if (tok) { asstMsg.content += tok; renderMessages(); }
        } catch {}
      }
    }
  } catch (e) {
    if (e.name !== 'AbortError') asstMsg.content = `Error: ${e.message}`;
  } finally {
    state.streaming = false;
    btn.textContent = '↑'; btn.classList.remove('stop');
    updateComposerButtons();
    saveState();
    renderMessages();
  }
}

let hfRepos = [];
let hfDlCtrl = null;
let hfDlState = { key: null, paused: false, downloaded: 0, total: 0 };

function fmtBytes(b) {
  if (!b) return 'Unknown';
  if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
  if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
  return (b / 1024).toFixed(0) + ' KB';
}

function renderModels() {
  const el = document.getElementById('pageModels');
  el.innerHTML = `<div class="panel-inner">
    <div class="card"><strong>Available Models (${state.models.length})</strong>
      ${state.models.length ? state.models.map((m) => `<button class="theme-row ${m === state.selectedModel ? 'active' : ''}" onclick="selectModel('${m}')"><span>${m}</span><span>${m === state.selectedModel ? '✓' : ''}</span></button>`).join('') : '<span style="color:var(--ink-muted)">No models loaded on ATONIX Host or CLI.</span>'}
    </div>
    <div class="card"><strong>Download GGUF Models (Hugging Face)</strong>
      <div style="display:flex;gap:8px;"><input id="hfSearchInput" class="field-input" placeholder="Search Hugging Face GGUF (e.g. Qwen, Gemma)..." /><button class="btn-primary" onclick="searchHfWeb()">Search</button></div>
      <div id="hfResultsList" style="display:flex;flex-direction:column;gap:8px;">
        ${hfRepos.map((r, ri) => `<div style="border:1px solid var(--border);border-radius:12px;padding:10px;">
          <strong style="font-size:13px;">${r.id}</strong>
          <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
            ${(r.ggufFiles || []).slice(0, 6).map((f, fi) => `<div class="theme-row" style="padding:8px 10px;">
              <span style="font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${f.rfilename} ${f.size ? '(' + fmtBytes(f.size) + ')' : ''}</span>
              <button class="btn-primary" style="padding:5px 12px;font-size:12px;" onclick="openHfViewMore(${ri}, ${fi})">View More</button>
            </div>`).join('')}
          </div>
        </div>`).join('')}
      </div>
    </div>
  </div>`;
}
window.searchHfWeb = async () => {
  const q = (document.getElementById('hfSearchInput')?.value || '').trim();
  toast('Searching Hugging Face...');
  try {
    const url = q ? `https://huggingface.co/api/models?search=${encodeURIComponent(q)}&filter=gguf&sort=downloads&direction=-1&limit=8&full=true` : `https://huggingface.co/api/models?filter=gguf&sort=downloads&direction=-1&limit=8&full=true`;
    const r = await fetch(url);
    const items = await r.json();
    hfRepos = items.map((it) => ({
      id: it.id,
      author: it.author,
      ggufFiles: (it.siblings || []).filter((s) => (s.rfilename || '').toLowerCase().endsWith('.gguf')),
    })).filter((it) => it.ggufFiles.length > 0);
    renderModels();
  } catch (e) {
    toast('HF Search error: ' + e.message);
  }
};

window.openHfViewMore = async (ri, fi) => {
  const repo = hfRepos[ri];
  const file = repo.ggufFiles[fi];
  const cleanName = file.rfilename.split('/').pop().replace(/\.gguf$/i, '');
  const pub = repo.author || repo.id.split('/')[0];
  const low = (repo.id + ' ' + cleanName).toLowerCase();
  const dev = low.includes('qwen') ? 'Alibaba Qwen' : low.includes('llama') ? 'Meta AI' : low.includes('gemma') ? 'Google DeepMind' : low.includes('mistral') ? 'Mistral AI' : low.includes('deepseek') ? 'DeepSeek' : pub;
  const paramM = (repo.id + ' ' + cleanName).match(/\b(\d+(?:\.\d+)?[BM](?:-A\d+(?:\.\d+)?[BM])?)\b/i);
  const params = paramM ? paramM[1].toUpperCase() : 'N/A';
  const quantM = cleanName.match(/\b(BF16|F16|Q\d+_K_[A-Z]+|Q\d+_\d+|IQ\d+_[A-Z]+)\b/i);
  const quant = quantM ? quantM[1].toUpperCase() : 'GGUF';

  let estAvail = null;
  if (navigator.storage && navigator.storage.estimate) {
    try { const est = await navigator.storage.estimate(); estAvail = (est.quota || 0) - (est.usage || 0); } catch {}
  }

  let modal = document.getElementById('hfViewMoreModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'hfViewMoreModal';
    modal.className = 'modal-backdrop';
    document.body.appendChild(modal);
  }
  const key = `${repo.id}/${file.rfilename}`;
  const reqBytes = file.size || 0;
  const pctSpace = estAvail && reqBytes ? Math.min(100, Math.max(5, Math.round((reqBytes / estAvail) * 100))) : 12;

  const paintModal = () => {
    const isDl = hfDlState.key === key && !hfDlState.paused;
    const isPaused = hfDlState.key === key && hfDlState.paused;
    const dlPct = hfDlState.total ? Math.round((hfDlState.downloaded / hfDlState.total) * 100) : 0;
    modal.classList.remove('hidden');
    modal.innerHTML = `<div class="modal-sheet" style="max-width:520px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;">
        <div style="flex:1;min-width:0;">
          <div style="font-size:11px;font-weight:700;color:var(--dot-blue);">MODEL DETAILS</div>
          <h3 style="margin:4px 0 10px;font-size:17px;word-break:break-word;">${cleanName}</h3>
          <div style="font-size:13px;line-height:1.7;">
            <div><span style="color:var(--ink-muted)">Developer:</span> <strong>${dev}</strong></div>
            <div><span style="color:var(--ink-muted)">Publisher:</span> <strong>${pub}</strong></div>
            <div><span style="color:var(--ink-muted)">Parameters:</span> <strong>${params}</strong></div>
            <div><span style="color:var(--ink-muted)">Model Size:</span> <strong>${fmtBytes(reqBytes)}</strong></div>
          </div>
        </div>
        <div style="width:92px;height:92px;border-radius:18px;background:var(--bg-canvas);border:1px solid var(--border);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;flex-shrink:0;">
          <div style="width:44px;height:44px;border-radius:12px;background:var(--dot-blue);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:20px;">${dev[0].toUpperCase()}</div>
          <span style="font-size:11px;font-weight:700;color:var(--ink-muted);">${quant}</span>
        </div>
      </div>
      <div class="slider-box">
        <div class="slider-head"><span>Available: ${estAvail ? fmtBytes(estAvail) : 'Browser'}</span><span>Required: ${fmtBytes(reqBytes)}</span></div>
        <div style="height:7px;border-radius:999px;background:var(--border);overflow:hidden;"><div style="height:100%;width:${pctSpace}%;background:var(--accent);"></div></div>
        <div style="font-size:11.5px;color:var(--ink-muted);">Location: Browser Downloads Folder</div>
      </div>
      ${(isDl || isPaused) ? `<div style="font-size:12px;font-weight:600;">${isPaused ? 'Paused' : 'Downloading'} · ${dlPct}% (${fmtBytes(hfDlState.downloaded)})</div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="theme-row" style="justify-content:center;" onclick="document.getElementById('hfViewMoreModal').classList.add('hidden')">Close</button>
        <button class="btn-primary" style="flex:2;" onclick="toggleWebHfDownload('${repo.id}', '${file.rfilename}', ${reqBytes})">${isDl ? 'Pause' : isPaused ? 'Resume Download' : 'Download'}</button>
        ${(isDl || isPaused || hfDlState.downloaded > 0) ? `<button class="theme-row" style="justify-content:center;color:#ef4444;border-color:#ef4444;" onclick="cancelWebHfDownload()">Cancel &amp; Delete</button>` : ''}
      </div>
    </div>`;
  };
  paintModal();
  window._repaintHfModal = paintModal;
};

window.cancelWebHfDownload = () => {
  hfDlCtrl?.abort();
  hfDlState = { key: null, paused: false, downloaded: 0, total: 0 };
  window._repaintHfModal?.();
  toast('Download cancelled & cleared');
};

window.toggleWebHfDownload = async (repoId, rfilename, size) => {
  const key = `${repoId}/${rfilename}`;
  if (hfDlState.key === key && !hfDlState.paused) {
    hfDlState.paused = true;
    hfDlCtrl?.abort();
    window._repaintHfModal?.();
    return;
  }
  hfDlState = { key, paused: false, downloaded: hfDlState.key === key ? hfDlState.downloaded : 0, total: size || 0 };
  window._repaintHfModal?.();
  hfDlCtrl = new AbortController();
  const url = `https://huggingface.co/${repoId}/resolve/main/${rfilename}`;
  try {
    const headers = hfDlState.downloaded > 0 ? { Range: `bytes=${hfDlState.downloaded}-` } : {};
    const r = await fetch(url, { headers, signal: hfDlCtrl.signal });
    const reader = r.body.getReader();
    const chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      hfDlState.downloaded += value.length;
      window._repaintHfModal?.();
    }
    const blob = new Blob(chunks);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = rfilename.split('/').pop();
    a.click();
    hfDlState = { key: null, paused: false, downloaded: 0, total: 0 };
    window._repaintHfModal?.();
    toast('Download complete');
  } catch (e) {
    if (e.name !== 'AbortError') toast('Download error: ' + e.message);
  }
};
window.selectModel = (m) => { state.selectedModel = m; saveState(); renderModels(); setPage('chat'); };

function renderMemory() {
  const el = document.getElementById('pageMemory');
  el.innerHTML = `<div class="panel-inner">
    <div class="card"><strong>Cross-Model Memory</strong>
      <div style="display:flex;gap:8px;"><input id="memInput" class="field-input" placeholder="Add preference or fact..." /><button class="btn-primary" onclick="addMem()">Add</button></div>
      ${state.memories.map((m, i) => `<div class="theme-row"><span>${m}</span><button class="icon-btn-sm" onclick="delMem(${i})">✕</button></div>`).join('')}
    </div>
  </div>`;
}
window.addMem = () => { const v = document.getElementById('memInput').value.trim(); if (v) { state.memories.unshift(v); saveState(); renderMemory(); } };
window.delMem = (i) => { if (confirm('Delete memory?')) { state.memories.splice(i, 1); saveState(); renderMemory(); } };

function renderSettings() {
  const el = document.getElementById('pageSettings');
  el.innerHTML = `<div class="panel-inner">
    <div class="card">
      <strong>ATONIX Host / CLI Connection</strong>
      <input id="setHost" class="field-input" value="${state.host}" placeholder="http://127.0.0.1:8080" />
      <input id="setKey" class="field-input" value="${state.apiKey}" placeholder="Bearer API Key (Optional)" />
      <button class="btn-primary" onclick="saveHost()">Save &amp; Test Connection</button>
    </div>
    <div class="card">
      <strong>Themes</strong>
      ${THEMES.map((t) => `<button class="theme-row ${state.theme === t.id ? 'active' : ''}" onclick="setTheme('${t.id}')"><span>${t.label}</span><span>${state.theme === t.id ? '✓' : ''}</span></button>`).join('')}
    </div>
  </div>`;
}
window.saveHost = () => { state.host = document.getElementById('setHost').value.trim(); state.apiKey = document.getElementById('setKey').value.trim(); saveState(); checkHost(false); };
window.setTheme = (id) => { state.theme = id; document.body.dataset.theme = id; saveState(); renderSettings(); };

function setPage(p) {
  state.activePage = p;
  document.getElementById('pageChat').classList.toggle('hidden', p !== 'chat');
  document.getElementById('pageModels').classList.toggle('hidden', p !== 'models');
  document.getElementById('pageMemory').classList.toggle('hidden', p !== 'memory');
  document.getElementById('pageSettings').classList.toggle('hidden', p !== 'settings');
  if (p === 'models') renderModels();
  if (p === 'memory') renderMemory();
  if (p === 'settings') renderSettings();
  renderHeader();
}

function closeDrawer() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('drawerBackdrop').classList.remove('visible');
}

document.addEventListener('DOMContentLoaded', () => {
  loadState();
  renderSidebar();
  renderMessages();
  renderHeader();
  updateComposerButtons();
  checkHost(true);

  const sidebar = document.getElementById('sidebar');
  document.getElementById('btnCollapseSidebar').onclick = () => {
    if (window.innerWidth <= 820) closeDrawer();
    else { sidebar.classList.add('collapsed'); renderHeader(); }
  };
  document.getElementById('btnOpenSidebar').onclick = () => {
    if (window.innerWidth <= 820) {
      sidebar.classList.add('open');
      document.getElementById('drawerBackdrop').classList.add('visible');
    } else {
      sidebar.classList.remove('collapsed');
      renderHeader();
    }
  };
  document.getElementById('drawerBackdrop').onclick = closeDrawer;
  document.getElementById('btnToggleSearch').onclick = () => document.getElementById('searchWrap').classList.toggle('hidden');
  document.getElementById('btnBack').onclick = () => setPage('chat');
  document.getElementById('btnModelPill').onclick = () => setPage('models');
  document.getElementById('btnFooterSettings').onclick = () => { setPage('settings'); closeDrawer(); };
  document.getElementById('btnSend').onclick = sendMessage;
  document.getElementById('btnNewChat').onclick = () => {
    state.activeThreadId = null; setPage('chat'); closeDrawer(); renderMessages(); renderSidebar();
  };
  document.getElementById('btnTempChat').onclick = () => {
    state.tempChat = !state.tempChat;
    toast(state.tempChat ? 'Temporary chat ON (not saved)' : 'Temporary chat OFF');
  };
  document.getElementById('modeChat').onclick = () => {
    state.webSearch = false;
    document.getElementById('modeChat').classList.add('active');
    document.getElementById('modeWeb').classList.remove('active');
    updateComposerButtons();
  };
  document.getElementById('modeWeb').onclick = () => {
    state.webSearch = true;
    document.getElementById('modeWeb').classList.add('active');
    document.getElementById('modeChat').classList.remove('active');
    updateComposerButtons();
  };
  document.getElementById('sidebarSearch').oninput = renderSidebar;
  document.querySelectorAll('[data-page]').forEach((b) => b.onclick = () => { setPage(b.dataset.page); closeDrawer(); });
  const chatInput = document.getElementById('chatInput');
  chatInput.oninput = updateComposerButtons;
  chatInput.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } };
  document.getElementById('btnOptions').onclick = () => document.getElementById('optionsModal').classList.remove('hidden');
  document.getElementById('closeOptions').onclick = () => document.getElementById('optionsModal').classList.add('hidden');
  document.getElementById('thinkingRange').oninput = (e) => {
    state.thinking = Number(e.target.value);
    document.getElementById('thinkingLabel').textContent = THINK_LABELS[state.thinking];
    updateComposerButtons();
  };
  document.getElementById('btnMic').onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return toast('Speech recognition not supported in this browser.');
    const rec = new SR();
    rec.onresult = (ev) => { chatInput.value = ev.results[0][0].transcript; updateComposerButtons(); };
    rec.start();
    toast('Listening...');
  };
  window.addEventListener('resize', renderHeader);
});
