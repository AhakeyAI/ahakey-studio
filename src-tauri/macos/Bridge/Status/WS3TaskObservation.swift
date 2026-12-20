// Studio only needs the event identity and payload parser.
import CryptoKit
import Foundation

public enum WS3TaskClient: String, CaseIterable, Codable, Sendable {
    case claude, cursor, codex, kimi, workBuddy, copilot, antigravity, openCode, cline, pi, openClaw, deepSeekHarness, orca, t3Code, lobeHub

    public var displayName: String {
        switch self {
        case .workBuddy: return "WorkBuddy"
        case .openCode: return "OpenCode"
        case .openClaw: return "OpenClaw"
        case .cursor: return "GrokBuild"
        case .deepSeekHarness: return "DeepSeek Harness"
        case .orca: return "Orca"
        case .t3Code: return "T3 Code"
        case .lobeHub: return "LobeHub"
        default: return rawValue.capitalized
        }
    }
}

/// Only a real session identifier travels with a hook. Never substitute cwd,
/// command text, truncated diagnostic IDs or one shared identifier per IDE.
public struct WS3TaskMetadata: Equatable, Sendable {
    public let client: WS3TaskClient
    private let session: String
    public let event: String
    public let terminal: WS3TerminalTaskIdentity?

    public init?(client: WS3TaskClient, session: String, event: String, terminal: WS3TerminalTaskIdentity? = nil) {
        guard !session.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              session.utf8.count <= 256, !session.unicodeScalars.contains(where: { CharacterSet.controlCharacters.contains($0) }),
              event.utf8.count <= 64, event != "SubagentStop" else { return nil }
        self.client = client; self.session = session; self.event = event; self.terminal = terminal
    }

    public init?(dictionary: [String: String]) {
        guard let name = dictionary["client"], let client = WS3TaskClient(rawValue: name),
              let session = dictionary["session"], let event = dictionary["event"] else { return nil }
        self.init(client: client, session: session, event: event, terminal: WS3TerminalTaskIdentity(dictionary: dictionary))
    }

    public var reference: String {
        SHA256.hash(data: Data((client.rawValue + "\u{0}" + session).utf8))
            .map { String(format: "%02x", $0) }.joined()
    }

    public static func enrich(_ request: [String: Any], client: WS3TaskClient, event: String,
                              stdin: Data, expectedEvent: String? = nil) -> [String: Any] {
        // Hook bodies include tool input/output. A large patch or command result
        // must not erase the session and silently disable MULTI. Decode identity
        // only; never copy tool text into the request or journal.
        guard stdin.count <= 16 * 1024 * 1024,
              let identity = try? JSONDecoder().decode(HookIdentity.self, from: stdin),
              expectedEvent == nil || identity.event == expectedEvent else { return request }
        // Cursor / Grok Build also executes ~/.claude/settings.json hooks for compatibility,
        // passing cursor_version / conversation_id / camelCase hook_event_name (e.g. preToolUse).
        // Normalize those compatibility calls to .cursor so Grok Build never impersonates Claude.
        let isCursorCompat = client == .claude && (
            identity.cursorVersion != nil ||
            identity.conversationID != nil ||
            (identity.event?.first?.isLowercase == true)
        )
        let effectiveClient: WS3TaskClient = isCursorCompat ? .cursor : client
        guard let session = (effectiveClient == .cursor ? identity.conversationID : nil) ?? identity.sessionID,
              let metadata = Self(client: effectiveClient, session: session, event: event) else { return request }
        var request = request
        request["task"] = ["client": effectiveClient.rawValue, "session": metadata.session, "event": metadata.event]
        return request
    }

    private struct HookIdentity: Decodable {
        let sessionID: String?
        let conversationID: String?
        let event: String?
        let cursorVersion: String?
        private enum CodingKeys: String, CodingKey {
            case sessionID = "session_id", conversationID = "conversation_id",
                 event = "hook_event_name", cursorVersion = "cursor_version"
        }
        init(from decoder: Decoder) throws {
            let values = try decoder.container(keyedBy: CodingKeys.self)
            sessionID = try? values.decode(String.self, forKey: .sessionID)
            conversationID = try? values.decode(String.self, forKey: .conversationID)
            event = try? values.decode(String.self, forKey: .event)
            cursorVersion = try? values.decode(String.self, forKey: .cursorVersion)
        }
    }

    /// Shared-state hook routes only. Specialized permission/Codex routes supply
    /// their client explicitly; unknown event names never acquire an identity.
    public static func client(for event: String) -> WS3TaskClient? {
        switch event {
        case "Notification", "PostToolUse", "SessionStart", "Stop", "TaskCompleted", "UserPromptSubmit", "SessionEnd", "PreCompact": return .claude
        case "sessionStart", "sessionEnd", "postToolUse", "stop", "beforeSubmitPrompt", "beforeReadFile": return .cursor
        case "KimiNotification", "KimiSessionStart", "KimiSessionEnd", "KimiPostToolUse", "KimiUserPromptSubmit", "KimiStop", "KimiPermissionRequest", "KimiPermissionResult": return .kimi
        case "WorkBuddyUserPromptSubmit", "WorkBuddyStop", "WorkBuddySessionEnd": return .workBuddy
        case "CopilotUserPromptSubmit", "CopilotStop", "CopilotSessionEnd": return .copilot
        default: return nil
        }
    }
}
