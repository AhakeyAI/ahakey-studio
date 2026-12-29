//! One connection owner serializes socket I/O and maintains the reconnect loop.
use super::{ClientView, Command, Pending, Request};
use crate::runtime_client::{ClientError, Connection, Socket, connect_path};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::{collections::HashMap, path::PathBuf, time::Duration};
use tokio::{
    sync::{mpsc, watch},
    time::Instant,
};
use tokio_tungstenite::tungstenite::Message;

const WRITE_TIMEOUT: Duration = Duration::from_secs(5);
const HEARTBEAT: Duration = Duration::from_secs(20);

pub struct Driver {
    path: PathBuf,
    commands: mpsc::Receiver<Command>,
    updates: watch::Sender<ClientView>,
    view: ClientView,
    serial: u64,
}
impl Driver {
    pub(super) fn new(
        path: PathBuf,
        commands: mpsc::Receiver<Command>,
        updates: watch::Sender<ClientView>,
        view: ClientView,
    ) -> Self {
        Self {
            path,
            commands,
            updates,
            view,
            serial: 0,
        }
    }

    fn publish(&self) {
        self.updates.send_replace(self.view.clone());
    }
    fn unavailable(&mut self, error: ClientError) {
        self.view.status = "reconnecting";
        self.view.error = Some(error);
        self.publish();
    }
    fn reject_disconnected(request: Request) {
        let _ = request.pending.reply.send(Err(ClientError::new(
            "NOT_CONNECTED",
            "尚未连接 Runtime，本次操作未发送。",
        )));
    }
    pub async fn run(mut self) {
        let mut delay_ms = 500;
        loop {
            self.view.status = if self.view.inspection.is_some() {
                "reconnecting"
            } else {
                "connecting"
            };
            self.publish();
            let path = self.path.clone();
            let connecting = connect_path(&path);
            tokio::pin!(connecting);
            let connected = loop {
                tokio::select! {
                    result = &mut connecting => break result,
                    command = self.commands.recv() => match command {
                        Some(Command::Request(request)) => Self::reject_disconnected(request),
                        Some(Command::Reconnect) => {},
                        None => return,
                    }
                }
            };
            let result = match connected {
                Ok(connection) => {
                    delay_ms = 500;
                    match self.serve(connection).await {
                        None => return,
                        Some(error) => error,
                    }
                }
                Err(error) => error,
            };
            self.unavailable(result);
            let delay = tokio::time::sleep(Duration::from_millis(delay_ms));
            tokio::pin!(delay);
            loop {
                tokio::select! {
                    _ = &mut delay => break,
                    command = self.commands.recv() => match command {
                        Some(Command::Request(request)) => Self::reject_disconnected(request),
                        Some(Command::Reconnect) => { delay_ms = 500; break; },
                        None => return,
                    }
                }
            }
            delay_ms = (delay_ms * 2).min(5_000);
        }
    }

    async fn serve(&mut self, connection: Connection) -> Option<ClientError> {
        let Connection {
            mut socket,
            inspection,
            subscription_id,
        } = connection;
        self.view.connected(inspection);
        self.publish();
        let mut pending = HashMap::new();
        let result = self
            .drive(&mut socket, &subscription_id, &mut pending)
            .await
            .err();
        for (_, request) in pending {
            request.disconnected();
        }
        // Closing the socket never stops or replays a Runtime operation.
        let _ = tokio::time::timeout(Duration::from_millis(250), socket.close(None)).await;
        result
    }

