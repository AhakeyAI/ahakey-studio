//! Public Runtime snapshot model shared by authenticated discovery and ordered events.
use serde::{Deserialize, Serialize};
use serde_json::Value;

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

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inspection {
    pub protocol: Protocol,
    pub instance_id: String,
    pub runtime_version: String,
    pub methods: Vec<String>,
    pub snapshot: Snapshot,
}
