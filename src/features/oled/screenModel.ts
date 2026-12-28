import type {
  OledEditRequest,
  OledBaseline,
  OledDocument,
  OledEntry,
  OledTarget,
  Operation,
  PreparedResource,
} from "../../runtime/types";
import type { Workspace } from "../workspace/state";

export interface ScreenSlot {
  target: OledTarget;
  baseline: OledBaseline | null;
  revision: number;
  dirty: boolean;
  resource?: PreparedResource;
  filename?: string;
  thumbnail?: string;
}
export interface ScreenDraft {
  counter: number;
  slots: Record<string, ScreenSlot>;
}
export type ScreenRequest = OledEditRequest;
export interface ScreenTask {
  request: ScreenRequest;
  submitted: Record<
    string,
    { revision: number; resource: PreparedResource; filename: string }
  >;
  createdAt: string;
  status: string;
  message: string | null;
  receipts: NonNullable<Operation["oledReceipts"]>;
  conflict?: Operation["oledConflict"];
  verified?: boolean;
}
export const screenStates = ["working", "waiting", "done"] as const;
export function slotId(target: OledTarget): string {
  return String(
    target.kind === "modeDefault"
      ? target.mode * 4
      : target.kind === "multiState"
        ? 16 + screenStates.indexOf(target.state)
        : target.mode * 4 + 1 + screenStates.indexOf(target.state),
  );
}
export function screenTargets(mode: number, multi: boolean): OledTarget[] {
  return screenStates.map((state) =>
    multi ? { kind: "multiState", state } : { kind: "modeState", mode, state },
  );
}
export function scopeTargets(mode: number, multi: boolean): OledTarget[] {
  return multi
    ? screenTargets(mode, multi)
    : [{ kind: "modeDefault", mode }, ...screenTargets(mode, multi)];
}
export function sameEntry(a: OledEntry, b: OledEntry): boolean {
  return (
    slotId(a.target) === slotId(b.target) &&
    a.valid === b.valid &&
    a.writeState === b.writeState &&
    a.frameCount === b.frameCount &&
    a.byteLength === b.byteLength &&
    a.crc32 === b.crc32 &&
    a.maxFrames === b.maxFrames
  );
}
export function sameBaseline(a: OledBaseline, b: OledBaseline): boolean {
  return a.profile === b.profile && sameEntry(a.entry, b.entry);
}
export function resourceMatches(
  entry: OledEntry,
  resource?: PreparedResource,
): boolean {
  return (
    !!resource &&
    entry.valid &&
    entry.writeState === "valid" &&
    entry.frameCount === resource.frameCount &&
    entry.byteLength === resource.byteLength &&
    entry.crc32 === resource.crc32
  );
}
export function observedSlot(
  document: OledDocument,
  target: OledTarget,
): OledBaseline {
  const entry = document.entries.find(
    (e) => slotId(e.target) === slotId(target),
  );
  if (
    !entry ||
    entry.writeState === "writing" ||
    (!entry.valid && !["empty", "invalid"].includes(entry.writeState))
  )
    throw new Error("此画面尚未读回或存在未结束的传输，请刷新键盘状态。");
  return { profile: document.profile, entry: structuredClone(entry) };
}
export function beginScreen(
  workspace: Workspace,
  deviceId: string,
  document: OledDocument,
  targets: OledTarget[],
): Workspace {
  const draft = workspace.screenDrafts[deviceId] ?? { counter: 0, slots: {} };
  const slots = { ...draft.slots };
  for (const target of targets) {
    const id = slotId(target),
      old = slots[id];
    if (old?.dirty) continue;
    const baseline = observedSlot(document, target);
    const keep =
      old?.baseline?.profile === baseline.profile &&
      resourceMatches(baseline.entry, old?.resource);
    slots[id] = {
      target,
      baseline,
      dirty: false,
      revision: old?.revision ?? 0,
      ...(keep
        ? {
            resource: old.resource,
            filename: old.filename,
            thumbnail: old.thumbnail,
          }
        : {}),
    };
  }
  return {
    ...workspace,
    screenDrafts: {
      ...workspace.screenDrafts,
      [deviceId]: { ...draft, slots },
    },
  };
}
// Clear local artwork only. The "done" artwork also owns its derived mode default.
export function clearScreenResource(
  workspace: Workspace,
  deviceId: string,
  target: OledTarget,
): Workspace {
  const draft = workspace.screenDrafts[deviceId];
  if (!draft) return workspace;
  const slots = { ...draft.slots };
  let counter = draft.counter;
  const targets: OledTarget[] = [target];
  if (target.kind === "modeState" && target.state === "done")
    targets.push({ kind: "modeDefault", mode: target.mode });
  for (const item of targets) {
    const id = slotId(item);
    const old = slots[id];
    if (old)
      slots[id] = {
        target: item,
        baseline: old.baseline,
        revision: ++counter,
        dirty: false,
      };
  }
  return {
    ...workspace,
    screenDrafts: { ...workspace.screenDrafts, [deviceId]: { counter, slots } },
  };
}
export function setScreenResources(
  workspace: Workspace,
  deviceId: string,
  values: {
    target: OledTarget;
    resource: PreparedResource;
    filename: string;
    thumbnail?: string;
  }[],
): Workspace {
  const draft = workspace.screenDrafts[deviceId];
  if (!draft || values.some((v) => !draft.slots[slotId(v.target)]?.baseline))
    throw new Error("请先读取当前画面并进入修改。");
  const slots = { ...draft.slots };
  let counter = draft.counter;
  for (const value of values) {
    const id = slotId(value.target);
    slots[id] = { ...slots[id], ...value, revision: ++counter, dirty: true };
  }
  return {
    ...workspace,
    screenDrafts: { ...workspace.screenDrafts, [deviceId]: { counter, slots } },
  };
}
export class ScreenChanged extends Error {
  constructor(public current: OledBaseline[]) {
    super("键盘画面已变化，请核对后选择保留哪一份。");
  }
}
export function prepareScreen(
  workspace: Workspace,
  deviceId: string,
  document: OledDocument,
  baseToken: string,
  targets: OledTarget[],
  reviewed: OledBaseline[] = [],
): ScreenTask {
  const slots = workspace.screenDrafts[deviceId]?.slots ?? {};
  const items: ScreenRequest["items"] = [],
    submitted: ScreenTask["submitted"] = {},
    conflicts: OledBaseline[] = [];
  for (const target of targets) {
    const id = slotId(target),
      slot = slots[id];
    if (!slot?.dirty || !slot.resource) continue;
    const current = observedSlot(document, target);
    const baseline =
      reviewed.find((b) => slotId(b.entry.target) === id) ?? slot.baseline;
    if (!baseline || !sameBaseline(baseline, current)) conflicts.push(current);
    if (slot.resource.frameCount > current.entry.maxFrames)
      throw new Error("素材帧数超过此画面上限。");
    items.push({
      target,
      resourceId: slot.resource.resourceId,
      baseline: baseline ?? current,
    });
    submitted[id] = {
      revision: slot.revision,
      resource: slot.resource,
      filename: slot.filename ?? "画面",
    };
  }
  if (conflicts.length) throw new ScreenChanged(conflicts);
  if (!items.length) throw new Error("当前范围没有待写入的画面。");
  return {
    request: { operationId: crypto.randomUUID(), deviceId, baseToken, items },
    submitted,
    createdAt: new Date().toISOString(),
    status: "pending",
    message: null,
    receipts: [],
  };
}
export function adoptScreen(
  workspace: Workspace,
  deviceId: string,
  baselines: OledBaseline[],
): Workspace {
  const draft = workspace.screenDrafts[deviceId];
  if (!draft) return workspace;
  const slots = { ...draft.slots };
  let counter = draft.counter;
  for (const baseline of baselines) {
    const target = baseline.entry.target,
      id = slotId(target),
      old = slots[id];
    const keep = resourceMatches(baseline.entry, old?.resource);
    slots[id] = {
      target,
      baseline,
      revision: ++counter,
      dirty: false,
      ...(keep
        ? {
            resource: old.resource,
            filename: old.filename,
            thumbnail: old.thumbnail,
          }
        : {}),
    };
  }
  return {
    ...workspace,
    screenDrafts: { ...workspace.screenDrafts, [deviceId]: { counter, slots } },
  };
}
export const unsettledScreen = (task: ScreenTask) =>
  ["pending", "accepted", "running", "uncertain", "paused"].includes(
    task.status,
  );
