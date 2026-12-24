import AppKit
import ApplicationServices
import SwiftUI

/// The provider offers the responsible executable or app as a real file URL. Dropping it
/// never grants a permission. Only the responsible helper can confirm that.
struct PermissionFile {
    let url: URL

    func provider() -> NSItemProvider {
        NSItemProvider(object: url as NSURL)
    }
}

enum PermissionState: Int32 {
    case pending, granted, monitorOff, unavailable, grantedInactive, checking, changed

    var isGranted: Bool { self == .granted || self == .grantedInactive }

    var label: String {
        switch self {
        case .checking: return "正在读取最新权限"
        case .changed: return "后台已变化，请返回 Studio 重新打开授权引导"
        case .pending: return "等待开启，正在自动检测"
        case .granted: return "已授权"
        case .monitorOff: return "等待后台确认输入监控权限"
        case .grantedInactive: return "已授权，请返回 Studio 启用后台监听"
        case .unavailable: return "等待后台组件连接"
        }
    }
}

@MainActor
private struct PermissionCard: View {
    let file: PermissionFile
    let title: String
    let status: PermissionState
    let close: () -> Void

    var body: some View {
        HStack(alignment: .center, spacing: 14) {
            Image(nsImage: NSApp.applicationIconImage)
                .resizable().scaledToFit()
                .frame(width: 52, height: 52)
                .padding(5)
                .background(Color.accentColor.opacity(0.08), in: RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Color.accentColor,
                    style: StrokeStyle(lineWidth: 1.5, dash: [4, 3])))
                .contentShape(Rectangle())
                .onDrag { file.provider() }
                .accessibilityLabel("拖动\(file.url.lastPathComponent)到\(title)列表")
                .help(file.url.path)
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text("拖入「\(title)」列表").font(.headline)
                    Spacer()
                    Button(action: close) {
                        Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                    }.buttonStyle(.plain).accessibilityLabel("关闭授权引导")
                }
                Text("拖动左侧图标，再打开对应开关。\n已有条目时，直接打开开关即可。")
                    .font(.callout).fixedSize(horizontal: false, vertical: true)
                Button {
                    NSWorkspace.shared.activateFileViewerSelecting([file.url])
                } label: {
                    Label(file.url.lastPathComponent, systemImage: "folder")
                        .font(.caption).lineLimit(1)
                }
                .buttonStyle(.link)
                .help("在访达中显示，可通过系统设置的“＋”添加")
                Label(status.label, systemImage: status.isGranted ? "checkmark.circle.fill" : "circle.dotted")
                    .foregroundStyle(status.isGranted ? Color.green : Color.secondary).font(.caption)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(16)
        .frame(width: 384)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 17))
    }
}

@MainActor
private final class PermissionHost: NSHostingView<PermissionCard> {
    // System Settings is frontmost when the first drag begins.
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

@MainActor
private final class PermissionGuide {
    static let shared = PermissionGuide()
    private var panel: NSPanel?
    private var timer: Timer?

    func dismiss() {
        timer?.invalidate()
        timer = nil
        panel?.orderOut(nil)
        panel?.contentView = nil
        panel = nil
    }

    func present(file: PermissionFile, input: Bool, read: @escaping (Bool) -> Int32) {
        dismiss()
        let panel = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel],
                            backing: .buffered, defer: false)
        self.panel = panel
        panel.title = input ? "输入监控" : "辅助功能"
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.isReleasedWhenClosed = false
        // A drag on the icon must export the file, not move the window.
        panel.isMovableByWindowBackground = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        var last: PermissionState?
        func update() {
            let status = PermissionState(rawValue: read(input)) ?? .unavailable
            if status == .changed {
                self.timer?.invalidate()
                self.timer = nil
            }
            if last == status && status.isGranted {
                self.dismiss()
                return
            }
            guard last != status else { return }
            last = status
            let card = PermissionCard(file: file, title: panel.title, status: status) { self.dismiss() }
            let host = PermissionHost(rootView: card)
            let size = host.fittingSize
            panel.contentView = host
            panel.setContentSize(size)
        }
        update()
        let screen = NSScreen.screens.first { $0.frame.contains(NSEvent.mouseLocation) } ?? NSScreen.main
        if let frame = screen?.visibleFrame {
            panel.setFrameTopLeftPoint(NSPoint(x: frame.minX + 18, y: frame.maxY - 24))
        }
        panel.orderFrontRegardless()
        guard last != .changed else { return }
        let timer = Timer(timeInterval: 1.5, repeats: true) { [weak panel] _ in
            MainActor.assumeIsolated {
                guard let panel, self.panel === panel else { return }
                update()
            }
        }
        self.timer = timer
        RunLoop.main.add(timer, forMode: .common)
    }
}

@_cdecl("studio_permission_guide")
public func studioPermissionGuide(_ path: UnsafePointer<CChar>, _ input: Bool,
                                  _ read: @escaping @convention(c) (Bool) -> Int32) {
    let file = PermissionFile(url: URL(fileURLWithPath: String(cString: path)))
    DispatchQueue.main.async {
        PermissionGuide.shared.present(file: file, input: input, read: read)
    }
}

@_cdecl("studio_terminal_trusted")
public func studioTerminalTrusted() -> Bool { AXIsProcessTrusted() }

@_cdecl("studio_terminal_permission_guide")
public func studioTerminalPermissionGuide() {
    DispatchQueue.main.async {
        let file = PermissionFile(url: Bundle.main.bundleURL)
        PermissionGuide.shared.present(file: file, input: false) { _ in
            (studioTerminalTrusted() ? PermissionState.granted : .pending).rawValue
        }
    }
}
