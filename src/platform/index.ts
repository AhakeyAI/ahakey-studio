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
