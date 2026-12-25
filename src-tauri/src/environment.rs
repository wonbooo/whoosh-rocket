//! 环境（城市 + 当前天气）。
//!
//! 对齐 dsh-pet：首选 UAPI（一次请求同时给城市与天气，按出口 IP 自动定位），
//! 失败回落到 ip-api / ipwho.is 定位 + Open-Meteo 天气。所有失败都折成空事实，
//! 不抛错——对话和碎碎念不能因为查天气挂掉。`fresh` 跳过缓存强制重查。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::AppHandle;

const UAPI_URL: &str = "https://uapis.cn/api/v1/misc/weather";
const IP_API_URL: &str = "http://ip-api.com/json/?lang=zh-CN&fields=status,city,regionName,country";
const IP_WHO_URL: &str = "https://ipwho.is/";
const GEOCODE_URL: &str = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL: &str = "https://api.open-meteo.com/v1/forecast";
const AIR_URL: &str = "https://air-quality-api.open-meteo.com/v1/air-quality";

const UAPI_TTL: Duration = Duration::from_secs(10 * 60);
const IP_TTL: Duration = Duration::from_secs(6 * 60 * 60);
const GEO_TTL: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const WEATHER_TTL: Duration = Duration::from_secs(60 * 60);
const FORECAST_TTL: Duration = Duration::from_secs(30 * 60);
const GEO_CACHE_MAX: usize = 32;

/// 当前天气快照，字段对齐 dsh-pet 的 WeatherSnapshot（前端按 camelCase 读）。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherFacts {
    pub city: String,
    pub temperature_c: f64,
    pub apparent_c: f64,
    pub humidity_percent: f64,
    pub wind_kph: f64,
    pub code: i64,
    pub summary: String,
    /// UAPI 给 `HH:mm` 或「N分钟前」；Open-Meteo 给本地 ISO 时刻。
    pub observed_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub precipitation: Option<f64>,
    /// 当前空气质量（US AQI）；UAPI 有就直接用，否则由 Open-Meteo 补。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aqi: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aqi_category: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForecastHour {
    pub time: String,
    pub temperature_c: f64,
    pub code: i64,
    pub summary: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub precipitation_probability: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub precipitation_mm: Option<f64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForecastDay {
    pub date: String,
    pub code: i64,
    pub summary: String,
    pub temperature_max_c: f64,
    pub temperature_min_c: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub precipitation_probability: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub precipitation_mm: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wind_max_kph: Option<f64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForecastFacts {
    pub hours: Vec<ForecastHour>,
    pub days: Vec<ForecastDay>,
    pub timezone: String,
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AirQualityFacts {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub us_aqi: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pm2_5: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pm10: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
}

/// 由预报推算的天气提醒（不是气象台官方预警）。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherAlert {
    pub kind: String,
    pub level: String,
    pub title: String,
    pub detail: String,
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentFacts {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub region: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub city: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub weather: Option<WeatherFacts>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forecast: Option<ForecastFacts>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub air: Option<AirQualityFacts>,
    #[serde(skip_serializing_if = "Vec::is_empty", default)]
    pub alerts: Vec<WeatherAlert>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alerts_note: Option<String>,
}

#[derive(Clone)]
struct CityLocation {
    city: String,
    region: String,
}

#[derive(Clone)]
struct Place {
    name: String,
    latitude: f64,
    longitude: f64,
}

#[derive(Clone)]
struct UapiEnvironment {
    region: String,
    city: String,
    weather: WeatherFacts,
}

#[derive(Clone)]
struct Cached<T> {
    at: Instant,
    value: T,
}

fn uapi_cache() -> &'static Mutex<HashMap<String, Cached<UapiEnvironment>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Cached<UapiEnvironment>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn ip_cache() -> &'static Mutex<Option<Cached<CityLocation>>> {
    static CACHE: OnceLock<Mutex<Option<Cached<CityLocation>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

fn geo_cache() -> &'static Mutex<HashMap<String, Cached<Place>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Cached<Place>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

type WeatherCache = Mutex<Option<(String, Cached<WeatherFacts>)>>;
fn weather_cache() -> &'static WeatherCache {
    static CACHE: OnceLock<WeatherCache> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

fn forecast_cache() -> &'static Mutex<HashMap<String, Cached<ForecastFacts>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Cached<ForecastFacts>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn air_cache() -> &'static Mutex<HashMap<String, Cached<AirQualityFacts>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Cached<AirQualityFacts>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("deskling/0.1")
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("环境客户端创建失败：{e}"))
}

// ---------- 城市设置：environment.json；兼容旧 weather.json ----------

#[derive(Serialize, Deserialize, Default)]
struct EnvironmentSettings {
    #[serde(default)]
    city: String,
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::ai::data_dir(app)?.join("environment.json"))
}

