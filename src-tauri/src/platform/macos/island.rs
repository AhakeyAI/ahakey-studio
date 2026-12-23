//! The native island observes Runtime independently of the lifetime of the webview.
use crate::{runtime_client::Snapshot, runtime_session::RuntimeSession, tray};
use serde_json::{Value, json};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::watch;

unsafe extern "C" {
    fn studio_island_enabled() -> bool;
    fn studio_island_enable(enabled: bool);
    fn studio_island_update(bytes: *const u8, count: usize, route: extern "C" fn(i32));
}

static APP: OnceLock<AppHandle> = OnceLock::new();

pub struct Island {
    selection: watch::Sender<String>,
    pending: Mutex<Option<&'static str>>,
}

// Expanding can request a read of the current lever bindings. No writes or approvals.
pub(crate) extern "C" fn route(action: i32) {
    let Some(app) = APP.get() else { return };
    let destination = match action {
        0 => None,
        1 => Some("device"),
        2 => Some("lever"),
        3 => Some("voice"),
        4 => Some("hooks"),
        5 => Some("tasks"),
        6 => Some("system"),
        7 => {
            if let Err(err) = tray::show_main(app) {
                eprintln!("Cannot open Studio: {err}");
            }
            return;
        }
        8 => {
            read_missing_lever(app);
            return;
        }
        _ => return,
    };
    if let Some(panel) = destination {
        if let Ok(mut pending) = app.state::<Island>().pending.lock() {
            *pending = Some(panel);
        }
        if let Err(err) = tray::show_main(app) {
            eprintln!("Cannot open Studio: {err}");
        }
    }
    // A recreated window consumes the pending route when its listener mounts.
    let _ = app.emit_to("main", "studio-island-change", ());
}

// The position alone cannot tell us whether a programmable lever means Auto.
fn read_missing_lever(app: &AppHandle) {
    let client = app.state::<crate::RuntimeBridge>().client.clone();
    let id = app.state::<Island>().selection.borrow().clone();
    let observer = client.subscribe();
    let view = observer.borrow();
    let Some(inspection) = view.inspection.as_ref() else {
        return;
    };
    if view.status != "connected"
        || !inspection
            .methods
            .iter()
            .any(|method| method == "lever.get")
        || !inspection.snapshot.devices.iter().any(|device| {
            device.device_id == id
                && device.connection_state == "ready"
                && device.lever_position.is_some()
                && device
                    .information
                    .as_ref()
                    .is_some_and(|info| info["lever"].is_null())
        })
    {
        return;
    }
    let generation = view.generation;
    tauri::async_runtime::spawn(async move {
        // The next device.changed event will populate the tile. Leave it unknown
        // when the device is busy, and retry on a later expansion, never on a timer.
        let _ = client.lever(generation, id, None).await;
    });
}

#[tauri::command]
pub fn island_control(
    island: State<'_, Island>,
    device_id: String,
    enabled: Option<bool>,
) -> Value {
    // The preference accessors are thread-safe. The bridge dispatches AppKit work to main.
    if let Some(on) = enabled {
        unsafe { studio_island_enable(on) };
    }
    island.selection.send_if_modified(|id| {
        if *id == device_id && enabled.is_none() {
            return false;
        }
        *id = device_id;
        true
    });
    let route = island
        .pending
        .lock()
        .ok()
        .and_then(|mut pending| pending.take());
    json!({"enabled":unsafe{studio_island_enabled()},"route":route})
}

