// Shared by the Tauri handler and the build-time permission manifest.
// Platform-specific commands are declared everywhere and compiled only on their target.
macro_rules! studio_commands {
    ($emit:ident) => {
        $emit![
            connection::runtime_snapshot,
            connection::runtime_watch,
            connection::runtime_unwatch,
            connection::runtime_reconnect,
            tools::runtime_hooks,
            tools::runtime_hook_config,
            tools::tool_integration,
            tools::runtime_voice,
            device::runtime_scan_devices,
            device::runtime_device_connection,
            device::runtime_device_control,
            device::runtime_configuration,
            device::runtime_read_configuration,
            device::runtime_read_component,
            device::runtime_cancel_read,
            device::runtime_lever,
            device::runtime_edit_lever,
            device::runtime_keymap,
            device::runtime_edit_brightness,
            device::runtime_patch_configuration,
            device::runtime_operation,
            device::runtime_control_operation,
            display::runtime_prepare_resource,
            display::runtime_preview_resource,
            display::runtime_limit_resource,
            display::runtime_oled,
            display::runtime_edit_oled,
            display::runtime_upload_oled,
            host::runtime_service_status,
            host::runtime_service_start,
            host::runtime_service_stop,
            host::runtime_input_settings,
            host::runtime_set_input_monitor,
            #[cfg(target_os = "macos")]
            host::runtime_activate_input,
            host::system_open_settings,
            #[cfg(target_os = "macos")]
            island::island_control,
            #[cfg(target_os = "macos")]
            terminal::terminal_control,
            #[cfg(target_os = "macos")]
            platform::firmware_open,
            #[cfg(target_os = "macos")]
            release::check_release,
            #[cfg(target_os = "macos")]
            release::download_release,
            #[cfg(target_os = "macos")]
            release::open_release,
        ]
    };
}

pub(super) use studio_commands;
