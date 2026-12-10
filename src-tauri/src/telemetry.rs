use crate::llama_manager::LlamaManager;
use crate::types::{HardwareTelemetry, MetricValue};
use chrono::Utc;
use std::sync::{Arc, Mutex};
use sysinfo::{Pid, ProcessesToUpdate, System};

#[cfg(windows)]
use windows::core::Interface;
#[cfg(windows)]
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, IDXGIAdapter3, IDXGIFactory1, DXGI_MEMORY_SEGMENT_GROUP_LOCAL,
    DXGI_QUERY_VIDEO_MEMORY_INFO,
};
#[cfg(windows)]
use windows::Win32::System::Memory::{OpenFileMappingW, FILE_MAP_READ};
#[cfg(windows)]
use windows::Win32::Foundation::CloseHandle;

pub struct TelemetryService {
    latest: Arc<Mutex<HardwareTelemetry>>,
    sys: Mutex<System>,
}

impl TelemetryService {
    pub fn new() -> Self {
        let mut sys = System::new_all();
        sys.refresh_all();
        let initial = HardwareTelemetry {
            timestamp: Utc::now().to_rfc3339(),
            gpu_name: "Detecting GPU...".to_string(),
            gpu_provider_status: "Initializing".to_string(),
            gpu_utilization: MetricValue::unavailable("%", "Unavailable"),
            gpu_power_watts: MetricValue::unavailable("W", "Unavailable"),
            gpu_core_clock_mhz: MetricValue::unavailable("MHz", "Unavailable"),
            gpu_mem_clock_mhz: MetricValue::unavailable("MHz", "Unavailable"),
            gpu_memory_utilization: MetricValue::unavailable("%", "Unavailable"),
            vram_used_mb: MetricValue::unavailable("MB", "Unavailable"),
            vram_total_mb: MetricValue::unavailable("MB", "Unavailable"),
            gpu_temp_c: MetricValue::unavailable("C", "Unavailable"),
            gpu_hotspot_temp_c: MetricValue::unavailable("C", "Unavailable"),
            gpu_fan_rpm: MetricValue::unavailable("RPM", "Unavailable"),
            cpu_name: sys
                .cpus()
                .first()
                .map(|c| c.brand().trim().to_string())
                .unwrap_or_else(|| "Unknown CPU".to_string()),
            cpu_utilization: MetricValue::unavailable("%", "Sysinfo"),
            cpu_clock_mhz: MetricValue::unavailable("MHz", "Sysinfo"),
            cpu_temp_c: MetricValue::unavailable("C", "Unavailable"),
            ram_total_mb: MetricValue::unavailable("MB", "Sysinfo"),
            ram_used_mb: MetricValue::unavailable("MB", "Sysinfo"),
            ram_available_mb: MetricValue::unavailable("MB", "Sysinfo"),
            model_ram_mb: MetricValue::unavailable("MB", "Process"),
            model_vram_mb: MetricValue::unavailable("MB", "DXGI"),
            rtss_connected: false,
            adl_connected: false,
            nvml_connected: false,
        };
        Self {
            latest: Arc::new(Mutex::new(initial)),
            sys: Mutex::new(sys),
        }
    }

    pub fn get_latest(&self) -> HardwareTelemetry {
        self.latest.lock().map(|t| t.clone()).unwrap_or_else(|_| {
            Self::new().latest.lock().unwrap().clone()
        })
    }

    pub fn poll_once(&self, llama: &LlamaManager) -> HardwareTelemetry {
        self.poll_once_with_provider(llama, "auto")
    }