fn legacy_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::ai::data_dir(app)?.join("weather.json"))
}

fn read_city(file: &std::path::Path) -> Option<String> {
    std::fs::read_to_string(file)
        .ok()
        .and_then(|text| serde_json::from_str::<EnvironmentSettings>(&text).ok())
        .map(|settings| settings.city.trim().to_string())
        .filter(|city| !city.is_empty())
}

pub fn get_city(app: &AppHandle) -> String {
    if let Ok(file) = settings_path(app) {
        if let Some(city) = read_city(&file) {
            return city;
        }
    }
    // 旧版本把城市存在 weather.json，读一次做迁移；保存时写新文件。
    legacy_settings_path(app)
        .ok()
        .and_then(|file| read_city(&file))
        .unwrap_or_default()
}

fn set_city(app: &AppHandle, city: &str) -> Result<(), String> {
    let file = settings_path(app)?;
    let settings = EnvironmentSettings {
        city: city.trim().to_string(),
    };
    let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(file, json).map_err(|e| format!("保存城市失败：{e}"))
}

// ---------- 小工具 ----------

fn text_of(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string)
}

fn num_of(value: Option<&Value>) -> Option<f64> {
    match value {
        Some(Value::Number(number)) => number.as_f64(),
        Some(Value::String(text)) => {
            let text = text.trim();
            if text.is_empty() {
                None
            } else {
                text.parse::<f64>().ok().filter(|value| value.is_finite())
            }
        }
        _ => None,
    }
}

async fn get_json(client: &reqwest::Client, url: &str, params: &[(&str, String)]) -> Option<Value> {
    let response = client.get(url).query(params).send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    response.json::<Value>().await.ok()
}

fn nonempty(value: String) -> Option<String> {
    let value = value.trim().to_string();
    if value.is_empty() {
        None
    } else {
        Some(value)
    }
}

// ---------- UAPI ----------

/// 蒲福风级 0–12 级对应风速区间中值（km/h），与 dsh-pet 同一张表。
const WIND_KPH_BY_LEVEL: [f64; 13] = [
    0.5, 3.0, 8.5, 15.5, 24.5, 34.5, 44.5, 55.5, 68.0, 81.0, 94.0, 108.0, 118.0,
];

/// UAPI 的和风图标码 → WMO 天气码。
fn wmo_of_icon(icon: i64) -> i64 {
    match icon {
        100 | 150 => 0,
        101 | 102 => 1,
        103 => 2,
        104 => 3,
        300 => 80,
        301 => 81,
        302 | 303 => 95,
        304 => 96,
        305 | 309 | 399 => 61,
        306 | 314 => 63,
        307 | 308 | 310 | 311 | 312 | 315 | 316 | 317 | 318 => 65,
        313 => 66,
        400 | 404 | 405 | 406 | 408 | 499 => 71,
        401 | 409 => 73,
        402 | 403 | 410 => 75,
        407 => 85,
        500 | 501 | 502 | 503 | 504 | 507 | 508 | 509 | 511 | 512 | 513 | 514 | 515 => 45,
        _ => 3,
    }
}

fn wind_kph_of(text: Option<String>) -> f64 {
    let Some(text) = text else {
        return 0.0;
    };
    let digits: String = text
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(|c| c.is_ascii_digit())
        .collect();
    let level = digits
        .parse::<usize>()
        .unwrap_or(0)
        .min(WIND_KPH_BY_LEVEL.len() - 1);
    WIND_KPH_BY_LEVEL[level]
}

