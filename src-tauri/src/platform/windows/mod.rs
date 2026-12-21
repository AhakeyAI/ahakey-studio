//! The Windows tray owns the child process and uses the OS settings URI scheme.
mod service;
use crate::{runtime_client::ClientError, system::SettingsPane};
pub use service::ManagedService;
use std::path::{Path, PathBuf};
use tokio::process::Command;

pub(crate) fn discovery_path() -> Option<PathBuf> {
    Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("AhaKey/runtime/discovery.json"))
}

pub(crate) fn quote(path: &Path) -> String {
    format!("\"{}\"", path.to_string_lossy())
}

pub(crate) fn background_command(path: &Path) -> Command {
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let mut command = Command::new(path);
    command.creation_flags(CREATE_NO_WINDOW);
    command
}
pub(crate) fn settings_url(pane: &SettingsPane) -> Option<&'static str> {
    match pane {
        SettingsPane::Microphone => Some("ms-settings:privacy-microphone"),
        SettingsPane::Bluetooth => Some("ms-settings:bluetooth"),
        SettingsPane::Language => Some("ms-settings:regionlanguage"),
        _ => None,
    }
}
pub(crate) async fn open_url(url: &'static str) -> Result<(), ClientError> {
    let root = std::env::var_os("WINDIR")
        .ok_or_else(|| ClientError::new("SETTINGS_UNAVAILABLE", "无法定位 Windows 系统目录。"))?;
    tokio::process::Command::new(std::path::PathBuf::from(root).join("explorer.exe"))
        .arg(url)
        .spawn()
        .map_err(|_| ClientError::new("SETTINGS_UNAVAILABLE", "请从 Windows 设置中打开此页面。"))?;
    Ok(())
}
#[test]
fn settings_and_hook_paths_are_windows_native() {
    assert_eq!(
        settings_url(&SettingsPane::Bluetooth),
        Some("ms-settings:bluetooth")
    );
    assert_eq!(settings_url(&SettingsPane::InputMonitoring), None);
    assert_eq!(
        settings_url(&SettingsPane::Microphone),
        Some("ms-settings:privacy-microphone")
    );
    assert_eq!(
        quote(Path::new(r"C:\AhaKey Studio\ahakey-hook.exe")),
        r#""C:\AhaKey Studio\ahakey-hook.exe""#
    );
}