    pub fn poll_once_with_provider(&self, llama: &LlamaManager, provider_pref: &str) -> HardwareTelemetry {
        let backend = llama.get_state();
        let mut snap = self.get_latest();
        snap.timestamp = Utc::now().to_rfc3339();

        // 1. CPU & RAM via sysinfo
        if let Ok(mut sys) = self.sys.lock() {
            sys.refresh_cpu_all();
            sys.refresh_memory();

            let cpu_usage = sys.global_cpu_usage() as f64;
            snap.cpu_utilization = MetricValue::some((cpu_usage * 10.0).round() / 10.0, "%", "Sysinfo");

            if let Some(cpu) = sys.cpus().first() {
                if !cpu.brand().trim().is_empty() {
                    snap.cpu_name = cpu.brand().trim().to_string();
                }
                let freq = cpu.frequency() as f64;
                if freq > 0.0 {
                    snap.cpu_clock_mhz = MetricValue::some(freq, "MHz", "Sysinfo");
                }
            }

            let total_mb = sys.total_memory() as f64 / (1024.0 * 1024.0);
            let avail_mb = sys.available_memory() as f64 / (1024.0 * 1024.0);
            let used_mb = (total_mb - avail_mb).max(0.0);
            snap.ram_total_mb = MetricValue::some(total_mb.round(), "MB", "Sysinfo");
            snap.ram_used_mb = MetricValue::some(used_mb.round(), "MB", "Sysinfo");
            snap.ram_available_mb = MetricValue::some(avail_mb.round(), "MB", "Sysinfo");

            if let Some(pid) = backend.pid {
                let spid = Pid::from_u32(pid);
                sys.refresh_processes(ProcessesToUpdate::Some(&[spid]), true);
                if let Some(proc_info) = sys.process(spid) {
                    let proc_mb = proc_info.memory() as f64 / (1024.0 * 1024.0);
                    snap.model_ram_mb = MetricValue::some(proc_mb.round(), "MB", "Process");
                } else {
                    snap.model_ram_mb = MetricValue::unavailable("MB", "Process");
                }
            } else {
                snap.model_ram_mb = MetricValue::unavailable("MB", "Process");
            }
        }

        // 2. Dynamic GPU Telemetry: DXGI + PDH + Vendor Provider (AMD ADL / NVIDIA NVML / PDH Fallback)
        #[cfg(windows)]
        {
            let mut vendor_id: u32 = 0;
            if let Some(dxgi) = query_dxgi_primary_gpu() {
                vendor_id = dxgi.vendor_id;
                snap.gpu_name = dxgi.name;
                let sys_vram_mb = query_pdh_gpu_dedicated_vram_mb().unwrap_or(dxgi.vram_used_mb);
                snap.vram_used_mb = MetricValue::some(sys_vram_mb.round(), "MB", if sys_vram_mb > dxgi.vram_used_mb { "PDH" } else { "DXGI" });
                snap.vram_total_mb = MetricValue::some(dxgi.vram_total_mb.round(), "MB", "DXGI");
                if dxgi.vram_total_mb > 0.0 {
                    let pct = (sys_vram_mb / dxgi.vram_total_mb) * 100.0;
                    snap.gpu_memory_utilization = MetricValue::some((pct * 10.0).round() / 10.0, "%", "PDH/DXGI");
                }
                if backend.pid.is_some() {
                    snap.model_vram_mb = MetricValue::some(sys_vram_mb.round(), "MB", "PDH/DXGI");
                } else {
                    snap.model_vram_mb = MetricValue::unavailable("MB", "DXGI");
                }
            }

            snap.adl_connected = false;
            snap.nvml_connected = false;

            // Respect user Telemetry Provider preference ("auto" | "adl" | "nvml" | "dxgi" | "rtss")
            let pref = provider_pref.to_lowercase();
            let try_adl = match pref.as_str() {
                "adl" => true,
                "nvml" | "dxgi" | "rtss" => false,
                _ => vendor_id == 0x1002 || vendor_id == 0,
            };
            let try_nvml = match pref.as_str() {
                "nvml" => true,
                "adl" | "dxgi" | "rtss" => false,
                _ => vendor_id == 0x10DE || vendor_id == 0,
            };

            if try_nvml {
                if let Some(nvml) = query_nvidia_nvml() {
                    snap.nvml_connected = true;
                    snap.gpu_provider_status = "DXGI + NVIDIA NVML Connected".to_string();
                    snap.gpu_utilization = nvml.gpu_util.map(|v| MetricValue::some(v, "%", "NVIDIA NVML")).unwrap_or_else(|| MetricValue::unavailable("%", "NVIDIA NVML"));
                    snap.gpu_power_watts = nvml.power_watts.map(|v| MetricValue::some(v, "W", "NVIDIA NVML")).unwrap_or_else(|| MetricValue::unavailable("W", "NVIDIA NVML"));
                    snap.gpu_core_clock_mhz = nvml.core_clock.map(|v| MetricValue::some(v, "MHz", "NVIDIA NVML")).unwrap_or_else(|| MetricValue::unavailable("MHz", "NVIDIA NVML"));
                    snap.gpu_mem_clock_mhz = nvml.mem_clock.map(|v| MetricValue::some(v, "MHz", "NVIDIA NVML")).unwrap_or_else(|| MetricValue::unavailable("MHz", "NVIDIA NVML"));
                    snap.gpu_temp_c = nvml.temp_c.map(|v| MetricValue::some(v, "C", "NVIDIA NVML")).unwrap_or_else(|| MetricValue::unavailable("C", "NVIDIA NVML"));
                    snap.gpu_hotspot_temp_c = MetricValue::unavailable("C", "NVIDIA NVML");
                    snap.gpu_fan_rpm = nvml.fan_pct.map(|v| MetricValue::some(v, "%", "NVIDIA NVML")).unwrap_or_else(|| MetricValue::unavailable("%", "NVIDIA NVML"));
                    if let (Some(used), Some(total)) = (nvml.vram_used_mb, nvml.vram_total_mb) {
                        snap.vram_used_mb = MetricValue::some(used.round(), "MB", "NVIDIA NVML");
                        snap.vram_total_mb = MetricValue::some(total.round(), "MB", "NVIDIA NVML");
                        if total > 0.0 {
                            snap.gpu_memory_utilization = MetricValue::some(((used / total) * 1000.0).round() / 10.0, "%", "NVIDIA NVML");
                        }
                    }
                }
            }

            if !snap.nvml_connected && try_adl {
                if let Some(adl) = query_amd_adl() {
                    snap.adl_connected = true;
                    snap.gpu_provider_status = "DXGI + AMD ADL Connected".to_string();
                    snap.gpu_utilization = adl.gpu_util.map(|v| MetricValue::some(v, "%", "AMD ADL")).unwrap_or_else(|| MetricValue::unavailable("%", "AMD ADL"));
                    snap.gpu_power_watts = adl.power_watts.map(|v| MetricValue::some(v, "W", "AMD ADL")).unwrap_or_else(|| MetricValue::unavailable("W", "AMD ADL"));
                    snap.gpu_core_clock_mhz = adl.core_clock.map(|v| MetricValue::some(v, "MHz", "AMD ADL")).unwrap_or_else(|| MetricValue::unavailable("MHz", "AMD ADL"));
                    snap.gpu_mem_clock_mhz = adl.mem_clock.map(|v| MetricValue::some(v, "MHz", "AMD ADL")).unwrap_or_else(|| MetricValue::unavailable("MHz", "AMD ADL"));
                    snap.gpu_temp_c = adl.edge_temp.map(|v| MetricValue::some(v, "C", "AMD ADL")).unwrap_or_else(|| MetricValue::unavailable("C", "AMD ADL"));
                    snap.gpu_hotspot_temp_c = adl.hotspot_temp.map(|v| MetricValue::some(v, "C", "AMD ADL")).unwrap_or_else(|| MetricValue::unavailable("C", "AMD ADL"));
                    snap.gpu_fan_rpm = adl.fan_rpm.map(|v| MetricValue::some(v, "RPM", "AMD ADL")).unwrap_or_else(|| MetricValue::unavailable("RPM", "AMD ADL"));
                }
            }

            // Generic WDDM fallback via Windows PDH if neither vendor DLL succeeded
            if !snap.adl_connected && !snap.nvml_connected {
                if let Some(util) = query_pdh_gpu_utilization() {
                    snap.gpu_utilization = MetricValue::some((util * 10.0).round() / 10.0, "%", "Windows PDH");
                }
                if pref == "rtss" {
                    snap.gpu_provider_status = if check_rtss_shared_memory() {
                        "RTSS Shared Memory + DXGI".to_string()
                    } else {
                        "RTSS Selected (Not Running)".to_string()
                    };
                } else {
                    snap.gpu_provider_status = "DXGI + Windows PDH Connected".to_string();
                }
            }

            // Optional RTSS Shared Memory check
            snap.rtss_connected = check_rtss_shared_memory();
        }

        // Update backend state VRAM readout if a model is running
        if let Ok(mut b_state) = llama.state.lock() {
            if b_state.active_model_id.is_some() {
                b_state.vram_used_mb = snap.vram_used_mb.value;
            }
        }

        if let Ok(mut latest) = self.latest.lock() {
            *latest = snap.clone();
        }
        snap
    }
}

