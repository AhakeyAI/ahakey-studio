#[path = "src/commands/catalog.rs"]
mod catalog;

macro_rules! command_names {
    ($( $(#[$attr:meta])* $module:ident :: $name:ident, )+) => {
        &[$(stringify!($name),)+]
    };
}
const COMMANDS: &[&str] = catalog::studio_commands!(command_names);

// Keep grants explicit. Adding a command requires reviewing its window access.
fn check_main_permissions() {
    use std::collections::BTreeSet;
    let capability: serde_json::Value =
        serde_json::from_str(include_str!("capabilities/default.json"))
            .expect("invalid main window capability");
    let mut granted = BTreeSet::new();
    for permission in capability["permissions"]
        .as_array()
        .expect("missing permissions")
    {
        if let Some(name) = permission
            .as_str()
            .filter(|name| name.starts_with("allow-"))
        {
            assert!(granted.insert(name.to_owned()), "duplicate grant {name}");
        }
    }
    let expected: BTreeSet<_> = COMMANDS
        .iter()
        .map(|name| format!("allow-{}", name.replace('_', "-")))
        .collect();
    assert_eq!(expected.len(), COMMANDS.len(), "duplicate command");
    assert_eq!(
        expected, granted,
        "main window grants differ from the command catalog"
    );
}

fn main() {
    check_main_permissions();
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        build_island();
    }
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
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
