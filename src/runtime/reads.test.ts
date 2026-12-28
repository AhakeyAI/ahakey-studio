import { uploadOled } from "./client";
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
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => true }));
const accepted = {
  status: "reading" as const,
  requestId: "first",
  attempt: 0,
  maxAttempts: 1,
  errorCode: null,
};
it("tracks cancellation by generation, request and device across late responses", async () => {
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

  {
    setReadSupport(2, true);
    const read = trackDeviceRead(2, "keyboard", async (id) => id);
    await cancelReads();
    await expect(read).rejects.toMatchObject({ code: "READ_CANCELLED" });
    setReadSupport(3, false);
    await expect(
      trackDeviceRead(3, "keyboard", async (id) => id),
    ).resolves.toBeUndefined();
    expect(canCancelRead()).toBe(false);
  }

  {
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
    const request = {
      deviceId: "x1",
      operationId: "upload",
      resourceId: "image",
      baseToken: "base",
      target: { kind: "modeDefault" as const, mode: 1 },
    };
    const upload = uploadOled(5, request);
    const read = vi.fn(async () => "next");
    const pending = trackDeviceRead(5, "x1", read);
    await expect(
      trackDeviceRead(5, "other", async () => "other"),
    ).resolves.toBe("other");
    expect(read).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalledWith(
      "runtime_upload_oled",
      expect.anything(),
    );
    release();
    await upload;
    expect(invoke).toHaveBeenCalledWith("runtime_upload_oled", {
      generation: 5,
      request,
    });
    await closing;
    await expect(pending).resolves.toBe("next");

    await beginConfigurationRead(5, "x1", async () => accepted);
    const draining = cancelReads();
    const stale = uploadOled(5, request);
    setReadSupport(6, true);
    await draining;
    await expect(stale).rejects.toMatchObject({
      code: "STALE_CONNECTION",
      outcomeUnknown: false,
    });
    expect(
      invoke.mock.calls.filter(([method]) => method === "runtime_upload_oled"),
    ).toHaveLength(1);
    expect(canCancelRead()).toBe(false);
  }
});

it("cancels queued reads locally without blocking the next inspector or cancelling a phantom request", async () => {
  invoke.mockClear();
  setReadSupport(7, true);
  let release!: () => void;
  invoke.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  await beginConfigurationRead(7, "a", async () => accepted);
  const first = cancelReads();
  const admit = vi.fn(async () => accepted);
  const inspect = vi.fn(async () => "old");
  const skipped = Promise.allSettled([
    beginConfigurationRead(7, "a", admit),
    trackDeviceRead(7, "a", inspect),
  ]);
  const again = cancelReads();
  const last = trackDeviceRead(7, "a", async () => "current");
  release();
  const results = await Promise.allSettled([first, again, last]);
  expect(results).toEqual([
    { status: "fulfilled", value: undefined },
    { status: "fulfilled", value: undefined },
    { status: "fulfilled", value: "current" },
  ]);
  expect(await skipped).toMatchObject([
    {
      status: "rejected",
      reason: { code: "READ_CANCELLED", outcomeUnknown: false },
    },
    {
      status: "rejected",
      reason: { code: "READ_CANCELLED", outcomeUnknown: false },
    },
  ]);
  expect(admit).not.toHaveBeenCalled();
  expect(inspect).not.toHaveBeenCalled();
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(canCancelRead()).toBe(false);
});

it("does not send queued edits to a replacement connection or misreport an unsent write", async () => {
  invoke.mockClear();
  const connection = (connectionId: string) => [
    { deviceId: "a", connectionState: "ready", information: { connectionId } },
  ];
  const request = {
    deviceId: "a",
    operationId: "op",
    baseToken: "old",
    resourceId: "image",
    target: { kind: "modeDefault" as const, mode: 1 },
  };
  setReadSupport(8, true, connection("old"));
  await beginConfigurationRead(8, "a", async () => accepted);
  const closing = cancelReads();
  const edit = uploadOled(8, request);
  setReadSupport(8, true, connection("new"));
  expect(canCancelRead()).toBe(false);
  await closing;
  await expect(edit).rejects.toMatchObject({
    code: "STALE_CONNECTION",
    outcomeUnknown: false,
  });

  await beginConfigurationRead(8, "a", async () => accepted);
  invoke.mockRejectedValueOnce({ code: "TIMEOUT", outcomeUnknown: true });
  const fail = cancelReads();
  const blocked = uploadOled(8, request);
  await expect(fail).rejects.toMatchObject({ code: "TIMEOUT" });
  await expect(blocked).rejects.toMatchObject({
    code: "READ_CANCEL_FAILED",
    outcomeUnknown: false,
  });
  expect(invoke.mock.calls.map(([name]) => name)).toEqual([
    "runtime_cancel_read",
    "runtime_cancel_read",
  ]);
  expect(canCancelRead()).toBe(false);
});