#[cfg(windows)]
struct DxgiInfo {
    name: String,
    vendor_id: u32,
    vram_used_mb: f64,
    vram_total_mb: f64,
}

#[cfg(windows)]
fn query_dxgi_primary_gpu() -> Option<DxgiInfo> {
    unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
        let mut best: Option<DxgiInfo> = None;
        let mut best_vram = 0u64;

        let mut i = 0u32;
        while let Ok(adapter) = factory.EnumAdapters1(i) {
            i += 1;
            if let Ok(desc) = adapter.GetDesc1() {
                // Skip software/WARP adapters (flag 2 = DXGI_ADAPTER_FLAG_SOFTWARE)
                if (desc.Flags & 2) != 0 {
                    continue;
                }
                let dedicated = desc.DedicatedVideoMemory as u64;
                if dedicated >= best_vram {
                    if let Ok(adapter3) = adapter.cast::<IDXGIAdapter3>() {
                        let mut mem_info = DXGI_QUERY_VIDEO_MEMORY_INFO::default();
                        if adapter3
                            .QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_LOCAL, &mut mem_info)
                            .is_ok()
                        {
                            let name_end = desc
                                .Description
                                .iter()
                                .position(|&c| c == 0)
                                .unwrap_or(desc.Description.len());
                            let name = String::from_utf16_lossy(&desc.Description[..name_end]).trim().to_string();
                            best_vram = dedicated;
                            best = Some(DxgiInfo {
                                name,
                                vendor_id: desc.VendorId,
                                vram_used_mb: mem_info.CurrentUsage as f64 / (1024.0 * 1024.0),
                                vram_total_mb: dedicated as f64 / (1024.0 * 1024.0),
                            });
                        }
                    }
                }
            }
        }
        best
    }
}

