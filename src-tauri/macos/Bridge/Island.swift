import AppKit
import VibeBar

// Rust passes display state only. Never accept text, file paths or commands from a hook.
private struct Snapshot: Decodable {
    let device: String?
    let mode: Int?
    let battery: Int?
    let automatic: Bool?
    let recording: Bool
    let listening: Bool
    let hooksEnabled: Bool
    let tool: String?
    let task: String?
    let slots: [Int]?
    let lightMode: Int?
}

// Match the 809 session tile. Only a click can bring a running app forward.
// No paths, commands or application names come from the hook payload.
private extension WS3TaskClient {
    var applicationNames: [String] {
        switch self {
        case .claude: return ["Claude", "Claude Code"]
        case .cursor: return ["Grok Build", "Cursor"]
        case .kimi: return ["Kimi Code", "Kimi"]
        case .copilot: return ["GitHub Copilot", "Copilot"]
        case .antigravity: return ["Antigravity", "Antigravity IDE"]
        case .t3Code: return ["T3 Code", "T3Code"]
        case .lobeHub: return ["LobeHub", "Lobe Hub"]
        default: return [displayName]
        }
    }

    @MainActor func activateRunningClient() -> Bool {
        let running = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }
        let codex = self == .codex ? running.first { $0.bundleIdentifier == "com.openai.codex" } : nil
        let names = applicationNames + ["iTerm", "iTerm2", "Terminal"]
        let target = codex ?? names.lazy.compactMap { name in
            running.first { app in
                app.localizedName?.caseInsensitiveCompare(name) == .orderedSame ||
                app.bundleURL?.deletingPathExtension().lastPathComponent.caseInsensitiveCompare(name) == .orderedSame
            }
        }.first
        guard let target else { return false }
        _ = target.unhide()
        return target.activate(options: [.activateAllWindows, .activateIgnoringOtherApps])
    }
}

private let preferenceKey = "studio.island.enabled"
@MainActor private let state = VibeBarState()

@_cdecl("studio_island_enabled")
public func islandEnabled() -> Bool {
    UserDefaults.standard.object(forKey: preferenceKey) as? Bool ?? true
}

@_cdecl("studio_island_enable")
public func islandEnable(_ enabled: Bool) {
    UserDefaults.standard.set(enabled, forKey: preferenceKey)
    if !enabled {
        DispatchQueue.main.async { VibeBarController.shared.stop() }
    }
}

@_cdecl("studio_island_update")
public func islandUpdate(_ bytes: UnsafeRawPointer, _ count: Int,
                         _ route: @escaping @convention(c) (Int32) -> Void) {
    guard islandEnabled(),
          let snapshot = try? JSONDecoder().decode(Snapshot.self, from: Data(bytes: bytes, count: count))
    else { return }
    DispatchQueue.main.async {
        guard islandEnabled() else { return }
        let modes = ["Claude", "GrokBuild", "Codex", "custom"]
        state.deviceName = snapshot.device
        state.keyboardConnected = snapshot.device != nil
        state.telemetryIsStale = !state.keyboardConnected
        state.batteryLevel = snapshot.battery
        state.keyboardModeName = snapshot.mode.flatMap { modes.indices.contains($0) ? modes[$0] : nil }
        state.leverKnown = snapshot.automatic != nil
        state.leverIsAuto = snapshot.automatic == true
        state.voiceListening = snapshot.listening
        state.voiceRecording = snapshot.recording
        let tool = snapshot.tool.flatMap(WS3TaskClient.init(rawValue:))
        if state.agentName != tool?.displayName {
            state.agentName = tool?.displayName
            state.agentIcon = tool.flatMap { client in
                let svg: [WS3TaskClient] = [.kimi, .cline, .pi, .openCode, .t3Code]
                let image = Bundle.main.url(forResource: client.rawValue,
                                            withExtension: svg.contains(client) ? "svg" : "png",
                                            subdirectory: "StatusHookIcons")
                return image.flatMap { NSImage(contentsOf: $0) }
            }
        }
        // Build 809 uses one animation on the left and the actual client icon on the right.
        if state.agentArtworkPath == nil {
            state.agentArtworkPath = Bundle.main.url(forResource: "claude-heart-transparent",
                withExtension: "gif", subdirectory: "DefaultOLED")?.path
        }
        state.hooksEnabled = snapshot.hooksEnabled
        state.agentIsWaiting = snapshot.task == "waiting"
        state.agentIsWorking = snapshot.task == "working" || state.agentIsWaiting
        state.agentIsCompleted = snapshot.task == "done"
        state.hookLightMode = snapshot.lightMode
        state.hookSingleStateValue = ["working": 1, "waiting": 2, "done": 3][snapshot.task ?? ""]
        let multi = state.agentIsWorking && snapshot.slots?.count == 4
        state.hookPresentationIsMulti = multi
        let statuses: [Int: VibeBarHookTaskState] = [1: .running, 2: .waiting, 3: .done]
        state.hookTaskStates = multi ? (snapshot.slots ?? []).map { statuses[$0] }
                                     : Array(repeating: nil, count: 4)
        state.onExpand = {
            if state.keyboardConnected && !state.leverKnown { route(8) }
        }
        state.onOpenDevice = { route(1) }
        state.onOpenLever = { route(2) }
        state.onOpenVoice = { route(3) }
        state.onOpenAgentWindow = {
            if !state.hooksEnabled || state.agentIsWaiting { route(4) }
            else if tool?.activateRunningClient() != true { route(7) }
        }
        VibeBarController.shared.start(state: state, onExitIsland: {
            UserDefaults.standard.set(false, forKey: preferenceKey)
            route(0)
        })
    }
}
