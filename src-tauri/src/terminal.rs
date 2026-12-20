//! Forward only the selected TTY's numeric identity over authenticated local IPC.
//! The WebView can toggle observation but never supplies a focus target.
use crate::runtime_session::RuntimeSession;
use serde_json::{Value, json};
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter};
use tokio::sync::watch;

unsafe extern "C" {
    fn studio_terminal_install(callback: extern "C" fn(i32, bool, u32, i32, u64, u64));
    fn studio_terminal_action(action: i32);
}
struct Bridge {
    app: AppHandle,
    status: watch::Sender<Value>,
    focus: watch::Sender<Value>,
}
static BRIDGE: OnceLock<Bridge> = OnceLock::new();

extern "C" fn observed(
    state: i32,
    can_authorize: bool,
    device: u32,
    group: i32,
    seconds: u64,
    micros: u64,
) {
    let Some(bridge) = BRIDGE.get() else { return };
    let status = match state {
        1 => "waiting",
        2 => "accessibility",
        3 => "automation",
        4 => "unavailable",
        5 => "following",
        _ => "disabled",
    };
    let view = json!({"status":status,"canAuthorize":can_authorize});
    if bridge.status.send_replace(view.clone()) != view {
        let _ = bridge.app.emit_to("main", "studio-terminal-status", view);
    }
    let terminal = if state == 5 && group > 1 {
        json!({"device":device,"processGroup":group,"leaderStartedSeconds":seconds,"leaderStartedMicroseconds":micros})
    } else {
        Value::Null
    };
    if !terminal.is_null() || !bridge.focus.borrow().is_null() {
        bridge.focus.send_replace(terminal);
    }
}

#[tauri::command]
pub(crate) fn terminal_control(action: &str) -> Result<Value, ()> {
    let bridge = BRIDGE.get().ok_or(())?;
    let command = match action {
        "get" => 0,
        "enable" => 1,
        "disable" => 2,
        "authorize" => 3,
        _ => return Err(()),
    };
    if command != 0 {
        unsafe { studio_terminal_action(command) }
    }
    Ok(bridge.status.borrow().clone())
}

pub(crate) fn install(app: &AppHandle, client: &RuntimeSession) {
    let (focus, mut receiver) = watch::channel(Value::Null);
    let (status, _) = watch::channel(json!({"status":"disabled","canAuthorize":false}));
    if BRIDGE
        .set(Bridge {
            app: app.clone(),
            status,
            focus,
        })
        .is_err()
    {
        return;
    }
    let client = client.clone();
    let snapshot = client.subscribe();
    tauri::async_runtime::spawn(async move {
        while receiver.changed().await.is_ok() {
            let terminal = receiver.borrow_and_update().clone();
            let target =
                {
                    let view = snapshot.borrow();
                    if view.status != "connected" {
                        continue;
                    }
                    let Some(info) = view.inspection.as_ref() else {
                        continue;
                    };
                    if !info.methods.iter().any(|m| m == "hooks.foreground") {
                        continue;
                    }
                    let Some(hooks) = info.snapshot.hooks.as_ref() else {
                        continue;
                    };
                    let prefs = &hooks["preferences"];
                    if prefs["enabled"] != true {
                        continue;
                    }
                    let Some(device) = info.snapshot.devices.iter().find(|d| {
                        d.connection_state == "ready" && prefs["deviceId"] == d.device_id
                    }) else {
                        continue;
                    };
                    let Some(connection) = device
                        .information
                        .as_ref()
                        .and_then(|i| i["connectionId"].as_str())
                    else {
                        continue;
                    };
                    (view.generation, connection.to_owned())
                };
            let _ = client
                .foreground(
                    target.0,
                    json!({"connectionId":target.1,"terminal":terminal}),
                )
                .await;
        }
    });
    unsafe { studio_terminal_install(observed) };
}
