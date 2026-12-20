import AppKit
import Combine

public typealias StudioTaskCallback = @convention(c) (Int32, Bool, UInt32, Int32, UInt64, UInt64) -> Void

@MainActor
private final class StudioTerminalBridge {
    static let shared = StudioTerminalBridge()
    static let preference = "ai.ahakey.studio.followTerminal"
    private let source = TerminalForegroundSource.shared
    private var callback: StudioTaskCallback?
    private var subscriber: AnyCancellable?
    private var renewal: Task<Void, Never>?

    func install(_ callback: @escaping StudioTaskCallback) {
        self.callback = callback
        source.onChange = { [weak self] focus, _ in
            self?.renewal?.cancel()
            self?.publish()
            guard let focus else { return }
            self?.renewal = Task { @MainActor [weak self] in
                while !Task.isCancelled {
                    do { try await Task.sleep(for: .seconds(2)) } catch { return }
                    guard let self, self.source.focus == focus else { return }
                    guard focus.application.isAlive, focus.terminal.isAlive(),
                          NSWorkspace.shared.frontmostApplication?.processIdentifier == focus.application.pid else {
                        self.source.refresh(force: true)
                        return
                    }
                    self.publish()
                }
            }
        }
        subscriber = source.$status.sink { [weak self] _ in
            Task { @MainActor in self?.publish() }
        }
        source.setEnabled(UserDefaults.standard.bool(forKey: Self.preference))
        publish()
    }
    func change(_ action: Int32) async {
        if action == 1 || action == 2 {
            UserDefaults.standard.set(action == 1, forKey: Self.preference)
            source.setEnabled(action == 1)
        } else if action == 3 && source.canRequestAuthorization {
            await source.authorize()
        }
        publish()
    }
    private func publish() {
        let code: Int32
        switch source.status {
        case .disabled: code = 0
        case .waiting: code = 1
        case .accessibility: code = 2
        case .automation: code = 3
        case .unavailable: code = 4
        case .following: code = 5
        }
        let tty = code == 5 ? source.focus?.terminal : nil
        callback?(code, source.canRequestAuthorization, tty?.device ?? 0, tty?.processGroup ?? 0,
                  tty?.leaderStartedSeconds ?? 0, tty?.leaderStartedMicroseconds ?? 0)
    }
}

@_cdecl("studio_terminal_install")
public func installStudioTerminal(_ callback: @escaping StudioTaskCallback) {
    Task { @MainActor in StudioTerminalBridge.shared.install(callback) }
}
@_cdecl("studio_terminal_action")
public func studioTerminalAction(_ action: Int32) {
    Task { @MainActor in await StudioTerminalBridge.shared.change(action) }
}
