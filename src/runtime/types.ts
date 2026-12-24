export interface LeverPosition {
  bindType: number;
  action: number[];
}
export interface LeverEdit {
  operationId: string;
  deviceId: string;
  connectionId: string;
  baseline: LeverPosition[];
  positions: LeverPosition[];
}
export interface LeverBindings {
  source: "readback" | "legacy";
  physicalPosition: 0 | 1 | null;
  positions: LeverPosition[];
}
export interface DeviceInformation {
  connectionId: string;
  firmware: {
    status: "unread" | "reported" | "legacy" | "invalid";
    catalogKey: string | null;
    version: string | null;
    hardwareRevision: string | null;
    protocolProfile: string | null;
  };
  capabilities: {
    configurationReadback: "unknown" | "supported" | "unsupported";
    k1Routes: "unknown" | "supported" | "unsupported";
    consumerRoutes?: "unknown" | "supported" | "unsupported";
    oledResources: "unknown" | "supported" | "unsupported";
    leverBindings?: "unknown" | "supported" | "unsupported";
    fields?: Record<string, "unknown" | "supported" | "unsupported">;
  };
  signal: { dbm: number; observedAtMs: number } | null;
  lever?: LeverBindings | null;
}
export interface Device {
  deviceId: string;
  name: string;
  connectionState: string;
  manualConnectionRequired?: boolean;
  batteryPercent: number | null;
  workMode: number | null;
  lightMode?: number;
  presentationSlots?: [number, number, number, number];
  lever: string | null;
  leverPosition?: 0 | 1 | null;
  information?: DeviceInformation | null;
}
export interface HandoffSnapshot {
  voiceState: number;
  keys: {
    mode: number;
    action: Action;
    rawBinding: number[];
    rawDescription: number[];
    route: number[] | null;
  }[];
}
export interface Operation {
  voiceHandoff?: {
    before: HandoffSnapshot;
    choice: "local" | "cloud";
    phase: string;
    hostPrepared: boolean;
    verifiedConnectionId: string | null;
    recovered: boolean;
  };
  voiceInitialization?: {
    modes: VoiceInitializationMode[];
    verifiedConnectionId: string | null;
    recovered: boolean;
  };
  operationId: string;
  deviceId: string;
  status: string;
  progress: number;
  effect: string;
  errorCode: string | null;
  leverConflict?: { connectionId: string; current: LeverPosition[] };
  leverReceipt?: {
    connectionId: string;
    positions: LeverPosition[];
    wrote: boolean;
  };
  keymapConflict?: { mode: number; index: number; current: KeyValue };
  voiceConflict?: { mode: number; current: AppliedVoiceRoute | null };
  brightnessConflict?: { current: number };
  oledConflict?: { current: OledBaseline[] };
  oledReceipts?: { resourceId: string; baseline: OledBaseline }[];
  configurationProgress?: {
    fieldsTotal: number;
    fieldsAcknowledged: number;
    fieldsVerified: number;
    phase: string;
    saveAcknowledged: boolean;
  };
}
export interface InputState {
  status: string;
  permission: string;
  devices: { inputDeviceId: string; name: string; stableId?: string | null }[];
}
export interface DeviceScan {
  status: "inactive" | "scanning" | "waiting" | "error";
  lastScanAtMs: number | null;
  errorCode: string | null;
  selectedDeviceId: string | null;
}
export interface Inspection {
  protocol: { major: number; minor: number };
  instanceId: string;
  runtimeVersion: string;
  methods: string[];
  snapshot: {
    instanceId: string;
    sequence: string;
    devices: Device[];
    discovery?: DeviceScan | null;
    operations: Operation[];
    input?: InputState | null;
    voice?: VoiceView | null;
    ahatype?: AhaTypeView | null;
    hooks?: HooksView | null;
  };
}
export interface RuntimeError {
  code: string;
  message: string;
  outcomeUnknown?: boolean;
}
export interface ClientView {
  status: "connecting" | "connected" | "reconnecting" | "unavailable";
  generation: number;
  inspection: Inspection | null;
  error: RuntimeError | null;
  configurationEpochs: Record<string, string>;
}
export type Modifier = "control" | "shift" | "alt" | "gui";
export type MacroStep =
  | { type: "keyDown" | "keyUp"; keyCode: number }
  | { type: "delay"; delayMs: number }
  | { type: "releaseAll" | "noOp" };
export type Action =
  | { type: "consumer"; usage: number }
  | { type: "disabled" }
  | { type: "shortcut"; modifiers: Modifier[]; keyCode: number }
  | { type: "macro"; steps: MacroStep[] };
