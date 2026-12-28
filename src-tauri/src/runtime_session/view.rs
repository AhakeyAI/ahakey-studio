//! Apply one ordered event to the retained snapshot without touching the socket.
use crate::runtime_client::{ClientError, Device, Inspection, Operation, Snapshot};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientView {
    pub status: &'static str,
    pub generation: u64,
    pub inspection: Option<Inspection>,
    pub error: Option<ClientError>,
    pub configuration_epochs: BTreeMap<String, String>,
}

impl ClientView {
    pub(super) fn connecting() -> Self {
        Self {
            status: "connecting",
            generation: 0,
            inspection: None,
            error: None,
            configuration_epochs: BTreeMap::new(),
        }
    }

    pub(super) fn connected(&mut self, inspection: Inspection) {
        self.status = "connected";
        self.generation += 1;
        self.inspection = Some(inspection);
        self.configuration_epochs.clear();
        self.error = None;
    }

    /// Only a valid change to a recognized topic requires publishing a new view.
    pub(super) fn apply_event(
        &mut self,
        subscription_id: &str,
        event: &Value,
    ) -> Result<bool, ClientError> {
        let inspection = self.inspection.as_mut().ok_or_else(ClientError::protocol)?;
        if event["instanceId"] != inspection.instance_id
            || event["subscriptionId"] != subscription_id
        {
            return Err(ClientError::new(
                "STALE_EVENT",
                "Runtime 状态会话已变化，正在重新同步。",
            ));
        }
        let sequence = event["sequence"]
            .as_str()
            .and_then(|value| value.parse::<u64>().ok())
            .ok_or_else(ClientError::protocol)?;
        let previous = inspection
            .snapshot
            .sequence
            .parse::<u64>()
            .map_err(|_| ClientError::protocol())?;
        if sequence <= previous {
            return Ok(false);
        }
        if previous.checked_add(1) != Some(sequence) {
            return Err(ClientError::new(
                "EVENT_GAP",
                "Runtime 状态发生缺口，正在重新获取完整快照。",
            ));
        }
        let kind = event["type"].as_str().ok_or_else(ClientError::protocol)?;
        let snapshot = &mut inspection.snapshot;
        let replace = |field: &mut Option<Value>, valid: fn(&Value) -> bool| {
            let data = &event["data"];
            if !valid(data) {
                return Err(ClientError::protocol());
            }
            *field = Some(data.clone());
            Ok(true)
        };
        let changed = match kind {
            "hooks.changed" => replace(&mut snapshot.hooks, Snapshot::valid_hooks)?,
            "ahatype.changed" => replace(&mut snapshot.ahatype, Snapshot::valid_account)?,
            "voice.changed" => replace(&mut snapshot.voice, Snapshot::valid_voice)?,
            "discovery.changed" => replace(&mut snapshot.discovery, Snapshot::valid_discovery)?,
            "input.changed" => {
                snapshot.input = Some(
                    serde_json::from_value(event["data"].clone())
                        .map_err(|_| ClientError::protocol())?,
                );
                true
            }
            "device.changed" => {
                let device: Device = serde_json::from_value(event["data"].clone())
                    .map_err(|_| ClientError::protocol())?;
                if let Some(current) = snapshot
                    .devices
                    .iter_mut()
                    .find(|current| current.device_id == device.device_id)
                {
                    *current = device;
                } else {
                    snapshot.devices.push(device);
                }
                true
            }
            "operation.changed" => {
                let operation: Operation = serde_json::from_value(event["data"].clone())
                    .map_err(|_| ClientError::protocol())?;
                if let Some(current) = snapshot
                    .operations
                    .iter_mut()
                    .find(|current| current.operation_id == operation.operation_id)
                {
                    if current.device_id != operation.device_id {
                        return Err(ClientError::protocol());
                    }
                    *current = operation;
                } else {
                    snapshot.operations.push(operation);
                }
                true
            }
            "configuration.changed" | "configuration.invalidated" | "oled.changed" => {
                let id = event["data"]["deviceId"]
                    .as_str()
                    .ok_or_else(ClientError::protocol)?;
                self.configuration_epochs
                    .insert(id.to_owned(), sequence.to_string());
                true
            }
            _ => false, // Unknown events advance the cursor without notifying observers.
        };
        // Invalid events must never advance the retained snapshot's cursor.
        snapshot.sequence = sequence.to_string();
        Ok(changed)
    }
}
