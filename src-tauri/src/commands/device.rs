use crate::runtime_session::{self, KeymapRequest};
use crate::{RuntimeBridge, runtime_client::ClientError};
use serde_json::Value;
use tauri::State;

#[tauri::command]
pub(super) async fn runtime_scan_devices(
    generation: u64,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.scan_devices(generation).await
}

#[tauri::command]
pub(super) async fn runtime_device_connection(
    generation: u64,
    device_id: String,
    connected: bool,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge
        .client
        .device_connection(generation, device_id, connected)
        .await
}

#[tauri::command]
pub(super) async fn runtime_device_control(
    bridge: State<'_, RuntimeBridge>,
    generation: u64,
    request: Value,
) -> Result<Value, ClientError> {
    bridge.client.device_control(generation, request).await
}

#[tauri::command]
pub(super) async fn runtime_configuration(
    generation: u64,
    device_id: String,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.configuration(generation, device_id).await
}

#[tauri::command]
pub(super) async fn runtime_read_configuration(
    generation: u64,
    device_id: String,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge
        .client
        .read_configuration(generation, device_id)
        .await
}

#[tauri::command]
pub(super) async fn runtime_read_component(
    generation: u64,
    device_id: String,
    target: runtime_session::ReadTarget,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge
        .client
        .read_component(generation, device_id, target)
        .await
}

#[tauri::command]
pub(super) async fn runtime_cancel_read(
    generation: u64,
    device_id: String,
    request_id: String,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge
        .client
        .cancel_read(generation, device_id, request_id)
        .await
}

#[tauri::command]
pub(super) async fn runtime_lever(
    generation: u64,
    read_id: Option<String>,
    device_id: String,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.lever(generation, device_id, read_id).await
}

#[tauri::command]
pub(super) async fn runtime_edit_lever(
    generation: u64,
    request: Value,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.edit_lever(generation, request).await
}

#[tauri::command]
pub(super) async fn runtime_keymap(
    generation: u64,
    request: KeymapRequest,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.keymap(generation, request).await
}

#[tauri::command]
pub(super) async fn runtime_edit_brightness(
    generation: u64,
    request: runtime_session::ConfigurationPatch,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.edit_brightness(generation, request).await
}

#[tauri::command]
pub(super) async fn runtime_patch_configuration(
    generation: u64,
    request: runtime_session::ConfigurationPatch,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.patch_configuration(generation, request).await
}

#[tauri::command]
pub(super) async fn runtime_operation(
    generation: u64,
    operation_id: String,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.operation(generation, operation_id).await
}

#[tauri::command]
pub(super) async fn runtime_control_operation(
    generation: u64,
    operation_id: String,
    resume: bool,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge
        .client
        .control_operation(generation, operation_id, resume)
        .await
}