export type ReadTarget =
  | { type: "brightness" }
  | { type: "key"; mode: number; index: number }
  | { type: "lights"; mode: number };
export interface ConfigurationRead {
  requestId?: string;
  target?: ReadTarget;
  status: "reading" | "completed" | "failed" | "cancelled";
  attempt: number;
  maxAttempts: number;
  errorCode: string | null;
}
export interface ConfigurationDocument {
  read?: ConfigurationRead;
  deviceId: string;
  baseToken: string;
  configuration: {
    device: { brightnessPercent: number };
    modes: {
      mode: number;
      keys: { role: string; action: Action; description: string }[];
      lights: { state: string; effect: string }[];
    }[];
  } | null;
  readback?: {
    device?: {
      brightnessPercent: number | null;
      taskLightMode?: number | null;
    };
    modes: {
      mode: number;
      lights?: { state: string; effect: string }[];
      keys: {
        role: string;
        action: Action | null;
        description: string | null;
        voiceRoute?: number[];
        legacyVoiceState?: number;
      }[];
    }[];
  };
}
export interface KeyValue {
  action: Action;
  description: string;
}
export type KeyBaseline =
  ({ kind: "observed" } & KeyValue) | { kind: "unverified" };
export interface KeymapRequest {
  voice?: VoiceRouteEdit;
  operationId: string;
  deviceId: string;
  baseToken: string;
  mode: number;
  keys: {
    index: number;
    action: Action;
    description?: string;
    baseline?: KeyBaseline;
  }[];
}
export type OledState = "working" | "waiting" | "done";
export type OledTarget =
  | { kind: "modeDefault"; mode: number }
  | { kind: "modeState"; mode: number; state: OledState }
  | { kind: "multiState"; state: OledState };
export interface PreparedResource {
  resourceId: string;
  width: number;
  height: number;
  frameCount: number;
  intervalMs: number;
  byteLength: number;
  crc32: number;
}
export interface OledDocument {
  profile: string;
  width: number;
  height: number;
  intervalMs: number;
  entries: OledEntry[];
}
export interface OledEntry {
  target: OledTarget;
  valid: boolean;
  writeState: string;
  frameCount: number;
  byteLength: number;
  crc32: number;
  maxFrames: number;
}
export interface OledBaseline {
  profile: string;
  entry: OledEntry;
}

export interface OledEditRequest {
  operationId: string;
  deviceId: string;
  baseToken: string;
  items: { target: OledTarget; resourceId: string; baseline: OledBaseline }[];
}
export interface OledRequest {
  operationId: string;
  deviceId: string;
  baseToken: string;
  resourceId: string;
  target: OledTarget;
}
export interface OledDraft {
  filename: string;
  resource: PreparedResource;
}
export interface OledTask {
  request: OledRequest;
  resource: PreparedResource;
  filename: string;
  createdAt: string;
  status: string;
  message: string | null;
}

export interface DescriptionPatch {
  mode: number;
  index: number;
  description: string;
}
export interface ConfigurationPatch {
  operationId: string;
  deviceId: string;
  baseToken: string;
  brightnessPercent?: number;
  brightnessBaseline?:
    { kind: "observed"; value: number } | { kind: "unverified" };
  descriptions?: DescriptionPatch[];
}

export interface VoicePreferences {
  enabled: boolean;
  inputDeviceId: string | null;
  trigger: "hold" | "toggle" | "combined";
  deviceId?: string | null;
  longPressThresholdMs?: number;
  locale: string;
  autoInsert: boolean;
  onDeviceOnly: boolean;
}
export interface VoiceRouteSettings {
  preset: "systemDictation" | "appTranscription" | "fnGlobe" | "custom";
  policy: {
    shortPressAhaType: boolean;
    longPressAhaType: boolean;
    longPressThresholdMs: number;
  };
}
export interface AppliedVoiceRoute {
  settings: VoiceRouteSettings;
  action: Action;
}
export interface VoiceRouteEdit {
  baseline: AppliedVoiceRoute | null;
  settings: VoiceRouteSettings;
}
export interface VoiceTranscriptSummary {
  id: string;
  revision: number;
  preview: string;
  requiresReview: boolean;
}
export interface VoiceTranscript {
  id: string;
  revision: number;
  text: string;
  previousText: string | null;
  requiresReview: boolean;
}
export interface VoiceView {
  permissionRevision?: number;
  processingError?: string | null;
  supportsProcessedText?: boolean;
  deferredTranscripts?: VoiceTranscriptSummary[];
  requiresReview?: boolean;
  capturePhase?: "starting" | "recording" | "finalizing" | null;
  routes?: Record<string, Record<string, AppliedVoiceRoute>>;
  appliedRoute?: AppliedVoiceRoute | null;
  fnMapping?: {
    requestId: string;
    inputDeviceId: string | null;
    status: string;
  };
  supportedTriggers?: VoicePreferences["trigger"][];
  pressPending?: boolean;
  gesture?: "shortPress" | "longPress" | null;
  routeReady?: boolean;
  routeContext?: {
    deviceId: string;
    connectionId: string;
    mode: number;
  } | null;
  available: boolean;
  status: string;
  preferences: VoicePreferences;
  sessionId: string | null;
  text: string;
  error: string | null;
  microphone: string;
  speech: string;
  accessibility: boolean;
  output: string | null;
}

