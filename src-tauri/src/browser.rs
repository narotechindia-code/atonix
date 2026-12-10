use crate::db::Database;
use crate::types::{BrowserDomSnapshot, BrowserState, BrowserTabInfo};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{
    webview::{PageLoadEvent, WebviewBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, WebviewUrl,
};

const INITIAL_TAB_ID: &str = "tab-1";
const INITIAL_TAB_LABEL: &str = "atonix-browser-tab-1";
const DEFAULT_HOME_URL: &str = "https://duckduckgo.com";

pub struct BrowserController {
    state: Mutex<BrowserState>,
    last_bounds: Mutex<Option<(f64, f64, f64, f64)>>,
    next_tab_num: Mutex<u64>,
    db: Arc<Database>,
    profile_dir: PathBuf,
}

impl BrowserController {
    pub fn new(db: Arc<Database>, data_dir: PathBuf) -> Self {
        let profile_dir = data_dir.join("browser_profile");
        let _ = std::fs::create_dir_all(&profile_dir);
        let initial_tab = BrowserTabInfo {
            id: INITIAL_TAB_ID.to_string(),
            label: INITIAL_TAB_LABEL.to_string(),
            url: DEFAULT_HOME_URL.to_string(),
            title: "ATONIX Browser".to_string(),
            loading: false,
        };
        Self {
            state: Mutex::new(BrowserState {
                open: false,
                url: DEFAULT_HOME_URL.to_string(),
                title: "ATONIX Browser".to_string(),
                loading: false,
                control_mode: "ready".to_string(),
                pending_approval_action: None,
                last_error: None,
                profile_dir: profile_dir.to_string_lossy().to_string(),
                tabs: vec![initial_tab],
                active_tab_id: INITIAL_TAB_ID.to_string(),
            }),
            last_bounds: Mutex::new(None),
            next_tab_num: Mutex::new(2),
            db,
            profile_dir,
        }
    }

    pub fn get_state(&self) -> BrowserState {
        self.state.lock().unwrap().clone()
    }

    fn emit_state(&self, app: &AppHandle) {
        let snap = self.get_state();
        let _ = app.emit("browser-state", snap);
    }

    fn active_tab_label(&self) -> String {
        let s = self.state.lock().unwrap();
        s.tabs
            .iter()
            .find(|t| t.id == s.active_tab_id)
            .map(|t| t.label.clone())
            .unwrap_or_else(|| INITIAL_TAB_LABEL.to_string())
    }

    pub fn set_control_mode(&self, app: &AppHandle, mode: &str, pending: Option<String>) -> BrowserState {
        {
            let mut s = self.state.lock().unwrap();
            s.control_mode = mode.to_string();
            s.pending_approval_action = pending;
        }
        self.emit_state(app);
        self.get_state()
    }

    fn spawn_tab_webview(
        &self,
        app: &AppHandle,
        tab_id: String,
        label: String,
        parsed: url_parse::Url,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    ) -> Result<(), String> {
        let main_win = app
            .get_window("main")
            .ok_or_else(|| "Main window not found".to_string())?;
        let app_for_load = app.clone();
        let tab_id_load = tab_id.clone();
        let builder = WebviewBuilder::new(label.clone(), WebviewUrl::External(parsed))
            .data_directory(self.profile_dir.clone())
            .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0")
            .on_page_load(move |wv, payload| {
                if let Some(state) = app_for_load.try_state::<crate::AppState>() {
                    let current_url = payload.url().to_string();
                    match payload.event() {
                        PageLoadEvent::Started => {
                            {
                                let mut s = state.browser.state.lock().unwrap();
                                if let Some(tab) = s.tabs.iter_mut().find(|t| t.id == tab_id_load) {
                                    tab.url = current_url.clone();
                                    tab.loading = true;
                                }
                                if s.active_tab_id == tab_id_load {
                                    s.url = current_url.clone();
                                    s.loading = true;
                                    if s.control_mode != "ai_controlling" && s.control_mode != "user_controlling" {
                                        s.control_mode = "navigating".to_string();
                                    }
                                }
                            }
                            state.browser.emit_state(&app_for_load);
                        }
                        PageLoadEvent::Finished => {
                            let _ = state.db.record_browser_history(&current_url, &current_url);
                            {
                                let mut s = state.browser.state.lock().unwrap();
                                if let Some(tab) = s.tabs.iter_mut().find(|t| t.id == tab_id_load) {
                                    tab.url = current_url.clone();
                                    tab.loading = false;
                                }
                                if s.active_tab_id == tab_id_load {
                                    s.url = current_url;
                                    s.loading = false;
                                    if s.control_mode == "navigating" {
                                        s.control_mode = "ready".to_string();
                                    }
                                }
                            }
                            state.browser.emit_state(&app_for_load);
                            let _ = wv.eval("document.title");
                        }
                    }
                }
            });

        main_win
            .add_child(
                builder,
                LogicalPosition::new(x, y),
                LogicalSize::new(width.max(100.0), height.max(100.0)),
            )
            .map_err(|e| format!("Failed to embed WebView2 browser: {e}"))?;

        bring_browser_to_top(app, &label);
        Ok(())
    }

    pub fn open_or_focus(
        &self,
        app: &AppHandle,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        url: Option<&str>,
    ) -> Result<BrowserState, String> {
        *self.last_bounds.lock().unwrap() = Some((x, y, width, height));
        let target_url = url
            .map(normalize_url)
            .unwrap_or_else(|| self.get_state().url);
        let parsed: url_parse::Url = target_url
            .parse()
            .map_err(|e| format!("Invalid URL '{target_url}': {e}"))?;

        let active_label = self.active_tab_label();
        let active_id = self.get_state().active_tab_id;

        if let Some(wv) = app.get_webview(&active_label) {
            let _ = wv.set_bounds(Rect {
                position: LogicalPosition::new(x, y).into(),
                size: LogicalSize::new(width.max(100.0), height.max(100.0)).into(),
            });
            let _ = wv.show();
            bring_browser_to_top(app, &active_label);
            if url.is_some() {
                wv.navigate(parsed).map_err(|e| e.to_string())?;
            }
            {
                let mut s = self.state.lock().unwrap();
                s.open = true;
                if url.is_some() {
                    s.url = target_url.clone();
                    if let Some(tab) = s.tabs.iter_mut().find(|t| t.id == active_id) {
                        tab.url = target_url;
                    }
                }
                s.last_error = None;
            }
            self.emit_state(app);
            return Ok(self.get_state());
        }

        self.spawn_tab_webview(
            app,
            active_id.clone(),
            active_label,
            parsed,
            x,
            y,
            width,
            height,
        )?;

        {
            let mut s = self.state.lock().unwrap();
            s.open = true;
            s.url = target_url.clone();
            s.loading = true;
            s.control_mode = "navigating".to_string();
            s.last_error = None;
            if let Some(tab) = s.tabs.iter_mut().find(|t| t.id == active_id) {
                tab.url = target_url;
                tab.loading = true;
            }
        }
        self.emit_state(app);
        Ok(self.get_state())
    }

    pub fn new_tab(&self, app: &AppHandle, url: Option<&str>) -> Result<BrowserState, String> {
        let target_url = url
            .map(normalize_url)
            .unwrap_or_else(|| DEFAULT_HOME_URL.to_string());
        let parsed: url_parse::Url = target_url
            .parse()
            .map_err(|e| format!("Invalid URL '{target_url}': {e}"))?;

        let num = {
            let mut n = self.next_tab_num.lock().unwrap();
            let cur = *n;
            *n += 1;
            cur
        };
        let tab_id = format!("tab-{num}");
        let label = format!("atonix-browser-{tab_id}");
        let old_label = self.active_tab_label();
        if let Some(old_wv) = app.get_webview(&old_label) {
            let _ = old_wv.hide();
        }

        let (x, y, width, height) = self
            .last_bounds
            .lock()
            .unwrap()
            .unwrap_or((600.0, 120.0, 520.0, 620.0));

        let new_tab_info = BrowserTabInfo {
            id: tab_id.clone(),
            label: label.clone(),
            url: target_url.clone(),
            title: "New Tab".to_string(),
            loading: true,
        };

        {
            let mut s = self.state.lock().unwrap();
            s.tabs.push(new_tab_info);
            s.active_tab_id = tab_id.clone();
            s.open = true;
            s.url = target_url;
            s.title = "New Tab".to_string();
            s.loading = true;
            s.control_mode = "navigating".to_string();
            s.last_error = None;
        }

        self.spawn_tab_webview(app, tab_id, label, parsed, x, y, width, height)?;
        self.emit_state(app);
        Ok(self.get_state())
    }

    pub fn switch_tab(&self, app: &AppHandle, tab_id: &str) -> Result<BrowserState, String> {
        let (old_label, target_tab, is_open) = {
            let s = self.state.lock().unwrap();
            let old_label = s
                .tabs
                .iter()
                .find(|t| t.id == s.active_tab_id)
                .map(|t| t.label.clone())
                .unwrap_or_else(|| INITIAL_TAB_LABEL.to_string());
            let target = s
                .tabs
                .iter()
                .find(|t| t.id == tab_id)
                .cloned()
                .ok_or_else(|| format!("Tab '{tab_id}' not found"))?;
            (old_label, target, s.open)
        };

        if old_label != target_tab.label {
            if let Some(old_wv) = app.get_webview(&old_label) {
                let _ = old_wv.hide();
            }
        }

        {
            let mut s = self.state.lock().unwrap();
            s.active_tab_id = target_tab.id.clone();
            s.url = target_tab.url.clone();
            s.title = target_tab.title.clone();
            s.loading = target_tab.loading;
            s.last_error = None;
        }

        if is_open {
            let (x, y, width, height) = self
                .last_bounds
                .lock()
                .unwrap()
                .unwrap_or((600.0, 120.0, 520.0, 620.0));
            if let Some(wv) = app.get_webview(&target_tab.label) {
                let _ = wv.set_bounds(Rect {
                    position: LogicalPosition::new(x, y).into(),
                    size: LogicalSize::new(width.max(100.0), height.max(100.0)).into(),
                });
                let _ = wv.show();
                bring_browser_to_top(app, &target_tab.label);
            } else {
                let parsed: url_parse::Url = target_tab
                    .url
                    .parse()
                    .unwrap_or_else(|_| DEFAULT_HOME_URL.parse().unwrap());
                self.spawn_tab_webview(
                    app,
                    target_tab.id.clone(),
                    target_tab.label.clone(),
                    parsed,
                    x,
                    y,
                    width,
                    height,
                )?;
            }
        }

        self.emit_state(app);
        Ok(self.get_state())
    }

    pub fn close_tab(&self, app: &AppHandle, tab_id: &str) -> Result<BrowserState, String> {
        let (tab_count, target_label, was_active) = {
            let s = self.state.lock().unwrap();
            let t = s
                .tabs
                .iter()
                .find(|t| t.id == tab_id)
                .ok_or_else(|| format!("Tab '{tab_id}' not found"))?;
            (s.tabs.len(), t.label.clone(), s.active_tab_id == tab_id)
        };

        if tab_count <= 1 {
            return self.navigate(app, DEFAULT_HOME_URL);
        }

        if let Some(wv) = app.get_webview(&target_label) {
            let _ = wv.close();
        }

        let next_active_id = {
            let mut s = self.state.lock().unwrap();
            s.tabs.retain(|t| t.id != tab_id);
            if was_active {
                let next = s.tabs.last().cloned().unwrap();
                s.active_tab_id = next.id.clone();
                s.url = next.url.clone();
                s.title = next.title.clone();
                s.loading = next.loading;
                Some(next.id)
            } else {
                None
            }
        };

        if let Some(next_id) = next_active_id {
            let _ = self.switch_tab(app, &next_id);
        } else {
            self.emit_state(app);
        }

        Ok(self.get_state())
    }

    pub fn set_bounds(
        &self,
        app: &AppHandle,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        visible: bool,
    ) -> Result<(), String> {
        *self.last_bounds.lock().unwrap() = Some((x, y, width, height));
        let (active_label, all_labels) = {
            let s = self.state.lock().unwrap();
            let active = s
                .tabs
                .iter()
                .find(|t| t.id == s.active_tab_id)
                .map(|t| t.label.clone())
                .unwrap_or_else(|| INITIAL_TAB_LABEL.to_string());
            let all: Vec<String> = s.tabs.iter().map(|t| t.label.clone()).collect();
            (active, all)
        };

        for lbl in all_labels {
            if let Some(wv) = app.get_webview(&lbl) {
                if visible && lbl == active_label && width >= 80.0 && height >= 80.0 {
                    wv.set_bounds(Rect {
                        position: LogicalPosition::new(x, y).into(),
                        size: LogicalSize::new(width, height).into(),
                    })
                    .map_err(|e| e.to_string())?;
                    wv.show().map_err(|e| e.to_string())?;
                    #[cfg(target_os = "windows")]
                    {
                        let zoom = if width < 960.0 {
                            (width / 960.0).clamp(0.52, 1.0)
                        } else {
                            1.0
                        };
                        let _ = wv.with_webview(move |pw| unsafe {
                            let _ = pw.controller().SetZoomFactor(zoom);
                        });
                    }
                    bring_browser_to_top(app, &lbl);
                } else {
                    let _ = wv.hide();
                }
            }
        }
        {
            let mut s = self.state.lock().unwrap();
            s.open = visible;
        }
        self.emit_state(app);
        Ok(())
    }

    pub fn navigate(&self, app: &AppHandle, raw_url: &str) -> Result<BrowserState, String> {
        let norm = normalize_url(raw_url);
        let parsed: url_parse::Url = norm
            .parse()
            .map_err(|e| format!("Invalid URL '{norm}': {e}"))?;
        let active_label = self.active_tab_label();
        let active_id = self.get_state().active_tab_id;
        if let Some(wv) = app.get_webview(&active_label) {
            wv.navigate(parsed).map_err(|e| e.to_string())?;
            {
                let mut s = self.state.lock().unwrap();
                s.url = norm.clone();
                s.loading = true;
                s.last_error = None;
                if let Some(tab) = s.tabs.iter_mut().find(|t| t.id == active_id) {
                    tab.url = norm;
                    tab.loading = true;
                }
            }
            self.emit_state(app);
            Ok(self.get_state())
        } else {
            Err("Browser panel is not open. Type /browser or open the browser panel first.".into())
        }
    }

    pub fn back(&self, app: &AppHandle) -> Result<(), String> {
        let lbl = self.active_tab_label();
        let wv = app.get_webview(&lbl).ok_or("Browser is not open")?;
        wv.eval("window.history.back();").map_err(|e| e.to_string())
    }

    pub fn forward(&self, app: &AppHandle) -> Result<(), String> {
        let lbl = self.active_tab_label();
        let wv = app.get_webview(&lbl).ok_or("Browser is not open")?;
        wv.eval("window.history.forward();").map_err(|e| e.to_string())
    }

    pub fn reload(&self, app: &AppHandle) -> Result<(), String> {
        let lbl = self.active_tab_label();
        let wv = app.get_webview(&lbl).ok_or("Browser is not open")?;
        wv.eval("window.location.reload();").map_err(|e| e.to_string())
    }

    pub fn home(&self, app: &AppHandle) -> Result<BrowserState, String> {
        self.navigate(app, DEFAULT_HOME_URL)
    }

    pub async fn eval_json(&self, app: &AppHandle, js: &str) -> Result<serde_json::Value, String> {
        let lbl = self.active_tab_label();
        self.eval_json_for_label(app, &lbl, js).await
    }

    pub async fn eval_json_for_label(
        &self,
        app: &AppHandle,
        label: &str,
        js: &str,
    ) -> Result<serde_json::Value, String> {
        let wv = app.get_webview(label).ok_or("Browser tab is not open")?;
        let script = js.to_string();
        let (tx, rx) = tokio::sync::oneshot::channel::<Result<String, String>>();

        #[cfg(target_os = "windows")]
        {
            wv.with_webview(move |platform_wv| {
                use webview2_com::ExecuteScriptCompletedHandler;
                use windows_core::HSTRING;
                let tx_opt = Arc::new(Mutex::new(Some(tx)));
                let controller = platform_wv.controller();
                unsafe {
                    match controller.CoreWebView2() {
                        Ok(core) => {
                            let hscript = HSTRING::from(script);
                            let handler = ExecuteScriptCompletedHandler::create(Box::new(
                                move |res, result_str| {
                                    if let Some(sender) = tx_opt.lock().unwrap().take() {
                                        match res {
                                            Ok(()) => {
                                                let _ = sender.send(Ok(result_str));
                                            }
                                            Err(e) => {
                                                let _ = sender.send(Err(e.to_string()));
                                            }
                                        }
                                    }
                                    Ok(())
                                },
                            ));
                            if let Err(e) = core.ExecuteScript(&hscript, &handler) {
                                // ignore if already sent
                                let _ = e;
                            }
                        }
                        Err(e) => {
                            if let Some(sender) = tx_opt.lock().unwrap().take() {
                                let _ = sender.send(Err(e.to_string()));
                            }
                        }
                    }
                }
            })
            .map_err(|e| format!("WebView2 eval failed: {e}"))?;
        }

        #[cfg(not(target_os = "windows"))]
        {
            let _ = (wv, script, tx);
            return Err("Embedded WebView2 scripting is only supported on Windows.".into());
        }

        let raw = tokio::time::timeout(std::time::Duration::from_secs(3), rx)
            .await
            .map_err(|_| "Browser script timed out".to_string())?
            .map_err(|_| "Browser script channel closed".to_string())??;

        let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap_or(serde_json::Value::String(raw));
        Ok(parsed)
    }

    pub async fn inspect_dom(&self, app: &AppHandle) -> Result<BrowserDomSnapshot, String> {
        let lbl = self.active_tab_label();
        let active_id = self.get_state().active_tab_id;
        self.inspect_dom_for_label(app, &lbl, &active_id).await
    }

    pub async fn inspect_dom_for_label(
        &self,
        app: &AppHandle,
        label: &str,
        tab_id: &str,
    ) -> Result<BrowserDomSnapshot, String> {
        let js = r#"(function(){
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const els = [];
  const candidates = document.querySelectorAll('a, button, input, textarea, select, [role="button"], [role="link"]');
  let idx = 0;
  for (const el of candidates) {
    if (els.length >= 60) break;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    let sel = '';
    if (el.id) sel = '#' + CSS.escape(el.id);
    else if (el.name) sel = el.tagName.toLowerCase() + '[name="' + el.name.replace(/"/g,'\\"') + '"]';
    else {
      el.setAttribute('data-atonix-id', String(idx));
      sel = '[data-atonix-id="' + idx + '"]';
    }
    idx++;
    els.push({
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || el.type || '',
      text: clean(el.innerText || el.value || el.getAttribute('aria-label') || el.placeholder || '').slice(0, 80),
      href: el.href || '',
      selector: sel
    });
  }
  return {
    url: location.href,
    title: document.title || '',
    visibleText: clean(document.body ? document.body.innerText : '').slice(0, 6000),
    elements: els
  };
})()"#;

        let val = self.eval_json_for_label(app, label, js).await?;
        let url = val.get("url").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let title = val.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let visible_text = val.get("visibleText").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let elements = val
            .get("elements")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        {
            let mut s = self.state.lock().unwrap();
            if let Some(tab) = s.tabs.iter_mut().find(|t| t.id == tab_id) {
                if !url.is_empty() {
                    tab.url = url.clone();
                }
                if !title.is_empty() {
                    tab.title = title.clone();
                }
            }
            if s.active_tab_id == tab_id {
                if !url.is_empty() {
                    s.url = url.clone();
                }
                if !title.is_empty() {
                    s.title = title.clone();
                }
            }
        }
        self.emit_state(app);

        Ok(BrowserDomSnapshot {
            url,
            title,
            visible_text,
            elements,
        })
    }

    pub async fn inspect_all_tabs(
        &self,
        app: &AppHandle,
    ) -> Result<Vec<(BrowserTabInfo, BrowserDomSnapshot)>, String> {
        let tabs = self.get_state().tabs;
        let mut results = Vec::new();
        for tab in tabs {
            if app.get_webview(&tab.label).is_some() {
                if let Ok(snap) = self.inspect_dom_for_label(app, &tab.label, &tab.id).await {
                    results.push((tab, snap));
                }
            }
        }
        Ok(results)
    }

    pub async fn perform_action(
        &self,
        app: &AppHandle,
        action: &str,
        selector: Option<&str>,
        value: Option<&str>,
        confirmed: bool,
    ) -> Result<String, String> {
        let current_mode = self.get_state().control_mode;
        if current_mode == "user_controlling" {
            return Err("Manual user control is active. Click 'Resume AI' in the browser toolbar first.".into());
        }

        let lower_act = action.to_lowercase();
        let sel_lower = selector.unwrap_or("").to_lowercase();
        let is_harmless_search = sel_lower.contains("search");
        let needs_approval = !confirmed
            && !is_harmless_search
            && (lower_act == "submit"
                || (lower_act == "click"
                    && (sel_lower.contains("delete")
                        || sel_lower.contains("pay")
                        || sel_lower.contains("purchase")
                        || sel_lower.contains("checkout"))));

        if needs_approval {
            self.set_control_mode(
                app,
                "waiting_for_approval",
                Some(format!("{action} on {}", selector.unwrap_or("form"))),
            );
            return Err("APPROVAL_REQUIRED: Sensitive browser action (form submit / purchase / delete) requires user confirmation.".into());
        }

        self.set_control_mode(app, "ai_controlling", None);
        let sel_json = serde_json::to_string(selector.unwrap_or("")).unwrap();
        let val_json = serde_json::to_string(value.unwrap_or("")).unwrap();

        let js = match lower_act.as_str() {
            "click" => format!(
                r#"(function(){{
  const s = ({sel_json} || '').trim();
  let el = null;
  if (s.startsWith('//') || s.startsWith('(')) {{
    try {{
      const xp = document.evaluate(s, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
      el = xp && xp.nodeType === 3 ? xp.parentElement : xp;
    }} catch (_) {{}}
  }} else if (s) {{
    try {{ el = document.querySelector(s); }} catch (_) {{}}
  }}
  if (!el && s) {{
    const q = s.replace(/^text:/i, '').trim().toLowerCase();
    const candidates = Array.from(document.querySelectorAll('button,a,input[type=submit],input[type=button],[role=button],[aria-label]'));
    el = candidates.find(c => c.offsetParent !== null && (
      (c.innerText || '').trim().toLowerCase() === q ||
      (c.getAttribute('aria-label') || '').trim().toLowerCase() === q ||
      (c.value || '').trim().toLowerCase() === q
    )) || candidates.find(c => c.offsetParent !== null && (
      (c.innerText || '').toLowerCase().includes(q) ||
      (c.getAttribute('aria-label') || '').toLowerCase().includes(q)
    ));
  }}
  if (!el) return {{ ok: false, error: 'Element not found: ' + s }};
  el.scrollIntoView({{ block: 'center', behavior: 'smooth' }});
  el.focus && el.focus();
  el.click();
  return {{ ok: true, action: 'click', target: s }};
}})()"#
            ),
            "fill" | "type" => format!(
                r#"(function(){{
  const s = ({sel_json} || '').trim();
  let el = null;
  if (s.startsWith('//') || s.startsWith('(')) {{
    try {{
      const xp = document.evaluate(s, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
      el = xp && xp.nodeType === 3 ? xp.parentElement : xp;
    }} catch (_) {{}}
  }} else if (s) {{
    try {{ el = document.querySelector(s); }} catch (_) {{}}
  }}
  if (!el && s) {{
    const q = s.toLowerCase();
    const inputs = Array.from(document.querySelectorAll('input:not([type=hidden]),textarea,[contenteditable=true]'));
    el = inputs.find(i => i.offsetParent !== null && (
      (i.getAttribute('placeholder') || '').toLowerCase().includes(q) ||
      (i.getAttribute('aria-label') || '').toLowerCase().includes(q) ||
      (i.getAttribute('name') || '').toLowerCase() === q ||
      (i.id || '').toLowerCase() === q
    ));
  }}
  if (!el) return {{ ok: false, error: 'Input element not found: ' + s }};
  el.scrollIntoView({{ block: 'center', behavior: 'smooth' }});
  el.focus();
  const val = {val_json};
  if (el.isContentEditable) {{
    el.textContent = val;
  }} else {{
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement?.prototype : window.HTMLInputElement?.prototype;
    const desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
    if (desc && desc.set) {{ desc.set.call(el, val); }} else {{ el.value = val; }}
  }}
  el.dispatchEvent(new Event('input', {{ bubbles: true }}));
  el.dispatchEvent(new Event('change', {{ bubbles: true }}));
  return {{ ok: true, action: 'fill', target: s, value: val }};
}})()"#
            ),
            "select" => format!(
                r#"(function(){{
  const el = document.querySelector({sel_json});
  if (!el) return {{ ok: false, error: 'Select element not found' }};
  el.value = {val_json};
  el.dispatchEvent(new Event('change', {{ bubbles: true }}));
  return {{ ok: true, action: 'select' }};
}})()"#
            ),
            "scroll" => format!(
                r#"(function(){{
  const raw = ({val_json} || {sel_json} || '').trim();
  const low = raw.toLowerCase();
  if (low === 'top') {{ window.scrollTo({{ top: 0, behavior: 'smooth' }}); return {{ ok: true, action: 'scroll', target: 'top' }}; }}
  if (low === 'bottom') {{ window.scrollTo({{ top: document.body.scrollHeight, behavior: 'smooth' }}); return {{ ok: true, action: 'scroll', target: 'bottom' }}; }}
  if (low === 'up') {{ window.scrollBy({{ top: -600, behavior: 'smooth' }}); return {{ ok: true, action: 'scroll', delta: -600 }}; }}
  if (low === 'down' || low === '') {{ window.scrollBy({{ top: 600, behavior: 'smooth' }}); return {{ ok: true, action: 'scroll', delta: 600 }}; }}
  const num = Number(raw);
  if (!isNaN(num) && raw !== '') {{
    window.scrollBy({{ top: num, behavior: 'smooth' }});
    return {{ ok: true, action: 'scroll', delta: num }};
  }}
  const all = Array.from(document.querySelectorAll('h1,h2,h3,h4,a,span,p,div,li,button'));
  const found = all.find(el => el.offsetParent !== null && (el.innerText || '').toLowerCase().includes(low));
  if (found) {{
    found.scrollIntoView({{ block: 'center', behavior: 'smooth' }});
    return {{ ok: true, action: 'scroll_to_text', text: raw }};
  }}
  window.scrollBy({{ top: 600, behavior: 'smooth' }});
  return {{ ok: true, action: 'scroll', delta: 600 }};
}})()"#
            ),
            "hover" => format!(
                r#"(function(){{
  const el = document.querySelector({sel_json});
  if (!el) return {{ ok: false, error: 'Element not found' }};
  el.dispatchEvent(new MouseEvent('mouseover', {{ bubbles: true }}));
  return {{ ok: true, action: 'hover' }};
}})()"#
            ),
            "press_key" | "press" => format!(
                r#"(function(){{
  const k = {val_json} || 'Enter';
  const s = ({sel_json} || '').trim();
  const active = (s ? document.querySelector(s) : null) || document.activeElement || document.body;
  const opts = {{ key: k, code: k === 'Enter' ? 'Enter' : k, keyCode: k === 'Enter' ? 13 : 0, which: k === 'Enter' ? 13 : 0, bubbles: true, cancelable: true }};
  active.dispatchEvent(new KeyboardEvent('keydown', opts));
  active.dispatchEvent(new KeyboardEvent('keypress', opts));
  active.dispatchEvent(new KeyboardEvent('keyup', opts));
  if (k === 'Enter' && active && active.form) {{
    if (typeof active.form.requestSubmit === 'function') active.form.requestSubmit();
    else active.form.submit();
  }}
  return {{ ok: true, action: 'press_key', key: k }};
}})()"#
            ),
            "highlight" | "highlight_text" => format!(
                r#"(function(){{
  const s = ({sel_json} || '').trim();
  const labelText = ({val_json} || s).trim();
  let el = null;
  if (s.startsWith('//') || s.startsWith('(')) {{
    try {{
      const xp = document.evaluate(s, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
      el = xp && xp.nodeType === 3 ? xp.parentElement : xp;
    }} catch (_) {{}}
  }} else if ({lower_act:?} === 'highlight' && s) {{
    try {{ el = document.querySelector(s); }} catch (_) {{}}
  }}
  if (!el && s) {{
    const q = s.replace(/^text:/i, '').trim().toLowerCase();
    const candidates = Array.from(document.querySelectorAll('a, h1, h2, h3, h4, span, p, li, div, article'));
    let best = null;
    let bestLen = Infinity;
    for (const c of candidates) {{
      if (c.offsetParent === null) continue;
      const t = (c.innerText || '').trim();
      if (!t || !t.toLowerCase().includes(q)) continue;
      const r = c.getBoundingClientRect();
      if (r.width < 12 || r.height < 10) continue;
      if (t.length < bestLen) {{
        bestLen = t.length;
        best = c;
      }}
    }}
    el = best;
  }}
  if (!el) return {{ ok: false, error: 'Element not found to highlight: ' + s }};
  el.scrollIntoView({{ block: 'center', behavior: 'instant' }});
  const rect = el.getBoundingClientRect();
  const box = document.createElement('div');
  box.className = 'atonix-ai-overlay';
  box.style.cssText = 'position:absolute;pointer-events:none;z-index:2147483647;border:3px solid #5ed321;background:rgba(94,211,33,0.16);border-radius:6px;box-shadow:0 0 0 2px rgba(255,255,255,0.9),0 6px 20px rgba(94,211,33,0.4);';
  box.style.left = Math.max(0, rect.left + window.scrollX - 4) + 'px';
  box.style.top = Math.max(0, rect.top + window.scrollY - 4) + 'px';
  box.style.width = (rect.width + 8) + 'px';
  box.style.height = (rect.height + 8) + 'px';
  if (labelText) {{
    const tag = document.createElement('div');
    tag.textContent = labelText.slice(0, 48);
    tag.style.cssText = 'position:absolute;top:-24px;left:0;background:#5ed321;color:#052e16;font:700 11px/1.2 sans-serif;padding:3px 7px;border-radius:4px;white-space:nowrap;';
    box.appendChild(tag);
  }}
  document.body.appendChild(box);
  return {{ ok: true, action: 'highlight', target: s }};
}})()"#
            ),
            "draw_box" => format!(
                r#"(function(){{
  const parts = ({sel_json} || '').split(',').map(n => Number(n.trim()));
  if (parts.length < 4 || parts.some(isNaN)) return {{ ok: false, error: 'draw_box requires x,y,width,height' }};
  const [x, y, w, h] = parts;
  const labelText = {val_json};
  const box = document.createElement('div');
  box.className = 'atonix-ai-overlay';
  box.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:3px solid #5ed321;background:rgba(94,211,33,0.12);border-radius:6px;box-shadow:0 0 0 2px rgba(255,255,255,0.85);';
  box.style.left = x + 'px';
  box.style.top = y + 'px';
  box.style.width = Math.max(12, w) + 'px';
  box.style.height = Math.max(12, h) + 'px';
  if (labelText) {{
    const tag = document.createElement('div');
    tag.textContent = labelText;
    tag.style.cssText = 'position:absolute;top:-24px;left:0;background:#5ed321;color:#052e16;font:700 11px/1.2 sans-serif;padding:3px 7px;border-radius:4px;white-space:nowrap;';
    box.appendChild(tag);
  }}
  document.body.appendChild(box);
  return {{ ok: true, action: 'draw_box', x, y, w, h }};
}})()"#
            ),
            "clear_highlights" => r#"(function(){
  document.querySelectorAll('.atonix-ai-overlay').forEach(el => el.remove());
  return { ok: true, action: 'clear_highlights' };
})()"#.to_string(),
            "submit" => format!(
                r#"(function(){{
  const el = document.querySelector({sel_json}) || document.querySelector('form');
  if (!el) return {{ ok: false, error: 'Form not found' }};
  if (el.tagName === 'FORM') el.requestSubmit ? el.requestSubmit() : el.submit();
  else el.click();
  return {{ ok: true, action: 'submit' }};
}})()"#
            ),
            _ => return Err(format!("Unsupported browser action: {action}")),
        };

        let res = self.eval_json(app, &js).await;
        self.set_control_mode(app, "ready", None);
        let val = res?;
        if val.get("ok").and_then(|v| v.as_bool()) == Some(false) {
            let err_msg = val
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("Action failed")
                .to_string();
            return Err(err_msg);
        }
        Ok(val.to_string())
    }

    pub async fn capture_screenshot(&self, app: &AppHandle) -> Result<String, String> {
        let lbl = self.active_tab_label();
        let wv = app.get_webview(&lbl).ok_or("Browser is not open")?;
        let (tx, rx) = tokio::sync::oneshot::channel::<Result<String, String>>();

        #[cfg(target_os = "windows")]
        {
            wv.with_webview(move |platform_wv| {
                use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG;
                use webview2_com::CapturePreviewCompletedHandler;
                use windows_wv::Win32::System::Com::StructuredStorage::CreateStreamOnHGlobal;
                use windows_wv::Win32::System::Com::IStream;
                use windows_wv::Win32::Foundation::HGLOBAL;

                let tx_opt = Arc::new(Mutex::new(Some(tx)));
                let controller = platform_wv.controller();
                unsafe {
                    match (controller.CoreWebView2(), CreateStreamOnHGlobal(HGLOBAL::default(), true)) {
                        (Ok(core), Ok(stream)) => {
                            let stream_clone: IStream = stream.clone();
                            let handler = CapturePreviewCompletedHandler::create(Box::new(move |res| {
                                if let Some(sender) = tx_opt.lock().unwrap().take() {
                                    match res {
                                        Ok(()) => {
                                            let mut stat = std::mem::zeroed();
                                            if stream_clone.Stat(&mut stat, windows_wv::Win32::System::Com::STATFLAG(1)).is_ok() {
                                                let size = stat.cbSize as usize;
                                                let _ = stream_clone.Seek(0, windows_wv::Win32::System::Com::STREAM_SEEK_SET, None);
                                                let mut buf = vec![0u8; size];
                                                let mut read = 0u32;
                                                let _ = stream_clone.Read(buf.as_mut_ptr() as *mut _, size as u32, Some(&mut read));
                                                buf.truncate(read as usize);
                                                let _ = sender.send(Ok(format!("data:image/png;base64,{}", B64.encode(&buf))));
                                            } else {
                                                let _ = sender.send(Err("Failed to stat screenshot stream".into()));
                                            }
                                        }
                                        Err(e) => {
                                            let _ = sender.send(Err(e.to_string()));
                                        }
                                    }
                                }
                                Ok(())
                            }));
                            let _ = core.CapturePreview(
                                COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
                                &stream,
                                &handler,
                            );
                        }
                        (Err(e), _) | (_, Err(e)) => {
                            if let Some(sender) = tx_opt.lock().unwrap().take() {
                                let _ = sender.send(Err(e.to_string()));
                            }
                        }
                    }
                }
            })
            .map_err(|e| format!("CapturePreview failed: {e}"))?;
        }

        #[cfg(not(target_os = "windows"))]
        {
            let _ = (wv, tx);
            return Err("Screenshot capture is only supported on Windows.".into());
        }

        tokio::time::timeout(std::time::Duration::from_secs(10), rx)
            .await
            .map_err(|_| "Screenshot timed out".to_string())?
            .map_err(|_| "Screenshot channel closed".to_string())?
    }
}