/// 从「2026-11-26 20:50:00」里取「20:50」；相对文案原样保留。
fn observed_from_report(text: Option<String>) -> String {
    let Some(text) = text else {
        return String::new();
    };
    let bytes = text.as_bytes();
    for index in 0..bytes.len().saturating_sub(4) {
        if bytes[index].is_ascii_digit()
            && bytes[index + 1].is_ascii_digit()
            && bytes[index + 2] == b':'
            && bytes[index + 3].is_ascii_digit()
            && bytes[index + 4].is_ascii_digit()
        {
            return format!(
                "{}{}:{}{}",
                bytes[index] as char,
                bytes[index + 1] as char,
                bytes[index + 3] as char,
                bytes[index + 4] as char
            );
        }
    }
    text.trim().chars().take(16).collect()
}

async fn fetch_uapi(
    client: &reqwest::Client,
    city: Option<&str>,
    force: bool,
) -> Option<UapiEnvironment> {
    let key = city
        .map(|value| value.trim().to_lowercase())
        .unwrap_or_default();
    if !force {
        if let Ok(cache) = uapi_cache().lock() {
            if let Some(hit) = cache.get(&key) {
                if hit.at.elapsed() < UAPI_TTL {
                    return Some(hit.value.clone());
                }
            }
        }
    }
    let mut params: Vec<(&str, String)> = vec![("extended", "true".to_string())];
    if let Some(city) = city.filter(|value| !value.trim().is_empty()) {
        params.push(("city", city.trim().to_string()));
    }
    let body = get_json(client, UAPI_URL, &params).await?;
    let city_name = text_of(body.get("city"))?;
    let summary = text_of(body.get("weather"))?;
    let temperature = num_of(body.get("temperature"))?;
    let humidity = num_of(body.get("humidity"))?;
    let apparent = num_of(body.get("feels_like")).unwrap_or(temperature);
    let icon = num_of(body.get("weather_icon")).unwrap_or(3.0) as i64;
    let code = wmo_of_icon(icon);
    let weather = WeatherFacts {
        city: city_name.clone(),
        temperature_c: temperature,
        apparent_c: apparent,
        humidity_percent: humidity,
        wind_kph: wind_kph_of(text_of(body.get("wind_power"))),
        code,
        summary,
        observed_at: observed_from_report(text_of(body.get("report_time"))),
        precipitation: num_of(body.get("precipitation")),
        aqi: num_of(body.get("aqi")),
        aqi_category: text_of(body.get("aqi_category")),
    };
    let value = UapiEnvironment {
        region: text_of(body.get("province")).unwrap_or_default(),
        city: city_name,
        weather,
    };
    if let Ok(mut cache) = uapi_cache().lock() {
        cache.retain(|_, hit| hit.at.elapsed() < UAPI_TTL);
        cache.insert(
            key,
            Cached {
                at: Instant::now(),
                value: value.clone(),
            },
        );
    }
    Some(value)
}

// ---------- IP 定位（无城市覆盖时） ----------

async fn locate_city(client: &reqwest::Client, force: bool) -> Option<CityLocation> {
    if !force {
        if let Ok(cache) = ip_cache().lock() {
            if let Some(hit) = cache.as_ref() {
                if hit.at.elapsed() < IP_TTL {
                    return Some(hit.value.clone());
                }
            }
        }
    }
    let value = ask_ip_api(client).await.or(ask_ip_who(client).await);
    if let Some(value) = value.clone() {
        if let Ok(mut cache) = ip_cache().lock() {
            *cache = Some(Cached {
                at: Instant::now(),
                value,
            });
        }
    }
    value
}

async fn ask_ip_api(client: &reqwest::Client) -> Option<CityLocation> {
    let body = get_json(client, IP_API_URL, &[]).await?;
    if text_of(body.get("status")).as_deref() != Some("success") {
        return None;
    }
    Some(CityLocation {
        city: text_of(body.get("city"))?,
        region: text_of(body.get("regionName")).unwrap_or_default(),
    })
}

async fn ask_ip_who(client: &reqwest::Client) -> Option<CityLocation> {
    let body = get_json(client, IP_WHO_URL, &[]).await?;
    if body.get("success").and_then(Value::as_bool) != Some(true) {
        return None;
    }
    Some(CityLocation {
        city: text_of(body.get("city"))?,
        region: text_of(body.get("region")).unwrap_or_default(),
    })
}

// ---------- Open-Meteo：地名 → 坐标 → 当前天气 ----------

