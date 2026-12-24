//! Both controllers can attach to an independent Runtime. Only its owner may stop it.
use crate::runtime_client::{self, ClientError};
pub use crate::{platform::ManagedService, service_status::Status};
use std::path::Path;

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputSettings {
    pub enabled: bool,
    pub active: Option<bool>,
    pub available: bool,
    #[cfg(target_os = "macos")]
    pub guide_error: Option<String>,
    #[cfg(target_os = "macos")]
    pub terminal_accessibility: bool,
    pub editable: bool,
    pub mock: bool,
}

pub(crate) fn external() -> Status {
    Status::new("external", 0, None, "已连接独立启动的 Runtime。")
}

/// Only a missing or unreachable Runtime permits a new launch. In particular,
/// never overwrite a malformed discovery file or ignore an authentication error.
pub(crate) async fn existing(path: &Path) -> Result<Option<Status>, ClientError> {
    match runtime_client::inspect_path(path).await {
        Ok(_) => Ok(Some(external())),
        Err(error)
            if matches!(
                error.code.as_str(),
                "NOT_RUNNING" | "UNREACHABLE" | "TIMEOUT"
            ) =>
        {
            Ok(None)
        }
        Err(error) => Err(error),
    }
}

#[cfg(not(target_os = "macos"))]
impl InputSettings {
    pub(crate) fn unavailable(mock: bool) -> Self {
        Self {
            enabled: false,
            active: None,
            available: false,
            editable: false,
            mock,
        }
    }
}
