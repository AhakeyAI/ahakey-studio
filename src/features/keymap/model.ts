import type { SettingsDraft, SettingsTask } from "../settings/model";
import type { OledTask, OledDraft } from "../../runtime/types";
import type {
  Action,
  ConfigurationDocument,
  KeymapRequest,
  Operation,
  KeyValue,
  AppliedVoiceRoute, VoiceRouteSettings, VoiceRouteEdit,
} from "../../runtime/types";

export const roles = ["voice", "approve", "reject", "submit"] as const;
export const roleNames = ["Voice 键", "批准键", "拒绝键", "提交键"];
export interface DraftKey {
  voice?: VoiceRouteEdit;
  action: Action | null;
  description?: string | null;
  baseline?: KeyValue | null;
  revision: number;
  dirty: boolean;
}
export interface DeviceDraft {
  keys: Record<string, DraftKey>;
  counter: number;
  synchronizedAt: string | null;
  history: { savedAt: string; keys: Record<string, DraftKey> }[];
}
export interface LocalTask {
  request: KeymapRequest;
  conflict?: Operation["keymapConflict"];
  voiceConflict?: Operation["voiceConflict"];
  verification?: "verified" | "acknowledged";
  revisions: Record<string, number>;
  createdAt: string;
  status: string;
  message: string | null;
  reconciled: boolean;
}
import type { LeverDraft, LeverTask } from "../lever/model";
import type { ScreenDraft, ScreenTask } from "../oled/screenModel";
export interface Workspace {
  screenDrafts: Record<string, ScreenDraft>;
  screenTasks: ScreenTask[];
  version: 1;
  devices: Record<string, DeviceDraft>;
  tasks: LocalTask[];
  oledTasks: OledTask[];
  oledDrafts: Record<string, OledDraft>;
  settingsDrafts: Record<string, SettingsDraft>;
  settingsTasks: SettingsTask[];
  leverDrafts: Record<string, LeverDraft>;
  leverTasks: LeverTask[];
}
export const emptyWorkspace = (): Workspace => ({
  screenDrafts: {},
  screenTasks: [],
  version: 1,
  devices: {},
  tasks: [],
  oledTasks: [],
  oledDrafts: {},
  settingsDrafts: {},
  settingsTasks: [],
  leverDrafts: {},
  leverTasks: [],
});
export const emptyDevice = (): DeviceDraft => ({
  keys: {},
  counter: 0,
  synchronizedAt: null,
  history: [],
});
export const keyId = (mode: number, index: number) => `${mode}:${index}`;
export function sameAction(a: Action | null, b: Action | null): boolean {
  const canonical = (action: Action | null) =>
    action?.type === "shortcut"
      ? { ...action, modifiers: [...action.modifiers].sort() }
      : action;
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}
export function observedAction(
  document: ConfigurationDocument,
  mode: number,
  index: number,
): Action | null {
  const modes = document.readback?.modes ?? document.configuration?.modes;
  return (
    modes
      ?.find((item) => item.mode === mode)
      ?.keys.find((key) => key.role === roles[index])?.action ?? null
  );
}
export function editAction(
  workspace: Workspace,
  deviceId: string,
  mode: number,
  index: number,
  action: Action,
): Workspace {
  const device = workspace.devices[deviceId] ?? emptyDevice();
  const next = device.counter + 1;
  return {
    ...workspace,
    devices: {
      ...workspace.devices,
      [deviceId]: {
        ...device,
        counter: next,
        keys: {
          ...device.keys,
          [keyId(mode, index)]: {
            ...device.keys[keyId(mode, index)],
            action,
            revision: next,
            dirty: true,
          },
        },
      },
    },
  };
}
export function editVoicePreset(workspace: Workspace, deviceId: string, mode: number,
  baseline: AppliedVoiceRoute | null, settings: VoiceRouteSettings, action: Action): Workspace {
  const previous = workspace.devices[deviceId]?.keys[keyId(mode, 0)]?.voice;
  const next = editAction(workspace, deviceId, mode, 0, action);
  next.devices[deviceId].keys[keyId(mode, 0)].voice = {
    baseline: structuredClone(previous ? previous.baseline : baseline), settings: structuredClone(settings),
  };
  return next;
}

