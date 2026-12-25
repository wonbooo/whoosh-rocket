//! 应用设置：外观、宠物、语音、聊天、行为。
//!
//! 与 `ai-settings.json`（模型服务）分开：这里是用户偏好，不碰凭据。所有字段都有默认值，
//! 旧文件缺字段时自动补；保存时做范围收敛并原子写，再向所有窗口广播 `settings-changed`。
//! 宠物包自己的 `pet.jsonc` 仍是默认值来源；这里的 size / physics / animations / persona
//! 是可选的覆盖项，没写就跟随宠物包。

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

const SETTINGS_VERSION: u32 = 1;

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettings {
    #[serde(default = "default_font_scale")]
    pub font_scale: f64,
}

impl Default for AppearanceSettings {
    fn default() -> Self {
        Self {
            font_scale: default_font_scale(),
        }
    }
}

fn default_font_scale() -> f64 {
    1.0
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionSettings {
    #[serde(default = "default_corner")]
    pub corner: String,
    #[serde(default = "default_margin_x")]
    pub margin_x: i32,
    #[serde(default = "default_margin_y")]
    pub margin_y: i32,
    #[serde(default)]
    pub remember: bool,
    #[serde(default)]
    pub x: Option<i32>,
    #[serde(default)]
    pub y: Option<i32>,
}

impl Default for PositionSettings {
    fn default() -> Self {
        Self {
            corner: default_corner(),
            margin_x: default_margin_x(),
            margin_y: default_margin_y(),
            remember: false,
            x: None,
            y: None,
        }
    }
}

fn default_corner() -> String {
    "bottom-right".into()
}
fn default_margin_x() -> i32 {
    24
}
fn default_margin_y() -> i32 {
    24
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicsSettings {
    #[serde(default = "default_gravity")]
    pub gravity: f64,
    #[serde(default = "default_restitution")]
    pub restitution: f64,
    #[serde(default = "default_ground_friction")]
    pub ground_friction: f64,
    #[serde(default = "default_throw_power")]
    pub throw_power: f64,
    #[serde(default = "default_max_throw_speed")]
    pub max_throw_speed: f64,
    #[serde(default = "default_dead_zone_speed")]
    pub dead_zone_speed: f64,
}

impl Default for PhysicsSettings {
    fn default() -> Self {
        Self {
            gravity: default_gravity(),
            restitution: default_restitution(),
            ground_friction: default_ground_friction(),
            throw_power: default_throw_power(),
            max_throw_speed: default_max_throw_speed(),
            dead_zone_speed: default_dead_zone_speed(),
        }
    }
}

fn default_gravity() -> f64 {
    1400.0
}
fn default_restitution() -> f64 {
    0.78
}
fn default_ground_friction() -> f64 {
    2.5
}
fn default_throw_power() -> f64 {
    1.0
}
fn default_max_throw_speed() -> f64 {
    3600.0
}
fn default_dead_zone_speed() -> f64 {
    500.0
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AnimationOverrides {
    #[serde(default)]
    pub idle: Option<Vec<String>>,
    #[serde(default)]
    pub clicks: Option<Vec<String>>,
    #[serde(default)]
    pub drag: Option<Vec<String>>,
    /// 睡觉三段；不写就跟随宠物包。
    #[serde(default)]
    pub sleep_start: Option<String>,
    #[serde(default)]
    pub sleep_loop: Option<String>,
    #[serde(default)]
    pub sleep_end: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoamSettings {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_roam_min")]
    pub min_seconds: u32,
    #[serde(default = "default_roam_max")]
    pub max_seconds: u32,
    #[serde(default = "default_roam_speed")]
    pub speed: f64,
}

impl Default for RoamSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            min_seconds: default_roam_min(),
            max_seconds: default_roam_max(),
            speed: default_roam_speed(),
        }
    }
}
fn default_roam_min() -> u32 {
    90
}
fn default_roam_max() -> u32 {
    240
}
fn default_roam_speed() -> f64 {
    110.0
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DreamTalkSettings {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_dream_min")]
    pub min_seconds: u32,
    #[serde(default = "default_dream_max")]
    pub max_seconds: u32,
}

impl Default for DreamTalkSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            min_seconds: default_dream_min(),
            max_seconds: default_dream_max(),
        }
    }
}
fn default_dream_min() -> u32 {
    480
}
fn default_dream_max() -> u32 {
    1200
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForegroundSettings {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub react: bool,
    /// 是否把窗口标题交给 AI；默认关闭，只根据进程名做本地反应。
    #[serde(default)]
    pub share_title: bool,
    #[serde(default = "default_foreground_seconds")]
    pub poll_seconds: u32,
}

impl Default for ForegroundSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            react: true,
            share_title: false,
            poll_seconds: 8,
        }
    }
}
fn default_foreground_seconds() -> u32 {
    8
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetSettings {
    #[serde(default = "default_pack")]
    pub pack: String,
    #[serde(default = "default_outfit")]
    pub outfit: String,
    #[serde(default)]
    pub size: Option<u32>,
    #[serde(default)]
    pub position: Option<PositionSettings>,
    #[serde(default)]
    pub physics: Option<PhysicsSettings>,
    #[serde(default)]
    pub animations: Option<AnimationOverrides>,
    #[serde(default)]
    pub roam: RoamSettings,
    #[serde(default)]
    pub dream_talk: DreamTalkSettings,
    #[serde(default)]
    pub foreground: ForegroundSettings,
}

impl Default for PetSettings {
    fn default() -> Self {
        Self {
            pack: default_pack(),
            outfit: default_outfit(),
            size: None,
            position: None,
            physics: None,
            animations: None,
            roam: RoamSettings::default(),
            dream_talk: DreamTalkSettings::default(),
            foreground: ForegroundSettings::default(),
        }
    }
}
fn default_pack() -> String {
    "lulu".into()
}
fn default_outfit() -> String {
    "default".into()
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSettings {
    #[serde(default)]
    pub enabled: bool,
    /// edge = 角色音色（在线 Edge TTS）；system = WebView2 系统语音；none = 不朗读。
    #[serde(default = "default_voice_provider")]
    pub provider: String,
    #[serde(default = "default_voice")]
    pub voice: String,
    /// 语速偏移百分比：-50..+100。
    #[serde(default)]
    pub rate: f64,
    /// 音量 0..1。
    #[serde(default = "default_volume")]
    pub volume: f64,
    #[serde(default = "default_true")]
    pub speak_chat: bool,
    #[serde(default = "default_true")]
    pub speak_mutter: bool,
    #[serde(default = "default_true")]
    pub speak_reminders: bool,
    #[serde(default = "default_true")]
    pub per_sentence: bool,
}

impl Default for VoiceSettings {
    fn default() -> Self {
        Self {
            // 用户要求「自动碎碎念默认念、待办提醒也念」；没有网络/Node 时会回落到系统语音。
            enabled: true,
            provider: default_voice_provider(),
            voice: default_voice(),
            rate: 0.0,
            volume: default_volume(),
            speak_chat: true,
            speak_mutter: true,
            speak_reminders: true,
            per_sentence: true,
        }
    }
}
fn default_voice_provider() -> String {
    "edge".into()
}
fn default_voice() -> String {
    "zh-CN-XiaoyiNeural".into()
}
fn default_volume() -> f64 {
    1.0
}
fn default_true() -> bool {
    true
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSettings {
    #[serde(default = "default_true")]
    pub show_usage: bool,
    #[serde(default = "default_true")]
    pub history_images: bool,
    #[serde(default = "default_history_images")]
    pub max_history_images: u32,
    #[serde(default = "default_true")]
    pub memes: bool,
    #[serde(default = "default_true")]
    pub tools: bool,
    #[serde(default)]
    pub ai_mutter: bool,
    /// AI 碎碎念概率（0..100）。
    #[serde(default = "default_ai_mutter_chance")]
    pub ai_mutter_chance: u32,
}

impl Default for ChatSettings {
    fn default() -> Self {
        Self {
            show_usage: true,
            history_images: true,
            max_history_images: default_history_images(),
            memes: true,
            tools: true,
            ai_mutter: false,
            ai_mutter_chance: default_ai_mutter_chance(),
        }
    }
}
fn default_history_images() -> u32 {
    4
}
fn default_ai_mutter_chance() -> u32 {
    25
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SensorSettings {
    /// 手机/平板：倾斜设备改变重力方向。
    #[serde(default)]
    pub tilt_gravity: bool,
    /// 手机/平板：摇一摇把宠物甩出去。
    #[serde(default)]
    pub shake_throw: bool,
    /// 碰撞时振动（支持的浏览器）。
    #[serde(default)]
    pub haptics: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BehaviorSettings {
    /// 空 = 跟随宠物包的人设。
    #[serde(default)]
    pub persona: String,
    #[serde(default = "default_true")]
    pub mutter_enabled: bool,
    #[serde(default = "default_mutter_min")]
    pub mutter_min_seconds: u32,
    #[serde(default = "default_mutter_max")]
    pub mutter_max_seconds: u32,
    #[serde(default = "default_memory_rounds")]
    pub memory_rounds: u32,
    /// 点击宠物时的短音效。
    #[serde(default = "default_true")]
    pub click_sound: bool,
    /// 窗口失焦时弹系统通知。
    #[serde(default = "default_true")]
    pub notifications: bool,
    /// 持久化长期记忆。
    #[serde(default = "default_true")]
    pub long_term_memory: bool,
    /// 手机/平板传感器开关。
    #[serde(default)]
    pub sensors: SensorSettings,
}

impl Default for BehaviorSettings {
    fn default() -> Self {
        Self {
            persona: String::new(),
            mutter_enabled: true,
            mutter_min_seconds: default_mutter_min(),
            mutter_max_seconds: default_mutter_max(),
            memory_rounds: default_memory_rounds(),
            click_sound: true,
            notifications: true,
            long_term_memory: true,
            sensors: SensorSettings::default(),
        }
    }
}
fn default_mutter_min() -> u32 {
    90
}
fn default_mutter_max() -> u32 {
    240
}
fn default_memory_rounds() -> u32 {
    10
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub appearance: AppearanceSettings,
    #[serde(default)]
    pub pet: PetSettings,
    /// 额外的宠物（最多 2 只），各自用 pet-2 / pet-3 窗口。
    #[serde(default)]
    pub extras: Vec<PetSettings>,
    #[serde(default)]
    pub voice: VoiceSettings,
    #[serde(default)]
    pub chat: ChatSettings,
    #[serde(default)]
    pub behavior: BehaviorSettings,
    #[serde(default)]
    pub updated_at: i64,
}

fn default_version() -> u32 {
    SETTINGS_VERSION
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            version: SETTINGS_VERSION,
            appearance: AppearanceSettings::default(),
            pet: PetSettings::default(),
            extras: Vec::new(),
            voice: VoiceSettings::default(),
            chat: ChatSettings::default(),
            behavior: BehaviorSettings::default(),
            updated_at: 0,
        }
    }
}

fn clamp_string(value: &str, max: usize) -> String {
    value.trim().chars().take(max).collect()
}

fn normalize_pet(pet: &mut PetSettings) {
    pet.pack = clamp_string(&pet.pack, 64);
    if pet.pack.is_empty() {
        pet.pack = default_pack();
    }
    pet.outfit = clamp_string(&pet.outfit, 64);
    if pet.outfit.is_empty() {
        pet.outfit = default_outfit();
    }
    if let Some(size) = pet.size {
        pet.size = Some(size.clamp(200, 620));
    }
    if let Some(position) = pet.position.as_mut() {
        if !matches!(
            position.corner.as_str(),
            "bottom-right" | "bottom-left" | "top-right" | "top-left"
        ) {
            position.corner = default_corner();
        }
        position.margin_x = position.margin_x.clamp(-400, 400);
        position.margin_y = position.margin_y.clamp(-400, 400);
    }
    if let Some(physics) = pet.physics.as_mut() {
        physics.gravity = physics.gravity.clamp(0.0, 8000.0);
        physics.restitution = physics.restitution.clamp(0.0, 1.0);
        physics.ground_friction = physics.ground_friction.clamp(0.0, 20.0);
        physics.throw_power = physics.throw_power.clamp(0.1, 3.0);
        physics.max_throw_speed = physics.max_throw_speed.clamp(100.0, 8000.0);
        physics.dead_zone_speed = physics.dead_zone_speed.clamp(0.0, 2000.0);
    }
    if let Some(animations) = pet.animations.as_mut() {
        for pool in [
            animations.idle.as_mut(),
            animations.clicks.as_mut(),
            animations.drag.as_mut(),
        ]
        .into_iter()
        .flatten()
        {
            pool.retain(|name| !name.trim().is_empty());
        }
    }
    pet.roam.min_seconds = pet.roam.min_seconds.clamp(10, 3600);
    pet.roam.max_seconds = pet.roam.max_seconds.clamp(pet.roam.min_seconds, 7200);
    pet.roam.speed = pet.roam.speed.clamp(20.0, 600.0);
    pet.dream_talk.min_seconds = pet.dream_talk.min_seconds.clamp(30, 3600);
    pet.dream_talk.max_seconds = pet
        .dream_talk
        .max_seconds
        .clamp(pet.dream_talk.min_seconds, 7200);
    pet.foreground.poll_seconds = pet.foreground.poll_seconds.clamp(2, 120);
}

fn normalize(mut settings: AppSettings) -> AppSettings {
    settings.version = SETTINGS_VERSION;
    settings.appearance.font_scale = settings.appearance.font_scale.clamp(0.8, 1.35);

    normalize_pet(&mut settings.pet);
    settings.extras.truncate(2);
    for extra in &mut settings.extras {
        normalize_pet(extra);
    }

    settings.voice.provider = clamp_string(&settings.voice.provider, 64);
    if settings.voice.provider.is_empty() {
        settings.voice.provider = default_voice_provider();
    }
    settings.voice.voice = clamp_string(&settings.voice.voice, 80);
    if settings.voice.voice.is_empty() {
        settings.voice.voice = default_voice();
    }
    settings.voice.rate = settings.voice.rate.clamp(-50.0, 100.0);
    settings.voice.volume = settings.voice.volume.clamp(0.0, 1.0);

    settings.chat.max_history_images = settings.chat.max_history_images.clamp(0, 8);
    settings.chat.ai_mutter_chance = settings.chat.ai_mutter_chance.clamp(0, 100);

    settings.behavior.persona = settings
        .behavior
        .persona
        .trim()
        .chars()
        .take(2000)
        .collect();
    settings.behavior.mutter_min_seconds = settings.behavior.mutter_min_seconds.clamp(10, 3600);
    settings.behavior.mutter_max_seconds = settings
        .behavior
        .mutter_max_seconds
        .clamp(settings.behavior.mutter_min_seconds, 7200);
    settings.behavior.memory_rounds = settings.behavior.memory_rounds.clamp(1, 50);
    settings
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::ai::data_dir(app)?.join("settings.json"))
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsEnvelope {
    pub exists: bool,
    pub settings: AppSettings,
}

// 所有偏好写入在同一进程内串行，只有保存成功才换版本。读取旧版无时间戳的文件使用 0。
static WRITE_LOCK: Mutex<()> = Mutex::new(());

fn read_settings(path: &Path) -> Result<SettingsEnvelope, String> {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok(SettingsEnvelope {
                exists: false,
                settings: AppSettings::default(),
            });
        }
        Err(e) => return Err(format!("偏好读取失败，已保留原文件。{e}")),
    };
    let settings = serde_json::from_str::<AppSettings>(&text)
        .map_err(|_| "偏好文件损坏，已保留。请检查应用数据目录内的 settings.json")?;
    if settings.version > SETTINGS_VERSION
        || !(0..9_007_199_254_740_991).contains(&settings.updated_at)
    {
        return Err("无法读取此版本的偏好文件，已保留原文件。".into());
    }
    Ok(SettingsEnvelope {
        exists: true,
        settings: normalize(settings),
    })
}

fn save(path: &Path, settings: AppSettings) -> Result<AppSettings, String> {
    let _lock = WRITE_LOCK.lock().map_err(|_| "偏好存储暂不可用")?;
    let revision = read_settings(path)?.settings.updated_at;
    if revision != settings.updated_at {
        return Err("偏好已被其他窗口更新。请核对修改后重新保存。".into());
    }
    let mut normalized = normalize(settings);
    normalized.updated_at = now_ms().max(revision + 1);
    let json = serde_json::to_string_pretty(&normalized).map_err(|e| e.to_string())?;
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, json).map_err(|e| format!("保存设置失败：{e}"))?;
    std::fs::rename(&temp, path).map_err(|e| format!("保存设置失败：{e}"))?;
    Ok(normalized)
}

