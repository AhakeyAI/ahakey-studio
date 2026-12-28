import type { SettingsDraft, SettingsTask } from "../settings/model";
import type { OledTask, OledDraft } from "../../runtime/types";
import {
  editDescription,
  type DeviceDraft,
  type LocalTask,
} from "../keymap/model";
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

// Accept older v1 workspaces, which predate one or more editors.
export function restoreWorkspace(raw: string): Workspace {
  const data = JSON.parse(raw);
  if (data?.version !== 1 || !data.devices || !Array.isArray(data.tasks))
    throw new Error("unsupported workspace");
  const defaults = emptyWorkspace();
  for (const [field, initial] of Object.entries(defaults)) {
    if (field === "version") continue;
    const value = data[field] ?? initial;
    if (
      typeof value !== "object" ||
      Array.isArray(value) !== Array.isArray(initial)
    )
      throw new Error("invalid workspace field " + field);
    data[field] = value;
  }
  return migrateDescriptions(data);
}