export function reviewVoiceBaseline(workspace: Workspace, deviceId: string, mode: number, baseline: AppliedVoiceRoute | null): Workspace {
  const draft = workspace.devices[deviceId]?.keys[keyId(mode, 0)];
  if (!draft?.voice || !draft.action) return workspace;
  const next = editAction(workspace, deviceId, mode, 0, draft.action);
  next.devices[deviceId].keys[keyId(mode, 0)].voice = { ...structuredClone(draft.voice), baseline: structuredClone(baseline) };
  return next;
}
export function observedKey(
  document: ConfigurationDocument,
  mode: number,
  index: number,
): KeyValue | null {
  const key = document.readback?.modes
    .find((m) => m.mode === mode)
    ?.keys.find((k) => k.role === roles[index]);
  return key?.action &&
    key.description !== null &&
    key.description !== undefined
    ? { action: structuredClone(key.action), description: key.description }
    : null;
}
export function sameKey(
  a: KeyValue | null | undefined,
  b: KeyValue | null | undefined,
): boolean {
  return (
    !!a &&
    !!b &&
    sameAction(a.action, b.action) &&
    a.description === b.description
  );
}
export function editDescription(
  workspace: Workspace,
  deviceId: string,
  mode: number,
  index: number,
  description: string,
): Workspace {
  const device = workspace.devices[deviceId] ?? emptyDevice();
  const id = keyId(mode, index),
    next = device.counter + 1;
  return {
    ...workspace,
    devices: {
      ...workspace.devices,
      [deviceId]: {
        ...device,
        counter: next,
        keys: {
          ...device.keys,
          [id]: {
            ...(device.keys[id] ?? { action: null }),
            description,
            revision: next,
            dirty: true,
          },
        },
      },
    },
  };
}
export function adoptKey(
  workspace: Workspace,
  deviceId: string,
  mode: number,
  index: number,
  value: KeyValue,
): Workspace {
  const device = workspace.devices[deviceId] ?? emptyDevice(),
    next = device.counter + 1;
  return {
    ...workspace,
    devices: {
      ...workspace.devices,
      [deviceId]: {
        ...device,
        counter: next,
        keys: {
          ...device.keys,
          [keyId(mode, index)]: {
            ...structuredClone(value),
            baseline: structuredClone(value),
            revision: next,
            dirty: false,
          },
        },
      },
    },
  };
}
export class KeyConflictError extends Error {
  constructor(public current: KeyValue) {
    super("键盘当前值已变化");
  }
}
export class KeyBaselineRequired extends Error {
  constructor() {
    super("尚未核对按键当前值，请读取或确认旧固件覆盖。");
  }
}
export function refreshDevice(
  workspace: Workspace,
  document: ConfigurationDocument,
  now: string,
  editingKey?: string,
): Workspace {
  // A full read temporarily invalidates the cache. Keep the displayed baseline
  // until the result arrives, and always preserve edits made while it was reading.
  if (document.read?.status === "reading") return workspace;
  const device = workspace.devices[document.deviceId] ?? emptyDevice();
  const keys = { ...device.keys };
  let counter = device.counter;
  for (let mode = 0; mode < 4; mode++)
    for (let index = 0; index < 4; index++) {
      const id = keyId(mode, index);
      const current = keys[id];
      const action = observedAction(document, mode, index);
      if (current && (current.dirty || id === editingKey)) {
        if (!current.action && action)
          keys[id] = { ...current, action, revision: ++counter };
        continue;
      }
      const baseline = observedKey(document, mode, index);
      const description =
        (document.readback?.modes ?? document.configuration?.modes)
          ?.find((m) => m.mode === mode)
          ?.keys.find((k) => k.role === roles[index])?.description ?? null;
      if (
        current &&
        sameAction(current.action, action) &&
        current.description === description &&
        (sameKey(current.baseline, baseline) ||
          (!current.baseline && !baseline))
      )
        continue;
      keys[id] = {
        action,
        description,
        baseline,
        revision: ++counter,
        dirty: false,
      };
    }
  if (counter === device.counter) return workspace;
  return {
    ...workspace,
    devices: {
      ...workspace.devices,
      [document.deviceId]: { ...device, keys, counter, synchronizedAt: now },
    },
  };
}
export function restoreDraft(
  workspace: Workspace,
  deviceId: string,
): Workspace {
  const device = workspace.devices[deviceId];
  if (!device?.history.length) return workspace;
  let counter = device.counter;
  const keys = Object.fromEntries(
    Object.entries(device.history[0].keys).map(([id, key]) => [
      id,
      { ...key, revision: ++counter, dirty: key.action !== null },
    ]),
  );
  const history = [
    { savedAt: new Date().toISOString(), keys: structuredClone(device.keys) },
    ...device.history.slice(1),
  ].slice(0, 5);
  return {
    ...workspace,
    devices: {
      ...workspace.devices,
      [deviceId]: { ...device, keys, counter, history },
    },
  };
}
export function validateAction(action: Action): string | null {
  if (
    action.type === "consumer" &&
    (!Number.isInteger(action.usage) ||
      action.usage < 1 ||
      action.usage > 0x3ff)
  )
    return "系统听写动作无效，请重新读取或选择。";
  const keyValid = (key: number) =>
    Number.isInteger(key) && key >= 0 && key <= 255;
  if (action.type === "shortcut" && !keyValid(action.keyCode))
    return "键码需要是 0–255 的整数。";
  if (action.type === "macro") {
    if (!action.steps.length || action.steps.length > 49)
      return "宏需要包含 1–49 个步骤。";
    for (const step of action.steps) {
      if (
        (step.type === "keyDown" || step.type === "keyUp") &&
        !keyValid(step.keyCode)
      )
        return "宏键码需要是 0–255 的整数。";
      if (
        step.type === "delay" &&
        (!Number.isInteger(step.delayMs) ||
          step.delayMs < 0 ||
          step.delayMs > 765 ||
          step.delayMs % 3 !== 0)
      )
        return "宏延时需要为 0–765 毫秒，且为 3 的倍数。";
    }
  }
  return null;
}
export function prepareTask(
  workspace: Workspace,
  document: ConfigurationDocument,
  mode: number,
  operationId: string,
  now: string,
  selectedIndex: number,
  review?: { current?: KeyValue; legacyConfirmed?: boolean },
): LocalTask {
  const device = workspace.devices[document.deviceId] ?? emptyDevice();
  if (
    !Number.isInteger(selectedIndex) ||
    selectedIndex < 0 ||
    selectedIndex > 3
  )
    throw new Error("请选择一个按键。");
  const id = keyId(mode, selectedIndex);
  const draft = device.keys[id];
  if (!draft?.dirty || !draft.action)
    throw new Error("当前按键没有待写入的修改。");
  if (draft.action.type === "consumer" && selectedIndex !== 0)
    throw new Error("系统听写只能配置在 Voice 键。");
  const error = validateAction(draft.action);
  if (error) throw new Error(error);
  const current = observedKey(document, mode, selectedIndex);
  const baseline = review?.current ?? draft.baseline;
  if (current && !review?.current && !sameKey(current, baseline))
    throw new KeyConflictError(current);
  if (!baseline && !review?.legacyConfirmed) throw new KeyBaselineRequired();
  const description = draft.description ?? "";
  if (
    description.length > 20 ||
    !/^[\x20-\x7E]*$/.test(description) ||
    description.endsWith(" ")
  )
    throw new Error("描述最多 20 个英文、数字或符号，末尾不能有空格。");
  const keys: KeymapRequest["keys"] = [
    {
      index: selectedIndex,
      action: structuredClone(draft.action),
      description,
      baseline: baseline
        ? { kind: "observed", ...structuredClone(baseline) }
        : { kind: "unverified" },
    },
  ];
  if (draft.voice) {
    const threshold = draft.voice.settings.policy.longPressThresholdMs;
    if (selectedIndex !== 0 || !Number.isInteger(threshold) || threshold < 200 || threshold > 2000)
      throw new Error("语音长按阈值应为 200–2000 毫秒。");
    if (!baseline) throw new KeyBaselineRequired();
  }
  const revisions = { [id]: draft.revision };
  return {
    request: {
      operationId,
      deviceId: document.deviceId,
      baseToken: document.baseToken,
      mode,
      keys,
      ...(draft.voice ? { voice: structuredClone(draft.voice) } : {}),
    },
    revisions,
    createdAt: now,
    status: "pending",
    message: null,
    reconciled: false,
  };
}
export function retainTask(workspace: Workspace, task: LocalTask): Workspace {
  if (
    workspace.tasks.some(
      (item) => item.request.operationId === task.request.operationId,
    )
  )
    return workspace;
  return { ...workspace, tasks: [task, ...workspace.tasks] };
}
export function markTask(
  workspace: Workspace,
  id: string,
  status: string,
  message: string | null = null,
): Workspace {
  const task = workspace.tasks.find((item) => item.request.operationId === id);
  if (
    !task ||
    task.reconciled ||
    (task.status === status && task.message === message)
  )
    return workspace;
  if (task.status === "running" && status === "accepted") return workspace;
  return {
    ...workspace,
    tasks: workspace.tasks.map((item) =>
      item === task ? { ...task, status, message } : item,
    ),
  };
}
export function reconcileTask(
  workspace: Workspace,
  operation: Operation,
): Workspace {
  const task = workspace.tasks.find(
    (item) => item.request.operationId === operation.operationId,
  );
  if (!task || task.reconciled || task.request.deviceId !== operation.deviceId)
    return workspace;
  const terminal = ["completed", "failed", "cancelled"].includes(
    operation.status,
  );
  let updated = markTask(
    workspace,
    operation.operationId,
    operation.status,
    operation.errorCode,
  );
  if (!terminal) return updated;
  const progress = operation.configurationProgress;
  const verified =
    !!progress &&
    progress.saveAcknowledged &&
    progress.fieldsTotal > 0 &&
    progress.fieldsTotal === progress.fieldsVerified;
  updated = {
    ...updated,
    tasks: updated.tasks.map((item) =>
      item.request.operationId === operation.operationId
        ? {
            ...item,
            conflict: operation.keymapConflict,
            voiceConflict: operation.voiceConflict,
            verification:
              operation.status === "completed"
                ? verified
                  ? "verified"
                  : "acknowledged"
                : undefined,
          }
        : item,
    ),
  };
  const device = updated.devices[operation.deviceId];
  if (
    operation.status === "completed" &&
    operation.effect === "complete" &&
    verified &&
    device
  ) {
    const keys = { ...device.keys };
    for (const submitted of task.request.keys) {
      const id = keyId(task.request.mode, submitted.index);
      const current = keys[id];
      // An old completion only acknowledges exactly the revision that was submitted.
      if (
        current &&
        current.revision === task.revisions[id] &&
        sameAction(current.action, submitted.action) &&
        (submitted.description === undefined ||
          (current.description ?? "") === submitted.description)
      )
        keys[id] = {
          ...current,
          dirty: false,
          voice: undefined,
          description: submitted.description ?? current.description,
          baseline:
            submitted.description !== undefined
              ? {
                  action: structuredClone(submitted.action),
                  description: submitted.description,
                }
              : null,
        };
    }
    updated = {
      ...updated,
      devices: {
        ...updated.devices,
        [operation.deviceId]: { ...device, keys },
      },
    };
  }
  return {
    ...updated,
    tasks: updated.tasks.map((item) =>
      item.request.operationId === operation.operationId
        ? { ...item, reconciled: true }
        : item,
    ),
  };
}
export function unsettledTask(task: LocalTask): boolean {
  return ["pending", "accepted", "running", "uncertain", "paused"].includes(
    task.status,
  );
}

// One-time migration of old settings descriptions into their actual key editor.
// Original field values remain in the settings record; unknown baselines stay unknown.
export function migrateDescriptions(workspace: Workspace): Workspace {
  let next = workspace;
  for (const [deviceId, settings] of Object.entries(workspace.settingsDrafts)) {
    for (const [id, field] of Object.entries(settings.fields)) {
      if (
        !/^description:[0-3]:[0-3]$/.test(id) ||
        !field.dirty ||
        typeof field.value !== "string"
      )
        continue;
      const [, mode, index] = id.split(":").map(Number);
      next = editDescription(next, deviceId, mode, index, field.value);
      next = {
        ...next,
        settingsDrafts: {
          ...next.settingsDrafts,
          [deviceId]: {
            ...next.settingsDrafts[deviceId],
            fields: {
              ...next.settingsDrafts[deviceId].fields,
              [id]: { ...field, dirty: false },
            },
          },
        },
      };
    }
  }
  return next;
}
