import { expect, it } from "vitest";
import {
  editAction,
  editDescription,
  emptyWorkspace,
  prepareTask,
  refreshDevice,
  reconcileTask,
  retainTask,
  adoptKey,
  migrateDescriptions,
} from "./model";
import type { ConfigurationDocument, Operation } from "../../runtime/types";
const action = (keyCode: number) => ({
  type: "shortcut" as const,
  modifiers: [],
  keyCode,
});
const document: ConfigurationDocument = {
  deviceId: "x1",
  baseToken: "a",
  configuration: null,
  readback: {
    modes: [
      {
        mode: 0,
        keys: [
          { role: "voice", action: action(4), description: "Voice" },
          { role: "approve", action: action(6), description: "Accept" },
        ],
      },
    ],
  },
};
const changed = structuredClone(document);
changed.baseToken = "b";
changed.readback!.modes[0].keys[0].description = "External";
const state = () => refreshDevice(emptyWorkspace(), document, "now");
it("keeps the original editing baseline across refresh and reload", () => {
  let draft = editAction(state(), "x1", 0, 0, action(5));
  draft = refreshDevice(draft, changed, "later");
  draft = JSON.parse(JSON.stringify(draft));
  expect(draft.devices.x1.keys["0:0"].baseline).toEqual({
    action: action(4),
    description: "Voice",
  });
  expect(() => prepareTask(draft, changed, 0, "op", "now", 0)).toThrow(
    "键盘当前值已变化",
  );
});
it("submits one key's action and description with its editing baseline", () => {
  let draft = editDescription(
    editAction(state(), "x1", 0, 0, action(5)),
    "x1",
    0,
    0,
    "Speak",
  );
  draft = editDescription(draft, "x1", 0, 1, "Other draft");
  const task = prepareTask(draft, document, 0, "op", "now", 0);
  expect(task.request.keys).toEqual([
    {
      index: 0,
      action: action(5),
      description: "Speak",
      baseline: { kind: "observed", action: action(4), description: "Voice" },
    },
  ]);
  expect(draft.devices.x1.keys["0:1"].dirty).toBe(true);
});
it("adopts just the selected hardware key without sending a write", () => {
  let draft = editAction(state(), "x1", 0, 0, action(5));
  draft = editAction(draft, "x1", 0, 1, action(7));
  const adopted = adoptKey(draft, "x1", 0, 0, {
    action: action(4),
    description: "External",
  });
  expect(adopted.devices.x1.keys["0:0"]).toMatchObject({
    dirty: false,
    description: "External",
  });
  expect(adopted.devices.x1.keys["0:1"].dirty).toBe(true);
  expect(adopted.tasks).toEqual([]);
});
it("requires review for a legacy draft with no editing baseline", () => {
  const draft = editAction(emptyWorkspace(), "x1", 0, 0, action(5));
  expect(() => prepareTask(draft, document, 0, "op", "now", 0)).toThrow(
    "键盘当前值已变化",
  );
});
it("keeps an ACK-only result distinct from a verified hardware value", () => {
  const draft = editDescription(state(), "x1", 0, 0, "Speak");
  const task = prepareTask(draft, document, 0, "op", "now", 0);
  const op: Operation = {
    operationId: "op",
    deviceId: "x1",
    status: "completed",
    progress: 1,
    effect: "complete",
    errorCode: null,
    configurationProgress: {
      fieldsTotal: 2,
      fieldsAcknowledged: 2,
      fieldsVerified: 0,
      saveAcknowledged: true,
      phase: "complete",
    },
  };
  const next = reconcileTask(retainTask(draft, task), op);
  expect(next.devices.x1.keys["0:0"].dirty).toBe(true);
  expect(next.tasks[0].verification).toBe("acknowledged");
});

it("freezes a clean key at the start of editing while other observed keys may refresh", () => {
  const draft = refreshDevice(state(), changed, "later", "0:0");
  expect(draft.devices.x1.keys["0:0"].baseline?.description).toBe("Voice");
  const edited = editDescription(draft, "x1", 0, 0, "Speak");
  expect(() => prepareTask(edited, changed, 0, "op", "now", 0)).toThrow(
    "键盘当前值已变化",
  );
});
it("migrates old description drafts once and preserves their unknown baseline and brightness", () => {
  const original = emptyWorkspace();
  original.settingsDrafts.x1 = {
    counter: 2,
    history: [],
    fields: {
      brightness: { value: 57, revision: 1, dirty: true },
      "description:0:1": { value: "Approve", revision: 2, dirty: true },
    },
  };
  const next = migrateDescriptions(original);
  expect(next.devices.x1.keys["0:1"]).toMatchObject({
    action: null,
    description: "Approve",
    dirty: true,
  });
  expect(next.devices.x1.keys["0:1"].baseline).toBeUndefined();
  expect(next.settingsDrafts.x1.fields.brightness).toEqual(
    original.settingsDrafts.x1.fields.brightness,
  );
  expect(next.settingsDrafts.x1.fields["description:0:1"].value).toBe(
    "Approve",
  );
  expect(migrateDescriptions(next)).toBe(next);
});
