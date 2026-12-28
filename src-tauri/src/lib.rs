mod bridge;
mod commands;
pub mod integrations;
mod platform;
pub mod resource_transfer;
pub mod runtime_client;
pub mod runtime_session;
pub mod service;
mod service_status;
pub mod system;
#[cfg(desktop)]
mod tray;
use platform::executable;
#[cfg(target_os = "macos")]
pub use platform::supervisor;

use bridge::RuntimeBridge;
use runtime_session::RuntimeSession;
use tauri::Manager;

pub fn run() {
    #[cfg(target_os = "macos")]
    if platform::handle_hook_command() {
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            #[cfg(desktop)]
            tray::install(app.handle())?;
            let path = runtime_client::default_discovery_path()
                .map_err(|error| std::io::Error::other(error.message))?;
            let (client, driver) = RuntimeSession::new(path.clone());
            let resources = app.path().resource_dir()?.join("bin");
            let runtime = std::env::var_os("AHAKEY_RUNTIME_BINARY")
                .map(std::path::PathBuf::from)
                .unwrap_or_else(|| resources.join(executable("ahakey-runtime-rust")));
            let service = service::ManagedService::for_app(
                app.handle(),
                path,
                runtime,
                std::env::var("AHAKEY_RUNTIME_MOCK").as_deref() == Ok("1"),
            )?;
            #[cfg(target_os = "macos")]
            platform::install(app.handle(), &client);
            app.manage(RuntimeBridge::new(client, service));
            tauri::async_runtime::spawn(driver.run());
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let bridge = handle.state::<RuntimeBridge>();
                let _ = bridge.start_service(false).await;
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(desktop)]
            if window.label() == "main"
                && let tauri::WindowEvent::Destroyed = event
            {
                // Webview teardown does not run React cleanup. Drop its IPC observers here.
                if let Some(bridge) = window.app_handle().try_state::<RuntimeBridge>() {
                    bridge.clear_observer();
                }
            }
        })
        .invoke_handler(commands::handler())
        .build(tauri::generate_context!())
        .expect("failed to build AhaKey Studio")
        .run(|_app, event| {
            #[cfg(target_os = "macos")]
            platform::on_event(_app, &event);
            #[cfg(desktop)]
            if let tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } = &event
            {
                // Closing the last window keeps the tray alive. Explicit quit uses exit(0).
                api.prevent_exit();
            }
        });
}
