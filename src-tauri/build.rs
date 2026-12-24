fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        build_island();
    }
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "island_control",
            "terminal_control",
            "firmware_open",
            "check_release",
            "download_release",
            "open_release",
            "runtime_snapshot",
            "runtime_watch",
            "runtime_unwatch",
            "runtime_reconnect",
            "runtime_configuration",
            "runtime_voice",
            "runtime_hooks",
            "runtime_hook_config",
            "tool_integration",
            "runtime_read_configuration",
            "runtime_read_component",
            "runtime_cancel_read",
            "runtime_lever",
            "runtime_edit_lever",
            "runtime_keymap",
            "runtime_patch_configuration",
            "runtime_edit_brightness",
            "runtime_operation",
            "runtime_device_control",
            "runtime_device_connection",
            "runtime_scan_devices",
            "runtime_prepare_resource",
            "runtime_oled",
            "runtime_upload_oled",
            "runtime_edit_oled",
            "runtime_preview_resource",
            "runtime_limit_resource",
            "runtime_control_operation",
            "runtime_service_status",
            "runtime_service_start",
            "runtime_service_stop",
            "system_open_settings",
            "runtime_input_settings",
            "runtime_set_input_monitor",
            "runtime_activate_input",
        ]),
    ))
    .expect("failed to configure Studio permissions");
}

fn build_island() {
    use std::{env, path::PathBuf, process::Command};
    println!("cargo:rerun-if-changed=macos");
    let scratch = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("swift");
    let arch = match env::var("CARGO_CFG_TARGET_ARCH").unwrap().as_str() {
        "aarch64" => "arm64",
        "x86_64" => "x86_64",
        _ => panic!("Unsupported macOS architecture"),
    };
    let mut swift = Command::new("xcrun");
    swift
        .args([
            "swift",
            "build",
            "--package-path",
            "macos",
            "--scratch-path",
        ])
        .arg(&scratch)
        .args(["--arch", arch, "-c", "release", "--product", "StudioIsland"]);
    let result = swift
        .output()
        .expect("Swift 6 is required to build the Studio island");
    assert!(
        result.status.success(),
        "Swift build failed: {} {}",
        String::from_utf8_lossy(&result.stdout),
        String::from_utf8_lossy(&result.stderr)
    );
    let path = swift.arg("--show-bin-path").output().unwrap();
    assert!(path.status.success(), "Cannot locate Swift build output");
    let swiftc = Command::new("xcrun")
        .args(["--find", "swiftc"])
        .output()
        .unwrap();
    let executable = PathBuf::from(String::from_utf8(swiftc.stdout).unwrap().trim());
    let libs = executable
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("lib/swift/macosx");
    println!(
        "cargo:rustc-link-search=native={}",
        String::from_utf8_lossy(&path.stdout).trim()
    );
    println!("cargo:rustc-link-search=native={}", libs.display());
    println!("cargo:rustc-link-search=native=/usr/lib/swift");
    println!("cargo:rustc-link-lib=static=StudioIsland");
    println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
}
