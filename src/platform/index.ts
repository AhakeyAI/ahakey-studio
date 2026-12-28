import { isTauri } from "@tauri-apps/api/core";
import { macos } from "./macos";
import { windows } from "./windows";

// The browser preview keeps the original macOS workspace without native listeners.
const host =
  typeof window !== "undefined" && isTauri() ? navigator.platform : "";
const isMac = host.startsWith("Mac");
const isWindows = host.startsWith("Win");
export const platform = {
  ...(isWindows ? windows : macos),
  localWhisper: isWindows,
  island: isMac,
  nativeSettings: isMac || isWindows,
};
export const useUpdates = platform.useUpdates;

// Expose native UI entry points here. Callers gate them with the capabilities above.
export {
  InputProvider,
  InputSettings,
  InputProgress,
  useInput,
} from "./macos/InputSettings";
export { FirmwarePanel } from "./macos/FirmwarePanel";
export { TerminalFocus } from "./macos/TerminalFocus";
export { useIsland } from "./macos/useIsland";
export { LocalSpeech } from "./windows/LocalSpeech";
