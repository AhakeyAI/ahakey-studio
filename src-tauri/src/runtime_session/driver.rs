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
            let mutation = request.effect.may_have_changed_state();
            let message = if mutation {
                "Runtime 连接中断。写入任务将按原任务 ID 核对结果。"
            } else {
                "Runtime 连接中断，请重新读取。"
            };
            let _ = request.reply.send(Err(
                ClientError::new("CONNECTION_LOST", message).unknown(mutation)
            ));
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
                        let mutation = request.effect.may_have_changed_state();
                        let message = if mutation {
                            "Runtime 响应超时。写入任务请查询原任务结果。"
                        } else {
                            "读取超时，请重新检查设备。"
                        };
                        let _ = request.reply.send(Err(ClientError::new("REQUEST_TIMEOUT", message).unknown(mutation)));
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
                .any(|method| method == request.method)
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
        let message =
            json!({"jsonrpc":"2.0","id":id,"method":request.method,"params":request.params});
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
        if let Some(id) = value["id"].as_str() {
            if let Some(request) = pending.remove(id) {
                let result = rpc_result(&value).map_err(|error| {
                    if error.code == "INVALID_RESPONSE" {
                        error.unknown(request.effect.may_have_changed_state())
                    } else {
                        error
                    }
                });
                let _ = request.reply.send(result);
            }
        } else if value["method"] == "runtime.event"
            && self.view.apply_event(subscription, &value["params"])?
        {
            self.publish();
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

fn rpc_result(value: &Value) -> Result<Value, ClientError> {
    if let Some(error) = value.get("error") {
        let code = error["data"]["code"]
            .as_str()
            .filter(|code| {
                code.len() <= 64 && code.bytes().all(|b| b.is_ascii_uppercase() || b == b'_')
            })
            .unwrap_or("RPC_FAILED");
        let message = match code {
            "CONNECTION_CHANGED" => "设备连接已变化，请重新读取并核对。",
            "LEVER_CONFLICT" => "拨杆绑定已变化，请核对键盘当前值。",
            "LEVER_READBACK_MISMATCH" => "写入已应答，但拨杆绑定读回不一致。",
            "BASE_CONFLICT" => "键盘配置已变化，请重新读取并核对本次修改。",
            "BUSY" => "设备正在执行其他任务，请等待任务结束。",
            "DEVICE_NOT_READY" => "键盘尚未就绪，请等待设备连接。",
            "OPERATION_NOT_FOUND" => "Runtime 中没有找到这个任务，请保留原记录并核对。",
            "INVALID_PARAMS" => "提交的键位设置无效，请检查键码和宏步骤。",
            "CAPABILITY_UNVERIFIED" => "尚未核对当前连接的 Voice 路由，请重新读取设备设置。",
            "UNSUPPORTED_CAPABILITY" => "当前 Runtime 或固件不支持这项操作。",
            _ => "Runtime 未能执行这项操作。",
        };
        return Err(ClientError::new(code, message));
    }
    value
        .get("result")
        .cloned()
        .ok_or_else(ClientError::protocol)
}