fn normalize_url(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return DEFAULT_HOME_URL.to_string();
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if trimmed.contains('.') && !trimmed.contains(' ') {
        format!("https://{trimmed}")
    } else {
        format!("https://duckduckgo.com/?q={}", url_encode(trimmed))
    }
}

fn url_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            b' ' => "+".to_string(),
            _ => format!("%{:02X}", b),
        })
        .collect()
}

// Re-export url crate via tauri's dependency or simple parser
mod url_parse {
    pub type Url = tauri::Url;
}

#[cfg(target_os = "windows")]
fn bring_browser_to_top(app: &AppHandle, active_label: &str) {
    use windows_wv::Win32::Foundation::{HWND, RECT};
    use windows_wv::Win32::UI::WindowsAndMessaging::{
        GetClientRect, GetWindow, GetWindowLongW, GetWindowRect, SetWindowLongW, SetWindowPos,
        GWL_STYLE, GW_CHILD, GW_HWNDNEXT, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        WS_CLIPSIBLINGS,
    };

    if let Some(browser_wv) = app.get_webview(active_label) {
        let _ = browser_wv.with_webview(|pw| unsafe {
            let mut parent_hwnd = HWND::default();
            if pw.controller().ParentWindow(&mut parent_hwnd).is_ok() && !parent_hwnd.0.is_null() {
                let mut parent_rect = RECT::default();
                let _ = GetClientRect(parent_hwnd, &mut parent_rect);
                let full_w = parent_rect.right - parent_rect.left;

                let mut child = GetWindow(parent_hwnd, GW_CHILD).unwrap_or_default();
                let mut smaller_child: Option<HWND> = None;
                while !child.0.is_null() {
                    let style = GetWindowLongW(child, GWL_STYLE);
                    if (style & WS_CLIPSIBLINGS.0 as i32) == 0 {
                        SetWindowLongW(child, GWL_STYLE, style | WS_CLIPSIBLINGS.0 as i32);
                    }
                    let mut crect = RECT::default();
                    if GetWindowRect(child, &mut crect).is_ok() {
                        let cw = crect.right - crect.left;
                        if cw > 50 && cw < full_w - 20 {
                            smaller_child = Some(child);
                        }
                    }
                    child = GetWindow(child, GW_HWNDNEXT).unwrap_or_default();
                }
                if let Some(target) = smaller_child {
                    let _ = SetWindowPos(
                        target,
                        Some(HWND_TOP),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
            }
        });
    }
}

#[cfg(not(target_os = "windows"))]
fn bring_browser_to_top(_app: &AppHandle, _active_label: &str) {}
