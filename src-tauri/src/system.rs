//! 系统资源：CPU / 内存 / GPU / 网络速率 / 磁盘 / 运行时间。
//!
//! sysinfo 的 CPU 使用率按两次采样计算；前端打开资源浮层时每秒调用一次。GPU 查询走
//! Windows PDH，开销比 CPU/内存高，缓存 2 秒；磁盘列表缓存 15 秒；网络每次刷新后取
//! 自上次刷新以来的收发字节数，换算成速率。

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use sysinfo::{Disks, Gpus, Networks, System};
use tauri::State;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskStats {
    pub name: String,
    pub mount: String,
    pub total: u64,
    pub available: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuStats {
    pub name: String,
    pub vendor: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory_used: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub memory_total: Option<u64>,
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    pub cpu: f32,
    pub memory_used: u64,
    pub memory_total: u64,
    pub memory_percent: f32,
    pub swap_used: u64,
    pub swap_total: u64,
    pub uptime: u64,
    pub disks: Vec<DiskStats>,
    pub gpus: Vec<GpuStats>,
    /// 网络速率（字节/秒）；第一次采样为 0。
    pub network_down_bps: f64,
    pub network_up_bps: f64,
    pub network_total_received: u64,
    pub network_total_transmitted: u64,
}

struct DiskCache {
    at: Option<Instant>,
    list: Vec<DiskStats>,
}

struct NetSample {
    at: Option<Instant>,
    received: u64,
    transmitted: u64,
}

pub struct SystemState {
    system: Mutex<Option<System>>,
    disks: Mutex<DiskCache>,
    /// GPU 采样线程持有 Gpus（Windows PDH 句柄不是 Send），只把结果放进这里。
    gpus: Arc<Mutex<Vec<GpuStats>>>,
    networks: Mutex<Option<Networks>>,
    net_sample: Mutex<NetSample>,
}

impl Default for SystemState {
    fn default() -> Self {
        let gpus = Arc::new(Mutex::new(Vec::new()));
        let shared = Arc::clone(&gpus);
        // 后台线程独占 Gpus；PDH 需要两次采样才有利用率，所以每 2 秒刷新一次。
        let _ = std::thread::Builder::new()
            .name("deskling-gpu-sampler".into())
            .spawn(move || {
                let Ok(mut list) = Gpus::new_with_refreshed_list() else {
                    return;
                };
                loop {
                    list.refresh(true);
                    let snapshot: Vec<GpuStats> = list
                        .iter()
                        .map(|gpu| GpuStats {
                            name: gpu.model().unwrap_or("GPU").to_string(),
                            vendor: gpu.vendor().unwrap_or("").to_string(),
                            usage: gpu.usage(),
                            memory_used: gpu.used_memory(),
                            memory_total: gpu.total_memory(),
                        })
                        .collect();
                    if let Ok(mut guard) = shared.lock() {
                        *guard = snapshot;
                    }
                    std::thread::sleep(Duration::from_secs(2));
                }
            });
        Self {
            system: Mutex::new(System::new().ok()),
            disks: Mutex::new(DiskCache {
                at: None,
                list: Vec::new(),
            }),
            gpus,
            networks: Mutex::new(Networks::new_with_refreshed_list().ok()),
            net_sample: Mutex::new(NetSample {
                at: None,
                received: 0,
                transmitted: 0,
            }),
        }
    }
}

fn normalized_mount(disk: &sysinfo::Disk) -> String {
    let mount = disk.mount_point().to_string_lossy().to_string();
    let trimmed = mount.trim_end_matches(['\\', '/']);
    if trimmed.is_empty() {
        mount.clone()
    } else {
        trimmed.to_string()
    }
}

fn refresh_disks(cache: &mut DiskCache) -> Vec<DiskStats> {
    let stale = cache
        .at
        .map_or(true, |at| at.elapsed() >= Duration::from_secs(15));
    if stale {
        if let Ok(refreshed) = Disks::new_with_refreshed_list() {
            cache.list = (&refreshed)
                .into_iter()
                .filter(|disk| disk.total_space() > 0)
                .map(|disk| DiskStats {
                    name: disk.name().to_string_lossy().to_string(),
                    mount: normalized_mount(disk),
                    total: disk.total_space(),
                    available: disk.available_space(),
                })
                .collect();
            cache.at = Some(Instant::now());
        }
    }
    cache.list.clone()
}

fn refresh_network(
    networks: &mut Option<Networks>,
    sample: &mut NetSample,
) -> (f64, f64, u64, u64) {
    let Some(networks) = networks.as_mut() else {
        return (0.0, 0.0, 0, 0);
    };
    networks.refresh(true);
    let mut received = 0u64;
    let mut transmitted = 0u64;
    for (_, data) in networks.iter() {
        received = received.saturating_add(data.total_received());
        transmitted = transmitted.saturating_add(data.total_transmitted());
    }
    let now = Instant::now();
    let elapsed = sample
        .at
        .map(|at| now.duration_since(at).as_secs_f64())
        .unwrap_or(0.0);
    let (down, up) =
        if elapsed > 0.05 && received >= sample.received && transmitted >= sample.transmitted {
            (
                (received - sample.received) as f64 / elapsed,
                (transmitted - sample.transmitted) as f64 / elapsed,
            )
        } else {
            (0.0, 0.0)
        };
    sample.at = Some(now);
    sample.received = received;
    sample.transmitted = transmitted;
    (down, up, received, transmitted)
}

#[tauri::command]
pub fn system_stats(state: State<'_, SystemState>) -> SystemStats {
    let Ok(mut guard) = state.system.lock() else {
        return SystemStats::default();
    };
    let Some(system) = guard.as_mut() else {
        return SystemStats::default();
    };
    system.refresh_cpu_usage();
    system.refresh_memory();

    let memory_total = system.total_memory();
    let memory_used = system.used_memory();
    let memory_percent = if memory_total > 0 {
        memory_used as f32 / memory_total as f32 * 100.0
    } else {
        0.0
    };

    let disks = state
        .disks
        .lock()
        .map(|mut cache| refresh_disks(&mut cache))
        .unwrap_or_default();
    let gpus = state
        .gpus
        .lock()
        .map(|guard| guard.clone())
        .unwrap_or_default();
    let (down, up, total_received, total_transmitted) = state
        .networks
        .lock()
        .map(|mut networks| {
            state
                .net_sample
                .lock()
                .map(|mut sample| refresh_network(&mut networks, &mut sample))
                .unwrap_or((0.0, 0.0, 0, 0))
        })
        .unwrap_or((0.0, 0.0, 0, 0));

    SystemStats {
        cpu: system.global_cpu_usage(),
        memory_used,
        memory_total,
        memory_percent,
        swap_used: system.used_swap(),
        swap_total: system.total_swap(),
        uptime: System::uptime().unwrap_or(0),
        disks,
        gpus,
        network_down_bps: down,
        network_up_bps: up,
        network_total_received: total_received,
        network_total_transmitted: total_transmitted,
    }
}
