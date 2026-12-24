//! The WebView chooses a privacy pane, never a path or a permission result.
use crate::{
    runtime_client::{ClientError, InputState},
    runtime_session::RuntimeSession,
};
use serde_json::{Value, json};
use std::{
    ffi::{CString, c_char},
    path::Path,
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};

unsafe extern "C" {
    fn studio_terminal_trusted() -> bool;
    fn studio_terminal_permission_guide();
    fn studio_permission_guide(path: *const c_char, input: bool, read: extern "C" fn(bool) -> i32);
}

struct Guide {
    client: RuntimeSession,
    generation: u64,
    last_revision: Option<u64>,
}

static GUIDE: Mutex<Option<Guide>> = Mutex::new(None);
static REFRESHING: AtomicBool = AtomicBool::new(false);

// Keep in sync with PermissionState in Bridge/PermissionGuide.swift.
#[repr(i32)]
#[derive(Debug, PartialEq)]
enum Access {
    Pending,
    Granted,
    MonitorOff,
    Unavailable,
    GrantedInactive,
    Checking,
    Changed,
}

fn input_access(input: Option<&InputState>) -> Access {
    match input {
        Some(i) if i.permission == "granted" && i.status == "disabled" => Access::GrantedInactive,
        Some(i) if i.permission == "granted" => Access::Granted,
        Some(i) if matches!(i.permission.as_str(), "denied" | "notDetermined") => Access::Pending,
        Some(i) if i.status == "disabled" => Access::MonitorOff,
        _ => Access::Unavailable,
    }
}

fn paste_access(voice: Option<&Value>) -> Access {
    match voice
        .filter(|v| v["available"] == true)
        .and_then(|v| v["accessibility"].as_bool())
    {
        Some(true) => Access::Granted,
        Some(false) => Access::Pending,
        None => Access::Unavailable,
    }
}

// Read the actual speech helper's AX permission. Querying the Studio process
// would report a different TCC identity. Never request speech or start recording.
pub(super) fn refresh(client: &RuntimeSession) {
    let watch = client.subscribe();
    let view = watch.borrow();
    if view.status != "connected"
        || !view.inspection.as_ref().is_some_and(|i| {
            i.methods.iter().any(|m| m == "voice.control")
                && i.snapshot
                    .voice
                    .as_ref()
                    .is_some_and(|v| v["available"] == true)
        })
        || REFRESHING.swap(true, Ordering::AcqRel)
    {
        return;
    }
    let generation = view.generation;
    let client = client.clone();
    tauri::async_runtime::spawn(async move {
        let _ = client
            .voice(
                generation,
                "voice.control",
                json!({"action":"refresh","sessionId":null}),
            )
            .await;
        REFRESHING.store(false, Ordering::Release);
    });
}

// A queued refresh emits a copy of the old voice view. Only a native report
// advances permissionRevision, even when the actual grant stays unchanged.
fn next_paste(last: &mut Option<u64>, voice: Option<&Value>) -> Access {
    let Some(sample) = voice.filter(|v| v["available"] == true) else {
        return Access::Unavailable;
    };
    let Some(revision) = sample["permissionRevision"].as_u64() else {
        return Access::Changed;
    };
    match last.replace(revision) {
        Some(previous) if revision > previous => paste_access(Some(sample)),
        _ => Access::Checking,
    }
}

extern "C" fn read(input: bool) -> i32 {
    let Ok(mut guard) = GUIDE.lock() else {
        return Access::Unavailable as i32;
    };
    let Some(guide) = guard.as_mut() else {
        return Access::Unavailable as i32;
    };
    let watch = guide.client.subscribe();
    let view = watch.borrow();
    if view.generation != guide.generation {
        return Access::Changed as i32;
    }
    let snapshot = view
        .inspection
        .as_ref()
        .filter(|_| view.status == "connected")
        .map(|i| &i.snapshot);
    let state = if input {
        input_access(snapshot.and_then(|s| s.input.as_ref()))
    } else {
        let state = next_paste(
            &mut guide.last_revision,
            snapshot.and_then(|s| s.voice.as_ref()),
        );
        drop(view);
        refresh(&guide.client);
        state
    };
    state as i32
}

pub(crate) fn show(target: &Path, client: &RuntimeSession, input: bool) -> Result<(), ClientError> {
    let path = CString::new(target.as_os_str().as_encoded_bytes())
        .map_err(|_| ClientError::new("SERVICE_ERROR", "后台组件路径无效。"))?;
    let generation = client.subscribe().borrow().generation;
    *GUIDE
        .lock()
        .map_err(|_| ClientError::new("SERVICE_ERROR", "无法读取授权状态。"))? = Some(Guide {
        client: client.clone(),
        generation,
        last_revision: None,
    });
    // Swift copies the file path before returning and schedules AppKit on the main queue.
    unsafe { studio_permission_guide(path.as_ptr(), input, read) }
    Ok(())
}

pub(crate) fn terminal_trusted() -> bool {
    unsafe { studio_terminal_trusted() }
}

pub(crate) fn show_terminal() {
    unsafe { studio_terminal_permission_guide() }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn monitor_and_paste_access_require_fresh_native_permission() {
        let capability: serde_json::Value =
            serde_json::from_str(include_str!("../../../capabilities/default.json")).unwrap();
        let permissions = capability["permissions"].as_array().unwrap();
        for command in [
            "runtime-input-settings",
            "runtime-set-input-monitor",
            "runtime-activate-input",
        ] {
            assert!(
                permissions.contains(&json!(format!("allow-{command}"))),
                "main window must grant {command}"
            );
        }

        let mut listener = InputState {
            status: "disabled".into(),
            permission: "unknown".into(),
            devices: vec![],
        };
        assert_eq!(input_access(None), Access::Unavailable);
        assert_eq!(input_access(Some(&listener)), Access::MonitorOff);
        listener.permission = "granted".into();
        assert_eq!(input_access(Some(&listener)), Access::GrantedInactive);
        listener.status = "permissionDenied".into();
        listener.permission = "denied".into();
        assert_eq!(input_access(Some(&listener)), Access::Pending);
        listener.status = "deviceUnavailable".into();
        listener.permission = "granted".into();
        assert_eq!(input_access(Some(&listener)), Access::Granted);
        assert_eq!(
            paste_access(Some(&json!({"available":false,"accessibility":true}))),
            Access::Unavailable
        );
        assert_eq!(
            paste_access(Some(&json!({"available":true,"accessibility":false}))),
            Access::Pending
        );
        assert_eq!(
            paste_access(Some(&json!({"available":true,"accessibility":true}))),
            Access::Granted
        );

        let mut last = None;
        let mut view = json!({"available":true,"accessibility":true,"permissionRevision":7});
        for _ in 0..3 {
            assert_eq!(next_paste(&mut last, Some(&view)), Access::Checking);
        }
        view["permissionRevision"] = json!(8);
        view["accessibility"] = json!(false);
        assert_eq!(next_paste(&mut last, Some(&view)), Access::Pending);
        view["permissionRevision"] = json!(9);
        view["accessibility"] = json!(true);
        assert_eq!(next_paste(&mut last, Some(&view)), Access::Granted);
        assert_eq!(next_paste(&mut last, Some(&view)), Access::Checking);
        assert_eq!(next_paste(&mut last, None), Access::Unavailable);
    }
}
