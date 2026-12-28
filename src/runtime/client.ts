// Public Studio client. Views import this surface and never construct Runtime RPC envelopes.
export type { Device, Inspection, Operation } from "./types";
export {
  initialView,
  watchRuntime,
  reconnectRuntime,
  readRuntimeSnapshot,
} from "./client/connection";
export { normalizeError, describeError, ahaTypeError } from "./client/errors";
export {
  scanDevices,
  setDeviceConnection,
  type RestoreStatus,
  type DeviceControl,
  deviceControl,
  readConfiguration,
  readLever,
  startComponentRead,
  startConfigurationRead,
} from "./client/device";
export {
  editLever,
  applyKeymap,
  editScreen,
  uploadOled,
  editBrightness,
  patchConfiguration,
  readOperation,
  controlOperation,
} from "./client/operations";
export {
  prepareResource,
  readOled,
  limitResource,
  previewResource,
} from "./client/display";
export {
  type SettingsPane,
  openSystemSettings,
  activateInput,
  type InputSettingsState,
  readInputSettings,
  saveInputSettings,
  type ServiceStatus,
  serviceStatus,
  setServiceRunning,
} from "./client/host";
export {
  type DeveloperTool,
  type ToolIntegrationStatus,
  hooksRequest,
  hookConfig,
  toolIntegration,
} from "./client/tools";
export {
  voiceRequest,
  transcriptRequest,
  ahaTypeRequest,
  prepareVoiceSetup,
  applyVoiceSetup,
  activateVoiceSetup,
  prepareVoiceInitialization,
  initializeVoiceRoutes,
  verifyVoiceInitialization,
  type VoiceHandoffPreview,
  type VoiceHandoffRequest,
  voiceHandoff,
} from "./client/voice";
