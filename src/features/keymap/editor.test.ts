import {
  emptyWorkspace,
  migrateDescriptions,
  restoreWorkspace,
} from "../workspace/state";
import { expect, it } from "vitest";
import {
  editAction,
  editDescription,
  prepareTask,
  refreshDevice,
  reconcileTask,
  retainTask,
  adoptKey,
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
it("uses frozen key baselines for adoption and scoped writes through ACK and readback", () => {
  const edited = editAction(state(), "x1", 0, 0, action(5));

  let draft = refreshDevice(edited, changed, "later");
  draft = JSON.parse(JSON.stringify(draft));
  expect(draft.devices.x1.keys["0:0"].baseline).toEqual({
    action: action(4),
    description: "Voice",
  });
  expect(() => prepareTask(draft, changed, 0, "op", "now", 0)).toThrow(
    "键盘当前值已变化",
  );

  {
    const draft = refreshDevice(state(), changed, "later", "0:0");
    expect(draft.devices.x1.keys["0:0"].baseline?.description).toBe("Voice");
    const edited = editDescription(draft, "x1", 0, 0, "Speak");
    expect(() => prepareTask(edited, changed, 0, "op", "now", 0)).toThrow(
      "键盘当前值已变化",
    );
  }

  {
    let draft = edited;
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
  }

  {
    let draft = editDescription(edited, "x1", 0, 0, "Speak");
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
  }

  {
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
  }
});

it("migrates legacy descriptions without granting an editing baseline", () => {
  const draft = editAction(emptyWorkspace(), "x1", 0, 0, action(5));
  expect(() => prepareTask(draft, document, 0, "op", "now", 0)).toThrow(
    "键盘当前值已变化",
  );

  const original = emptyWorkspace();
  original.settingsDrafts.x1 = {
    counter: 2,
    history: [],
    fields: {
      brightness: { value: 57, revision: 1, dirty: true },
      "description:0:1": { value: "Approve", revision: 2, dirty: true },
    },
  };
  const old = JSON.stringify({
    version: 1,
    devices: {},
    tasks: [],
    settingsDrafts: original.settingsDrafts,
  });
  const next = restoreWorkspace(old);
  expect(next).toEqual(migrateDescriptions(original));
  expect(() =>
    restoreWorkspace('{"version":1,"devices":{},"tasks":[],"leverTasks":{}}'),
  ).toThrow();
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
