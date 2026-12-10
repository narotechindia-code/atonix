const STORE_KEY = 'atonix_web_state_v1';
const THEMES = [
  { id: 'snow_white', label: 'Snow White' },
  { id: 'pure_white', label: 'Pure White' },
  { id: 'mild_white', label: 'Mild White' },
  { id: 'pure_dark', label: 'Pure Dark' },
  { id: 'grey_dark', label: 'Grey Dark' },
  { id: 'midnight_dark', label: 'Midnight Blue' },
];
const THINK_LABELS = ['Off', 'Low', 'Medium', 'High', 'Max'];

const state = {
  host: 'http://127.0.0.1:8080',
  apiKey: '',
  theme: 'snow_white',
  thinking: 0,
  uncensor: false,
  webSearch: false,
  models: [],
  selectedModel: null,
  connected: false,
  threads: [],
  activeThreadId: null,
  memories: [],
  pendingAtt: null,
  streaming: false,
  abortCtrl: null,
  activePage: 'chat',
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) Object.assign(state, JSON.parse(raw));
  } catch {}
  document.body.dataset.theme = state.theme || 'snow_white';
}
function saveState() {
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
  // Simple markdown tables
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
  document.getElementById('headerTitle').textContent =
    state.activePage === 'models' ? 'Models' :
    state.activePage === 'memory' ? 'Memory' :
    state.activePage === 'settings' ? 'Settings' :
    (state.selectedModel || 'ATONIX Web');
  document.getElementById('btnBack').classList.toggle('hidden', state.activePage === 'chat');
  document.getElementById('btnMenu').classList.toggle('hidden', state.activePage !== 'chat');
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
      div.innerHTML = `<span>${t.title}</span><button class="icon-btn" title="Delete">🗑</button>`;
      div.onclick = () => { state.activeThreadId = t.id; setPage('chat'); closeDrawer(); renderMessages(); renderSidebar(); };
      div.querySelector('button').onclick = (e) => {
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
  const wrap = document.getElementById('messagesWrap');
  const empty = document.getElementById('emptyState');
  const t = activeThread();
  wrap.querySelectorAll('.msg-user,.msg-asst').forEach((n) => n.remove());
  if (!t || !t.messages.length) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');
  t.messages.forEach((m) => {
    const el = document.createElement('div');
    if (m.role === 'user') {
      el.className = 'msg-user';
      el.textContent = m.content;
    } else {
      el.className = 'msg-asst';
      el.innerHTML = `<div class="msg-meta"><span>${m.model || 'ATONIX'}</span></div><div>${renderMd(m.content || '...')}</div>`;
    }
    wrap.appendChild(el);
  });
  wrap.scrollTop = wrap.scrollHeight;
}

async function sendMessage() {
  if (state.streaming) { state.abortCtrl?.abort(); return; }
  const input = document.getElementById('chatInput');
  const text = input.value.trim();
  if (!text && !state.pendingAtt) return;
  if (!state.connected) { toast('Connect to ATONIX Host in Settings first.'); setPage('settings'); return; }

  let t = activeThread();
  if (!t) {
    t = { id: String(Date.now()), title: text.slice(0, 32) || 'New Chat', messages: [] };
    state.threads.unshift(t);
    state.activeThreadId = t.id;
  }
  const userMsg = { role: 'user', content: text || 'Analyze attached file' };
  t.messages.push(userMsg);
  const asstMsg = { role: 'assistant', content: '', model: state.selectedModel || 'local' };
  t.messages.push(asstMsg);
  input.value = '';
  renderSidebar();
  renderMessages();

  state.streaming = true;
  state.abortCtrl = new AbortController();
  const btn = document.getElementById('btnSend');
  btn.textContent = '■'; btn.classList.add('stop');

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
    state.pendingAtt = null;
    document.getElementById('attachmentChip').classList.add('hidden');
    saveState();
    renderMessages();
  }
}

function renderModels() {
  const el = document.getElementById('pageModels');
  el.innerHTML = `<div class="panel-inner">
    <div class="card"><strong>Available Models (${state.models.length})</strong>
      ${state.models.length ? state.models.map((m) => `<button class="theme-row ${m === state.selectedModel ? 'active' : ''}" onclick="selectModel('${m}')"><span>${m}</span><span>${m === state.selectedModel ? '✓' : ''}</span></button>`).join('') : '<span>No models loaded on ATONIX Host.</span>'}
    </div>
  </div>`;
}
window.selectModel = (m) => { state.selectedModel = m; saveState(); renderModels(); setPage('chat'); };

