import {
  afterCancellations,
  beginConfigurationRead,
  observeRead,
  setReadSupport,
  trackDeviceRead,
} from "./reads";
import { ahaTypeError } from "../features/ahatype/model";
import type { PreparedResource, OledDocument, OledRequest } from "./types";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import type {
  ClientView,
  Device,
  ConfigurationDocument,
  ConfigurationPatch,
  Inspection,
  KeymapRequest,
  LeverEdit,
  Operation,
  RuntimeError,
  VoiceSetupRequest,
} from "./types";
export type { Device, Inspection, Operation } from "./types";

export const initialView: ClientView = {
  status: "connecting",
  generation: 0,
  inspection: null,
  error: null,
  configurationEpochs: {},
};

function requireDesktop() {
  if (!isTauri())
    throw {
      code: "DESKTOP_REQUIRED",
      message: "请在 AhaKey Studio 桌面应用中连接 Runtime。",
      outcomeUnknown: false,
    } satisfies RuntimeError;
}
export function watchRuntime(onUpdate: (view: ClientView) => void): () => void {
  try {
    requireDesktop();
  } catch (error) {
    onUpdate({
      ...initialView,
      status: "unavailable",
      error: error as RuntimeError,
    });
    return () => {};
  }
  const listenerId = crypto.randomUUID();
  const channel = new Channel<ClientView>();
  let stopped = false;
  channel.onmessage = (view) => {
    if (!stopped) {
      setReadSupport(
        view.generation,
        view.status === "connected" &&
          !!view.inspection?.methods.includes("configuration.cancelRead"),
      );
      onUpdate(view);
    }
  };
  const attached = invoke("runtime_watch", { listenerId, channel }).catch(
    (error) => {
      if (!stopped)
        onUpdate({
          ...initialView,
          status: "unavailable",
          error: normalizeError(error),
        });
    },
  );
  return () => {
    stopped = true;
    // Cleanup waits for registration, so React StrictMode cannot leave an orphan observer.
    void attached
      .then(() => invoke("runtime_unwatch", { listenerId }))
      .catch(() => {});
  };
}
export function reconnectRuntime(): Promise<void> {
  requireDesktop();
  return invoke("runtime_reconnect");
}
export function readRuntimeSnapshot(): Promise<Inspection> {
  requireDesktop();
  return invoke("runtime_snapshot");
}
export function readConfiguration(
  generation: number,
  deviceId: string,
): Promise<ConfigurationDocument> {
  requireDesktop();
  return invoke<ConfigurationDocument>("runtime_configuration", {
    generation,
    deviceId,
  }).then((document) => {
    observeRead(generation, deviceId, document.read);
    return document;
  });
}
export function readLever(
  generation: number,
  deviceId: string,
): Promise<Device> {
  requireDesktop();
  return trackDeviceRead(generation, deviceId, (readId) =>
    invoke<Device>("runtime_lever", { generation, deviceId, readId }),
  );
}
export function editLever(
  generation: number,
  request: LeverEdit,
): Promise<{ operationId: string; status: string }> {
  requireDesktop();
  return afterCancellations(generation, request.deviceId, () =>
    invoke("runtime_edit_lever", { generation, request }),
  );
}
export function applyKeymap(
  generation: number,
  request: KeymapRequest,
): Promise<{ operationId: string; status: string }> {
  requireDesktop();
  return afterCancellations(generation, request.deviceId, () =>
    invoke("runtime_keymap", { generation, request }),
  );
}
export function readOperation(
  generation: number,
  operationId: string,
): Promise<Operation> {
  requireDesktop();
  return invoke("runtime_operation", { generation, operationId });
}
export function scanDevices(
  generation: number,
): Promise<import("./types").DeviceScan> {
  requireDesktop();
  return invoke("runtime_scan_devices", { generation });
}
export function setDeviceConnection(
  generation: number,
  deviceId: string,
  connected: boolean,
): Promise<void> {
  requireDesktop();
  return invoke("runtime_device_connection", {
    generation,
    deviceId,
    connected,
  });
}
export function normalizeError(error: unknown): RuntimeError {
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return {
      code:
        "code" in error && typeof error.code === "string"
          ? error.code
          : "CLIENT_ERROR",
      message: error.message,
      outcomeUnknown:
        "outcomeUnknown" in error ? error.outcomeUnknown !== false : true,
    };
  }
  return {
    code: "CLIENT_ERROR",
    message: "操作未获得确认，请查询原任务结果。",
    outcomeUnknown: true,
  };
}
export function describeError(error: unknown): string {
  const problem = normalizeError(error);
  if (
    problem.code.startsWith("AHATYPE_") ||
    problem.code === "INVALID_AHATYPE_ACCOUNT"
  )
    return ahaTypeError(problem.code);
  return (
    (
      {
        READ_CANCELLED: "已取消读取。",
        VOICE_DEVICE_REQUIRED:
          "请在语音设置中关联当前蓝牙键盘，再启用已保存的语音预设。",
        VOICE_FN_UNAVAILABLE:
          "Fn/Globe 输入组件尚未就绪，请更新并重启匹配的后台组件。",
        VOICE_ROUTE_CONFLICT: "此模式的语音预设已变化，请核对当前配置。",
        VOICE_PROCESSING_UNAVAILABLE:
          "当前 Runtime 或语音组件不支持云端整理，请使用本地转写。",
      } as Record<string, string>
    )[problem.code] ?? problem.message
  );
}