#[tauri::command]
pub fn settings_get(app: AppHandle) -> Result<SettingsEnvelope, String> {
    read_settings(&settings_path(&app)?)
}

#[tauri::command]
pub fn settings_save(app: AppHandle, settings: AppSettings) -> Result<AppSettings, String> {
    let saved = save(&settings_path(&app)?, settings)?;
    let _ = app.emit("settings-changed", &saved);
    Ok(saved)
}

#[tauri::command]
pub fn settings_reset(app: AppHandle, expected: i64) -> Result<AppSettings, String> {
    settings_save(
        app,
        AppSettings {
            updated_at: expected,
            ..Default::default()
        },
    )
}

/// 给设置窗口更新标题/可见性用；真正的窗口创建在 lib.rs。
#[tauri::command]
pub fn settings_window_focus(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("settings") {
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{normalize, read_settings, save, AppSettings, PetSettings};

    #[test]
    fn saves_are_versioned_and_stale_updates_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("settings.json");
        let empty = read_settings(&file).unwrap();
        assert!(!empty.exists);
        assert_eq!(empty.settings.updated_at, 0);
        std::fs::write(&file, r#"{"appearance":{"fontScale":1.1}}"#).unwrap();
        let old = read_settings(&file).unwrap().settings;
        let first = save(&file, old.clone()).unwrap();
        assert!(first.updated_at > 0);
        assert_eq!(
            first.updated_at,
            read_settings(&file).unwrap().settings.updated_at
        );
        assert!(save(&file, old).is_err());
        let rev = first.updated_at;
        let next = save(&file, first).unwrap();
        assert!(next.updated_at > rev);
        assert_eq!(next.appearance.font_scale, 1.1);
    }

    #[test]
    fn unreadable_preferences_are_not_replaced_with_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("settings.json");
        for data in ["{", r#"{"version":999}"#, r#"{"updatedAt":-1}"#] {
            std::fs::write(&file, data).unwrap();
            assert!(read_settings(&file).is_err());
            assert!(save(&file, AppSettings::default()).is_err());
            assert_eq!(std::fs::read_to_string(&file).unwrap(), data);
        }
    }

    #[test]
    fn keeps_at_most_two_extras_and_clamps() {
        let settings = AppSettings {
            extras: vec![
                PetSettings {
                    pack: "  ".into(),
                    size: Some(9999),
                    ..PetSettings::default()
                };
                3
            ],
            ..Default::default()
        };
        let normalized = normalize(settings);
        assert_eq!(normalized.extras.len(), 2);
        assert_eq!(normalized.extras[0].pack, "lulu");
        assert_eq!(normalized.extras[0].size, Some(620));
    }

    #[test]
    fn clamps_voice_and_font_ranges() {
        let mut settings = AppSettings::default();
        settings.appearance.font_scale = 9.0;
        settings.voice.rate = 999.0;
        settings.voice.volume = -1.0;
        let normalized = normalize(settings);
        assert_eq!(normalized.appearance.font_scale, 1.35);
        assert_eq!(normalized.voice.rate, 100.0);
        assert_eq!(normalized.voice.volume, 0.0);
    }
}
