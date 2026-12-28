import type {
  Action,
  Device,
  LeverEdit,
  LeverPosition,
  MacroStep,
  Modifier,
  Operation,
} from "../../runtime/types";
import type { Workspace } from "../workspace/state";
import { actionLabel } from "../keymap/ActionEditor";
export interface LeverDraft {
  positions: LeverPosition[];
  baseline: LeverPosition[];
  edited: boolean[];
  revision: number;
  dirty: boolean;
}
export interface LeverTask {
  request: LeverEdit;
  revision: number;
  status: string;
  message: string | null;
  reconciled: boolean;
  verified?: boolean;
  wrote?: boolean;
  conflict?: Operation["leverConflict"];
  createdAt: string;
}
export const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const modifiers: Modifier[] = ["control", "shift", "alt", "gui"];
const modifierCodes = [224, 225, 226, 227];
export function encodeAction(action: Action): number[] {
  if (action.type === "consumer")
    throw new Error("系统听写只能配置在 Voice 键。");
  if (action.type === "disabled") return [];
  if (action.type === "shortcut") {
    const keys = [
      ...action.modifiers.map((m) => modifierCodes[modifiers.indexOf(m)]),
      ...(action.keyCode ? [action.keyCode] : []),
    ];
    return [0x73, keys.length, ...keys];
  }
  const payload = action.steps.flatMap((s) =>
    s.type === "keyDown"
      ? [1, s.keyCode]
      : s.type === "keyUp"
        ? [2, s.keyCode]
        : s.type === "delay"
          ? [3, s.delayMs / 3]
          : s.type === "releaseAll"
            ? [4, 0]
            : [0, 0],
  );
  return [0x74, payload.length, ...payload];
}
export function decodeAction(bytes: number[]): Action | null {
  if (bytes.length < 2 || bytes[1] !== bytes.length - 2) return null;
  if (bytes[0] === 0x73) {
    const keys = bytes.slice(2);
    const mods = modifiers.filter((_, i) => keys.includes(modifierCodes[i]));
    const ordinary = keys.filter((k) => !modifierCodes.includes(k));
    if (ordinary.length > 1) return null;
    const action: Action = {
      type: "shortcut",
      modifiers: mods,
      keyCode: ordinary[0] ?? 0,
    };
    return same(encodeAction(action), bytes) ? action : null;
  }
  if (bytes[0] !== 0x74 || bytes[1] % 2 !== 0) return null;
  const steps: MacroStep[] = [];
  for (let i = 2; i < bytes.length; i += 2) {
    const p = bytes[i + 1];
    switch (bytes[i]) {
      case 0:
        if (p !== 0) return null;
        steps.push({ type: "noOp" });
        break;
      case 1:
        steps.push({ type: "keyDown", keyCode: p });
        break;
      case 2:
        steps.push({ type: "keyUp", keyCode: p });
        break;
      case 3:
        steps.push({ type: "delay", delayMs: p * 3 });
        break;
      case 4:
        if (p !== 0) return null;
        steps.push({ type: "releaseAll" });
        break;
      default:
        return null;
    }
  }
  return { type: "macro", steps };
}
export function positionLabel(p: LeverPosition): string {
  if (p.bindType === 3) {
    const action = decodeAction(p.action);
    return action ? actionLabel(action) : "无法完整表示的动作（保留原值）";
  }
  return ["自动批准", "手动批准", "不执行"][p.bindType] ?? "未知绑定";
}
export function validatePositions(positions: LeverPosition[]): string | null {
  if (positions.length !== 2) return "需要读取两档绑定。";
  if (positions.reduce((n, p) => n + p.action.length, 0) > 52)
    return "两档动作合计最多 52 字节，请缩短宏。";
  const key = (k: number) => (k >= 4 && k <= 164) || (k >= 224 && k <= 231);
  for (const p of positions) {
    if (p.bindType >= 0 && p.bindType <= 2 && p.action.length === 0) continue;
    const b = p.action;
    if (
      p.bindType !== 3 ||
      b.length < 3 ||
      b.length > 52 ||
      b.some((n) => !Number.isInteger(n) || n < 0 || n > 255) ||
      b[1] !== b.length - 2
    )
      return "请设置有效快捷键或宏。";
    if (b[0] === 0x73) {
      const keys = b.slice(2);
      if (
        keys.length > 6 ||
        new Set(keys).size !== keys.length ||
        keys.some((k) => !key(k))
      )
        return "快捷键最多 6 个有效键，不能重复。";
      continue;
    }
    if (b[0] !== 0x74 || b[1] % 2) return "宏数据无效，请重新创建。";
    const held = new Set<number>();
    for (let i = 2; i < b.length; i += 2) {
      const param = b[i + 1];
      switch (b[i]) {
        case 0:
          if (param !== 0) return "空步骤参数无效。";
          break;
        case 1:
          if (!key(param) || held.has(param)) return "宏的按下步骤无效或重复。";
          held.add(param);
          break;
        case 2:
          if (!held.delete(param)) return "宏中松开的按键尚未按下。";
          break;
        case 3:
          break;
        case 4:
          if (param !== 0) return "释放全部参数无效。";
          held.clear();
          break;
        default:
          return "宏包含未知步骤。";
      }
    }
    if (held.size) return "宏结束前必须松开所有按键。";
  }
  return null;
}
export function observed(device: Device | undefined): LeverPosition[] | null {
  return device?.connectionState === "ready" &&
    device.information?.lever?.source === "readback"
    ? device.information.lever.positions
    : null;
}
export function beginDraft(
  w: Workspace,
  id: string,
  positions: LeverPosition[],
): Workspace {
  const old = w.leverDrafts[id];
  if (old?.dirty) return w;
  return {
    ...w,
    leverDrafts: {
      ...w.leverDrafts,
      [id]: {
        positions: structuredClone(positions),
        baseline: structuredClone(positions),
        edited: [false, false],
        revision: (old?.revision ?? 0) + 1,
        dirty: false,
      },
    },
  };
}
export function changePosition(
  w: Workspace,
  id: string,
  index: number,
  value: LeverPosition,
): Workspace {
  const d = w.leverDrafts[id];
  if (!d) return w;
  const positions = structuredClone(d.positions),
    edited = [...d.edited];
  positions[index] = value;
  edited[index] = true;
  if (value.bindType === 3 && !edited[1 - index])
    positions[1 - index] = { bindType: 2, action: [] };
  return {
    ...w,
    leverDrafts: {
      ...w.leverDrafts,
      [id]: {
        ...d,
        positions,
        edited,
        revision: d.revision + 1,
        dirty: !same(positions, d.baseline),
      },
    },
  };
}
export function adopt(
  w: Workspace,
  id: string,
  positions: LeverPosition[],
): Workspace {
  const d = w.leverDrafts[id];
  return {
    ...w,
    leverDrafts: {
      ...w.leverDrafts,
      [id]: {
        positions: structuredClone(positions),
        baseline: structuredClone(positions),
        edited: [false, false],
        revision: (d?.revision ?? 0) + 1,
        dirty: false,
      },
    },
  };
}
export function markLever(
  w: Workspace,
  id: string,
  status: string,
  message: string | null = null,
): Workspace {
  const task = w.leverTasks.find((t) => t.request.operationId === id);
  if (
    !task ||
    task.reconciled ||
    (task.status === status && task.message === message) ||
    (task.status === "running" && status === "accepted")
  )
    return w;
  return {
    ...w,
    leverTasks: w.leverTasks.map((t) =>
      t === task ? { ...t, status, message } : t,
    ),
  };
}
export function reconcileLever(w: Workspace, op: Operation): Workspace {
  const task = w.leverTasks.find(
    (t) => t.request.operationId === op.operationId,
  );
  if (!task || task.reconciled || task.request.deviceId !== op.deviceId)
    return w;
  const next = markLever(w, op.operationId, op.status, op.errorCode);
  if (!["completed", "failed", "cancelled"].includes(op.status)) return next;
  const verified =
    op.status === "completed" &&
    op.leverReceipt?.connectionId === task.request.connectionId &&
    same(op.leverReceipt?.positions, task.request.positions);
  const d = w.leverDrafts[op.deviceId];
  return {
    ...next,
    leverTasks: next.leverTasks.map((t) =>
      t.request.operationId === op.operationId
        ? {
            ...t,
            reconciled: true,
            verified,
            wrote: op.leverReceipt?.wrote,
            conflict: op.leverConflict,
          }
        : t,
    ),
    leverDrafts:
      verified &&
      d?.revision === task.revision &&
      same(d.positions, task.request.positions)
        ? {
            ...w.leverDrafts,
            [op.deviceId]: {
              ...d,
              dirty: false,
              baseline: structuredClone(task.request.positions),
              edited: [false, false],
            },
          }
        : w.leverDrafts,
  };
}
export const unsettledLever = (t: LeverTask) =>
  ["pending", "accepted", "running", "uncertain"].includes(t.status);
