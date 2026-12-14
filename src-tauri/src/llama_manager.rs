use crate::logger::DiagnosticLogger;
use crate::types::{AppSettings, BackendState, BackendStatusState, InferenceStreamEvent, ModelProfile};
use futures_util::StreamExt;
use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[cfg(windows)]
use std::os::windows::io::AsRawHandle;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
use windows::Win32::Foundation::{CloseHandle, HANDLE};
#[cfg(windows)]
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
    SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[cfg(windows)]
struct JobGuard(HANDLE);

#[cfg(windows)]
unsafe impl Send for JobGuard {}
#[cfg(windows)]
unsafe impl Sync for JobGuard {}

#[cfg(windows)]
impl Drop for JobGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = TerminateJobObject(self.0, 1);
            let _ = CloseHandle(self.0);
        }
    }
}

struct RunningProcess {
    child: Child,
    #[cfg(windows)]
    _job: Option<JobGuard>,
}

pub struct LlamaManager {
    pub state: Arc<Mutex<BackendState>>,
    process: Arc<Mutex<Option<RunningProcess>>>,
    logs: Arc<Mutex<VecDeque<String>>>,
    app_handle: Arc<Mutex<Option<AppHandle>>>,
    logger: Arc<DiagnosticLogger>,
    cancel_inference: Arc<AtomicBool>,
}