fn alternate_city_name(city: &str) -> Option<String> {
    let suffixes = ['市', '县', '区', '旗'];
    if let Some(stripped) = city.strip_suffix(suffixes) {
        if stripped.chars().count() >= 2 {
            return Some(stripped.to_string());
        }
        return None;
    }
    Some(format!("{city}市"))
}

async fn search_place(client: &reqwest::Client, name: &str) -> Option<Place> {
    let body = get_json(
        client,
        GEOCODE_URL,
        &[
            ("name", name.to_string()),
            ("count", "1".to_string()),
            ("language", "zh".to_string()),
            ("format", "json".to_string()),
        ],
    )
    .await?;
    let first = body.get("results")?.as_array()?.first()?.clone();
    let latitude = num_of(first.get("latitude"))?;
    let longitude = num_of(first.get("longitude"))?;
    Some(Place {
        name: text_of(first.get("name")).unwrap_or_else(|| name.to_string()),
        latitude,
        longitude,
    })
}

async fn geocode(client: &reqwest::Client, city: &str, force: bool) -> Option<Place> {
    if !force {
        if let Ok(cache) = geo_cache().lock() {
            if let Some(hit) = cache.get(city) {
                if hit.at.elapsed() < GEO_TTL {
                    return Some(hit.value.clone());
                }
            }
        }
    }
    let place = match search_place(client, city).await {
        Some(place) => Some(place),
        None => match alternate_city_name(city) {
            Some(alt) => search_place(client, &alt).await,
            None => None,
        },
    }?;
    if let Ok(mut cache) = geo_cache().lock() {
        if cache.len() >= GEO_CACHE_MAX && !cache.contains_key(city) {
            if let Some(oldest) = cache
                .iter()
                .min_by_key(|(_, hit)| hit.at.elapsed())
                .map(|(key, _)| key.clone())
            {
                cache.remove(&oldest);
            }
        }
        cache.insert(
            city.to_string(),
            Cached {
                at: Instant::now(),
                value: place.clone(),
            },
        );
    }
    Some(place)
}

async fn query_weather(client: &reqwest::Client, city: &str, force: bool) -> Option<WeatherFacts> {
    let place = geocode(client, city, force).await?;
    let key = format!("{:.4},{:.4}", place.latitude, place.longitude);
    if !force {
        if let Ok(cache) = weather_cache().lock() {
            if let Some((cached_key, hit)) = cache.as_ref() {
                if cached_key == &key && hit.at.elapsed() < WEATHER_TTL {
                    return Some(hit.value.clone());
                }
            }
        }
    }
    let body = get_json(
        client,
        FORECAST_URL,
        &[
            ("latitude", place.latitude.to_string()),
            ("longitude", place.longitude.to_string()),
            (
                "current",
                "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code"
                    .to_string(),
            ),
            ("timezone", "auto".to_string()),
        ],
    )
    .await?;
    let current = body.get("current")?;
    let temperature = num_of(current.get("temperature_2m"))?;
    let apparent = num_of(current.get("apparent_temperature"))?;
    let humidity = num_of(current.get("relative_humidity_2m"))?;
    let wind = num_of(current.get("wind_speed_10m"))?;
    let code = num_of(current.get("weather_code"))? as i64;
    let observed_at = text_of(current.get("time"))?;
    let weather = WeatherFacts {
        city: place.name,
        temperature_c: temperature,
        apparent_c: apparent,
        humidity_percent: humidity,
        wind_kph: wind,
        code,
        summary: wmo_text(code).to_string(),
        observed_at,
        precipitation: num_of(current.get("precipitation")),
        aqi: None,
        aqi_category: None,
    };
    if let Ok(mut cache) = weather_cache().lock() {
        *cache = Some((
            key,
            Cached {
                at: Instant::now(),
                value: weather.clone(),
            },
        ));
    }
    Some(weather)
}

fn aqi_category(aqi: f64) -> &'static str {
    match aqi {
        value if value <= 50.0 => "优",
        value if value <= 100.0 => "良",
        value if value <= 150.0 => "轻度污染",
        value if value <= 200.0 => "中度污染",
        value if value <= 300.0 => "重度污染",
        _ => "严重污染",
    }
}