export function prepareResource(bytes: Uint8Array): Promise<PreparedResource> {
  requireDesktop();
  return invoke("runtime_prepare_resource", { bytes: Array.from(bytes) });
}
export function readOled(
  generation: number,
  deviceId: string,
): Promise<OledDocument> {
  requireDesktop();
  return trackDeviceRead(generation, deviceId, (readId) =>
    invoke<OledDocument>("runtime_oled", { generation, deviceId, readId }),
  );
}
export function editScreen(
  generation: number,
  request: import("./types").OledEditRequest,
): Promise<{ operationId: string; status: string }> {
  requireDesktop();
  return afterCancellations(generation, request.deviceId, () =>
    invoke("runtime_edit_oled", { generation, request }),
  );
}
export function limitResource(
  generation: number,
  resourceId: string,
  maxFrames: number,
): Promise<PreparedResource> {
  requireDesktop();
  return invoke("runtime_limit_resource", {
    generation,
    resourceId,
    maxFrames,
  });
}
export function uploadOled(
  generation: number,
  request: OledRequest,
): Promise<{ operationId: string; status: string }> {
  requireDesktop();
  return invoke("runtime_upload_oled", { generation, request });
}
export function controlOperation(
  generation: number,
  operationId: string,
  resume: boolean,
): Promise<Operation> {
  requireDesktop();
  return invoke("runtime_control_operation", {
    generation,
    operationId,
    resume,
  });
}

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
  requireDesktop();
  return invoke("system_open_settings", { pane });
}

export function activateInput(instanceId: string): Promise<void> {
  requireDesktop();
  return invoke("runtime_activate_input", { instanceId });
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
  requireDesktop();
  return invoke("runtime_input_settings");
}
export function saveInputSettings(
  enabled: boolean,
): Promise<InputSettingsState> {
  requireDesktop();
  return invoke("runtime_set_input_monitor", { enabled });
}

export function editBrightness(
  generation: number,
  request: ConfigurationPatch,
): Promise<{ operationId: string; status: string }> {
  requireDesktop();
  return afterCancellations(generation, request.deviceId, () =>
    invoke("runtime_edit_brightness", { generation, request }),
  );
}

export function patchConfiguration(
  generation: number,
  request: ConfigurationPatch,
): Promise<{ operationId: string; status: string }> {
  requireDesktop();
  return afterCancellations(generation, request.deviceId, () =>
    invoke("runtime_patch_configuration", { generation, request }),
  );
}

export function startComponentRead(
  generation: number,
  deviceId: string,
  target: import("./types").ReadTarget,
): Promise<import("./types").ConfigurationRead> {
  requireDesktop();
  return beginConfigurationRead(generation, deviceId, () =>
    invoke("runtime_read_component", { generation, deviceId, target }),
  );
}
export function startConfigurationRead(
  generation: number,
  deviceId: string,
): Promise<import("./types").ConfigurationRead> {
  requireDesktop();
  return beginConfigurationRead(generation, deviceId, () =>
    invoke("runtime_read_configuration", { generation, deviceId }),
  );
}

export function voiceRequest(
  generation: number,
  method: "voice.get" | "voice.configure" | "voice.control",
  params: unknown,
): Promise<import("./types").VoiceView> {
  requireDesktop();
  return invoke("runtime_voice", { generation, method, params });
}

export type RestoreStatus = {
  state:
    | "never"
    | "inProgress"
    | "incomplete"
    | "complete"
    | "storageUnavailable"
    | "unsupported";
  attempt: number;
  handled: boolean;
};
export type DeviceControl =
  | { action: "presentation"; multi: boolean }
  | { action: "readRestore" | "reconnect" }
  | { action: "verifyRestore"; baseline: RestoreStatus }
  | {
      action: "restore";
      baseline: RestoreStatus;
      confirmed: true;
      usbPowerConfirmed: true;
    }
  | { action: "readStandby" | "stopPreview" }
  | { action: "mode"; baseline: number; mode: number }
  | { action: "standby"; baseline: number; minutes: number }
  | { action: "rename"; name: string }
  | { action: "readLights"; mode: number }
  | {
      action: "light";
      mode: number;
      state: number;
      baseline: number;
      effect: number;
    }
  | { action: "preview"; effect: number; brightness: number };
