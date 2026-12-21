//! The wire format is shared by both service controllers and the macOS supervisor.
#[cfg(target_os = "macos")]
use crate::supervisor::boot_id;
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};
#[cfg(not(target_os = "macos"))]
fn boot_id() -> String {
    "unknown".into()
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    #[serde(default)]
    pub boot_id: String,
    pub phase: String,
    pub restarts: u32,
    pub child_pid: Option<u32>,
    pub updated_at_ms: u64,
    pub message: String,
}
impl Status {
    pub fn new(phase: &str, restarts: u32, pid: Option<u32>, message: &str) -> Self {
        Self {
            boot_id: boot_id(),
            phase: phase.into(),
            restarts,
            child_pid: pid,
            updated_at_ms: now_ms(),
            message: message.into(),
        }
    }
}

pub(crate) fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