#[cfg(windows)]
fn query_pdh_gpu_utilization() -> Option<f64> {
    query_pdh_counter_max("\\GPU Engine(*)\\Utilization Percentage", 1.0)
}

#[cfg(windows)]
fn query_pdh_gpu_dedicated_vram_mb() -> Option<f64> {
    query_pdh_counter_max("\\GPU Adapter Memory(*)\\Dedicated Usage", 1.0 / (1024.0 * 1024.0))
}

#[cfg(windows)]
fn query_pdh_counter_max(counter_path: &str, scale: f64) -> Option<f64> {
    use libloading::{Library, Symbol};
    use std::ffi::c_void;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct PdhFmtCountervalue {
        c_status: u32,
        double_value: f64,
    }

    #[repr(C)]
    struct PdhFmtCountervalueItemW {
        sz_name: *const u16,
        fmt_value: PdhFmtCountervalue,
    }

    type PdhOpenQueryW = unsafe extern "system" fn(*const u16, usize, *mut isize) -> i32;
    type PdhAddEnglishCounterW = unsafe extern "system" fn(isize, *const u16, usize, *mut isize) -> i32;
    type PdhCollectQueryData = unsafe extern "system" fn(isize) -> i32;
    type PdhGetFormattedCounterArrayW = unsafe extern "system" fn(isize, u32, *mut u32, *mut u32, *mut c_void) -> i32;
    type PdhCloseQuery = unsafe extern "system" fn(isize) -> i32;

    const PDH_FMT_DOUBLE: u32 = 0x00000200;

    unsafe {
        let lib = Library::new("pdh.dll").ok()?;
        let open_q: Symbol<PdhOpenQueryW> = lib.get(b"PdhOpenQueryW\0").ok()?;
        let add_c: Symbol<PdhAddEnglishCounterW> = lib.get(b"PdhAddEnglishCounterW\0").ok()?;
        let collect: Symbol<PdhCollectQueryData> = lib.get(b"PdhCollectQueryData\0").ok()?;
        let get_arr: Symbol<PdhGetFormattedCounterArrayW> = lib.get(b"PdhGetFormattedCounterArrayW\0").ok()?;
        let close_q: Symbol<PdhCloseQuery> = lib.get(b"PdhCloseQuery\0").ok()?;

        let mut query: isize = 0;
        if open_q(std::ptr::null(), 0, &mut query) != 0 {
            return None;
        }
        let mut path: Vec<u16> = counter_path.encode_utf16().collect();
        path.push(0);
        let mut counter: isize = 0;
        if add_c(query, path.as_ptr(), 0, &mut counter) != 0 {
            let _ = close_q(query);
            return None;
        }
        if collect(query) != 0 {
            let _ = close_q(query);
            return None;
        }

        let mut buf_size: u32 = 0;
        let mut item_count: u32 = 0;
        let _ = get_arr(counter, PDH_FMT_DOUBLE, &mut buf_size, &mut item_count, std::ptr::null_mut());
        let mut max_val: f64 = 0.0;
        if buf_size > 0 {
            let mut buf = vec![0u8; buf_size as usize];
            if get_arr(counter, PDH_FMT_DOUBLE, &mut buf_size, &mut item_count, buf.as_mut_ptr() as *mut c_void) == 0 {
                let items = std::slice::from_raw_parts(buf.as_ptr() as *const PdhFmtCountervalueItemW, item_count as usize);
                for it in items {
                    if it.fmt_value.c_status == 0 {
                        let v = it.fmt_value.double_value * scale;
                        if v > max_val {
                            max_val = v;
                        }
                    }
                }
            }
        }
        let _ = close_q(query);
        if max_val > 0.0 { Some(max_val) } else { None }
    }
}