fn num_at(array: Option<&Vec<Value>>, index: usize) -> Option<f64> {
    array
        .and_then(|items| items.get(index))
        .and_then(|value| num_of(Some(value)))
}

fn text_at(array: Option<&Vec<Value>>, index: usize) -> Option<String> {
    array
        .and_then(|items| items.get(index))
        .and_then(|value| value.as_str())
        .map(str::to_string)
}

/// Open-Meteo 逐小时 + 7 天预报；UAPI 只有当前天气，这里补齐。
async fn fetch_forecast(
    client: &reqwest::Client,
    place: &Place,
    force: bool,
) -> Option<ForecastFacts> {
    let key = format!("{:.4},{:.4}", place.latitude, place.longitude);
    if !force {
        if let Ok(cache) = forecast_cache().lock() {
            if let Some(hit) = cache.get(&key) {
                if hit.at.elapsed() < FORECAST_TTL {
                    return Some(hit.value.clone());
                }
            }
        }
    }
    let body = get_json(
        client,
        FORECAST_URL,
        &[
            ("latitude", place.latitude.to_string()),
            ("longitude", place.longitude.to_string()),
            (
                "hourly",
                "temperature_2m,weather_code,precipitation_probability,precipitation".to_string(),
            ),
            (
                "daily",
                "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max"
                    .to_string(),
            ),
            ("forecast_days", "7".to_string()),
            ("timezone", "auto".to_string()),
        ],
    )
    .await?;
    let timezone = text_of(body.get("timezone")).unwrap_or_else(|| "auto".into());
    let hourly = body.get("hourly");
    let h_time = hourly
        .and_then(|value| value.get("time"))
        .and_then(Value::as_array);
    let h_temp = hourly
        .and_then(|value| value.get("temperature_2m"))
        .and_then(Value::as_array);
    let h_code = hourly
        .and_then(|value| value.get("weather_code"))
        .and_then(Value::as_array);
    let h_prob = hourly
        .and_then(|value| value.get("precipitation_probability"))
        .and_then(Value::as_array);
    let h_mm = hourly
        .and_then(|value| value.get("precipitation"))
        .and_then(Value::as_array);

    let mut hours = Vec::new();
    if let Some(times) = h_time {
        for index in 0..times.len().min(24) {
            let Some(time) = text_at(Some(times), index) else {
                continue;
            };
            let Some(temperature) = num_at(h_temp, index) else {
                continue;
            };
            let code = num_at(h_code, index).unwrap_or(3.0) as i64;
            hours.push(ForecastHour {
                time,
                temperature_c: temperature,
                code,
                summary: wmo_text(code).to_string(),
                precipitation_probability: num_at(h_prob, index),
                precipitation_mm: num_at(h_mm, index),
            });
        }
    }

    let daily = body.get("daily");
    let d_date = daily
        .and_then(|value| value.get("time"))
        .and_then(Value::as_array);
    let d_code = daily
        .and_then(|value| value.get("weather_code"))
        .and_then(Value::as_array);
    let d_max = daily
        .and_then(|value| value.get("temperature_2m_max"))
        .and_then(Value::as_array);
    let d_min = daily
        .and_then(|value| value.get("temperature_2m_min"))
        .and_then(Value::as_array);
    let d_prob = daily
        .and_then(|value| value.get("precipitation_probability_max"))
        .and_then(Value::as_array);
    let d_mm = daily
        .and_then(|value| value.get("precipitation_sum"))
        .and_then(Value::as_array);
    let d_wind = daily
        .and_then(|value| value.get("wind_speed_10m_max"))
        .and_then(Value::as_array);

    let mut days = Vec::new();
    if let Some(dates) = d_date {
        for index in 0..dates.len().min(7) {
            let Some(date) = text_at(Some(dates), index) else {
                continue;
            };
            let (Some(max), Some(min)) = (num_at(d_max, index), num_at(d_min, index)) else {
                continue;
            };
            let code = num_at(d_code, index).unwrap_or(3.0) as i64;
            days.push(ForecastDay {
                date,
                code,
                summary: wmo_text(code).to_string(),
                temperature_max_c: max,
                temperature_min_c: min,
                precipitation_probability: num_at(d_prob, index),
                precipitation_mm: num_at(d_mm, index),
                wind_max_kph: num_at(d_wind, index),
            });
        }
    }

    let value = ForecastFacts {
        hours,
        days,
        timezone,
    };
    if let Ok(mut cache) = forecast_cache().lock() {
        cache.retain(|_, hit| hit.at.elapsed() < FORECAST_TTL);
        cache.insert(
            key,
            Cached {
                at: Instant::now(),
                value: value.clone(),
            },
        );
    }
    Some(value)
}

