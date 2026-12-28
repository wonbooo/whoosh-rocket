//! Only the licensed main window may call the ERP. The credential store is
//! write-only to JS. A saved password is bound to the actual login destination.
use crate::pending_requests::{cancel_request, RequestGuard, Service};
use futures_util::future::{select, Either};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    sync::{Mutex, OnceLock},
    time::Duration,
};
use tauri::{AppHandle, WebviewWindow};

const LOGIN: &str = "Kingdee.BOS.WebApi.ServicesStub.AuthService.ValidateUser";
const CENTERS: &str =
    "Kingdee.BOS.ServiceFacade.ServicesStub.Account.AccountService.GetDataCenterList";
const FORM: &str = "Kingdee.BOS.WebApi.ServicesStub.DynamicFormService.";
const METHODS: &[&str] = &[
    "ExecuteBillQuery",
    "BillQuery",
    "QueryBusinessInfo",
    "QueryGroupInfo",
    "View",
    "Save",
    "BatchSave",
    "Draft",
    "Submit",
    "Audit",
    "WorkflowAudit",
    "UnAudit",
    "Delete",
    "Allocate",
    "ExcuteOperation",
    "Push",
    "SwitchOrg",
    "GetSysReportData",
];

fn is_read(service: &str) -> bool {
    service == LOGIN
        || service == CENTERS
        || matches!(
            service.strip_prefix(FORM),
            Some(
                "ExecuteBillQuery"
                    | "BillQuery"
                    | "QueryBusinessInfo"
                    | "QueryGroupInfo"
                    | "View"
                    | "GetSysReportData"
            )
        )
}

#[derive(Default)]
struct Access {
    locked: bool,
    writes: usize,
}

static ACCESS: Mutex<Access> = Mutex::new(Access {
    locked: false,
    writes: 0,
});

impl Access {
    fn mode(&mut self, requested: Option<bool>) -> Result<bool, String> {
        if let Some(locked) = requested {
            if locked && self.writes > 0 {
                return Err("仍有金蝶写入在处理，完成后再开启只读保护".into());
            }
            self.locked = locked;
        }
        Ok(self.locked)
    }
}

struct WritePermit<'a>(&'a Mutex<Access>);
impl Drop for WritePermit<'_> {
    fn drop(&mut self) {
        if let Ok(mut state) = self.0.lock() {
            state.writes -= 1;
        }
    }
}

fn reserve<'a>(
    access: &'a Mutex<Access>,
    service: &str,
) -> Result<Option<WritePermit<'a>>, String> {
    if is_read(service) {
        return Ok(None);
    }
    let mut mode = access.lock().map_err(|_| "无法确认金蝶访问模式")?;
    if mode.locked {
        return Err("金蝶只读保护已开启，未发送写入请求".into());
    }
    mode.writes += 1;
    Ok(Some(WritePermit(access)))
}

/// 进程级保护只由主窗口切换。不随登录、切换账号或刷新而解除。
#[tauri::command]
pub fn kingdee_read_only(window: WebviewWindow, enabled: Option<bool>) -> Result<bool, String> {
    super::require_main(&window)?;
    ACCESS
        .lock()
        .map_err(|_| "无法确认金蝶访问模式")?
        .mode(enabled)
}

fn destination(server: &str, service: &str) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(server).map_err(|_| "金蝶服务器地址无效")?;
    if !matches!(url.scheme(), "https" | "http")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.path().ends_with('/')
        || url.as_str() != server
    {
        return Err("请使用完整金蝶服务地址，不要包含账号、查询参数或片段".into());
    }
    if service != LOGIN
        && service != CENTERS
        && !service
            .strip_prefix(FORM)
            .is_some_and(|m| METHODS.contains(&m))
    {
        return Err("不支持该金蝶服务".into());
    }
    url.path_segments_mut()
        .map_err(|_| "金蝶服务地址无效")?
        .pop_if_empty()
        .push(&format!("{service}.common.kdsvc"));
    Ok(url)
}

