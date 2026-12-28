//! Typed WebView request payloads for the editing and transfer commands.
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum ReadTarget {
    Brightness {},
    Key { mode: u8, index: u8 },
    Lights { mode: u8 },
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KeymapRequest {
    pub operation_id: String,
    pub device_id: String,
    pub base_token: String,
    pub mode: u8,
    pub keys: Vec<KeyBinding>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice: Option<Value>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct KeyBinding {
    pub index: u8,
    pub action: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub baseline: Option<Value>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConfigurationPatch {
    pub operation_id: String,
    pub device_id: String,
    pub base_token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub brightness_percent: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub brightness_baseline: Option<Value>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub descriptions: Vec<DescriptionPatch>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DescriptionPatch {
    pub mode: u8,
    pub index: u8,
    pub description: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum OledTarget {
    ModeDefault { mode: u8 },
    ModeState { mode: u8, state: OledState },
    MultiState { state: OledState },
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum OledState {
    Working,
    Waiting,
    Done,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OledRequest {
    pub operation_id: String,
    pub device_id: String,
    pub base_token: String,
    pub resource_id: String,
    pub target: OledTarget,
}