export interface HookPreferences {
  enabled: boolean;
  deviceId: string | null;
  allowAutomatic: boolean;
  inputDeviceId: string | null;
  approveUsage: number | null;
  rejectUsage: number | null;
}
export interface HookApproval {
  requestId: string;
  decision: string;
  expiresAtMs: number;
  context: {
    tool: string;
    sessionId: string;
    event: string;
    cwd: string;
    toolName: string;
    summary: string;
  };
}
export interface HooksView {
  revision: number;
  preferences: HookPreferences;
  approvals: HookApproval[];
  sessions: {
    host?: "t3Code" | "orca" | "lobeHub";
    tool: string;
    sessionId: string;
    cwd: string;
    event: string;
    status: string;
    updatedAtMs: number;
  }[];
  selectedRequestId: string | null;
  learning: string | null;
}

export type AhaTypePlan = "monthly" | "quarterly" | "yearly";
export interface AhaTypeOrder {
  plan: AhaTypePlan;
  amountFen: number | null;
  outTradeNo: string;
  paymentUrl: string;
  qrSvg: string;
  status: "pending" | "paid" | "failed";
  polling: boolean;
}
export interface AhaTypeProfile {
  phone: string;
  validUntil: string | null;
  usedDaily: number;
  limitDaily: number;
  usedWeekly: number;
  limitWeekly: number;
  usedMonthly: number;
  limitMonthly: number;
  rechargePricesFen?: Partial<Record<AhaTypePlan, number>>;
}
export interface AhaTypeView {
  revision: number;
  enabled: boolean;
  loggedIn: boolean;
  busy: boolean;
  membership: "valid" | "expired" | "unknown" | "unreadable";
  profile: AhaTypeProfile | null;
  error: string | null;
  loginPhone?: string;
  order?: AhaTypeOrder | null;
  notice?: string | null;
  features?: string[];
}
export type AhaTypeRequest =
  | { action: "login" | "register"; phone: string; password: string }
  | {
      action:
        "logout" | "refresh" | "switchAccount" | "refreshOrder" | "closeOrder";
    }
  | { action: "redeemCoupon"; code: string }
  | { action: "createOrder"; plan: AhaTypePlan }
  | { action: "setEnabled"; enabled: boolean };

export interface VoiceSetupPreview {
  deviceId: string;
  connectionId: string;
  baseToken: string;
  modes: {
    mode: number;
    route: AppliedVoiceRoute | null;
    saved: AppliedVoiceRoute | null;
    legacyVoiceState: number | null;
  }[];
}

export type VoiceSetupRequest =
  | { action: "prepare"; deviceId: string }
  | { action: "apply"; baseline: VoiceSetupPreview }
  | {
      action: "activate";
      baseline: VoiceSetupPreview;
      inputDeviceId: string;
      autoInsert: boolean;
    };

export interface VoiceInitializationMode {
  mode: number;
  action: KeyValue["action"];
  record: number[];
}
export interface VoiceInitializationPreparation {
  restore: { handled: false; state: "storageUnavailable"; attempt: 0 };
  voiceState: number;
  modes: VoiceInitializationMode[];
}
export interface VoiceInitializationPreview {
  deviceId: string;
  connectionId: string;
  baseline: VoiceInitializationPreparation;
}
export interface VoiceInitializationEdit extends VoiceInitializationPreview {
  operationId: string;
  confirmed: true;
}
export type VoiceInitializationRequest =
  | { action: "prepare"; deviceId: string }
  | { action: "initialize"; request: VoiceInitializationEdit }
  | { action: "verify"; operationId: string; connectionId: string };
