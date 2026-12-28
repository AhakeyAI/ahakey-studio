//! Desktop commands translate Tauri inputs and delegate to the application services.
mod catalog;
mod connection;
mod device;
mod display;
mod host;
mod tools;

#[cfg(target_os = "macos")]
use crate::platform::{self, island, release, terminal};
use tauri::generate_handler;

pub(crate) fn handler() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    catalog::studio_commands!(generate_handler)
}
