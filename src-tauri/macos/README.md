# macOS native components

Sources/VibeBar and Vendor/DynamicNotchKit are from
[macOS Studio 0.2.4 (809)](https://github.com/AhakeyAI/desktop/tree/8f3f3cc05e3ebf0be53ab47bbe4ff282da9cb1d8/vibebar).
The compact layout shows battery while idle, the bundled heart animation
and keyboard lights during work or completion, and a waveform while recording.
VibeBar uses Apache-2.0. The MIT license for DynamicNotchKit is in Vendor.
The standalone package omits the upstream smoke app and documentation plugin.
Run `swift test --package-path src-tauri/macos` to check preview isolation.

Hover over the compact island and click **Status demos** to cycle through the
examples. Each button also previews one state for six seconds. The cyan Demo
badge identifies sample content. Hover again to exit. Recording or waiting for
approval cancels the demo. Only the compact views see sample data, so the demo
cannot request microphone access, change Runtime sessions or send keyboard events.
Cargo builds a static library with the local Swift 6 toolchain for each macOS target.

The Rust observer in src/platform/macos/island.rs projects Runtime status into a small display
model even while the main webview is closed. Bridge/Island.swift owns the AppKit
UI on the main thread. Its session tile can also focus an already-running tool on click.
On expansion, Studio reads missing lever bindings through Runtime when the
physical switch position is known. A position alone never implies permission.
Multi-task lights use the four acknowledged keyboard slots in order.

## Terminal selection

Bridge/Terminal adapts the [desktop #205](https://github.com/AhakeyAI/desktop/tree/d19cee1634fafbdd583488c9789e708032161d65) terminal selection query, accessibility
observer and task identity. Following Terminal and iTerm2 is opt-in. Only Studio
uses the Apple Events entitlement. The Runtime receives local numeric TTY and
process-group identity, never a window title, typed text or a terminal stream.

## Firmware and status integrations

Bridge/Status and Bridge/Firmware adapt [desktop #205](https://github.com/AhakeyAI/desktop/tree/d19cee1634fafbdd583488c9789e708032161d65).
They share no BLE owner or launch agent with the previous app. The status
adapters emit a client, session and event only. The firmware window uses
Intel HEX validation and a separate USB ISP process. Only the native window
can start flashing after the confirmation, the WebView can only open it.

FirmwareFlasher includes the original 1.4.6 HEX, unmodified wchisp binaries,
notices, checksums and GPLv2 license. prepare-native.py verifies the hashes
before signing the staged copies. See [notices](FirmwareFlasher/THIRD_PARTY_NOTICES.md)
for tool provenance and the matching source version.
