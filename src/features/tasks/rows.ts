import type { Operation } from "../../runtime/types";
import type { Workspace } from "../workspace/state";

type Identity = Pick<Operation, "operationId" | "deviceId">;
export type TaskRowData = Identity & {
  operation?: Operation;
  keymap?: Workspace["tasks"][number];
  oled?: Workspace["oledTasks"][number];
  screen?: Workspace["screenTasks"][number];
  settings?: Workspace["settingsTasks"][number];
  lever?: Workspace["leverTasks"][number];
  conflict?: boolean;
};

export function taskKey({ deviceId, operationId }: Identity) {
  return JSON.stringify([deviceId, operationId]);
}

// Local history survives a switch of Runtime. The same operation ID on another
// keyboard must not claim the local draft or expose controls for that draft.
export function taskRows(workspace: Workspace, operations: Operation[]) {
  const local = new Map<string, TaskRowData>();
  const ids = new Set<string>();
  function add(
    { operationId, deviceId }: Identity,
    detail: Partial<TaskRowData>,
  ) {
    const row = { operationId, deviceId, ...detail };
    local.set(taskKey(row), row);
    ids.add(operationId);
  }
  for (const keymap of workspace.tasks) add(keymap.request, { keymap });
  for (const oled of workspace.oledTasks) add(oled.request, { oled });
  for (const screen of workspace.screenTasks) add(screen.request, { screen });
  for (const settings of workspace.settingsTasks)
    add(settings.request, { settings });
  for (const lever of workspace.leverTasks) add(lever.request, { lever });

  const remote = operations.map((operation): TaskRowData => {
    const { operationId, deviceId } = operation;
    const key = taskKey(operation);
    const details = local.get(key);
    local.delete(key);
    return {
      operationId,
      deviceId,
      operation,
      ...details,
      conflict: !details && ids.has(operationId),
    };
  });
  return [...local.values(), ...remote];
}
