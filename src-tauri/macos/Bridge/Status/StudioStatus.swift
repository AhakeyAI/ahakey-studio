import Foundation

// Native installers and payload parsers from desktop #205. The only destination
// for parsed task events is the Rust Runtime's non-approval status interface.
enum StudioStatus {
    struct Result: Encodable {
        var installed: Bool
        var needsRepair: Bool
        var configPath: String
        var detected: Bool
        var installedAtMs: UInt64
    }
    enum Failure: Error { case unknownTool, invalidOperation }
    static func manage(_ tool:String, _ operation:String, home:URL, entry:String) throws -> Result {
        guard ["install","remove","status"].contains(operation) else {throw Failure.invalidOperation}
        let installing = operation == "install"
        let change = operation != "status"
        let environment = home.path == FileManager.default.homeDirectoryForCurrentUser.path ? ProcessInfo.processInfo.environment : [:]
        var conflict = false
        var installed = false
        let url: URL
        switch tool {
        case "copilot":
            let adapter = try CopilotStatusHooks(home:home, copilotHome:environment["COPILOT_HOME"],entryPath:entry)
            if installing { try adapter.install() }
            else if change { try adapter.uninstall() }
            let status = try adapter.status()
            installed = status == .configured
            conflict = status == .conflict
            url = adapter.configurationURL
        case "antigravity":
            let adapter = try AntigravityStatusHooks(home:home,entryPath:entry)
            if change {try adapter.update(install:installing)}
            installed = adapter.isConfigured()
            url = adapter.configurationURL
        case "openCode":
            let adapter = try OpenCodeStatusHooks(home:home,configHome:environment["XDG_CONFIG_HOME"],entryPath:entry)
            if change {try adapter.update(install:installing)}
            installed = adapter.isConfigured()
            url = adapter.configurationURL
        default:
            let adapter: any LocalStatusHookConfiguration
            switch tool {
            case "cline":adapter = try ClineStatusHooks(home:home,entryPath:entry)
            case "pi":adapter = try PiStatusHooks(home:home,agentDirectory:environment["PI_CODING_AGENT_DIR"],entryPath:entry)
            case "openClaw":adapter = try OpenClawStatusHooks(home:home,stateDirectory:environment["OPENCLAW_STATE_DIR"],entryPath:entry)
            case "deepSeekHarness":adapter = try DeepSeekHarnessStatusHooks(home:home,entryPath:entry)
            default: throw Failure.unknownTool
            }
            if change {try adapter.update(install:installing)}
            installed = adapter.isConfigured()
            guard let first = adapter.configurationURLs.first else {throw Failure.unknownTool}
            url = first
        }
        let stamp = try? url.resourceValues(forKeys:[.contentModificationDateKey]).contentModificationDate
        return Result(installed:installed,needsRepair:conflict,configPath:url.path,
            detected:installed || FileManager.default.fileExists(atPath:url.deletingLastPathComponent().path),
            installedAtMs:UInt64(max(0, (stamp?.timeIntervalSince1970 ?? 0)*1000)))
    }
    static func decode(_ event:String,_ data:Data)->[String:Any]? {
        if let e = CopilotStatusHooks.Event(hookArgument:event){return e.stateRequest(from:data)}
        if let e = ClineStatusHooks.Event(hookArgument:event){return e.stateRequest(from:data)}
        if let e = DeepSeekHarnessStatusHooks.Event(hookArgument:event){return e.stateRequest(from:data)}
        if let e = AntigravityStatusHooks.Event(hookArgument:event){return e.stateRequest(from:data)}
        if let e = PassiveStatusHook(rawValue:event){return e.stateRequest(from:data)}
        if event == OpenCodeStatusHooks.hookArgument {return OpenCodeStatusHooks.stateRequest(from:data)}
        return nil
    }
}

@_cdecl("studio_status_manage")
public func manageStatus(_ tool:UnsafePointer<CChar>, _ action:UnsafePointer<CChar>,_ home:UnsafePointer<CChar>,_ entry:UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
    do {
        let result = try StudioStatus.manage(String(cString:tool),String(cString:action),
            home:URL(fileURLWithPath:String(cString:home),isDirectory:true),entry:String(cString:entry))
        return strdup(String(decoding:try JSONEncoder().encode(result),as:UTF8.self))
    } catch { return nil }
}
@_cdecl("studio_status_decode")
public func decodeStatus(_ event:UnsafePointer<CChar>,_ data:UnsafeRawPointer,_ count:Int) -> UnsafeMutablePointer<CChar>? {
    guard let request = StudioStatus.decode(String(cString:event), Data(bytes:data,count:count)),
          let task = request["task"] as? [String:Any],let client=task["client"] as? String,
          let session=task["session"] as? String,let index=request["value"] as? Int,
          let json=try? JSONSerialization.data(withJSONObject:["tool":client,"session":session,"index":index])
    else{return nil}
    return strdup(String(decoding:json,as:UTF8.self))
}