pub const GUARD_NAMESPACE: &str = "kingdee-account-mode";
fn guard_key(server: &str, account: &str) -> String {
    format!(
        "{:x}",
        Sha256::digest(format!("{}\0{}", server, account.trim().to_lowercase()).as_bytes())
    )
}
fn account_guard(
    app: &AppHandle,
    server: &str,
    account: &str,
    enabled: Option<bool>,
) -> Result<bool, String> {
    let key = guard_key(server, account);
    super::with_db(app, |store| {
        match enabled {
            Some(true) => store.put(GUARD_NAMESPACE, &key, "locked")?,
            Some(false) => store.delete(GUARD_NAMESPACE, &key)?,
            None => (),
        }
        Ok(store.get(GUARD_NAMESPACE, &key)?.is_some())
    })
}
#[tauri::command]
pub async fn kingdee_default_read_only(
    window: WebviewWindow,
    app: AppHandle,
    server: String,
    account: String,
    enabled: Option<bool>,
) -> Result<bool, String> {
    super::require_business(&window, &app, None).await?;
    destination(&server, LOGIN)?;
    if account.trim().is_empty() {
        return Err("未选择账套".into());
    }
    if enabled == Some(true) {
        ACCESS
            .lock()
            .map_err(|_| "无法确认金蝶访问模式")?
            .mode(Some(true))?;
    }
    account_guard(&app, &server, &account, enabled)
}

fn entry(account: &str) -> Result<keyring::Entry, String> {
    let user = format!("{:x}", Sha256::digest(account.as_bytes()));
    keyring::Entry::new("whoosh-rocket.kingdee", &user)
        .map_err(|_| "系统凭据库不可用，请重新输入密码".into())
}

#[tauri::command]
pub async fn kingdee_credential(
    window: WebviewWindow,
    app: AppHandle,
    account: String,
    password: Option<String>,
) -> Result<(), String> {
    super::require_business(&window, &app, None).await?;
    let item = entry(&account)?;
    if let Some(value) = password {
        item.set_password(&value)
            .map_err(|_| "无法写入系统凭据库，请取消记住密码并重新输入".to_string())?;
    } else {
        match item.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(_) => return Err("无法删除系统凭据，请稍后重试".into()),
        }
    }
    Ok(())
}

#[tauri::command]
pub fn kingdee_cancel(window: WebviewWindow, rid: String) -> Result<(), String> {
    super::require_main(&window)?;
    cancel_request(Service::Erp, &rid)
}

fn login_key(server: &str, body: &Value) -> Result<String, String> {
    let params = body
        .get("parameters")
        .and_then(Value::as_array)
        .ok_or("缺少登录参数")?;
    let account = params.first().and_then(Value::as_str).ok_or("缺少账套")?;
    let username = params.get(1).and_then(Value::as_str).ok_or("缺少用户名")?;
    if params.len() != 4 || account.is_empty() || username.is_empty() {
        return Err("登录配置不完整".into());
    }
    serde_json::to_string(&[server, account, username]).map_err(|_| "无法识别登录配置".into())
}

