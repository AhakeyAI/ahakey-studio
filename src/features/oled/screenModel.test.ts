import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../keymap/model";
import type {
  OledDocument,
  Operation,
  PreparedResource,
} from "../../runtime/types";
import {
  adoptScreen,
  beginScreen,
  prepareScreen,
  reconcileScreen,
  scopeTargets,
  ScreenChanged,
  setScreenResources,
  slotId,
} from "./screenModel";
const scope = scopeTargets(2, false);
const document: OledDocument = {
  profile: "cp2",
  width: 160,
  height: 80,
  intervalMs: 100,
  entries: scope.map((target) => ({
    target,
    valid: false,
    writeState: "empty",
    frameCount: 0,
    byteLength: 0,
    crc32: 0,
    maxFrames: target.kind === "modeDefault" ? 8 : 12,
  })),
};
const resource: PreparedResource = {
  resourceId: "a".repeat(64),
  width: 160,
  height: 80,
  intervalMs: 100,
  frameCount: 1,
  byteLength: 28672,
  crc32: 123,
};
function setup() {
  let workspace = beginScreen(emptyWorkspace(), "device-a", document, scope);
  workspace = setScreenResources(
    workspace,
    "device-a",
    scope
      .slice(1)
      .map((target) => ({
        target,
        resource,
        filename: `${slotId(target)}.png`,
      })),
  );
  const task = prepareScreen(workspace, "device-a", document, "base", scope);
  workspace = { ...workspace, screenTasks: [task] };
  const receipt = (index: number) => ({
    resourceId: resource.resourceId,
    baseline: {
      profile: document.profile,
      entry: {
        ...document.entries[index],
        valid: true,
        writeState: "valid",
        frameCount: 1,
        byteLength: 28672,
        crc32: 123,
      },
    },
  });
  const operation: Operation = {
    operationId: task.request.operationId,
    deviceId: "device-a",
    status: "running",
    progress: 0.5,
    effect: "partial",
    errorCode: null,
    oledReceipts: [receipt(1)],
  };
  return { workspace, task, receipt, operation };
}
describe("screen proposals and receipts", () => {
  it("freezes dirty slot baselines across refresh, reload, device and scope changes", () => {
    const { workspace } = setup();
    const changed = structuredClone(document);
    changed.entries[1].writeState = "invalid";
    const refreshed = beginScreen(
      JSON.parse(JSON.stringify(workspace)),
      "device-a",
      changed,
      scope,
    );
    expect(refreshed.screenDrafts["device-a"].slots["9"].baseline).toEqual({
      profile: "cp2",
      entry: document.entries[1],
    });
    const other = beginScreen(refreshed, "device-b", changed, scope);
    expect(other.screenDrafts["device-b"].slots["9"].dirty).toBe(false);
    expect(other.screenDrafts["device-a"].slots["9"].dirty).toBe(true);
    expect(() =>
      prepareScreen(other, "device-a", changed, "base", scope),
    ).toThrow(ScreenChanged);
  });
  it("partial receipt clears only matching slot and revision, including after reload", () => {
    const { workspace, operation, receipt } = setup();
    const result = reconcileScreen(
      JSON.parse(JSON.stringify(workspace)),
      operation,
    );
    expect(result.screenDrafts["device-a"].slots["9"].dirty).toBe(false);
    expect(result.screenDrafts["device-a"].slots["10"].dirty).toBe(true);
    const edited = setScreenResources(result, "device-a", [
      { target: scope[1], resource, filename: "new.png" },
    ]);
    const completed = reconcileScreen(edited, {
      ...operation,
      status: "completed",
      effect: "complete",
      oledReceipts: [receipt(1), receipt(2), receipt(3)],
    });
    expect(completed.screenTasks[0].verified).toBe(true);
    expect(completed.screenDrafts["device-a"].slots["9"].dirty).toBe(true);
    expect(completed.screenDrafts["device-a"].slots["10"].dirty).toBe(false);
  });
  it("completed status without receipts cannot clear drafts or claim verification", () => {
    const { workspace, operation } = setup();
    const result = reconcileScreen(workspace, {
      ...operation,
      status: "completed",
      effect: "complete",
      oledReceipts: [],
    });
    expect(result.screenTasks[0].verified).toBe(false);
    expect(result.screenDrafts["device-a"].slots["9"].dirty).toBe(true);
  });
  it("rejects wrong operation, device, resource, metadata or profile receipts", () => {
    const { workspace, operation, receipt } = setup();
    const bad = receipt(1);
    const variants: Operation[] = [
      { ...operation, deviceId: "device-b" },
      { ...operation, operationId: "other" },
      { ...operation, oledReceipts: [{ ...bad, resourceId: "b".repeat(64) }] },
      {
        ...operation,
        oledReceipts: [
          { ...bad, baseline: { ...bad.baseline, profile: "other" } },
        ],
      },
      {
        ...operation,
        oledReceipts: [
          {
            ...bad,
            baseline: {
              ...bad.baseline,
              entry: { ...bad.baseline.entry, crc32: 321 },
            },
          },
        ],
      },
    ];
    for (const op of variants)
      expect(
        reconcileScreen(workspace, op).screenDrafts["device-a"].slots["9"]
          .dirty,
      ).toBe(true);
  });
  it("reviewed overwrite is rechecked and adoption does not write another slot", () => {
    const { workspace } = setup();
    const changed = structuredClone(document);
    changed.entries[1].writeState = "invalid";
    const reviewed = { profile: "cp2", entry: changed.entries[1] };
    expect(
      prepareScreen(workspace, "device-a", changed, "fresh", scope, [reviewed])
        .request.items[0].baseline,
    ).toEqual(reviewed);
    expect(() =>
      prepareScreen(workspace, "device-a", document, "fresh", scope, [
        reviewed,
      ]),
    ).toThrow(ScreenChanged);
    const adopted = adoptScreen(workspace, "device-a", [reviewed]);
    expect(adopted.screenDrafts["device-a"].slots["9"].dirty).toBe(false);
    expect(adopted.screenDrafts["device-a"].slots["10"].dirty).toBe(true);
    expect(adopted.screenTasks).toEqual(workspace.screenTasks);
  });
  it("a changed previously confirmed target is not cleared by an older receipt", () => {
    const { workspace, operation, receipt } = setup();
    const changed = receipt(1).baseline;
    changed.entry.crc32 = 44;
    const result = reconcileScreen(workspace, {
      ...operation,
      status: "failed",
      oledConflict: { current: [changed] },
    });
    expect(result.screenDrafts["device-a"].slots["9"].dirty).toBe(true);
    expect(result.screenTasks[0].receipts).toHaveLength(0);
  });
});
