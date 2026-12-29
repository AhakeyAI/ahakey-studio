import type { Workspace } from "./state";
import type { Operation } from "../../runtime/types";
import { markTask, reconcileTask, unsettledTask } from "../keymap/model";
import { markLever, reconcileLever, unsettledLever } from "../lever/model";
import { markOled, reconcileOled, unsettledOled } from "../oled/model";
import {
  markScreen,
  reconcileScreen,
  unsettledScreen,
} from "../oled/screenModel";
import {
  markSettings,
  reconcileSettings,
  unsettledSettings,
} from "../settings/model";

// Each editor owns receipt validation, revision checks and terminal status rules.
// Snapshot updates and explicit lookups must pass through the same set of editors.
const editors = [
  {
    reconcile: reconcileTask,
    mark: markTask,
    pending: (w: Workspace) => w.tasks.filter(unsettledTask),
  },
  {
    reconcile: reconcileOled,
    mark: markOled,
    pending: (w: Workspace) => w.oledTasks.filter(unsettledOled),
  },
  {
    reconcile: reconcileScreen,
    mark: markScreen,
    pending: (w: Workspace) => w.screenTasks.filter(unsettledScreen),
  },
  {
    reconcile: reconcileSettings,
    mark: markSettings,
    pending: (w: Workspace) => w.settingsTasks.filter(unsettledSettings),
  },
  {
    reconcile: reconcileLever,
    mark: markLever,
    pending: (w: Workspace) => w.leverTasks.filter(unsettledLever),
  },
];

export function reconcileOperation(workspace: Workspace, operation: Operation) {
  return editors.reduce(
    (state, editor) => editor.reconcile(state, operation),
    workspace,
  );
}

export function pendingTask(workspace: Workspace, id: string) {
  for (const editor of editors) {
    const task = editor
      .pending(workspace)
      .find((t) => t.request.operationId === id);
    if (task) return task;
  }
}

export function markSubmission(
  workspace: Workspace,
  id: string,
  status: "accepted" | "uncertain" | "rejected",
  message: string | null = null,
) {
  return editors.reduce(
    (state, editor) => editor.mark(state, id, status, message),
    workspace,
  );
}

export function markUncertain(
  workspace: Workspace,
  id: string,
  message: string,
) {
  return markSubmission(workspace, id, "uncertain", message);
}

export function recoveryIds(workspace: Workspace, operations: Operation[]) {
  const known = new Set(operations.map((o) => o.operationId));
  const missing = new Set<string>();
  for (const editor of editors) {
    for (const { request } of editor.pending(workspace)) {
      if (!known.has(request.operationId)) missing.add(request.operationId);
    }
  }
  return missing;
}