    async fn drive(
        &mut self,
        socket: &mut Socket,
        subscription: &str,
        pending: &mut HashMap<String, Pending>,
    ) -> Result<(), ClientError> {
        let mut heartbeat = Instant::now() + HEARTBEAT;
        let mut received = Instant::now();
        loop {
            let deadline = pending
                .values()
                .map(|request| request.deadline)
                .fold(heartbeat, Instant::min);
            tokio::select! {
                command = self.commands.recv() => match command {
                    Some(Command::Reconnect) => return Err(ClientError::new("RECONNECTING", "正在重新连接 Runtime。")),
                    None => return Ok(()),
                    Some(Command::Request(request)) => self.dispatch(socket, pending, request).await?,
                },
                message = socket.next() => {
                    received = Instant::now();
                    match message {
                        Some(Ok(Message::Text(text))) => self.receive(subscription, pending, &text)?,
                        Some(Ok(Message::Ping(_))) => {
                            tokio::time::timeout(WRITE_TIMEOUT, socket.flush()).await
                                .map_err(|_| ClientError::disconnected())?
                                .map_err(|_| ClientError::disconnected())?;
                        }
                        Some(Ok(Message::Pong(_))) => {},
                        Some(Ok(Message::Close(_))) | Some(Err(_)) | None => return Err(ClientError::disconnected()),
                        _ => return Err(ClientError::protocol()),
                    }
                },
                _ = tokio::time::sleep_until(deadline) => {
                    let now = Instant::now();
                    for (_, request) in pending.extract_if(|_, request| request.deadline <= now) {
                        request.expire();
                    }
                    if now >= heartbeat {
                        if now.duration_since(received) >= HEARTBEAT * 3 { return Err(ClientError::disconnected()); }
                        send(socket, Message::Ping(Vec::new().into())).await?;
                        heartbeat = now + HEARTBEAT;
                    }
                }
            }
        }
    }

    async fn dispatch(
        &mut self,
        socket: &mut Socket,
        pending: &mut HashMap<String, Pending>,
        request: Request,
    ) -> Result<(), ClientError> {
        if request.pending.reply.is_closed() {
            return Ok(());
        }
        let method = request.pending.method.name;
        let rejection = if request.generation != self.view.generation {
            Some(ClientError::new(
                "STALE_CONNECTION",
                "Runtime 连接已更新，请核对设备状态后重新操作。",
            ))
        } else if request.pending.deadline <= Instant::now() {
            Some(ClientError::new(
                "QUEUE_TIMEOUT",
                "请求等待超时，本次操作未发送。",
            ))
        } else if !self.view.inspection.as_ref().is_some_and(|inspection| {
            inspection
                .methods
                .iter()
                .any(|supported| supported == method)
        }) {
            Some(ClientError::new(
                "UNSUPPORTED_CAPABILITY",
                "当前 Runtime 不支持这项操作。",
            ))
        } else {
            None
        };
        if let Some(error) = rejection {
            let _ = request.pending.reply.send(Err(error));
            return Ok(());
        }
        self.serial += 1;
        let id = format!("studio-{}", self.serial);
        let message = json!({"jsonrpc":"2.0","id":id,"method":method,"params":request.params});
        // After this point, even a failed send can mean that a write reached Runtime.
        pending.insert(id, request.pending);
        send(socket, Message::Text(message.to_string().into())).await
    }

    fn receive(
        &mut self,
        subscription: &str,
        pending: &mut HashMap<String, Pending>,
        text: &str,
    ) -> Result<(), ClientError> {
        let value: Value = serde_json::from_str(text).map_err(|_| ClientError::protocol())?;
        if value["jsonrpc"] != "2.0" {
            return Err(ClientError::protocol());
        }
        // Validate notifications before correlating replies. An id on an event
        // would otherwise consume a pending request and leave the snapshot stale.
        if value["method"] == "runtime.event" {
            if value.get("id").is_some()
                || value.get("error").is_some()
                || value.get("result").is_some()
            {
                return Err(ClientError::protocol());
            }
            if self.view.apply_event(subscription, &value["params"])? {
                self.publish();
            }
        } else if let Some(id) = value["id"].as_str()
            && let Some(request) = pending.remove(id)
        {
            let inspection = self
                .view
                .inspection
                .as_ref()
                .ok_or_else(ClientError::protocol)?;
            request.complete(value, &inspection.snapshot);
        }
        Ok(())
    }
}

async fn send(socket: &mut Socket, message: Message) -> Result<(), ClientError> {
    tokio::time::timeout(WRITE_TIMEOUT, socket.send(message))
        .await
        .map_err(|_| ClientError::disconnected())?
        .map_err(|_| ClientError::disconnected())
}
