//! Keep the external Runtime client usable on other desktop targets.
use crate::{
    runtime_client::ClientError,
    service::{InputSettings, Status, existing},
    system::SettingsPane,
};
use std::path::PathBuf;

pub(crate) fn discovery_path() -> Option<PathBuf> {
    std::env::var_os("XDG_RUNTIME_DIR")
        .map(|dir| PathBuf::from(dir).join("ahakey/discovery.json"))
        .or_else(|| {
            std::env::var_os("HOME")
                .map(|home| PathBuf::from(home).join(".local/state/ahakey/discovery.json"))
        })
}
fn unsupported() -> ClientError {
    ClientError::new("UNSUPPORTED_PLATFORM", "此平台暂不提供该功能。")
}
pub(crate) fn settings_url(_: &SettingsPane) -> Option<&'static str> {
    None
}
pub(crate) async fn open_url(_: &'static str) -> Result<(), ClientError> {
    Err(unsupported())
}
pub struct ManagedService(PathBuf, bool);
impl ManagedService {
    pub(crate) fn for_app(
        _: &tauri::AppHandle,
        discovery: PathBuf,
        _: PathBuf,
        mock: bool,
    ) -> tauri::Result<Self> {
        Ok(Self(discovery, mock))
    }
    pub async fn status(&self) -> Result<Status, ClientError> {
        Ok(existing(&self.0)
            .await?
            .unwrap_or_else(|| Status::new("unmanaged", 0, None, "Runtime 尚未运行。")))
    }
    pub async fn start(&self, _: bool) -> Result<Status, ClientError> {
        existing(&self.0).await?.ok_or_else(unsupported)
    }
    pub async fn stop(&self) -> Result<Status, ClientError> {
        Err(unsupported())
    }
    pub async fn input_settings(&self) -> Result<InputSettings, ClientError> {
        Ok(InputSettings::unavailable(self.1))
    }
    pub async fn set_input_monitor(&self, _: bool) -> Result<InputSettings, ClientError> {
        Err(unsupported())
    }
}
