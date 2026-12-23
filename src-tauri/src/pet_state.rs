//! 每只宠物的运动快照：前端每 50ms 上报一次，供跨窗口互撞与 HTTP `/state` 读取。
//! 只存内存，窗口关闭后靠 updatedAt 过期清理。

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::State;

/// 快照过期时间：超过它没有上报就视为窗口已关闭。
const STALE_MS: i64 = 5_000;

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// 一只宠物的屏幕包围盒与当前状态。
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetState {
    /// 窗口 label：pet / pet-2 / pet-3。
    pub id: String,
    /// 宠物身体包围盒（屏幕 CSS px）。
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    /// 当前速度（px/s），没在飞时为 0。
    #[serde(default)]
    pub vx: f64,
    #[serde(default)]
    pub vy: f64,
    /// 当前动画名。
    #[serde(default)]
    pub anim: String,
    #[serde(default)]
    pub sleeping: bool,
    /// 上报时刻；由宿主填充，前端不用传。
    #[serde(default)]
    pub updated_at: i64,
}

/// 全局宠物快照表。
#[derive(Default)]
pub struct PetRegistry {
    states: Mutex<HashMap<String, PetState>>,
}

impl PetRegistry {
    /// 写入一只宠物的最新快照。
    pub fn report(&self, mut state: PetState) {
        state.id = state.id.trim().chars().take(32).collect();
        if state.id.is_empty() || !state.x.is_finite() || !state.y.is_finite() {
            return;
        }
        state.updated_at = now_ms();
        if let Ok(mut states) = self.states.lock() {
            states.insert(state.id.clone(), state);
        }
    }

    /// 移除一只宠物的快照（副宠物隐藏时调用，避免残留“幽灵”参与互撞）。
    pub fn remove(&self, id: &str) {
        if let Ok(mut states) = self.states.lock() {
            states.remove(id);
        }
    }

    /// 读取所有未过期快照，按 id 排序。
    pub fn list(&self) -> Vec<PetState> {
        let cutoff = now_ms() - STALE_MS;
        let Ok(states) = self.states.lock() else {
            return Vec::new();
        };
        let mut list: Vec<PetState> = states
            .values()
            .filter(|state| state.updated_at >= cutoff)
            .cloned()
            .collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        list
    }
}

#[tauri::command]
pub fn report_pet_state(registry: State<'_, PetRegistry>, state: PetState) {
    registry.report(state);
}

#[tauri::command]
pub fn get_pet_states(registry: State<'_, PetRegistry>) -> Vec<PetState> {
    registry.list()
}