async fn fetch_air(
    client: &reqwest::Client,
    place: &Place,
    force: bool,
) -> Option<AirQualityFacts> {
    let key = format!("{:.4},{:.4}", place.latitude, place.longitude);
    if !force {
        if let Ok(cache) = air_cache().lock() {
            if let Some(hit) = cache.get(&key) {
                if hit.at.elapsed() < FORECAST_TTL {
                    return Some(hit.value.clone());
                }
            }
        }
    }
    let body = get_json(
        client,
        AIR_URL,
        &[
            ("latitude", place.latitude.to_string()),
            ("longitude", place.longitude.to_string()),
            ("current", "us_aqi,pm2_5,pm10".to_string()),
            ("timezone", "auto".to_string()),
        ],
    )
    .await?;
    let current = body.get("current")?;
    let us_aqi = num_of(current.get("us_aqi"));
    let value = AirQualityFacts {
        us_aqi,
        pm2_5: num_of(current.get("pm2_5")),
        pm10: num_of(current.get("pm10")),
        category: us_aqi.map(|aqi| aqi_category(aqi).to_string()),
    };
    if let Ok(mut cache) = air_cache().lock() {
        cache.retain(|_, hit| hit.at.elapsed() < FORECAST_TTL);
        cache.insert(
            key,
            Cached {
                at: Instant::now(),
                value: value.clone(),
            },
        );
    }
    Some(value)
}

fn derive_alerts(facts: &EnvironmentFacts) -> Vec<WeatherAlert> {
    let mut alerts: Vec<WeatherAlert> = Vec::new();
    if let Some(forecast) = facts.forecast.as_ref() {
        if let Some(hour) = forecast.hours.iter().find(|hour| {
            hour.precipitation_probability.unwrap_or(0.0) >= 60.0
                || hour.precipitation_mm.unwrap_or(0.0) >= 1.0
        }) {
            alerts.push(WeatherAlert {
                kind: "rain".into(),
                level: "blue".into(),
                title: "可能要下雨".into(),
                detail: format!(
                    "{} 前后降雨概率 {}%，出门记得带伞。",
                    hour.time,
                    hour.precipitation_probability
                        .map(|value| format!("{value:.0}"))
                        .unwrap_or_else(|| "较高".into())
                ),
            });
        }
        if let Some(day) = forecast.days.iter().find(|day| {
            day.precipitation_mm.unwrap_or(0.0) >= 10.0
                || day.precipitation_probability.unwrap_or(0.0) >= 80.0
        }) {
            alerts.push(WeatherAlert {
                kind: "heavy-rain".into(),
                level: "yellow".into(),
                title: "降雨偏多".into(),
                detail: format!(
                    "{} 预计降水 {} mm，降雨概率 {}%，注意路面积水。",
                    day.date,
                    day.precipitation_mm.unwrap_or(0.0).round(),
                    day.precipitation_probability.unwrap_or(0.0).round()
                ),
            });
        }
        if let Some(day) = forecast
            .days
            .iter()
            .find(|day| day.wind_max_kph.unwrap_or(0.0) >= 39.0)
        {
            alerts.push(WeatherAlert {
                kind: "wind".into(),
                level: "yellow".into(),
                title: "风有点大".into(),
                detail: format!(
                    "{} 最大风速约 {} km/h，注意阳台和窗外的东西。",
                    day.date,
                    day.wind_max_kph.unwrap_or(0.0).round()
                ),
            });
        }
        if let Some(day) = forecast
            .days
            .iter()
            .find(|day| day.temperature_max_c >= 35.0 || day.temperature_min_c <= -5.0)
        {
            let hot = day.temperature_max_c >= 35.0;
            alerts.push(WeatherAlert {
                kind: if hot { "heat" } else { "cold" }.into(),
                level: "yellow".into(),
                title: if hot {
                    "高温提醒".into()
                } else {
                    "低温提醒".into()
                },
                detail: format!(
                    "{} 气温 {}–{}°C，{}。",
                    day.date,
                    day.temperature_min_c.round(),
                    day.temperature_max_c.round(),
                    if hot {
                        "注意防暑补水"
                    } else {
                        "注意保暖"
                    }
                ),
            });
        }
        if let Some(day) = forecast.days.iter().find(|day| day.code >= 95) {
            alerts.push(WeatherAlert {
                kind: "thunder".into(),
                level: "yellow".into(),
                title: "可能有雷雨".into(),
                detail: format!("{} 预计{}，尽量别在户外停留。", day.date, day.summary),
            });
        }
    }
    if let Some(air) = facts.air.as_ref() {
        if let Some(aqi) = air.us_aqi {
            if aqi > 100.0 {
                alerts.push(WeatherAlert {
                    kind: "air".into(),
                    level: if aqi > 200.0 { "red" } else { "yellow" }.into(),
                    title: "空气质量不太好".into(),
                    detail: format!(
                        "US AQI {}（{}），敏感人群减少户外活动。",
                        aqi.round(),
                        air.category
                            .clone()
                            .unwrap_or_else(|| aqi_category(aqi).into())
                    ),
                });
            }
        }
    }
    alerts.truncate(3);
    alerts
}

