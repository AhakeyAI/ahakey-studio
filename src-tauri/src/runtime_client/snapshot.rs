//! Public Runtime snapshot model shared by authenticated discovery and ordered events.
use super::ClientError;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Protocol {
    pub major: u32,
    pub minor: u32,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub device_id: String,
    pub name: String,
    pub connection_state: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manual_connection_required: Option<bool>,
    pub battery_percent: Option<u8>,
    pub work_mode: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub light_mode: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub presentation_slots: Option<[u8; 4]>,
    pub lever: Option<String>,
    #[serde(default)]
    pub lever_position: Option<u8>,
    // Forward current-connection evidence without dropping future capability fields.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub information: Option<Value>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Operation {
    pub operation_id: String,
    pub device_id: String,
    pub status: String,
    pub progress: f64,
    pub effect: String,
    pub error_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub configuration_progress: Option<ConfigurationProgress>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keymap_conflict: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice_conflict: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice_initialization: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice_handoff: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub brightness_conflict: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lever_conflict: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lever_receipt: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub oled_conflict: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub oled_receipts: Option<Value>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigurationProgress {
    pub fields_total: usize,
    pub fields_acknowledged: usize,
    pub fields_verified: usize,
    pub phase: String,
    pub save_acknowledged: bool,
}

// Permission state comes from the Runtime's actual helper. Do not query the Studio process's TCC identity.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputDevice {
    pub input_device_id: String,
    pub name: String,
    #[serde(default)]
    pub stable_id: Option<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputState {
    pub status: String,
    pub permission: String,
    // Only connection metadata crosses this UI boundary; no key history or held usages.
    pub devices: Vec<InputDevice>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub instance_id: String,
    pub sequence: String,
    pub devices: Vec<Device>,
    #[serde(default)]
    pub discovery: Option<Value>,
    pub operations: Vec<Operation>,
    #[serde(default)]
    pub input: Option<InputState>,
    #[serde(default)]
    pub voice: Option<Value>,
    #[serde(default)]
    pub ahatype: Option<Value>,
    #[serde(default)]
    pub hooks: Option<Value>,
}

impl Operation {
    pub(crate) fn valid(&self) -> bool {
        !self.operation_id.is_empty() && !self.device_id.is_empty() && !self.status.is_empty()
    }
}

// These topics are extensible. Check only the structure the shared UI relies on
// and forward additional fields unchanged, both at bootstrap and on every event.
impl Snapshot {
    pub(super) fn valid_topics(&self) -> bool {
        let mut ids = HashSet::new();
        self.operations
            .iter()
            .all(|op| op.valid() && ids.insert(&op.operation_id))
            && self.voice.as_ref().is_none_or(Self::valid_voice)
            && self.hooks.as_ref().is_none_or(Self::valid_hooks)
            && self.ahatype.as_ref().is_none_or(Self::valid_account)
            && self.discovery.as_ref().is_none_or(Self::valid_discovery)
    }

    /// The same operation id cannot belong to two devices in one Runtime instance.
    pub(crate) fn operation_slot(
        &self,
        id: &str,
        device: &str,
    ) -> Result<Option<usize>, ClientError> {
        let slot = self.operations.iter().position(|op| op.operation_id == id);
        if slot.is_some_and(|index| self.operations[index].device_id != device) {
            return Err(ClientError::protocol());
        }
        Ok(slot)
    }

    pub(crate) fn valid_voice(value: &Value) -> bool {
        value["preferences"]["enabled"].is_boolean()
    }

    pub(crate) fn valid_hooks(value: &Value) -> bool {
        value["preferences"].is_object()
            && value["sessions"]
                .as_array()
                .is_some_and(|items| items.iter().all(Value::is_object))
            && value["approvals"].as_array().is_some_and(|items| {
                items.iter().all(|item| {
                    item["requestId"].is_string()
                        && item["context"].is_object()
                        && item["decision"].is_string()
                })
            })
    }

    pub(crate) fn valid_account(value: &Value) -> bool {
        value["loggedIn"].is_boolean() && value["enabled"].is_boolean()
    }

    pub(crate) fn valid_discovery(value: &Value) -> bool {
        value["status"].is_string()
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inspection {
    pub protocol: Protocol,
    pub instance_id: String,
    pub runtime_version: String,
    pub methods: Vec<String>,
    pub snapshot: Snapshot,
}
