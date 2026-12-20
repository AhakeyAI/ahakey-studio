# macOS native components

Sources/VibeBar and Vendor/DynamicNotchKit are from
[AhakeyAI/desktop #205](https://github.com/AhakeyAI/desktop/tree/d19cee1634fafbdd583488c9789e708032161d65/vibebar).
The former is Apache-2.0, the latter carries its MIT license in Vendor.
The standalone manifest omits the demo, tests and documentation plugin.
Cargo builds a static library with the local Swift 6 toolchain for each macOS target.

The Rust observer in src/island.rs projects Runtime status into a small display
model even while the main webview is closed. Bridge/Island.swift owns the AppKit
UI on the main thread. Its callback only opens Studio panels or hides the island.

## Terminal selection

Bridge/Terminal adapts the same revision's terminal selection query, accessibility
observer and task identity. Following Terminal and iTerm2 is opt-in. Only Studio
uses the Apple Events entitlement. The Runtime receives local numeric TTY and
process-group identity, never a window title, typed text or a terminal stream.

## Firmware and status integrations

Bridge/Status and Bridge/Firmware adapt desktop #205 at the same revision.
They share no BLE owner or launch agent with the previous app. The status
adapters emit a client, session and event only. The firmware window uses
Intel HEX validation and a separate USB ISP process. Only the native window
can start flashing after the confirmation, the WebView can only open it.

FirmwareFlasher includes the original 1.4.6 HEX, unmodified wchisp binaries,
notices, checksums and GPLv2 license. prepare-native.py verifies the hashes
before signing the staged copies. See [notices](FirmwareFlasher/THIRD_PARTY_NOTICES.md)
for tool provenance and the matching source version.
