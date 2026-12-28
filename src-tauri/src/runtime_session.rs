//! Persistent native session. Commands target one connection generation and are never replayed.
mod commands;
mod driver;
mod method;
mod requests;
mod view;

pub use driver::Driver;
pub use requests::{
    ConfigurationPatch, DescriptionPatch, KeyBinding, KeymapRequest, OledRequest, OledState,
    OledTarget, ReadTarget,
};
pub use view::ClientView;

use crate::runtime_client::ClientError;
use method::{Effect, Method};
use serde_json::Value;
use std::path::PathBuf;
use tokio::{
    sync::{mpsc, oneshot, watch},
    time::Instant,
};

#[derive(Clone)]
pub struct RuntimeSession {
    sender: mpsc::Sender<Command>,
    view: watch::Receiver<ClientView>,
}
struct Request {
    method: &'static str,
    params: Value,
    generation: u64,
    pending: Pending,
}
enum Command {
    Request(Request),
    Reconnect,
}
struct Pending {
    effect: Effect,
    deadline: Instant,
    reply: oneshot::Sender<Result<Value, ClientError>>,
}

impl RuntimeSession {
    pub fn new(path: PathBuf) -> (Self, Driver) {
        let initial = ClientView::connecting();
        let (sender, commands) = mpsc::channel(32);
        let (updates, view) = watch::channel(initial.clone());
        (
            Self { sender, view },
            Driver::new(path, commands, updates, initial),
        )
    }
    pub fn subscribe(&self) -> watch::Receiver<ClientView> {
        self.view.clone()
    }
    pub fn reconnect(&self) -> Result<(), ClientError> {
        self.sender
            .try_send(Command::Reconnect)
            .map_err(|_| ClientError::new("CLIENT_BUSY", "连接正在恢复，请稍后重试。"))
    }
    async fn request(
        &self,
        generation: u64,
        method: Method,
        params: Value,
    ) -> Result<Value, ClientError> {
        let (reply, result) = oneshot::channel();
        let pending = Pending {
            effect: method.effect,
            deadline: Instant::now() + method.timeout,
            reply,
        };
        self.sender
            .try_send(Command::Request(Request {
                method: method.name,
                params,
                generation,
                pending,
            }))
            .map_err(|_| ClientError::new("CLIENT_BUSY", "请求队列已满，请稍后重试。"))?;
        result.await.map_err(|_| {
            ClientError::disconnected().unknown(method.effect.may_have_changed_state())
        })?
    }
}

#[cfg(test)]
mod tests;
