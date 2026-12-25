use std::{
    collections::HashMap,
    sync::{Mutex, OnceLock},
};
use tokio::sync::oneshot;

#[derive(Debug, Clone, Copy)]
pub enum Service {
    Erp,
    SupplierAi,
}

// Register before the first await, including a possible license time check.
// Reserve the id until the future completes so cancellation cannot affect a retry.
type Pending = Mutex<HashMap<String, Option<oneshot::Sender<()>>>>;
pub struct RequestGuard(String);

impl RequestGuard {
    pub fn register(service: Service, id: &str) -> Result<(Self, oneshot::Receiver<()>), String> {
        if id.is_empty() || id.len() > 128 {
            return Err("请求编号无效".into());
        }
        let id = &format!("{service:?}/{id}");
        let mut requests = pending().lock().map_err(|_| "无法登记请求")?;
        if requests.contains_key(id) {
            return Err("请求编号重复".into());
        }
        let (sender, receiver) = oneshot::channel();
        requests.insert(id.to_owned(), Some(sender));
        Ok((Self(id.to_owned()), receiver))
    }
}
impl Drop for RequestGuard {
    fn drop(&mut self) {
        if let Ok(mut requests) = pending().lock() {
            requests.remove(&self.0);
        }
    }
}
pub fn cancel_request(service: Service, id: &str) -> Result<(), String> {
    if let Some(cancel) = pending()
        .lock()
        .map_err(|_| "取消失败")?
        .get_mut(&format!("{service:?}/{id}"))
        .and_then(Option::take)
    {
        let _ = cancel.send(());
    }
    Ok(())
}
fn pending() -> &'static Pending {
    static PENDING: OnceLock<Pending> = OnceLock::new();
    PENDING.get_or_init(|| Mutex::new(HashMap::new()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancelling_ai_never_stops_an_order_with_the_same_id() {
        let (_one, mut first) = RequestGuard::register(Service::Erp, "same").unwrap();
        let (two, mut second) = RequestGuard::register(Service::SupplierAi, "same").unwrap();
        cancel_request(Service::SupplierAi, "same").unwrap();
        assert!(second.try_recv().is_ok());
        assert!(first.try_recv().is_err());
        assert!(RequestGuard::register(Service::SupplierAi, "same").is_err());
        drop(two);
        assert!(RequestGuard::register(Service::SupplierAi, "same").is_ok());
    }
}
