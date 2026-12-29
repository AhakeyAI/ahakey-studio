//! Track only the identity and delivery policy needed after a request leaves the queue.
use super::method::{Method, OperationReply};
use crate::runtime_client::{ClientError, Operation, Reply, Snapshot};
use serde::Deserialize;
use serde_json::Value;
use tokio::{sync::oneshot, time::Instant};

pub(super) struct Pending {
    pub(super) method: Method,
    operation_id: Option<String>,
    device_id: Option<String>,
    pub(super) deadline: Instant,
    pub(super) reply: oneshot::Sender<Result<Value, ClientError>>,
}

impl Pending {
    pub(super) fn new(
        method: Method,
        params: &Value,
        reply: oneshot::Sender<Result<Value, ClientError>>,
    ) -> Self {
        // Direct editor calls use operationId. Voice initialization and handoff wrap the edit.
        let request = params.get("request").unwrap_or(params);
        let operation_id = method
            .operation
            .and_then(|_| request["operationId"].as_str());
        Self {
            method,
            operation_id: operation_id.map(str::to_owned),
            device_id: operation_id
                .and_then(|_| request["deviceId"].as_str())
                .map(str::to_owned),
            deadline: Instant::now() + method.timeout,
            reply,
        }
    }

    fn matches_operation(&self, value: &Value, snapshot: &Snapshot) -> bool {
        let Some(kind) = self.method.operation else {
            return true;
        };
        let Some(id) = self.operation_id.as_deref() else {
            return false;
        };
        // Consult the latest snapshot: operation.changed may have arrived after dispatch.
        match kind {
            OperationReply::Receipt => {
                let Some(device) = self.device_id.as_deref() else {
                    return false;
                };
                value["operationId"] == id
                    && value["status"]
                        .as_str()
                        .is_some_and(|status| !status.is_empty())
                    && value.get("deviceId").is_none_or(|owner| owner == device)
                    && snapshot.operation_slot(id, device).is_ok()
            }
            OperationReply::Record => Operation::deserialize(value).is_ok_and(|op| {
                op.valid()
                    && op.operation_id == id
                    && self
                        .device_id
                        .as_ref()
                        .is_none_or(|device| device == &op.device_id)
                    && snapshot.operation_slot(id, &op.device_id).is_ok()
            }),
        }
    }

    pub(super) fn complete(self, frame: Value, snapshot: &Snapshot) {
        // A socket frame and the deadline can be ready in the same select iteration.
        if self.deadline <= Instant::now() {
            self.expire();
            return;
        }
        let result = match Reply::decode(frame) {
            Reply::Rejected(code) => Err(rejection(&code)),
            Reply::Result(value) if self.matches_operation(&value, snapshot) => Ok(value),
            Reply::Invalid | Reply::Result(_) => {
                Err(ClientError::protocol().unknown(self.method.effect.may_have_changed_state()))
            }
        };
        let _ = self.reply.send(result);
    }

    pub(super) fn disconnected(self) {
        self.interrupted("CONNECTION_LOST", "Runtime 连接中断");
    }

    pub(super) fn expire(self) {
        self.interrupted("REQUEST_TIMEOUT", "Runtime 响应超时");
    }

    fn interrupted(self, code: &str, reason: &str) {
        let unknown = self.method.effect.may_have_changed_state();
        let next = if !unknown {
            "请重新读取。"
        } else if self.operation_id.is_some() {
            "请按原任务 ID 核对写入结果。"
        } else {
            "操作结果待确认，请检查当前状态。"
        };
        let _ = self.reply.send(Err(
            ClientError::new(code, &format!("{reason}，{next}")).unknown(unknown)
        ));
    }
}

fn rejection(code: &str) -> ClientError {
    let message = match code {
        "CONNECTION_CHANGED" => "设备连接已变化，请重新读取并核对。",
        "LEVER_CONFLICT" => "拨杆绑定已变化，请核对键盘当前值。",
        "LEVER_READBACK_MISMATCH" => "写入已应答，但拨杆绑定读回不一致。",
        "BASE_CONFLICT" => "键盘配置已变化，请重新读取并核对本次修改。",
        "BUSY" => "设备正在执行其他任务，请等待任务结束。",
        "DEVICE_NOT_READY" => "键盘尚未就绪，请等待设备连接。",
        "OPERATION_NOT_FOUND" => "Runtime 中没有找到这个任务，请保留原记录并核对。",
        "INVALID_PARAMS" => "提交的参数无效，请检查设置后重试。",
        "CAPABILITY_UNVERIFIED" => "尚未核对当前连接的 Voice 路由，请重新读取设备设置。",
        "UNSUPPORTED_CAPABILITY" => "当前 Runtime 或固件不支持这项操作。",
        _ => "Runtime 未能执行这项操作。",
    };
    ClientError::new(code, message)
}