/// 给当前天气补上逐小时/多日预报、空气质量和推算提醒。失败不抛错。
async fn enrich_weather(
    client: &reqwest::Client,
    facts: &mut EnvironmentFacts,
    city: &str,
    force: bool,
) {
    let Some(place) = geocode(client, city, force).await else {
        return;
    };
    if let Some(forecast) = fetch_forecast(client, &place, force).await {
        facts.forecast = Some(forecast);
    }
    if let Some(air) = fetch_air(client, &place, force).await {
        if let Some(weather) = facts.weather.as_mut() {
            if weather.aqi.is_none() {
                weather.aqi = air.us_aqi;
                weather.aqi_category = air.category.clone();
            }
        }
        facts.air = Some(air);
    }
    let alerts = derive_alerts(facts);
    facts.alerts_note = if alerts.is_empty() {
        None
    } else {
        Some("天气提醒按预报推算，不是气象台官方预警。".into())
    };
    facts.alerts = alerts;
}

async fn current_environment(
    client: &reqwest::Client,
    city: Option<&str>,
    force: bool,
    ignore_city: bool,
) -> EnvironmentFacts {
    let city = if ignore_city {
        None
    } else {
        city.map(str::trim).filter(|city| !city.is_empty())
    };

    // 1. UAPI：一次请求拿到城市与天气（无城市时按出口 IP 自动定位）。
    if let Some(uapi) = fetch_uapi(client, city, force).await {
        let city_name = uapi.city.clone();
        let mut facts = EnvironmentFacts {
            region: nonempty(uapi.region),
            city: Some(uapi.city),
            weather: Some(uapi.weather),
            ..EnvironmentFacts::default()
        };
        enrich_weather(client, &mut facts, &city_name, force).await;
        return facts;
    }

    // 2. 配了城市：直接按城市查，不再让 IP 库投票。
    if let Some(city) = city {
        let weather = query_weather(client, city, force).await;
        let city_name = weather
            .as_ref()
            .map(|weather| weather.city.clone())
            .unwrap_or_else(|| city.to_string());
        let mut facts = EnvironmentFacts {
            city: Some(city_name.clone()),
            weather,
            ..EnvironmentFacts::default()
        };
        enrich_weather(client, &mut facts, &city_name, force).await;
        return facts;
    }

    // 3. 自动定位：出口 IP → 城市 → 天气。
    let Some(located) = locate_city(client, force).await else {
        return EnvironmentFacts::default();
    };
    let weather = query_weather(client, &located.city, force).await;
    let mut facts = EnvironmentFacts {
        region: nonempty(located.region),
        city: Some(located.city),
        weather,
        ..EnvironmentFacts::default()
    };
    let city_name = facts.city.clone().unwrap_or_default();
    enrich_weather(client, &mut facts, &city_name, force).await;
    facts
}