export function markScreen(
  workspace: Workspace,
  id: string,
  status: string,
  message: string | null = null,
): Workspace {
  const task = workspace.screenTasks.find((t) => t.request.operationId === id);
  if (
    !task ||
    ["completed", "failed", "rejected"].includes(task.status) ||
    (status === "accepted" && task.status !== "pending") ||
    (task.status === status && task.message === message)
  )
    return workspace;
  return {
    ...workspace,
    screenTasks: workspace.screenTasks.map((t) =>
      t === task ? { ...t, status, message } : t,
    ),
  };
}
export function reconcileScreen(
  workspace: Workspace,
  operation: Operation,
): Workspace {
  const task = workspace.screenTasks.find(
    (t) =>
      t.request.operationId === operation.operationId &&
      t.request.deviceId === operation.deviceId,
  );
  if (!task || (task.verified && operation.status !== "completed"))
    return workspace;
  const draft = workspace.screenDrafts[operation.deviceId];
  const slots = { ...draft?.slots };
  const receipts = [...task.receipts];
  for (const receipt of operation.oledReceipts ?? []) {
    const id = slotId(receipt.baseline.entry.target);
    const item = task.request.items.find((i) => slotId(i.target) === id),
      value = task.submitted[id];
    const conflict = operation.oledConflict?.current.find(
      (b) => slotId(b.entry.target) === id,
    );
    if (
      !item ||
      !value ||
      receipt.resourceId !== item.resourceId ||
      receipt.baseline.profile !== item.baseline.profile ||
      receipt.baseline.entry.maxFrames !== item.baseline.entry.maxFrames ||
      !resourceMatches(receipt.baseline.entry, value.resource) ||
      (conflict && !sameBaseline(conflict, receipt.baseline))
    )
      continue;
    const previous = receipts.findIndex(
      (r) => slotId(r.baseline.entry.target) === id,
    );
    if (previous >= 0) receipts[previous] = receipt;
    else receipts.push(receipt);
    const slot = slots[id];
    if (
      slot?.dirty &&
      slot.revision === value.revision &&
      slot.resource?.resourceId === item.resourceId
    )
      slots[id] = { ...slot, dirty: false, baseline: receipt.baseline };
  }
  const next = {
    ...task,
    status: operation.status,
    message: operation.errorCode,
    conflict: operation.oledConflict,
    receipts,
    verified:
      operation.status === "completed" &&
      operation.effect === "complete" &&
      receipts.length === task.request.items.length &&
      !operation.oledConflict,
  };
  if (
    JSON.stringify(next) === JSON.stringify(task) &&
    JSON.stringify(slots) === JSON.stringify(draft?.slots ?? {})
  )
    return workspace;
  return {
    ...workspace,
    screenTasks: workspace.screenTasks.map((t) => (t === task ? next : t)),
    screenDrafts: draft
      ? { ...workspace.screenDrafts, [operation.deviceId]: { ...draft, slots } }
      : workspace.screenDrafts,
  };
}
