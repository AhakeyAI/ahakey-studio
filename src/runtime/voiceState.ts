import type { VoiceView } from "./types";

// One projection for the workspace, voice settings and permission guide.
// Finalization may overlap the next recording, but never a settings change.
export function voiceActivity(view?: VoiceView | null) {
  const pending = view?.pressPending === true;
  const recording = view?.status === "recording";
  const finishing =
    view?.status === "finalizing" || view?.status === "processing";
  const occupied = pending || recording || view?.status === "inserting";
  const authorized =
    view?.microphone === "granted" && view.speech === "granted";
  return {
    active: occupied || finishing,
    pending,
    recording,
    starting: recording && view?.capturePhase === "starting",
    canStart: !!view?.available && authorized && !occupied,
    canStop: recording && !!view?.sessionId,
  };
}