#[cfg(windows)]
struct NvmlMetrics {
    gpu_util: Option<f64>,
    power_watts: Option<f64>,
    core_clock: Option<f64>,
    mem_clock: Option<f64>,
    temp_c: Option<f64>,
    fan_pct: Option<f64>,
    vram_used_mb: Option<f64>,
    vram_total_mb: Option<f64>,
}

#[cfg(windows)]
fn query_nvidia_nvml() -> Option<NvmlMetrics> {
    use libloading::{Library, Symbol};
    use std::ffi::c_void;

    #[repr(C)]
    #[derive(Default)]
    struct NvmlUtilization {
        gpu: u32,
        memory: u32,
    }

    #[repr(C)]
    #[derive(Default)]
    struct NvmlMemory {
        total: u64,
        free: u64,
        used: u64,
    }

    type NvmlInit = unsafe extern "C" fn() -> i32;
    type NvmlShutdown = unsafe extern "C" fn() -> i32;
    type NvmlDeviceGetHandle = unsafe extern "C" fn(u32, *mut *mut c_void) -> i32;
    type NvmlGetUtil = unsafe extern "C" fn(*mut c_void, *mut NvmlUtilization) -> i32;
    type NvmlGetPower = unsafe extern "C" fn(*mut c_void, *mut u32) -> i32;
    type NvmlGetClock = unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32;
    type NvmlGetTemp = unsafe extern "C" fn(*mut c_void, u32, *mut u32) -> i32;
    type NvmlGetFan = unsafe extern "C" fn(*mut c_void, *mut u32) -> i32;
    type NvmlGetMem = unsafe extern "C" fn(*mut c_void, *mut NvmlMemory) -> i32;

    unsafe {
        let lib = Library::new("nvml.dll").ok()?;
        let init: Symbol<NvmlInit> = lib.get(b"nvmlInit_v2\0").ok()?;
        let shutdown: Symbol<NvmlShutdown> = lib.get(b"nvmlShutdown\0").ok()?;
        let get_handle: Symbol<NvmlDeviceGetHandle> = lib.get(b"nvmlDeviceGetHandleByIndex_v2\0").ok()?;

        if init() != 0 {
            return None;
        }

        let mut dev: *mut c_void = std::ptr::null_mut();
        let mut out: Option<NvmlMetrics> = None;

        if get_handle(0, &mut dev) == 0 && !dev.is_null() {
            let mut util = NvmlUtilization::default();
            let gpu_util = lib
                .get::<NvmlGetUtil>(b"nvmlDeviceGetUtilizationRates\0")
                .ok()
                .and_then(|f| if f(dev, &mut util) == 0 { Some(util.gpu as f64) } else { None });

            let mut mw: u32 = 0;
            let power_watts = lib
                .get::<NvmlGetPower>(b"nvmlDeviceGetPowerUsage\0")
                .ok()
                .and_then(|f| if f(dev, &mut mw) == 0 { Some((mw as f64 / 100.0).round() / 10.0) } else { None });

            let mut clk_gfx: u32 = 0;
            let mut clk_mem: u32 = 0;
            let get_clk = lib.get::<NvmlGetClock>(b"nvmlDeviceGetClockInfo\0").ok();
            let core_clock = get_clk.as_ref().and_then(|f| if f(dev, 0, &mut clk_gfx) == 0 { Some(clk_gfx as f64) } else { None });
            let mem_clock = get_clk.as_ref().and_then(|f| if f(dev, 2, &mut clk_mem) == 0 { Some(clk_mem as f64) } else { None });

            let mut temp: u32 = 0;
            let temp_c = lib
                .get::<NvmlGetTemp>(b"nvmlDeviceGetTemperature\0")
                .ok()
                .and_then(|f| if f(dev, 0, &mut temp) == 0 { Some(temp as f64) } else { None });

            let mut fan: u32 = 0;
            let fan_pct = lib
                .get::<NvmlGetFan>(b"nvmlDeviceGetFanSpeed\0")
                .ok()
                .and_then(|f| if f(dev, &mut fan) == 0 { Some(fan as f64) } else { None });

            let mut mem = NvmlMemory::default();
            let (vram_used_mb, vram_total_mb) = lib
                .get::<NvmlGetMem>(b"nvmlDeviceGetMemoryInfo\0")
                .ok()
                .and_then(|f| {
                    if f(dev, &mut mem) == 0 {
                        Some((Some(mem.used as f64 / (1024.0 * 1024.0)), Some(mem.total as f64 / (1024.0 * 1024.0))))
                    } else {
                        None
                    }
                })
                .unwrap_or((None, None));

            out = Some(NvmlMetrics {
                gpu_util,
                power_watts,
                core_clock,
                mem_clock,
                temp_c,
                fan_pct,
                vram_used_mb,
                vram_total_mb,
            });
        }

        let _ = shutdown();
        out
    }
}

