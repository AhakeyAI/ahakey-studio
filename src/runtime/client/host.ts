import { call } from "./desktop";

export type SettingsPane =
  | "releases"
  | "support"
  | "community"
  | "language"
  | "bluetooth"
  | "inputMonitoring"
  | "microphone"
  | "speechRecognition"
  | "accessibility"
  | "terminalAccessibility"
  | "dictation"
  | "siri";

export function openSystemSettings(pane: SettingsPane): Promise<void> {
  return call("system_open_settings", { pane });
}

export function activateInput(instanceId: string): Promise<void> {
  return call("runtime_activate_input", { instanceId });
}

export interface InputSettingsState {
  guideError?: string | null;
  terminalAccessibility?: boolean;
  enabled: boolean;
  active: boolean | null;
  available: boolean;
  editable: boolean;
  mock: boolean;
}

export function readInputSettings(): Promise<InputSettingsState> {
  return call("runtime_input_settings");
}

export function saveInputSettings(
  enabled: boolean,
): Promise<InputSettingsState> {
  return call("runtime_set_input_monitor", { enabled });
}

export interface ServiceStatus {
  phase: string;
  restarts: number;
  childPid: number | null;
  updatedAtMs: number;
  message: string;
}

export function serviceStatus(): Promise<ServiceStatus> {
  return call("runtime_service_status");
}

export function setServiceRunning(start: boolean): Promise<ServiceStatus> {
  return call(start ? "runtime_service_start" : "runtime_service_stop");
}