function renderMemory() {
  const el = document.getElementById('pageMemory');
  el.innerHTML = `<div class="panel-inner">
    <div class="card"><strong>Cross-Model Memory</strong>
      <div style="display:flex;gap:8px;"><input id="memInput" class="field-input" placeholder="Add preference or fact..." /><button class="btn-primary" onclick="addMem()">Add</button></div>
      ${state.memories.map((m, i) => `<div class="theme-row"><span>${m}</span><button class="icon-btn" onclick="delMem(${i})">🗑</button></div>`).join('')}
    </div>
  </div>`;
}
window.addMem = () => { const v = document.getElementById('memInput').value.trim(); if (v) { state.memories.unshift(v); saveState(); renderMemory(); } };
window.delMem = (i) => { if (confirm('Delete memory?')) { state.memories.splice(i, 1); saveState(); renderMemory(); } };

function renderSettings() {
  const el = document.getElementById('pageSettings');
  el.innerHTML = `<div class="panel-inner">
    <div class="card">
      <strong>ATONIX Host Connection</strong>
      <input id="setHost" class="field-input" value="${state.host}" placeholder="http://127.0.0.1:8080" />
      <input id="setKey" class="field-input" value="${state.apiKey}" placeholder="Bearer API Key (Optional)" />
      <button class="btn-primary" onclick="saveHost()">Save & Test Connection</button>
    </div>
    <div class="card">
      <strong>Themes</strong>
      ${THEMES.map((t) => `<div class="theme-row ${state.theme === t.id ? 'active' : ''}" onclick="setTheme('${t.id}')"><span>${t.label}</span><span>${state.theme === t.id ? '✓' : ''}</span></div>`).join('')}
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

function openDrawer() { document.getElementById('sidebar').classList.add('open'); document.getElementById('drawerBackdrop').classList.add('visible'); }
function closeDrawer() { document.getElementById('sidebar').classList.remove('open'); document.getElementById('drawerBackdrop').classList.remove('visible'); }

document.addEventListener('DOMContentLoaded', () => {
  loadState();
  renderSidebar();
  renderMessages();
  renderHeader();
  checkHost(true);

  document.getElementById('btnMenu').onclick = openDrawer;
  document.getElementById('drawerBackdrop').onclick = closeDrawer;
  document.getElementById('btnBack').onclick = () => setPage('chat');
  document.getElementById('btnModelPill').onclick = () => setPage('models');
  document.getElementById('btnSend').onclick = sendMessage;
  document.getElementById('btnNewChat').onclick = document.getElementById('btnTopNew').onclick = () => {
    state.activeThreadId = null; setPage('chat'); closeDrawer(); renderMessages(); renderSidebar();
  };
  document.getElementById('sidebarSearch').oninput = renderSidebar;
  document.querySelectorAll('.nav-pill').forEach((b) => b.onclick = () => { setPage(b.dataset.page); closeDrawer(); });
  document.querySelectorAll('.chip-btn').forEach((b) => b.onclick = () => { document.getElementById('chatInput').value = b.dataset.prompt; });
  document.getElementById('chatInput').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } };
  document.getElementById('btnOptions').onclick = () => document.getElementById('optionsModal').classList.remove('hidden');
  document.getElementById('closeOptions').onclick = () => document.getElementById('optionsModal').classList.add('hidden');
  document.getElementById('thinkingRange').oninput = (e) => {
    state.thinking = Number(e.target.value);
    document.getElementById('thinkingLabel').textContent = THINK_LABELS[state.thinking];
  };
  document.getElementById('optFiles').onclick = () => { document.getElementById('optionsModal').classList.add('hidden'); document.getElementById('fileInput').click(); };
  document.getElementById('optPhotos').onclick = () => { document.getElementById('optionsModal').classList.add('hidden'); document.getElementById('photoInput').click(); };
  document.getElementById('btnMic').onclick = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return toast('Speech recognition not supported in this browser.');
    const rec = new SR();
    rec.onresult = (ev) => { document.getElementById('chatInput').value = ev.results[0][0].transcript; };
    rec.start();
    toast('Listening...');
  };
});