#[cfg(windows)]
fn check_rtss_shared_memory() -> bool {
    unsafe {
        let wide: Vec<u16> = "RTSSSharedMemoryV2\0".encode_utf16().collect();
        if let Ok(handle) = OpenFileMappingW(FILE_MAP_READ.0, false, windows::core::PCWSTR(wide.as_ptr())) {
            if !handle.is_invalid() {
                let _ = CloseHandle(handle);
                return true;
            }
        }
        false
    }
}

#[cfg(windows)]
struct AdlMetrics {
    gpu_util: Option<f64>,
    power_watts: Option<f64>,
    core_clock: Option<f64>,
    mem_clock: Option<f64>,
    edge_temp: Option<f64>,
    hotspot_temp: Option<f64>,
    fan_rpm: Option<f64>,
}

// AMD ADL PMLog structures (ADL_PMLOG_MAX_SENSORS = 256)
#[cfg(windows)]
#[repr(C)]
#[derive(Copy, Clone)]
struct AdlSingleSensorData {
    supported: i32,
    value: i32,
}

#[cfg(windows)]
#[repr(C)]
struct AdlPmLogDataOutput {
    size: i32,
    sensors: [AdlSingleSensorData; 256],
}

#[cfg(windows)]
#[repr(C)]
#[derive(Copy, Clone)]
struct AdlAdapterInfo {
    i_size: i32,
    i_adapter_index: i32,
    str_udid: [u8; 256],
    i_bus_number: i32,
    i_device_number: i32,
    i_function_number: i32,
    i_vendor_id: i32,
    str_adapter_name: [u8; 256],
    str_display_name: [u8; 256],
    i_present: i32,
    i_exist: i32,
    str_driver_path: [u8; 256],
    str_driver_path_ext: [u8; 256],
    str_pnp_string: [u8; 256],
    i_os_display_index: i32,
}

#[cfg(windows)]
unsafe extern "C" fn adl_alloc(size: i32) -> *mut std::ffi::c_void {
    let layout = std::alloc::Layout::from_size_align(size.max(1) as usize, 8).unwrap();
    std::alloc::alloc_zeroed(layout) as *mut std::ffi::c_void
}

