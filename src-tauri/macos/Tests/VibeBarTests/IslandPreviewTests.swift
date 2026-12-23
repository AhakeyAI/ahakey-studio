import XCTest
@testable import VibeBar

final class IslandPreviewTests: XCTestCase {
    @MainActor
    func testPreviewDoesNotReplaceOrRestoreAnOldLiveSnapshot() async {
        let live = VibeBarState()
        live.agentName = "Claude"
        live.startPreview(.multi)
        XCTAssertEqual(live.preview?.hookTaskStates, [.running, .waiting, .done, nil])
        XCTAssertFalse(live.hookPresentationIsMulti)
        live.agentName = "Cursor"
        live.startPreview(.done)
        XCTAssertEqual(live.preview?.agentIsCompleted, true)
        live.endPreview()
        XCTAssertNil(live.preview)
        XCTAssertEqual(live.agentName, "Cursor")
        XCTAssertFalse(live.agentIsCompleted)
    }

    @MainActor
    func testRealRecordingAndApprovalTakePriority() async {
        let live = VibeBarState()
        live.startPreview(.voice)
        XCTAssertEqual(live.preview?.voiceRecording, true)
        XCTAssertFalse(live.voiceRecording)
        live.voiceRecording = true
        XCTAssertNil(live.preview)
        live.startPreview(.single)
        XCTAssertNil(live.preview)
        live.voiceRecording = false
        live.startPreview(nil)
        XCTAssertEqual(live.preview?.agentIsWorking, true)
        live.agentIsWaiting = true
        XCTAssertNil(live.preview)
        live.startPreview(.done)
        XCTAssertNil(live.preview)
    }
}
