use crate::{
    RuntimeBridge, resource_transfer, runtime_client, runtime_client::ClientError,
    runtime_session::OledRequest,
};
use serde_json::Value;
use tauri::State;

#[tauri::command]
pub(super) async fn runtime_prepare_resource(
    bytes: Vec<u8>,
) -> Result<resource_transfer::PreparedResource, ClientError> {
    let path = runtime_client::default_discovery_path()?;
    resource_transfer::prepare(&path, bytes).await
}

#[tauri::command]
pub(super) async fn runtime_preview_resource(
    generation: u64,
    resource_id: String,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge
        .client
        .preview_resource(generation, resource_id)
        .await
}

#[tauri::command]
pub(super) async fn runtime_limit_resource(
    generation: u64,
    resource_id: String,
    max_frames: u16,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge
        .client
        .limit_resource(generation, resource_id, max_frames)
        .await
}

#[tauri::command]
pub(super) async fn runtime_oled(
    generation: u64,
    read_id: Option<String>,
    device_id: String,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.oled(generation, device_id, read_id).await
}

#[tauri::command]
pub(super) async fn runtime_edit_oled(
    generation: u64,
    request: Value,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.edit_oled(generation, request).await
}

#[tauri::command]
pub(super) async fn runtime_upload_oled(
    generation: u64,
    request: OledRequest,
    bridge: State<'_, RuntimeBridge>,
) -> Result<Value, ClientError> {
    bridge.client.upload_oled(generation, request).await
}