/// WMO 天气码 → 中文短语，与 dsh-pet 同一份表。
pub fn wmo_text(code: i64) -> &'static str {
    match code {
        0 => "晴",
        1 => "晴间多云",
        2 => "多云",
        3 => "阴",
        45 => "雾",
        48 => "雾凇",
        51 => "小毛毛雨",
        53 => "毛毛雨",
        55 => "大毛毛雨",
        56 => "冻毛毛雨",
        57 => "强冻毛毛雨",
        61 => "小雨",
        63 => "中雨",
        65 => "大雨",
        66 => "冻雨",
        67 => "强冻雨",
        71 => "小雪",
        73 => "中雪",
        75 => "大雪",
        77 => "雪粒",
        80 => "小阵雨",
        81 => "阵雨",
        82 => "强阵雨",
        85 => "小阵雪",
        86 => "强阵雪",
        95 => "雷阵雨",
        96 => "雷阵雨伴冰雹",
        99 => "强雷阵雨伴冰雹",
        _ => "未知天气",
    }
}

#[tauri::command]
pub async fn environment_get(
    app: AppHandle,
    city: Option<String>,
    fresh: Option<bool>,
    ip: Option<bool>,
) -> EnvironmentFacts {
    let Ok(client) = client() else {
        return EnvironmentFacts::default();
    };
    let ignore_city = ip.unwrap_or(false);
    let explicit = city
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let saved = if ignore_city {
        None
    } else {
        nonempty(get_city(&app))
    };
    let target = if ignore_city {
        None
    } else {
        explicit.or(saved)
    };
    current_environment(
        &client,
        target.as_deref(),
        fresh.unwrap_or(false),
        ignore_city,
    )
    .await
}

#[tauri::command]
pub fn environment_get_city(app: AppHandle) -> String {
    get_city(&app)
}

#[tauri::command]
pub fn environment_set_city(app: AppHandle, city: String) -> Result<(), String> {
    set_city(&app, &city)
}

#[cfg(test)]
mod tests {
    use super::{
        alternate_city_name, aqi_category, derive_alerts, observed_from_report, wind_kph_of,
        wmo_of_icon, wmo_text, AirQualityFacts, EnvironmentFacts, ForecastFacts, ForecastHour,
    };

    #[test]
    fn maps_weather_codes() {
        assert_eq!(wmo_text(0), "晴");
        assert_eq!(wmo_text(61), "小雨");
        assert_eq!(wmo_text(999), "未知天气");
        assert_eq!(wmo_of_icon(100), 0);
        assert_eq!(wmo_of_icon(305), 61);
        assert_eq!(wmo_of_icon(9999), 3);
    }

    #[test]
    fn formats_observations_and_wind() {
        assert_eq!(
            observed_from_report(Some("2026-11-26 20:50:00".into())),
            "20:50"
        );
        assert_eq!(observed_from_report(Some("7分钟前".into())), "7分钟前");
        assert_eq!(wind_kph_of(Some("3-4".into())), 15.5);
        assert_eq!(wind_kph_of(Some("12级".into())), 118.0);
    }

    #[test]
    fn city_alternates() {
        assert_eq!(alternate_city_name("扬州").as_deref(), Some("扬州市"));
        assert_eq!(alternate_city_name("扬州市").as_deref(), Some("扬州"));
        assert_eq!(alternate_city_name("沙市"), None);
    }

    #[test]
    fn aqi_buckets_and_alerts() {
        assert_eq!(aqi_category(42.0), "优");
        assert_eq!(aqi_category(120.0), "轻度污染");
        let forecast = ForecastFacts {
            hours: vec![ForecastHour {
                time: "2026-11-27T15:00".into(),
                temperature_c: 20.0,
                code: 61,
                summary: "小雨".into(),
                precipitation_probability: Some(80.0),
                precipitation_mm: Some(2.0),
            }],
            days: vec![],
            timezone: "Asia/Shanghai".into(),
        };
        let facts = EnvironmentFacts {
            forecast: Some(forecast),
            air: Some(AirQualityFacts {
                us_aqi: Some(120.0),
                category: Some("轻度污染".into()),
                ..AirQualityFacts::default()
            }),
            ..EnvironmentFacts::default()
        };
        let alerts = derive_alerts(&facts);
        assert!(alerts.iter().any(|alert| alert.kind == "rain"));
        assert!(alerts.iter().any(|alert| alert.kind == "air"));
        assert!(alerts.len() <= 3);
    }
}
