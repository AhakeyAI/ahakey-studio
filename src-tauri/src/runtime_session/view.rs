//! Apply one ordered event to the retained snapshot without touching the socket.
use crate::runtime_client::{ClientError, Device, Inspection, Operation};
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
        let changed = match kind {
            "hooks.changed" => {
                inspection.snapshot.hooks = Some(event["data"].clone());
                true
            }
            "ahatype.changed" => {
                inspection.snapshot.ahatype = Some(event["data"].clone());
                true
            }
            "voice.changed" => {
                inspection.snapshot.voice = Some(event["data"].clone());
                true
            }

            "input.changed" => {
                inspection.snapshot.input = Some(
                    serde_json::from_value(event["data"].clone())
                        .map_err(|_| ClientError::protocol())?,
                );
                true
            }
            "discovery.changed" => {
                inspection.snapshot.discovery = Some(event["data"].clone());
                true
            }
            "device.changed" => {
                let device: Device = serde_json::from_value(event["data"].clone())
                    .map_err(|_| ClientError::protocol())?;
                if let Some(current) = inspection
                    .snapshot
                    .devices
                    .iter_mut()
                    .find(|current| current.device_id == device.device_id)
                {
                    *current = device;
                } else {
                    inspection.snapshot.devices.push(device);
                }
                true
            }
            "operation.changed" => {
                let operation: Operation = serde_json::from_value(event["data"].clone())
                    .map_err(|_| ClientError::protocol())?;
                if let Some(current) = inspection
                    .snapshot
                    .operations
                    .iter_mut()
                    .find(|current| current.operation_id == operation.operation_id)
                {
                    *current = operation;
                } else {
                    inspection.snapshot.operations.push(operation);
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
        inspection.snapshot.sequence = sequence.to_string();
        Ok(changed)
    }
}
