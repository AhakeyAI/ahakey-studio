import { expect, it, vi } from "vitest";
import {
  beginConfigurationRead,
  cancelReads,
  canCancelRead,
  observeRead,
  trackDeviceRead,
  setReadSupport,
} from "./reads";
const invoke = vi.hoisted(() => vi.fn().mockResolvedValue({ cancelled: true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const accepted = {
  status: "reading" as const,
  requestId: "first",
  attempt: 0,
  maxAttempts: 1,
  errorCode: null,
};
it("cancels only the original request even when leaving before admission", async () => {
  setReadSupport(2, true);
  const read = beginConfigurationRead(2, "keyboard", () =>
    Promise.resolve(accepted),
  );
  const leaving = cancelReads();
  await expect(read).rejects.toMatchObject({ code: "READ_CANCELLED" });
  await leaving;
  expect(invoke).toHaveBeenCalledWith("runtime_cancel_read", {
    generation: 2,
    deviceId: "keyboard",
    requestId: "first",
  });
  await beginConfigurationRead(2, "keyboard", async () => ({
    ...accepted,
    requestId: "second",
  }));
  observeRead(2, "keyboard", { ...accepted, status: "completed" });
  expect(canCancelRead()).toBe(true);
  observeRead(2, "keyboard", {
    ...accepted,
    requestId: "second",
    status: "completed",
  });
  expect(canCancelRead()).toBe(false);
});
it("discards a late reply and leaves older Runtime requests unchanged", async () => {
  setReadSupport(2, true);
  const read = trackDeviceRead(2, "keyboard", async (id) => id);
  await cancelReads();
  await expect(read).rejects.toMatchObject({ code: "READ_CANCELLED" });
  setReadSupport(3, false);
  await expect(
    trackDeviceRead(3, "keyboard", async (id) => id),
  ).resolves.toBeUndefined();
  expect(canCancelRead()).toBe(false);
});

it("waits for the previous keyboard's cancellation before the next read", async () => {
  setReadSupport(5, true);
  let release!: () => void;
  invoke.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  await beginConfigurationRead(5, "x1", async () => accepted);
  const closing = cancelReads();
  const read = vi.fn(async () => "next");
  const pending = trackDeviceRead(5, "x1", read);
  await expect(trackDeviceRead(5, "other", async () => "other")).resolves.toBe(
    "other",
  );
  expect(read).not.toHaveBeenCalled();
  release();
  await closing;
  await expect(pending).resolves.toBe("next");
});