#[tauri::command]
pub async fn kingdee_request(
    window: WebviewWindow,
    app: AppHandle,
    server: String,
    service: String,
    mut body: Value,
    session: Option<String>,
) -> Result<String, String> {
    super::require_main(&window)?;
    let url = destination(&server, &service)?;
    let _permit = reserve(&ACCESS, &service)?;
    let rid = body
        .get("rid")
        .and_then(Value::as_str)
        .ok_or("缺少请求编号")?;
    let (_guard, cancelled) = RequestGuard::register(Service::Erp, rid)?;
    let send = async move {
        super::require_business(&window, &app, None).await?;
        if service == LOGIN {
            let account = body["parameters"][0].as_str().ok_or("缺少账套")?;
            if account_guard(&app, &server, account, None)? {
                ACCESS
                    .lock()
                    .map_err(|_| "无法确认金蝶访问模式")?
                    .mode(Some(true))?;
            }
        }
        if service == LOGIN && body["parameters"][2].is_null() {
            let key = login_key(&server, &body)?;
            body["parameters"][2] = Value::String(
                entry(&key)?
                    .get_password()
                    .map_err(|_| "无法读取系统凭据，请重新输入密码")?,
            );
        }
        static HTTP: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
        let client = HTTP
            .get_or_init(|| {
                reqwest::Client::builder()
                    .timeout(Duration::from_secs(120))
                    .connect_timeout(Duration::from_secs(12))
                    .redirect(reqwest::redirect::Policy::none())
                    .build()
                    .map_err(|_| "无法初始化连接".to_string())
            })
            .as_ref()
            .map_err(Clone::clone)?;
        let mut request = client.post(url)
      .header("Accept","application/json, text/plain, */*")
      .header("Accept-Language","zh-CN,zh;q=0.9")
      .header("User-Agent","Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36")
      .json(&body);
        if service != LOGIN && service != CENTERS {
            request = request.header("kdservice-sessionid", session.ok_or("金蝶已断开")?);
        }
        let response = request.send().await.map_err(|err| {
            if err.is_timeout() {
                "金蝶请求超时"
            } else {
                "金蝶连接失败，请检查地址与网络"
            }
        })?;
        if !response.status().is_success() {
            return Err(format!("金蝶接口 HTTP {}", response.status().as_u16()));
        }
        response
            .text()
            .await
            .map_err(|_| "金蝶响应读取失败".to_string())
    };
    match select(cancelled, Box::pin(send)).await {
        Either::Left(_) => Err("请求已取消，写操作需要核实回执".into()),
        Either::Right((result, _)) => result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn read_only_blocks_mutations_even_for_direct_invocations() {
        let gate = Mutex::new(Access::default());
        let write = reserve(&gate, &format!("{FORM}Save")).unwrap().unwrap();
        assert!(gate.lock().unwrap().mode(Some(true)).is_err());
        drop(write);
        assert!(gate.lock().unwrap().mode(Some(true)).unwrap());
        for method in METHODS {
            let ok = matches!(
                *method,
                "ExecuteBillQuery"
                    | "BillQuery"
                    | "QueryBusinessInfo"
                    | "QueryGroupInfo"
                    | "View"
                    | "GetSysReportData"
            );
            assert_eq!(
                reserve(&gate, &format!("{FORM}{method}")).is_ok(),
                ok,
                "{method}"
            );
        }
        assert!(reserve(&gate, LOGIN).is_ok());
        assert!(reserve(&gate, CENTERS).is_ok());
        assert!(reserve(&gate, "other.ExecuteBillQuery").is_err());
        assert!(reserve(&gate, "other").is_err());
        assert!(!gate.lock().unwrap().mode(Some(false)).unwrap());
        assert!(reserve(&gate, &format!("{FORM}Submit")).is_ok());
    }

    #[test]
    fn cancellation_is_scoped_and_pending_ids_are_released_on_drop() {
        let (guard, mut first) = RequestGuard::register(Service::Erp, "request-1").unwrap();
        let (_second_guard, mut second) =
            RequestGuard::register(Service::Erp, "request-2").unwrap();
        assert!(RequestGuard::register(Service::Erp, "request-1").is_err());
        cancel_request(Service::Erp, "request-1").unwrap();
        cancel_request(Service::Erp, "request-1").unwrap();
        assert!(first.try_recv().is_ok());
        assert!(second.try_recv().is_err());
        assert!(RequestGuard::register(Service::Erp, "request-1").is_err());
        drop(guard);
        assert!(RequestGuard::register(Service::Erp, "request-1").is_ok());
    }

    #[test]
    fn guard_is_scoped_to_the_server_and_account() {
        let key = guard_key("https://example.org/", "Books");
        assert_eq!(key, guard_key("https://example.org/", "books "));
        assert_ne!(key, guard_key("https://other.example.org/", "books"));
        assert_ne!(key, guard_key("https://example.org/", "Books2"));
    }
    #[test]
    fn restricts_destination_and_binds_to_login() {
        let base = "https://example.org/k3cloud/";
        assert!(destination(base, LOGIN)
            .unwrap()
            .as_str()
            .ends_with("AuthService.ValidateUser.common.kdsvc"));
        assert!(destination(base, "Other").is_err());
        assert!(destination("https://example.org/k3cloud/?a=1", LOGIN).is_err());
        let data = serde_json::json!({"parameters":["acct","username",null,2052]});
        assert_ne!(
            login_key(base, &data),
            login_key("https://other.example/", &data)
        );
    }
}
