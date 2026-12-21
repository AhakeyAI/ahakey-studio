//! Native status-only adapters. Events are parsed locally and forwarded without
//! tool inputs, paths or commands. They can never make an approval decision.
use crate::{
    integrations::{Action, Status},
    runtime_client::ClientError,
};
use serde_json::{Value, json};
use std::{
    ffi::{CStr, CString, c_char},
    io::{Read, Write},
    path::Path,
    process::{Command, Stdio},
};
unsafe extern "C" {
    fn studio_status_manage(
        tool: *const c_char,
        action: *const c_char,
        home: *const c_char,
        entry: *const c_char,
    ) -> *mut c_char;
    fn studio_status_decode(event: *const c_char, data: *const u8, len: usize) -> *mut c_char;
}
fn fail() -> ClientError {
    ClientError::new(
        "TOOL_INTEGRATION_ERROR",
        "接入未完成。请检查工具目录、依赖和已有配置。",
    )
}
fn take_result<T: serde::de::DeserializeOwned>(raw: *mut c_char) -> Result<T, ClientError> {
    if raw.is_null() {
        return Err(fail());
    }
    // Both Swift entry points return a new strdup buffer owned by the caller.
    unsafe {
        let decoded = serde_json::from_slice(CStr::from_ptr(raw).to_bytes());
        libc::free(raw.cast());
        decoded.map_err(|_| fail())
    }
}
pub(crate) fn supports(tool: &str) -> bool {
    matches!(
        tool,
        "copilot" | "antigravity" | "openCode" | "cline" | "pi" | "openClaw" | "deepSeekHarness"
    )
}

pub(crate) async fn configure(
    tool: String,
    action: Action,
    user_home: std::path::PathBuf,
) -> Result<Status, ClientError> {
    let entry = std::env::current_exe()
        .map_err(|_| ClientError::new("TOOL_INTEGRATION_ERROR", "无法定位应用程序。"))?;
    tauri::async_runtime::spawn_blocking(move || manage(&tool, action, &user_home, &entry))
        .await
        .map_err(|_| ClientError::new("TOOL_INTEGRATION_ERROR", "请刷新工具连接状态。"))?
}

fn manage(tool: &str, action: Action, home: &Path, entry: &Path) -> Result<Status, ClientError> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = LOCK.lock().map_err(|_| fail())?;
    let tool = CString::new(tool).map_err(|_| fail())?;
    let action = match action {
        Action::Install => c"install",
        Action::Remove => c"remove",
        Action::Status => c"status",
    };
    let home = CString::new(home.as_os_str().as_encoded_bytes()).map_err(|_| fail())?;
    let entry = CString::new(entry.as_os_str().as_encoded_bytes()).map_err(|_| fail())?;
    take_result(unsafe {
        studio_status_manage(
            tool.as_ptr(),
            action.as_ptr(),
            home.as_ptr(),
            entry.as_ptr(),
        )
    })
}
fn decode(event: &str, data: &[u8]) -> Option<Value> {
    let name = CString::new(event).ok()?;
    take_result(unsafe { studio_status_decode(name.as_ptr(), data.as_ptr(), data.len()) }).ok()
}
pub(crate) fn forward(event: &str) -> Option<()> {
    let mut body = Vec::new();
    std::io::stdin()
        .take(16 * 1024 * 1024 + 1)
        .read_to_end(&mut body)
        .ok()?;
    if body.is_empty() || body.len() > 16 * 1024 * 1024 {
        return None;
    }
    let decoded = decode(event, &body)?;
    let name = [
        "Notification",
        "PermissionRequest",
        "PostToolUse",
        "PreToolUse",
        "SessionStart",
        "Stop",
        "TaskCompleted",
        "UserPromptSubmit",
        "SessionEnd",
    ]
    .get(decoded["index"].as_u64()? as usize)?;
    let app = std::env::current_exe().ok()?;
    let binary = app.parent()?.parent()?.join("Resources/bin/ahakey-hook");
    let mut child = Command::new(binary)
        .args(["--tool", decoded["tool"].as_str()?, "--event", name])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .spawn()
        .ok()?;
    let data = json!({"session_id":decoded["session"]});
    let result = child.stdin.take()?.write_all(data.to_string().as_bytes());
    let success = child.wait().ok()?.success();
    (result.is_ok() && success).then_some(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn status_events_exclude_tool_input() {
        let value = decode(
            "CopilotUserPromptSubmit",
            br#"{"session_id":"session-1","hook_event_name":"UserPromptSubmit","prompt":"private"}"#,
        )
        .unwrap();
        assert_eq!(
            value,
            json!({"session":"session-1","tool":"copilot","index":7})
        );
        assert!(decode("PiStatus", br#"{"status":"waiting"}"#).is_none());
        assert_eq!(
            decode(
                "OpenClawStatus",
                br#"{"status":"waiting","session_id":"local"}"#
            )
            .unwrap()["index"],
            1
        );
    }
    #[test]
    fn installers_operate_only_on_owned_files() {
        for tool in [
            "copilot",
            "pi",
            "cline",
            "antigravity",
            "deepSeekHarness",
            "openClaw",
        ] {
            let home = tempfile::tempdir().unwrap();
            let entry = home.path().join("AhaKey Studio");
            std::fs::write(&entry, "").unwrap();
            let invoke = |action| {
                manage(tool, action, home.path(), &entry)
                    .unwrap_or_else(|e| panic!("{tool}: {e:?}"))
            };
            assert!(!invoke(Action::Status).installed);
            assert!(invoke(Action::Install).installed, "{tool}");
            assert!(!invoke(Action::Remove).installed, "{tool}");
        }
    }
}
