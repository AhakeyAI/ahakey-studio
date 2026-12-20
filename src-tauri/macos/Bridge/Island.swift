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
    let tool: String?
    let task: String?
    let tasks: [String]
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
        state.batteryLevel = snapshot.battery
        state.keyboardModeName = snapshot.mode.flatMap { modes.indices.contains($0) ? modes[$0] : nil }
        state.leverKnown = snapshot.automatic != nil
        state.leverIsAuto = snapshot.automatic == true
        state.voiceListening = snapshot.listening
        state.voiceRecording = snapshot.recording
        let tools = ["codex": "Codex", "claude": "Claude Code", "cursor": "GrokBuild", "kimi": "Kimi Code",
                     "workBuddy":"WorkBuddy", "copilot":"Copilot", "openCode":"OpenCode", "antigravity":"Antigravity",
                     "cline":"Cline", "pi":"Pi", "openClaw":"OpenClaw", "deepSeekHarness":"DeepSeek Harness",
                     "orca":"Orca", "t3Code":"T3 Code", "lobeHub":"LobeHub"]
        let tool = snapshot.tool ?? ""
        state.agentName = tools[tool]
        state.agentIsWorking = snapshot.task == "working" || snapshot.task == "waiting"
        state.agentIsCompleted = snapshot.task == "done"
        let statuses: [String:VibeBarHookTaskState] = ["working":.running,"waiting":.waiting,"done":.done]
        state.hookPresentationIsMulti = snapshot.tasks.count > 1
        state.hookTaskStates = (0..<4).map { index in
            snapshot.tasks.indices.contains(index) ? statuses[snapshot.tasks[index]] : nil
        }
        state.hookSingleStateValue = ["working": 1, "waiting": 2, "done": 3][snapshot.task ?? ""]
        state.agentIcon = nil
        state.agentArtworkPath = nil
        if tools[tool] != nil {
            let image = Bundle.main.url(forResource: tool, withExtension: ["kimi","cline","pi","openCode","t3Code"].contains(tool) ? "svg" : "png",
                                        subdirectory: "StatusHookIcons")
            state.agentIcon = image.flatMap { NSImage(contentsOf: $0) }
            let artwork = tool == "claude" ? "claude-heart-transparent" : tool
            state.agentArtworkPath = Bundle.main.url(forResource: artwork, withExtension: "gif",
                                                      subdirectory: "DefaultOLED")?.path
        }
        state.onOpenDevice = { route(1) }
        state.onOpenLever = { route(2) }
        state.onOpenVoice = { route(3) }
        state.onOpenAgentWindow = { route(4) }
        VibeBarController.shared.start(state: state, onExitIsland: {
            UserDefaults.standard.set(false, forKey: preferenceKey)
            route(0)
        })
    }
}
