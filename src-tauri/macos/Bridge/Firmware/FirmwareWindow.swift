import AppKit
import SwiftUI
import UniformTypeIdentifiers

@MainActor
private struct FirmwarePanel: View {
    @ObservedObject var flasher: AhaKeyFirmwareFlasher
    @State private var policy = FirmwareFlashPolicy.preserveDataFlash
    @State private var hardware: FirmwareFlashingPreparation.Hardware = .hw1
    @State private var accepted = false
    @State private var confirm = false
    private var locked: Bool { flasher.phase.isBusy || flasher.isAttemptRunning }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            firmwareHeader
            Divider()
            flashOptions
            Divider()
            flashStatus
        }
        .frame(width: 580)
        .padding(24)
        .onAppear { flasher.loadBundledFirmwareIfNeeded() }
        .onChange(of: policy) { _ in accepted = false }
        .onChange(of: hardware) { _ in accepted = false }
        .alert(policy.title, isPresented: $confirm) {
            Button("取消", role: .cancel) {}
            Button("确认并等待 USB 设备", role: .destructive) {
                guard accepted, flasher.canStartFlashing else { return }
                accepted = false
                flasher.startFlashing(policy: policy, hardware: hardware)
            }
        } message: {
            Text(confirmationMessage)
        }
    }

    private var confirmationMessage: String {
        let filename = flasher.selectedFirmware?.fileName ?? ""
        return "\(hardware.rawValue) · \(filename)\n\(policy.explanation)\n检测到 CH582 后将自动擦除并写入程序，无法撤销。"
    }

    @ViewBuilder private var firmwareHeader: some View {
        HStack {
            Label("AhaKey X1 固件升级", systemImage: "cable.connector").font(.title2.bold())
            Spacer()
            Button("内置 1.4.6") {
                accepted = false
                flasher.selectBundledFirmware()
            }.disabled(locked)
            Button("选择 HEX…") { choose() }.disabled(locked)
        }
        if let image = flasher.selectedFirmware {
            Text(verbatim: "\(image.fileName) · \(image.formattedByteCount)")
                .lineLimit(1).truncationMode(.middle)
            Text(verbatim: "SHA-256  \(image.sha256)")
                .font(.system(size: 11, design: .monospaced)).textSelection(.enabled)
        }
    }

    private var flashOptions: some View {
        Group {
            Picker("烧录方式", selection: $policy) {
                ForEach(FirmwareFlashPolicy.allCases) { choice in
                    Text(choice.title).tag(choice)
                }
            }.pickerStyle(.segmented)
            Text(policy.explanation)
                .foregroundStyle(policy == .eraseDataFlash ? Color.red : Color.secondary)
            Picker("硬件版本", selection: $hardware) {
                Text("HW1").tag(FirmwareFlashingPreparation.Hardware.hw1)
                Text("HW2").tag(FirmwareFlashingPreparation.Hardware.hw2)
            }.pickerStyle(.segmented)
            Text(verbatim: """
                1. 拔掉键盘 USB，关闭电源。只连接一台待升级设备。
                2. \(hardware.holdInstruction)
                3. 点击开始并确认，保持按键按下，插入 USB 数据线。
                4. 检测到 CH582 开始擦除后即可松开按键，期间请勿拔线。
                """).lineSpacing(4)
            Toggle("已备份配置，并核对了目标硬件、固件来源和版本", isOn: $accepted)
        }.disabled(locked)
    }

    @ViewBuilder private var flashStatus: some View {
        HStack {
            Text(flasher.phase.title).font(.headline)
            Spacer()
            if flasher.phase.canCancelSafely {
                Button("取消等待") { flasher.cancelSafely() }
            } else {
                Button(flasher.phase.startButtonTitle) { confirm = true }
                    .disabled(!flasher.canStartFlashing || !accepted)
            }
        }
        if let message = flasher.runtimeVerificationMessage { Text(message) }
        ScrollView {
            Text(flasher.logLines.suffix(25).joined(separator: "\n"))
                .textSelection(.enabled)
                .font(.system(.caption, design: .monospaced))
                .frame(maxWidth: .infinity, alignment: .leading)
        }.frame(minHeight: 64)
    }

    private func choose() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [UTType(filenameExtension:"hex") ?? .data]
        panel.allowsMultipleSelection = false
        guard panel.runModal() == .OK, let url = panel.url else { return }
        accepted = false
        flasher.selectCustomFirmware(at:url)
    }
}

@MainActor
private final class FirmwareWindow: NSObject, NSWindowDelegate {
    static let shared = FirmwareWindow()
    private let flasher = AhaKeyFirmwareFlasher()
    private lazy var window: NSWindow = {
        let view = NSHostingController(rootView: FirmwarePanel(flasher:flasher))
        let window = NSWindow(contentViewController:view)
        window.title = "固件升级"
        window.isReleasedWhenClosed = false
        window.setContentSize(NSSize(width:628,height:600))
        window.contentMinSize = NSSize(width:628,height:550)
        window.delegate = self
        window.center()
        return window
    }()
    func windowShouldClose(_ sender:NSWindow)->Bool { !flasher.isAttemptRunning && !flasher.phase.isBusy }
    func present() { window.makeKeyAndOrderFront(nil) }
}

// No path or flash command is accepted from the WebView.
@_cdecl("studio_firmware_open")
public func openFirmware() {
    DispatchQueue.main.async { FirmwareWindow.shared.present() }
}
@_cdecl("studio_firmware_busy")
public func firmwareBusy()->Bool {
    if Thread.isMainThread { return FirmwareFlashActivity.shared.preventsApplicationTermination }
    return DispatchQueue.main.sync { FirmwareFlashActivity.shared.preventsApplicationTermination }
}