impl LlamaManager {
    pub fn new(logger: Arc<DiagnosticLogger>) -> Self {
        Self {
            state: Arc::new(Mutex::new(BackendState::default())),
            process: Arc::new(Mutex::new(None)),
            logs: Arc::new(Mutex::new(VecDeque::with_capacity(500))),
            app_handle: Arc::new(Mutex::new(None)),
            logger,
            cancel_inference: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn stop_inference(&self) {
        self.cancel_inference.store(true, Ordering::SeqCst);
        self.logger.info("Inference", "Inference generation stop requested by user");
    }

    pub fn set_app_handle(&self, handle: AppHandle) {
        if let Ok(mut g) = self.app_handle.lock() {
            *g = Some(handle);
        }
    }

    fn emit_state(&self) {
        if let (Ok(h_guard), Ok(s_guard)) = (self.app_handle.lock(), self.state.lock()) {
            if let Some(app) = h_guard.as_ref() {
                let _ = app.emit("backend-state", &*s_guard);
            }
        }
    }

    fn push_log(&self, line: String) {
        if let Ok(mut logs) = self.logs.lock() {
            if logs.len() >= 500 {
                logs.pop_front();
            }
            logs.push_back(line.clone());
        }
        if let Ok(h_guard) = self.app_handle.lock() {
            if let Some(app) = h_guard.as_ref() {
                let _ = app.emit("backend-log", line);
            }
        }
    }

    pub fn get_logs(&self) -> Vec<String> {
        self.logs
            .lock()
            .map(|l| l.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn get_state(&self) -> BackendState {
        self.state.lock().map(|s| s.clone()).unwrap_or_default()
    }

    pub fn detect_binary(&self, configured_path: &str) -> Option<PathBuf> {
        if !configured_path.trim().is_empty() {
            let p = PathBuf::from(configured_path.trim());
            if p.is_file() {
                return Some(p);
            }
        }

        let bin_name = if cfg!(windows) { "llama-server.exe" } else { "llama-server" };

        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                let candidates = [
                    dir.join("resources").join("llama").join(bin_name),
                    dir.join("llama").join(bin_name),
                    dir.join(bin_name),
                    dir.join("..").join("..").join("resources").join("llama").join(bin_name),
                ];
                for c in candidates {
                    if c.is_file() {
                        return Some(c);
                    }
                }
            }
        }

        let dev_candidate = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("llama")
            .join(bin_name);
        if dev_candidate.is_file() {
            return Some(dev_candidate);
        }

        if let Ok(path_var) = std::env::var("PATH") {
            for entry in std::env::split_paths(&path_var) {
                let candidate = entry.join(bin_name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }

        None
    }

    pub fn detect_sd_binary(&self, custom_path: &str) -> Option<PathBuf> {
        let names = if cfg!(windows) {
            vec!["sd-cli.exe", "sd.exe"]
        } else {
            vec!["sd-cli", "sd"]
        };

        if !custom_path.trim().is_empty() {
            let p = PathBuf::from(custom_path.trim());
            if p.is_file() {
                return Some(p);
            }
        }

        let mut search_dirs: Vec<PathBuf> = Vec::new();
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(exe_dir) = exe_path.parent() {
                search_dirs.push(exe_dir.join("resources").join("sd"));
                search_dirs.push(exe_dir.join("sd"));
                search_dirs.push(exe_dir.to_path_buf());
                if let Some(parent) = exe_dir.parent() {
                    search_dirs.push(parent.join("resources").join("sd"));
                }
            }
        }
        if let Ok(cwd) = std::env::current_dir() {
            search_dirs.push(cwd.join("resources").join("sd"));
            search_dirs.push(cwd.join("src-tauri").join("resources").join("sd"));
        }

        for dir in search_dirs {
            for n in &names {
                let candidate = dir.join(n);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        None
    }

    fn find_sd_support_file(dirs: &[&Path], configured: &str, patterns: &[&str]) -> Option<PathBuf> {
        if !configured.trim().is_empty() {
            let p = PathBuf::from(configured.trim());
            if p.is_file() {
                return Some(p);
            }
        }
        for dir in dirs {
            if let Ok(entries) = std::fs::read_dir(dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if !p.is_file() {
                        continue;
                    }
                    let name = p
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_lowercase();
                    if patterns.iter().any(|pat| name.contains(pat)) {
                        return Some(p);
                    }
                }
            }
        }
        None
    }

    pub async fn generate_image(
        &self,
        model: &ModelProfile,
        prompt: &str,
        settings: &AppSettings,
        out_dir: &Path,
    ) -> Result<(PathBuf, String), String> {
        let sd_bin = self
            .detect_sd_binary(&settings.sd_executable_path)
            .ok_or_else(|| {
                "stable-diffusion.cpp (sd-cli.exe) not found. Configure path in Settings -> Runtime."
                    .to_string()
            })?;
        let model_path = Path::new(&model.file_path);
        if !model_path.is_file() {
            return Err(format!("Image model file not found: {}", model.file_path));
        }

        let _ = std::fs::create_dir_all(out_dir);
        let ts = chrono::Utc::now().timestamp_millis();
        let out_file = out_dir.join(format!("atonix_img_{ts}.png"));

        let lower_name = format!(
            "{} {} {}",
            model.file_name, model.display_name, model.architecture
        )
        .to_lowercase();
        let is_flux = lower_name.contains("flux");
        let is_schnell = lower_name.contains("schnell");

        let mut search_dirs: Vec<&Path> = Vec::new();
        if let Some(p) = model_path.parent() {
            search_dirs.push(p);
        }
        let default_dir_path = PathBuf::from(settings.default_model_dir.trim());
        if !settings.default_model_dir.trim().is_empty() && default_dir_path.is_dir() {
            search_dirs.push(default_dir_path.as_path());
        }

        let mut cmd = tokio::process::Command::new(&sd_bin);
        if let Some(parent) = sd_bin.parent() {
            cmd.current_dir(parent);
        }
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        if is_flux {
            let vae = Self::find_sd_support_file(
                &search_dirs,
                &settings.sd_vae_path,
                &["ae.safetensors", "flux_vae", "flux-vae", "vae"],
            );
            let clip_l = Self::find_sd_support_file(
                &search_dirs,
                &settings.sd_clip_l_path,
                &["clip_l", "clip-l"],
            );
            let t5xxl = Self::find_sd_support_file(
                &search_dirs,
                &settings.sd_t5xxl_path,
                &["t5xxl", "t5-xxl"],
            );

            let mut missing = Vec::new();
            if vae.is_none() {
                missing.push("FLUX VAE (ae.safetensors)");
            }
            if clip_l.is_none() {
                missing.push("CLIP-L (clip_l.safetensors)");
            }
            if t5xxl.is_none() {
                missing.push("T5-XXL (t5xxl_fp8_e4m3fn.safetensors or t5xxl_q4_k.gguf)");
            }
            if !missing.is_empty() {
                return Err(format!(
                    "FLUX requires 3 support files not found in model folder or Settings -> Runtime: {}. Place them in the same folder as your FLUX .gguf or select them in Settings -> Runtime.",
                    missing.join(", ")
                ));
            }

            cmd.arg("--diffusion-model")
                .arg(&model.file_path)
                .arg("--vae")
                .arg(vae.unwrap())
                .arg("--clip_l")
                .arg(clip_l.unwrap())
                .arg("--t5xxl")
                .arg(t5xxl.unwrap())
                .arg("--cfg-scale")
                .arg("1.0")
                .arg("--steps")
                .arg(if is_schnell { "4" } else { "20" });
        } else {
            cmd.arg("-m")
                .arg(&model.file_path)
                .arg("--cfg-scale")
                .arg("7.0")
                .arg("--steps")
                .arg("20");
            if let Some(vae) = Self::find_sd_support_file(
                &search_dirs,
                &settings.sd_vae_path,
                &["sdxl_vae", "vae"],
            ) {
                cmd.arg("--vae").arg(vae);
            }
        }

        cmd.arg("--offload-to-cpu")
            .arg("--vae-tiling")
            .arg("-W")
            .arg("1024")
            .arg("-H")
            .arg("1024")
            .arg("-p")
            .arg(prompt)
            .arg("-o")
            .arg(&out_file);

        self.push_log(format!("[SD] Generating image with {}...", model.display_name));
        let output = cmd
            .output()
            .await
            .map_err(|e| format!("Failed to run sd-cli: {e}"))?;

        if !output.status.success() {
            let err_txt = String::from_utf8_lossy(&output.stderr);
            let out_txt = String::from_utf8_lossy(&output.stdout);
            let tail = if !err_txt.trim().is_empty() {
                err_txt.lines().rev().take(6).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" | ")
            } else {
                out_txt.lines().rev().take(6).collect::<Vec<_>>().into_iter().rev().collect::<Vec<_>>().join(" | ")
            };
            return Err(format!("Image generation failed: {tail}"));
        }

        let bytes = std::fs::read(&out_file)
            .map_err(|e| format!("Generated image file missing: {e}"))?;
        use base64::Engine as _;
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        Ok((out_file, b64))
    }

    pub fn stop_model(&self) -> Result<BackendState, String> {
        {
            let mut proc_guard = self.process.lock().map_err(|e| e.to_string())?;
            if let Some(mut running) = proc_guard.take() {
                let _ = running.child.kill();
                let _ = running.child.wait();
                // Dropping running._job terminates the entire job object tree cleanly
            }
        }

        {
            let mut st = self.state.lock().map_err(|e| e.to_string())?;
            st.status = BackendStatusState::Stopped;
            st.active_model_id = None;
            st.active_model_name = None;
            st.active_model_kind = None;
            st.active_paired_model_id = None;
            st.active_paired_model_name = None;
            st.active_paired_model_kind = None;
            st.load_progress = 0;
            st.load_message = "Stopped".to_string();
            st.last_error = None;
            st.tokens_per_sec = None;
            st.response_time_ms = None;
            st.vram_used_mb = None;
            st.context_used_tokens = None;
            st.context_total_tokens = None;
            st.gpu_offloaded_layers = None;
            st.cpu_offloaded_layers = None;
            st.pid = None;
        }
        self.push_log("[ATONIX] Backend stopped and resources released.".to_string());
        self.logger.info("Backend", "Backend stopped and model unloaded");
        self.emit_state();
        Ok(self.get_state())
    }

    pub async fn start_model(
        &self,
        model: &ModelProfile,
        paired_model: Option<&ModelProfile>,
        settings: &AppSettings,
    ) -> Result<BackendState, String> {
        // Validate model file and parameters before touching any running process
        let model_path = Path::new(&model.file_path);
        if !model_path.is_file() {
            return Err(format!("Model file not found: {}", model.file_path));
        }
        // Standalone Txt-to-Image model: run via stable-diffusion.cpp, never llama-server
        if model.model_kind == "txt_to_image" {
            let _sd_bin = self
                .detect_sd_binary(&settings.sd_executable_path)
                .ok_or_else(|| {
                    "stable-diffusion.cpp (sd-cli.exe) not found. Configure path in Settings -> Runtime."
                        .to_string()
                })?;
            self.stop_model()?;
            {
                let mut st = self.state.lock().map_err(|e| e.to_string())?;
                st.status = BackendStatusState::Running;
                st.active_model_id = Some(model.id.clone());
                st.active_model_name = Some(model.display_name.clone());
                st.active_model_kind = Some("txt_to_image".to_string());
                st.active_paired_model_id = None;
                st.active_paired_model_name = None;
                st.active_paired_model_kind = None;
                st.load_progress = 100;
                st.load_message = "Ready (stable-diffusion.cpp Vulkan)".to_string();
                st.last_error = None;
            }
            self.push_log(format!("[SD] Image generator ready: {}", model.display_name));
            self.emit_state();
            return Ok(self.get_state());
        }

        let binary = self
            .detect_binary(&settings.llama_executable_path)
            .ok_or_else(|| "llama-server.exe not found. Configure path in Settings -> Runtime.".to_string())?;

        let ctx = if model.default_context_window != 4096 && model.default_context_window >= 256 {
            model.default_context_window
        } else {
            settings.default_context_window.max(512)
        };
        let gpu_layers = if settings.hardware_acceleration == "cpu" {
            0
        } else {
            model.default_gpu_layers.max(0)
        };
        let threads = model.default_threads.max(1);
        let llama_port: u16 = 8081;

        // Cleanly stop any existing model first (prevents duplicate backend processes)
        self.stop_model()?;

        {
            let mut st = self.state.lock().map_err(|e| e.to_string())?;
            st.status = BackendStatusState::Loading;
            st.active_model_id = Some(model.id.clone());
            st.active_model_name = Some(model.display_name.clone());
            st.active_model_kind = Some(model.model_kind.clone());
            st.active_paired_model_id = paired_model.map(|p| p.id.clone());
            st.active_paired_model_name = paired_model.map(|p| p.display_name.clone());
            st.active_paired_model_kind = paired_model.map(|p| p.model_kind.clone());
            st.llama_port = llama_port;
            st.load_progress = 15;
            st.load_message = "Starting llama-server...".to_string();
            st.last_error = None;
            st.context_total_tokens = Some(ctx);
            st.context_used_tokens = Some(0);
            st.gpu_offloaded_layers = Some(gpu_layers);
        }
        self.emit_state();

        let mut cmd = Command::new(&binary);
        if let Some(parent) = binary.parent() {
            cmd.current_dir(parent);
        }

        cmd.arg("-m")
            .arg(&model.file_path)
            .arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg(llama_port.to_string())
            .arg("-c")
            .arg(ctx.to_string())
            .arg("-ngl")
            .arg(gpu_layers.to_string())
            .arg("-t")
            .arg(threads.to_string())
            .arg("-b")
            .arg(settings.batch_size.max(32).to_string())
            .arg("-ub")
            .arg(settings.ubatch_size.max(32).to_string())
            .arg("-np")
            .arg(settings.parallel_slots.max(1).to_string());

        if settings.flash_attention {
            cmd.arg("-fa").arg("on");
        }
        if settings.gpu_device_index > 0 {
            cmd.arg("--main-gpu").arg(settings.gpu_device_index.to_string());
        }
        if !settings.use_mmap || settings.ram_offload_limit_mb > 0 {
            cmd.arg("--no-mmap");
        }
        if settings.use_mlock {
            cmd.arg("--mlock");
        }
        if !settings.kv_cache_type.is_empty() && settings.kv_cache_type != "f16" {
            cmd.arg("-ctk").arg(&settings.kv_cache_type);
            cmd.arg("-ctv").arg(&settings.kv_cache_type);
        }
        if settings.max_vram_share_mb > 0 {
            // Reserve (total_vram - max_vram_share_mb) as margin so overflow spills to System RAM
            let total_vram_mb = crate::telemetry::TelemetryService::new()
                .poll_once_with_provider(self, &settings.telemetry_provider)
                .vram_total_mb
                .value
                .map(|v| v.round() as u32)
                .unwrap_or(12288);
            let margin_mb = total_vram_mb.saturating_sub(settings.max_vram_share_mb).max(512);
            cmd.arg("--fit").arg("on");
            cmd.arg("--fit-target").arg(margin_mb.to_string());
        } else if settings.vram_fit_mode {
            cmd.arg("--fit").arg("on");
        } else {
            cmd.arg("--fit").arg("off");
        }
        if settings.kv_unified {
            cmd.arg("--kv-unified");
        }
        if !settings.kv_offload_to_gpu {
            cmd.arg("--no-kv-offload");
        }
        if let Some(paired) = paired_model {
            let p_path = Path::new(&paired.file_path);
            if p_path.is_file() && (paired.model_kind == "img_to_text" || paired.file_name.to_lowercase().contains("mmproj")) {
                cmd.arg("--mmproj").arg(&paired.file_path);
                if !settings.mmproj_offload_to_gpu {
                    cmd.arg("--no-mmproj-offload");
                }
            }
        }

        // Safely parse extra args without invoking a shell
        for arg in settings.extra_backend_args.split_whitespace() {
            if !arg.is_empty() {
                cmd.arg(arg);
            }
        }

        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        self.push_log(format!(
            "[ATONIX] Launching {} ({} | ngl={} | ctx={} | threads={})",
            binary.display(),
            model.display_name,
            gpu_layers,
            ctx,
            threads
        ));

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn llama-server.exe: {e}"))?;

        let pid = child.id();

        #[cfg(windows)]
        let job_guard = unsafe {
            let job = CreateJobObjectW(None, None).ok();
            if let Some(j) = job {
                let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let _ = SetInformationJobObject(
                    j,
                    JobObjectExtendedLimitInformation,
                    &info as *const _ as *const _,
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                let proc_handle = HANDLE(child.as_raw_handle() as _);
                let _ = AssignProcessToJobObject(j, proc_handle);
                Some(JobGuard(j))
            } else {
                None
            }
        };

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        {
            let mut proc_guard = self.process.lock().map_err(|e| e.to_string())?;
            *proc_guard = Some(RunningProcess {
                child,
                #[cfg(windows)]
                _job: job_guard,
            });
        }

        {
            let mut st = self.state.lock().map_err(|e| e.to_string())?;
            st.pid = Some(pid);
            st.load_progress = 30;
            st.load_message = "Loading model weights...".to_string();
        }
        self.emit_state();

        // Stream stdout/stderr
        let logs_ref = Arc::clone(&self.logs);
        let state_ref = Arc::clone(&self.state);
        let app_ref = Arc::clone(&self.app_handle);

        let spawn_reader = |stream: Box<dyn std::io::Read + Send>| {
            let logs_c = Arc::clone(&logs_ref);
            let state_c = Arc::clone(&state_ref);
            let app_c = Arc::clone(&app_ref);
            std::thread::spawn(move || {
                let reader = BufReader::new(stream);
                for line_res in reader.lines() {
                    let Ok(line) = line_res else { break };
                    if let Ok(mut l) = logs_c.lock() {
                        if l.len() >= 500 {
                            l.pop_front();
                        }
                        l.push_back(line.clone());
                    }
                    if let Ok(h) = app_c.lock() {
                        if let Some(app) = h.as_ref() {
                            let _ = app.emit("backend-log", &line);
                        }
                    }
                    if line.contains("llm_load_tensors") || line.contains("offloading") {
                        if let Ok(mut st) = state_c.lock() {
                            if st.status == BackendStatusState::Loading {
                                st.load_progress = 65;
                                st.load_message = "Offloading tensors to GPU/RAM...".to_string();
                            }
                        }
                    } else if line.contains("server is listening") {
                        if let Ok(mut st) = state_c.lock() {
                            st.load_progress = 95;
                            st.load_message = "Verifying health endpoint...".to_string();
                        }
                    }
                }
            });
        };

        if let Some(out) = stdout {
            spawn_reader(Box::new(out));
        }
        if let Some(err) = stderr {
            spawn_reader(Box::new(err));
        }

        // Poll /health until ready or process exits
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(2))
            .build()
            .map_err(|e| e.to_string())?;
        let health_url = format!("http://127.0.0.1:{llama_port}/health");

        for _ in 0..180 {
            // Check if process exited prematurely
            {
                let mut proc_guard = self.process.lock().map_err(|e| e.to_string())?;
                if let Some(ref mut running) = *proc_guard {
                    if let Ok(Some(exit_status)) = running.child.try_wait() {
                        *proc_guard = None;
                        let detail = self
                            .logs
                            .lock()
                            .ok()
                            .and_then(|logs| {
                                let is_generic = |l: &str| {
                                    let low = l.to_lowercase();
                                    low.contains("exiting due to model loading error")
                                        || low.ends_with("failed to load model")
                                        || low.contains("failed to load model from")
                                        || low.contains("common_init_: failed to load model")
                                        || low.contains("load_model: failed to load model")
                                        || low.contains("common_fit_params:")
                                };
                                logs.iter()
                                    .rev()
                                    .find(|l| {
                                        !is_generic(l)
                                            && (l.contains(" E ")
                                                || l.to_lowercase().contains("error")
                                                || l.to_lowercase().contains("unknown")
                                                || l.contains("REMOVED"))
                                    })
                                    .or_else(|| {
                                        logs.iter().rev().find(|l| {
                                            l.contains(" E ") || l.to_lowercase().contains("error")
                                        })
                                    })
                                    .cloned()
                            });
                        let err_msg = match detail {
                            Some(d) => format!("llama-server exited ({exit_status}): {d}"),
                            None => format!("llama-server exited prematurely ({exit_status})"),
                        };
                        self.logger.error("Backend", &err_msg);
                        let mut st = self.state.lock().map_err(|e| e.to_string())?;
                        st.status = BackendStatusState::Error;
                        st.load_progress = 0;
                        st.load_message = "Failed to load model".to_string();
                        st.last_error = Some(err_msg.clone());
                        st.pid = None;
                        drop(st);
                        self.emit_state();
                        return Err(err_msg);
                    }
                } else {
                    return Err("Model load cancelled".to_string());
                }
            }

            if let Ok(resp) = client.get(&health_url).send().await {
                if resp.status().is_success() {
                    let mut st = self.state.lock().map_err(|e| e.to_string())?;
                    st.status = BackendStatusState::Running;
                    st.load_progress = 100;
                    st.load_message = "Running".to_string();
                    st.last_error = None;
                    drop(st);
                    self.push_log("[ATONIX] llama-server health check passed. Model is Running.".to_string());
                    self.logger.info("Model", format!("Model '{}' loaded and running on port {}", model.display_name, llama_port));
                    self.emit_state();
                    return Ok(self.get_state());
                }
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }

        let _ = self.stop_model();
        Err("Timed out waiting for llama-server /health readiness".to_string())
    }

    pub fn update_inference_metrics(
        &self,
        tokens_per_sec: Option<f64>,
        response_time_ms: Option<u64>,
        context_used_tokens: Option<u32>,
    ) {
        if let Ok(mut st) = self.state.lock() {
            if tokens_per_sec.is_some() {
                st.tokens_per_sec = tokens_per_sec;
            }
            if response_time_ms.is_some() {
                st.response_time_ms = response_time_ms;
            }
            if context_used_tokens.is_some() {
                st.context_used_tokens = context_used_tokens;
            }
        }
        self.emit_state();
    }

    pub fn increment_active_requests(&self, delta: i32) {
        if let Ok(mut st) = self.state.lock() {
            if delta > 0 {
                st.active_requests = st.active_requests.saturating_add(delta as u32);
            } else {
                st.active_requests = st.active_requests.saturating_sub((-delta) as u32);
            }
        }
        self.emit_state();
    }

    pub async fn stream_chat_completion(
        &self,
        request_id: String,
        messages: Vec<serde_json::Value>,
        temperature: f32,
        top_p: f32,
        top_k: u32,
        repeat_penalty: f32,
        max_tokens: u32,
    ) -> Result<(), String> {
        let backend = self.get_state();
        if backend.status != BackendStatusState::Running {
            return Err("No model is currently running".to_string());
        }

        self.cancel_inference.store(false, Ordering::SeqCst);
        self.increment_active_requests(1);

        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(300))
            .build()
            .map_err(|e| e.to_string())?;

        let url = format!("http://127.0.0.1:{}/v1/chat/completions", backend.llama_port);
        let started = Instant::now();

        let resp = client
            .post(&url)
            .json(&serde_json::json!({
                "messages": messages,
                "temperature": temperature,
                "top_p": top_p,
                "top_k": top_k,
                "repeat_penalty": repeat_penalty,
                "max_tokens": max_tokens,
                "stream": true,
                "stream_options": { "include_usage": true }
            }))
            .send()
            .await
            .map_err(|e| {
                self.increment_active_requests(-1);
                self.logger.error("Inference", format!("Stream request failed: {e}"));
                format!("Inference request failed: {e}")
            })?;

        if !resp.status().is_success() {
            let status = resp.status();
            let txt = resp.text().await.unwrap_or_default();
            self.increment_active_requests(-1);
            let msg = format!("llama-server returned {status}: {txt}");
            self.logger.error("Inference", &msg);
            return Err(msg);
        }

        let mut byte_stream = resp.bytes_stream();
        let mut ttft_ms: Option<u64> = None;
        let mut input_tokens = 0u64;
        let mut output_tokens = 0u64;
        let mut tokens_per_sec: Option<f64> = None;
        let mut buffer = String::new();

        let emit_ev = |ev: InferenceStreamEvent| {
            if let Ok(h) = self.app_handle.lock() {
                if let Some(app) = h.as_ref() {
                    let _ = app.emit("inference-stream", ev);
                }
            }
        };

        while let Some(chunk_res) = byte_stream.next().await {
            if self.cancel_inference.load(Ordering::SeqCst) {
                break;
            }
            match chunk_res {
                Ok(bytes) => {
                    buffer.push_str(&String::from_utf8_lossy(&bytes));
                    while let Some(pos) = buffer.find('\n') {
                        let line = buffer[..pos].trim().to_string();
                        buffer.drain(..=pos);
                        if let Some(data) = line.strip_prefix("data: ") {
                            if data == "[DONE]" {
                                continue;
                            }
                            if let Ok(val) = serde_json::from_str::<serde_json::Value>(data) {
                                let delta = val
                                    .pointer("/choices/0/delta/content")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("")
                                    .to_string();

                                if !delta.is_empty() && ttft_ms.is_none() {
                                    ttft_ms = Some(started.elapsed().as_millis() as u64);
                                }

                                if let Some(u) = val.get("usage") {
                                    if let Some(p) = u.get("prompt_tokens").and_then(|v| v.as_u64()) {
                                        input_tokens = p;
                                    }
                                    if let Some(c) = u.get("completion_tokens").and_then(|v| v.as_u64()) {
                                        output_tokens = c;
                                    }
                                }
                                if let Some(tps) = val.pointer("/timings/predicted_per_second").and_then(|v| v.as_f64()) {
                                    tokens_per_sec = Some(tps);
                                }

                                if !delta.is_empty() {
                                    emit_ev(InferenceStreamEvent {
                                        request_id: request_id.clone(),
                                        delta,
                                        done: false,
                                        input_tokens,
                                        output_tokens,
                                        tokens_per_sec,
                                        ttft_ms,
                                        latency_ms: started.elapsed().as_millis() as u64,
                                        error: None,
                                    });
                                }
                            }
                        }
                    }
                }
                Err(e) => {
                    self.increment_active_requests(-1);
                    self.logger.error("Inference", format!("Stream read error: {e}"));
                    emit_ev(InferenceStreamEvent {
                        request_id: request_id.clone(),
                        delta: String::new(),
                        done: true,
                        input_tokens,
                        output_tokens,
                        tokens_per_sec,
                        ttft_ms,
                        latency_ms: started.elapsed().as_millis() as u64,
                        error: Some(e.to_string()),
                    });
                    return Err(e.to_string());
                }
            }
        }

        let latency_ms = started.elapsed().as_millis() as u64;
        if tokens_per_sec.is_none() && output_tokens > 0 && latency_ms > 0 {
            tokens_per_sec = Some(output_tokens as f64 / (latency_ms as f64 / 1000.0));
        }

        self.increment_active_requests(-1);
        self.update_inference_metrics(
            tokens_per_sec,
            Some(latency_ms),
            Some((input_tokens + output_tokens) as u32),
        );

        emit_ev(InferenceStreamEvent {
            request_id,
            delta: String::new(),
            done: true,
            input_tokens,
            output_tokens,
            tokens_per_sec,
            ttft_ms,
            latency_ms,
            error: None,
        });

        Ok(())
    }
}
