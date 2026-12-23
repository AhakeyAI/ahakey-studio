import Foundation
import SwiftUI

public enum VibeBarHookTaskState: Equatable {
    case running
    case waiting
    case done
}

@MainActor
public final class VibeBarState: ObservableObject {
    @Published public var keyboardConnected: Bool = false
    @Published public var batteryLevel: Int? = nil
    @Published public var deviceName: String? = nil
    @Published public var keyboardModeName: String? = nil
    @Published public var telemetryIsStale: Bool = false

    /// `true` 表示拨杆在 auto 位（switchState == 0），AI 工具调用自动放行
    @Published public var leverIsAuto: Bool = false
    /// 是否已经读取到拨杆状态。读不到时默认 ask（fail-safe）
    @Published public var leverKnown: Bool = false

    @Published public var voiceListening: Bool = false
    @Published public var voiceRecording: Bool = false {
        didSet { if voiceRecording { endPreview() } }
    }

    @Published public var agentIcon: NSImage? = nil
    @Published public var agentName: String? = nil
    @Published public var hooksEnabled = false
    @Published public var agentIsWaiting = false {
        didSet { if agentIsWaiting { endPreview() } }
    }
    @Published public var agentIsWorking: Bool = false
    @Published public var agentIsCompleted: Bool = false
    @Published public var agentStateValue: Int? = nil
    @Published public var agentArtworkPath: String? = nil
    @Published public var hookPresentationIsMulti = false
    @Published public var hookTaskStates: [VibeBarHookTaskState?] = Array(repeating: nil, count: 4)
    @Published public var hookSingleStateValue: Int? = nil
    @Published public var hookLightMode: Int? = nil
    @Published public var lcdArtworkPath: String? = nil
    @Published public var lcdArtworkRevision: UInt64 = 0
    @Published public var lcdArtworkImage: NSImage? = nil

    public var onExpand: (() -> Void)?
    public var onOpenMainWindow: (() -> Void)?
    public var onOpenDevice: (() -> Void)?
    public var onOpenLever: (() -> Void)?
    public var onOpenVoice: (() -> Void)?
    public var onOpenAgentWindow: (() -> Void)?

    public var canPreview: Bool { !voiceRecording && !agentIsWaiting }

    // Only the two compact views observe this example. Runtime updates keep
    // flowing into the original state, including changes while the demo runs.
    @Published private(set) var preview: VibeBarState?
    private var previewTask: Task<Void, Never>?

    func startPreview(_ choice: VibeBarExample?) {
        guard canPreview else { return }
        endPreview()
        let sequence = choice.map { [$0] } ?? VibeBarExample.allCases
        preview = sequence[0].display(artwork: agentArtworkPath)
        previewTask = Task { [weak self] in
            do {
                for example in sequence.dropFirst() {
                    try await Task.sleep(for: .seconds(3))
                    guard let self else { return }
                    self.preview = example.display(artwork: self.agentArtworkPath)
                }
                try await Task.sleep(for: .seconds(choice == nil ? 3 : 6))
                self?.endPreview()
            } catch { /* The pointer returned, a live event arrived, or the island closed. */ }
        }
    }

    public func endPreview() {
        previewTask?.cancel()
        previewTask = nil
        if preview != nil { preview = nil }
    }

    public init() {}
}

enum VibeBarExample: String, CaseIterable {
    case single, multi, voice, done

    var label: String {
        switch self {
        case .single: return vibeBarText("单任务", "Single")
        case .multi: return vibeBarText("多任务", "Multi")
        case .voice: return vibeBarText("录音", "Voice")
        case .done: return vibeBarText("完成", "Done")
        }
    }

    @MainActor func display(artwork: String?) -> VibeBarState {
        let demo = VibeBarState()
        demo.agentName = "Codex"
        if let url = Bundle.main.url(forResource: "codex", withExtension: "png", subdirectory: "StatusHookIcons") {
            demo.agentIcon = NSImage(contentsOf: url)
        }
        demo.agentArtworkPath = artwork
        demo.agentIsWorking = self != .done
        demo.agentIsCompleted = self == .done
        demo.voiceRecording = self == .voice
        demo.hookLightMode = self == .done ? 6 : 5
        demo.hookSingleStateValue = self == .done ? 3 : 1
        if self == .multi {
            demo.hookPresentationIsMulti = true
            demo.hookTaskStates = [.running, .waiting, .done, nil]
        }
        return demo
    }
}