#[cfg(windows)]
fn query_amd_adl() -> Option<AdlMetrics> {
    use libloading::{Library, Symbol};
    use std::ffi::c_void;

    type AdlMalloc = unsafe extern "C" fn(i32) -> *mut c_void;
    type Adl2MainCreate = unsafe extern "C" fn(AdlMalloc, i32, *mut *mut c_void) -> i32;
    type Adl2MainDestroy = unsafe extern "C" fn(*mut c_void) -> i32;
    type Adl2AdapterNumGet = unsafe extern "C" fn(*mut c_void, *mut i32) -> i32;
    type Adl2AdapterInfoGet = unsafe extern "C" fn(*mut c_void, *mut AdlAdapterInfo, i32) -> i32;
    type Adl2PmLogQuery = unsafe extern "C" fn(*mut c_void, i32, *mut AdlPmLogDataOutput) -> i32;

    unsafe {
        let lib = Library::new("atiadlxx.dll").ok()?;
        let create: Symbol<Adl2MainCreate> = lib.get(b"ADL2_Main_Control_Create\0").ok()?;
        let destroy: Symbol<Adl2MainDestroy> = lib.get(b"ADL2_Main_Control_Destroy\0").ok()?;
        let num_get: Symbol<Adl2AdapterNumGet> = lib.get(b"ADL2_Adapter_NumberOfAdapters_Get\0").ok()?;
        let info_get: Symbol<Adl2AdapterInfoGet> = lib.get(b"ADL2_Adapter_AdapterInfo_Get\0").ok()?;
        let pmlog_get: Symbol<Adl2PmLogQuery> = lib.get(b"ADL2_New_QueryPMLogData_Get\0").ok()?;

        let mut ctx: *mut c_void = std::ptr::null_mut();
        if create(adl_alloc, 1, &mut ctx) != 0 || ctx.is_null() {
            return None;
        }

        let mut count: i32 = 0;
        let mut result: Option<AdlMetrics> = None;

        if num_get(ctx, &mut count) == 0 && count > 0 {
            let mut infos: Vec<AdlAdapterInfo> = vec![std::mem::zeroed(); count as usize];
            let buf_size = (count as usize * std::mem::size_of::<AdlAdapterInfo>()) as i32;
            if info_get(ctx, infos.as_mut_ptr(), buf_size) == 0 {
                for info in infos {
                    if info.i_vendor_id == 1002 || info.i_vendor_id == 0x1002 {
                        let mut out: AdlPmLogDataOutput = std::mem::zeroed();
                        out.size = std::mem::size_of::<AdlPmLogDataOutput>() as i32;
                        if pmlog_get(ctx, info.i_adapter_index, &mut out) == 0 {
                            let get_sensor = |idx: usize| -> Option<f64> {
                                let s = out.sensors.get(idx)?;
                                if s.supported != 0 {
                                    Some(s.value as f64)
                                } else {
                                    None
                                }
                            };
                            // Verified ADL_PMLOG_SENSORS indices for RDNA2/Radeon
                            result = Some(AdlMetrics {
                                core_clock: get_sensor(1),     // ADL_PMLOG_CLK_GFXCLK
                                mem_clock: get_sensor(2),      // ADL_PMLOG_CLK_MEMCLK
                                edge_temp: get_sensor(8),      // ADL_PMLOG_TEMPERATURE_EDGE
                                fan_rpm: get_sensor(14),       // ADL_PMLOG_FAN_RPM
                                gpu_util: get_sensor(23),      // ADL_PMLOG_GFX_ACTIVITY
                                hotspot_temp: get_sensor(27),  // ADL_PMLOG_TEMPERATURE_HOTSPOT
                                power_watts: get_sensor(41)
                                    .or_else(|| get_sensor(39))
                                    .or_else(|| get_sensor(40)),
                            });
                            break;
                        }
                    }
                }
            }
        }

        let _ = destroy(ctx);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unavailable_metrics_never_fabricate_values() {
        let m = MetricValue::unavailable("W", "AMD ADL");
        assert!(m.value.is_none());
        assert_eq!(m.unit, "W");
    }

    #[test]
    fn telemetry_poll_reads_real_system_ram() {
        let svc = TelemetryService::new();
        let llama = LlamaManager::new(crate::logger::DiagnosticLogger::new());
        let snap = svc.poll_once(&llama);
        assert!(snap.ram_total_mb.value.unwrap_or(0.0) > 1000.0);
    }
}
