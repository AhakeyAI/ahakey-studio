#[cfg(target_os = "macos")]
use crate::platform;
use crate::{RuntimeBridge, runtime_client::ClientError, service, system};
use tauri::State;

#[tauri::command]
pub(super) async fn runtime_service_status(
    bridge: State<'_, RuntimeBridge>,
) -> Result<service::Status, ClientError> {
    bridge.service_status().await
}

#[tauri::command]
pub(super) async fn runtime_service_start(
    bridge: State<'_, RuntimeBridge>,
) -> Result<service::Status, ClientError> {
    bridge.start_service(true).await
}

#[tauri::command]
pub(super) async fn runtime_service_stop(
    bridge: State<'_, RuntimeBridge>,
) -> Result<service::Status, ClientError> {
    bridge.stop_service().await
}

#[tauri::command]
pub(super) async fn runtime_input_settings(
    bridge: State<'_, RuntimeBridge>,
) -> Result<service::InputSettings, ClientError> {
    bridge.service.input_settings().await
}

#[tauri::command]
pub(super) async fn runtime_set_input_monitor(
    enabled: bool,
    bridge: State<'_, RuntimeBridge>,
) -> Result<service::InputSettings, ClientError> {
    bridge.service.set_input_monitor(enabled).await
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub(super) async fn runtime_activate_input(
    instance_id: String,
    bridge: State<'_, RuntimeBridge>,
) -> Result<(), ClientError> {
    bridge.activate_input(&instance_id).await
}

#[tauri::command]
pub(super) async fn system_open_settings(
    pane: system::SettingsPane,
    _bridge: State<'_, RuntimeBridge>,
) -> Result<(), ClientError> {
    #[cfg(target_os = "macos")]
    let guide = match pane {
        system::SettingsPane::InputMonitoring | system::SettingsPane::Accessibility => Some((
            _bridge.service.permission_target()?,
            matches!(pane, system::SettingsPane::InputMonitoring),
        )),
        _ => None,
    };
    #[cfg(target_os = "macos")]
    let terminal = matches!(pane, system::SettingsPane::TerminalAccessibility);
    system::open_settings(pane).await?;
    #[cfg(target_os = "macos")]
    if let Some((target, input)) = guide {
        platform::permissions::show(target, &_bridge.client, input)?;
    } else if terminal {
        platform::permissions::show_terminal();
    }
    Ok(())
}