export function deviceControl(
  generation: number,
  deviceId: string,
  connectionId: string,
  control: DeviceControl,
) {
  requireDesktop();
  const send = (readId?: string) =>
    invoke<{
      restore?: RestoreStatus;
      defaultsMatch?: boolean;
      minutes?: number;
      mode?: number;
      effect?: number;
      effects?: number[];
      acknowledged?: boolean;
      preview?: boolean;
    }>("runtime_device_control", {
      generation,
      request: {
        deviceId,
        connectionId,
        control,
        ...(readId ? { readId } : {}),
      },
    });
  return ["readLights", "readStandby", "readRestore"].includes(control.action)
    ? trackDeviceRead(generation, deviceId, send)
    : afterCancellations(generation, deviceId, send);
}
export function hooksRequest(
  generation: number,
  method: "hooks.get" | "hooks.configure" | "hooks.decide" | "hooks.select",
  params: unknown,
): Promise<unknown> {
  requireDesktop();
  return invoke("runtime_hooks", { generation, method, params });
}
export function hookConfig(tool: DeveloperTool): Promise<unknown> {
  requireDesktop();
  return invoke("runtime_hook_config", { tool });
}

export type DeveloperTool =
  | "codex"
  | "claude"
  | "cursor"
  | "kimi"
  | "workBuddy"
  | "copilot"
  | "antigravity"
  | "openCode"
  | "cline"
  | "pi"
  | "openClaw"
  | "deepSeekHarness";

export interface ToolIntegrationStatus {
  installed: boolean;
  needsRepair: boolean;
  configPath: string;
  detected: boolean;
  installedAtMs: number;
}
export function toolIntegration(
  tool: DeveloperTool,
  action: "status" | "install" | "remove",
): Promise<ToolIntegrationStatus> {
  requireDesktop();
  return invoke("tool_integration", { tool, action });
}

export function transcriptRequest<T = { copied: boolean }>(
  generation: number,
  params:
    | { action: "read"; id: string }
    | { action: "edit"; id: string; revision: number; text: string }
    | {
        action: "copy";
        id: string;
        revision: number;
        confirmedReview: boolean;
      },
): Promise<T> {
  requireDesktop();
  return invoke("runtime_voice", {
    generation,
    method: "voice.transcript",
    params,
  });
}

export function ahaTypeRequest(
  generation: number,
  params: import("./types").AhaTypeRequest,
): Promise<import("./types").AhaTypeView> {
  requireDesktop();
  return invoke("runtime_voice", {
    generation,
    method: "ahatype.control",
    params,
  });
}

export function prepareVoiceSetup(
  generation: number,
  deviceId: string,
): Promise<import("./types").VoiceSetupPreview> {
  requireDesktop();
  return invoke("runtime_voice", {
    generation,
    method: "voice.setup",
    params: { action: "prepare", deviceId } satisfies VoiceSetupRequest,
  });
}
export function applyVoiceSetup(
  generation: number,
  baseline: import("./types").VoiceSetupPreview,
): Promise<import("./types").VoiceView> {
  requireDesktop();
  return invoke("runtime_voice", {
    generation,
    method: "voice.setup",
    params: { action: "apply", baseline } satisfies VoiceSetupRequest,
  });
}

export function activateVoiceSetup(
  generation: number,
  baseline: import("./types").VoiceSetupPreview,
  inputDeviceId: string,
  autoInsert: boolean,
): Promise<import("./types").VoiceView> {
  requireDesktop();
  return invoke("runtime_voice", {
    generation,
    method: "voice.setup",
    params: {
      action: "activate",
      baseline,
      inputDeviceId,
      autoInsert,
    } satisfies VoiceSetupRequest,
  });
}

export function prepareVoiceInitialization(
  generation: number,
  deviceId: string,
): Promise<import("./types").VoiceInitializationPreview> {
  requireDesktop();
  return invoke("runtime_voice", {
    generation,
    method: "voice.initialize",
    params: {
      action: "prepare",
      deviceId,
    } satisfies import("./types").VoiceInitializationRequest,
  });
}
export function initializeVoiceRoutes(
  generation: number,
  request: import("./types").VoiceInitializationEdit,
): Promise<Operation> {
  requireDesktop();
  return invoke("runtime_voice", {
    generation,
    method: "voice.initialize",
    params: {
      action: "initialize",
      request,
    } satisfies import("./types").VoiceInitializationRequest,
  });
}
export function verifyVoiceInitialization(
  generation: number,
  operationId: string,
  connectionId: string,
): Promise<Operation> {
  requireDesktop();
  return invoke("runtime_voice", {
    generation,
    method: "voice.initialize",
    params: {
      action: "verify",
      operationId,
      connectionId,
    } satisfies import("./types").VoiceInitializationRequest,
  });
}
