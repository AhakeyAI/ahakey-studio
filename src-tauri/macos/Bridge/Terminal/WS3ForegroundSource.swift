import Foundation
import AppKit
import CoreFoundation
import Darwin

public struct WS3ProcessInstance: Equatable, Sendable {
    public let pid: Int32
    public let seconds: UInt64
    public let microseconds: UInt64
    public init?(pid: Int32, seconds: UInt64, microseconds: UInt64) {
        guard pid > 1, seconds > 0, microseconds < 1_000_000 else { return nil }
        self.pid = pid; self.seconds = seconds; self.microseconds = microseconds
    }
    public static func capture(_ pid: Int32) -> Self? {
        guard pid > 1 else { return nil }
        var info = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        guard proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size, info.pbi_uid == geteuid(),
              info.pbi_flags & UInt32(PROC_FLAG_INEXIT) == 0 else { return nil }
        return Self(pid: pid, seconds: info.pbi_start_tvsec, microseconds: info.pbi_start_tvusec)
    }
    public var isAlive: Bool { Self.capture(pid) == self }
}

public struct WS3ForegroundUpdate {
    public struct Focus: Equatable, Sendable {
        public let application: WS3ProcessInstance
        public let terminal: WS3TerminalTaskIdentity
    }
}
