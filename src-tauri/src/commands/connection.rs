use crate::{
    RuntimeBridge,
    runtime_client::ClientError,
    runtime_client::{self, Inspection},
    runtime_session::ClientView,
};
use tauri::{State, ipc::Channel};

#[tauri::command]
pub(super) async fn runtime_snapshot() -> Result<Inspection, ClientError> {
    runtime_client::inspect().await
}

#[tauri::command]
pub(super) fn runtime_watch(
    listener_id: String,
    channel: Channel<ClientView>,
    bridge: State<'_, RuntimeBridge>,
) -> Result<(), ClientError> {
    bridge.watch(listener_id, channel);
    Ok(())
}

#[tauri::command]
pub(super) fn runtime_unwatch(listener_id: String, bridge: State<'_, RuntimeBridge>) {
    bridge.unwatch(&listener_id);
}

#[tauri::command]
pub(super) fn runtime_reconnect(bridge: State<'_, RuntimeBridge>) -> Result<(), ClientError> {
    bridge.client.reconnect()
}
