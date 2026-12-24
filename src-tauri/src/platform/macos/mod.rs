//! macOS-only host integrations, registered once during Tauri setup.
pub(crate) mod island;
pub(crate) mod permissions;
pub(crate) mod release;
mod service;
pub(crate) mod status_hooks;
pub mod supervisor;
pub(crate) mod terminal;
use crate::{
    runtime_client::ClientError, runtime_session::RuntimeSession, system::SettingsPane, tray,
};
pub use service::ManagedService;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, RunEvent};

pub(crate) fn discovery_path() -> Option<PathBuf> {
    Some(
        PathBuf::from(std::env::var_os("HOME")?)
            .join("Library/Application Support/AhaKey/runtime/discovery.json"),
    )
}

pub(crate) fn settings_url(pane: &SettingsPane) -> Option<&'static str> {
    Some(match pane {
        SettingsPane::Language => {
            "x-apple.systempreferences:com.apple.Localization-Settings.extension"
        }
        SettingsPane::Dictation => {
            "x-apple.systempreferences:com.apple.Keyboard-Settings.extension"
        }
        SettingsPane::Siri => "x-apple.systempreferences:com.apple.Siri-Settings.extension",
        SettingsPane::Bluetooth => {
            "x-apple.systempreferences:com.apple.preference.security?Privacy_Bluetooth"
        }
        SettingsPane::Microphone => {
            "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone"
        }
        SettingsPane::SpeechRecognition => {
            "x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition"
        }
        SettingsPane::Accessibility | SettingsPane::TerminalAccessibility => {
            "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
        }
        SettingsPane::InputMonitoring => {
            "x-apple.systempreferences:com.apple.preference.security?Privacy_ListenEvent"
        }
        _ => return None,
    })
}

pub(crate) async fn open_url(url: &'static str) -> Result<(), ClientError> {
    let mut command = tokio::process::Command::new("/usr/bin/open");
    command.arg(url).kill_on_drop(true);
    let result = tokio::time::timeout(std::time::Duration::from_secs(5), command.status()).await;
    if matches!(result, Ok(Ok(status)) if status.success()) {
        return Ok(());
    }
    Err(ClientError::new(
        "SETTINGS_UNAVAILABLE",
        "无法打开系统设置，请手动进入“隐私与安全性”中的对应权限页面。",
    ))
}
unsafe extern "C" {
    fn studio_firmware_open();
    fn studio_firmware_busy() -> bool;
}
#[tauri::command]
pub(crate) fn firmware_open() {
    unsafe { studio_firmware_open() }
}

pub(crate) fn handle_hook_command() -> bool {
    if std::env::args().nth(1).as_deref() == Some("hook") {
        if let Some(event) = std::env::args().nth(2) {
            let _ = status_hooks::forward(&event);
            match event.as_str() {
                "AntigravityStop" => println!("{}", serde_json::json!({"decision":"stop"})),
                "AntigravityPreInvocation" => println!("{{}}"),
                _ => {}
            }
        }
        return true;
    }

    false
}

pub(crate) fn install(app: &AppHandle, client: &RuntimeSession) {
    app.manage(release::Downloads::default());
    island::install(app, client);
    terminal::install(app, client);
}

pub(crate) fn on_event(app: &AppHandle, event: &RunEvent) {
    match event {
        RunEvent::ExitRequested { api, .. } if unsafe { studio_firmware_busy() } => {
            api.prevent_exit()
        }
        RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::Focused(true),
            ..
        } if label == "main" => {
            if let Some(bridge) = app.try_state::<crate::RuntimeBridge>() {
                permissions::refresh(&bridge.client);
            }
        }
        RunEvent::Reopen { .. } => {
            if let Err(error) = tray::show_main(app) {
                eprintln!("Cannot reopen AhaKey Studio: {error}");
            }
        }
        _ => {}
    }
}

#[test]
fn privacy_settings_use_specific_panes() {
    assert!(
        settings_url(&SettingsPane::InputMonitoring)
            .unwrap()
            .ends_with("?Privacy_ListenEvent")
    );
    assert!(
        settings_url(&SettingsPane::Dictation)
            .unwrap()
            .ends_with("com.apple.Keyboard-Settings.extension")
    );
    assert!(
        settings_url(&SettingsPane::Siri)
            .unwrap()
            .ends_with("com.apple.Siri-Settings.extension")
    );
}

const TRAY_ITEMS: &[(&str, &str, i32)] = &[
    ("tray.device", "设备信息", 1),
    ("tray.voice", "语音输入", 3),
    ("tray.hooks", "AI 联动与审批", 4),
    ("tray.tasks", "任务记录", 5),
    ("tray.system", "权限诊断", 6),
];

pub(crate) fn install_tray_items(
    app: &AppHandle,
    menu: &tauri::menu::Menu<tauri::Wry>,
) -> tauri::Result<()> {
    for &(id, label, _) in TRAY_ITEMS {
        menu.append(&tauri::menu::MenuItem::with_id(
            app,
            id,
            label,
            true,
            None::<&str>,
        )?)?;
    }
    Ok(())
}
pub(crate) fn route_tray(id: &str) {
    if let Some(&(_, _, action)) = TRAY_ITEMS.iter().find(|item| item.0 == id) {
        island::route(action);
    }
}
