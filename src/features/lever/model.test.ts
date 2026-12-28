import {
  markUncertain,
  recoveryIds,
  reconcileOperation,
} from "../workspace/operations";
import { describe, it, expect } from "vitest";
import { emptyWorkspace } from "../workspace/state";
import {
  beginDraft,
  changePosition,
  reconcileLever,
  encodeAction,
  decodeAction,
  validatePositions,
} from "./model";
import { hidCode } from "./ShortcutRecorder";
import type { Operation } from "../../runtime/types";
const original = [
  { bindType: 0, action: [] },
  { bindType: 1, action: [] },
];
describe("native lever drafts", () => {
  it("validates both lever positions and commits only matching draft revisions", () => {
    let w = beginDraft(emptyWorkspace(), "a", original);
    w = changePosition(w, "a", 0, { bindType: 3, action: [0x73, 1, 4] });
    expect(w.leverDrafts.a.positions[1].bindType).toBe(2);
    w = beginDraft(emptyWorkspace(), "a", original);
    w = changePosition(w, "a", 1, { bindType: 0, action: [] });
    w = changePosition(w, "a", 0, { bindType: 3, action: [0x73, 1, 4] });
    expect(w.leverDrafts.a.positions[1].bindType).toBe(0);
    expect(w.leverDrafts.a.baseline).toEqual(original);
    expect(
      beginDraft(w, "a", [
        { bindType: 2, action: [] },
        { bindType: 2, action: [] },
      ]),
    ).toBe(w);

    const macro = encodeAction({
      type: "macro",
      steps: Array.from({ length: 25 }, () => ({ type: "noOp" })),
    });
    expect(
      validatePositions([
        { bindType: 3, action: macro },
        { bindType: 2, action: [] },
      ]),
    ).toBeNull();
    expect(
      validatePositions([
        { bindType: 3, action: macro },
        { bindType: 3, action: [0x73, 1, 4] },
      ]),
    ).toContain("52");
    expect(
      validatePositions([
        { bindType: 3, action: [0x74, 2, 1, 4] },
        original[1],
      ]),
    ).toContain("松开");
    expect(decodeAction([0x73, 2, 4, 5])).toBeNull();
    expect(decodeAction([0x74, 2, 9, 0])).toBeNull();
    expect(encodeAction(decodeAction([0x74, 4, 1, 4, 2, 4])!)).toEqual([
      0x74, 4, 1, 4, 2, 4,
    ]);

    expect(hidCode("KeyK")).toBe(14);
    expect(hidCode("F18")).toBe(109);
    expect(hidCode("ArrowLeft")).toBe(80);
    expect(hidCode("Unidentified")).toBeNull();

    {
      let w = beginDraft(emptyWorkspace(), "a", original);
      w = changePosition(w, "a", 0, { bindType: 2, action: [] });
      const request = {
        operationId: "op",
        deviceId: "a",
        connectionId: "connection",
        baseline: original,
        positions: w.leverDrafts.a.positions,
      };
      w = {
        ...w,
        leverTasks: [
          {
            request,
            revision: w.leverDrafts.a.revision,
            status: "running",
            message: null,
            reconciled: false,
            createdAt: "now",
          },
        ],
      };
      const op: Operation = {
        operationId: "op",
        deviceId: "a",
        status: "completed",
        progress: 1,
        effect: "complete",
        errorCode: null,
      };
      expect(reconcileLever(w, op).leverDrafts.a.dirty).toBe(true);
      op.leverReceipt = {
        connectionId: "connection",
        positions: request.positions,
        wrote: true,
      };
      expect(reconcileLever(w, op).leverDrafts.a.dirty).toBe(false);
      const pending = markUncertain(w, "op", "检查结果");
      expect(pending.leverTasks[0].status).toBe("uncertain");
      expect([...recoveryIds(pending, [])]).toEqual(["op"]);
      expect([...recoveryIds(pending, [op])]).toEqual([]);
      const completed = reconcileOperation(pending, op);
      expect(completed.leverTasks[0].wrote).toBe(true);
      expect([...recoveryIds(completed, [])]).toEqual([]);
      const edited = changePosition(w, "a", 1, { bindType: 0, action: [] });
      expect(reconcileLever(edited, op).leverDrafts.a.dirty).toBe(true);
      op.leverReceipt.connectionId = "other";
      expect(reconcileLever(w, op).leverDrafts.a.dirty).toBe(true);
    }
  });
});