fn projection(snapshot: Option<&Snapshot>, id: &str) -> Value {
    let device = snapshot.and_then(|s| {
        s.devices
            .iter()
            .find(|d| d.device_id == id && d.connection_state == "ready")
    });
    let automatic = device
        .filter(|d| {
            d.information
                .as_ref()
                .and_then(|i| i.get("lever"))
                .is_some_and(Value::is_object)
        })
        .and_then(|d| match d.lever.as_deref() {
            Some("automatic") => Some(true),
            Some("manual") => Some(false),
            _ => None,
        });
    let voice = snapshot
        .and_then(|s| s.voice.as_ref())
        .unwrap_or(&Value::Null);
    let hooks = snapshot
        .and_then(|s| s.hooks.as_ref())
        .unwrap_or(&Value::Null);
    let active = hooks["preferences"]["enabled"] == true
        && hooks["preferences"]["deviceId"]
            .as_str()
            .is_none_or(|owner| owner == id);
    // Use the latest event, including a session start or exit. An older
    // completed task must not replace the tool the user just opened.
    let session = hooks["sessions"]
        .as_array()
        .filter(|_| active)
        .and_then(|sessions| {
            sessions
                .iter()
                .min_by_key(|s| std::cmp::Reverse(s["updatedAtMs"].as_u64()))
        })
        .unwrap_or(&Value::Null);
    let task = match session["event"].as_str() {
        Some("SessionStart") => None,
        Some("SessionEnd" | "Interrupt" | "PostToolUseFailure" | "StopFailure") => Some("done"),
        _ => session["status"]
            .as_str()
            .filter(|status| matches!(*status, "working" | "waiting" | "done")),
    };
    json!({
        "device":device.map(|d|&d.name),"mode":device.and_then(|d|d.work_mode),
        "battery":device.and_then(|d|d.battery_percent),"automatic":automatic,
        "lightMode":device.and_then(|d|d.light_mode),
        "hooksEnabled":active, "slots":device.filter(|_|active).and_then(|d|d.presentation_slots),
        "recording":voice["status"]=="recording"||voice["capturePhase"]=="recording",
        "listening":voice["available"]==true&&voice["preferences"]["enabled"]==true,
        "tool":session["host"].as_str().or_else(||session["tool"].as_str()),"task":task
    })
}

pub fn install(app: &AppHandle, client: &RuntimeSession) {
    let _ = APP.set(app.clone());
    let (tx, mut selection) = watch::channel(String::new());
    app.manage(Island {
        selection: tx,
        pending: Mutex::default(),
    });
    let mut observer = client.subscribe();
    tauri::async_runtime::spawn(async move {
        let mut previous = Value::Null;
        let mut selected = selection.borrow_and_update().clone();
        loop {
            let payload = {
                let view = observer.borrow_and_update();
                let snapshot = view
                    .inspection
                    .as_ref()
                    .filter(|_| view.status == "connected")
                    .map(|i| &i.snapshot);
                let mut payload = projection(snapshot, &selected);
                // Only preserve last-known display values for the same device.
                // A selection change clears previous below. Never use them for control.
                if payload["device"].is_null() {
                    for key in ["battery", "automatic", "lightMode"] {
                        payload[key] = previous[key].clone();
                    }
                }
                payload
            };
            if previous != payload {
                let bytes = payload.to_string();
                // The Swift function decodes synchronously and copies values before returning.
                unsafe { studio_island_update(bytes.as_ptr(), bytes.len(), route) };
                previous = payload;
            }
            tokio::select! {
                result=observer.changed()=>if result.is_err(){break;},
                result = selection.changed() => {
                    if result.is_err() { break; }
                    selected = selection.borrow_and_update().clone();
                    previous = Value::Null;
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn island_selection_requires_live_telemetry_and_excludes_private_content() {
        let snapshot:Snapshot=serde_json::from_value(json!({
            "instanceId":"one","sequence":"1","operations":[],
            "devices":[{"deviceId":"k","name":"X1","connectionState":"ready","batteryPercent":55,"lever":"automatic","workMode":2,"lightMode":6,"presentationSlots":[2,0,1,3]}],
            "voice":{"status":"recording","text":"private"},
            "hooks":{"preferences":{"enabled":true},"sessions":[
                {"tool":"codex","status":"working","updatedAtMs":123,"cwd":"private"},
                {"tool":"claude","status":"done","updatedAtMs":22}
            ]}
        })).unwrap();
        let data = projection(Some(&snapshot), "k");
        assert_eq!(data["battery"], 55);
        assert_eq!(data["tool"], "codex");
        assert_eq!(data["hooksEnabled"], true);
        assert_eq!(projection(None, "k")["hooksEnabled"], false);
        assert_eq!(data["lightMode"], 6);
        assert_eq!(data["slots"], json!([2, 0, 1, 3]));
        assert_eq!(data["task"], "working");
        assert_eq!(data["recording"], true);
        assert!(data["automatic"].is_null());
        assert!(!data.to_string().contains("private"));
        assert!(projection(Some(&snapshot), "other")["device"].is_null());
        assert_eq!(projection(None, "k")["recording"], false);

        let mut single = snapshot;
        single.devices[0].presentation_slots = None;
        assert!(projection(Some(&single), "k")["slots"].is_null());
        let latest = &mut single.hooks.as_mut().unwrap()["sessions"][0];
        latest["event"] = json!("SessionStart");
        assert!(projection(Some(&single), "k")["task"].is_null());
        single.hooks.as_mut().unwrap()["sessions"][0]["event"] = json!("SessionEnd");
        assert_eq!(projection(Some(&single), "k")["task"], "done");
    }
}
