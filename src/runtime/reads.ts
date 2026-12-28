import { call } from "./client/desktop";
import type { ConfigurationRead, Device, RuntimeError } from "./types";

type Connection = Pick<Device, "deviceId" | "connectionState"> & {
  information?: Pick<NonNullable<Device["information"]>, "connectionId"> | null;
};

// Only a read started by this window owns a cancellation. Queued reads have no
// request ID or admission until their command actually reaches the transport.
interface Read {
  generation: number;
  deviceId: string;
  requestId?: string;
  admission?: Promise<ConfigurationRead>;
  stopping?: Promise<void>;
  expired?: boolean;
}
const active = new Set<Read>();
const listeners = new Set<() => void>();
let supported: number | undefined;
let devices: readonly Connection[] = [];

export function setReadSupport(
  generation: number,
  enabled: boolean,
  next: readonly Connection[] = [],
) {
  supported = enabled ? generation : undefined;
  for (const read of active) {
    const previous = devices.find((d) => d.deviceId === read.deviceId);
    const current = next.find((d) => d.deviceId === read.deviceId);
    if (
      read.generation !== supported ||
      previous?.connectionState !== current?.connectionState ||
      previous?.information?.connectionId !== current?.information?.connectionId
    ) {
      // A keyboard can reconnect without the Runtime socket changing generation.
      read.expired = true;
      finish(read);
    }
  }
  devices = next;
}

export function subscribeReads(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const canCancelRead = () => active.size > 0;

function track(generation: number, deviceId: string): Read {
  const read: Read = { generation, deviceId };
  active.add(read);
  listeners.forEach((listener) => listener());
  return read;
}

function finish(read: Read) {
  if (active.delete(read)) listeners.forEach((listener) => listener());
}

function check(read: Read) {
  if (read.stopping || !active.has(read))
    throw {
      code: "READ_CANCELLED",
      message: "已取消读取。",
      outcomeUnknown: false,
    } satisfies RuntimeError;
}

async function cancelRemote(read: Read) {
  let requestId = read.requestId;
  if (!requestId && read.admission) {
    const result = await read.admission;
    if (result.status === "reading") requestId = result.requestId;
  }
  if (requestId && !read.expired)
    await call("runtime_cancel_read", {
      generation: read.generation,
      deviceId: read.deviceId,
      requestId,
    });
}

function cancel(read: Read): Promise<void> {
  if (read.stopping) return read.stopping;
  if (!read.requestId && !read.admission) {
    // Nothing has been sent. Removing it locally prevents the queued callback
    // from starting and keeps the next inspector independent of its rejection.
    finish(read);
    return Promise.resolve();
  }
  read.stopping = cancelRemote(read).finally(() => finish(read));
  return read.stopping;
}

// Reads and edits on other keyboards do not wait on this device's transport.
export function afterCancellations<T>(
  generation: number,
  deviceId: string,
  run: () => Promise<T>,
): Promise<T> {
  const pending = [...active].filter(
    (r) => r.generation === generation && r.deviceId === deviceId && r.stopping,
  );
  if (!pending.length) return run();
  return Promise.all(pending.map((r) => r.stopping)).then(
    () => {
      if (generation !== supported || pending.some((r) => r.expired))
        throw {
          code: "STALE_CONNECTION",
          message: "连接已变化，请核对后重试。",
          outcomeUnknown: false,
        } satisfies RuntimeError;
      return run();
    },
    () => {
      // The cancellation may be uncertain, but the queued edit was never sent.
      throw {
        code: "READ_CANCEL_FAILED",
        message: "未能确认读取已停止，本次操作未发送。请重新读取。",
        outcomeUnknown: false,
      } satisfies RuntimeError;
    },
  );
}

export async function cancelReads() {
  await Promise.all([...active].map(cancel));
}

export async function cancelConfigurationRead(
  generation: number,
  deviceId: string,
  requestId: string,
) {
  const read = [...active].find(
    (r) =>
      r.generation === generation &&
      r.deviceId === deviceId &&
      r.requestId === requestId,
  );
  if (read) await cancel(read);
}

export async function beginConfigurationRead(
  generation: number,
  deviceId: string,
  start: () => Promise<ConfigurationRead>,
) {
  if (generation !== supported) return start();
  const read = track(generation, deviceId);
  try {
    const accepted = await afterCancellations(generation, deviceId, () => {
      check(read);
      read.admission = start();
      return read.admission;
    });
    check(read);
    read.requestId = accepted.requestId;
    if (!read.requestId || accepted.status !== "reading") finish(read);
    return accepted;
  } catch (error) {
    if (!read.stopping) finish(read);
    throw error;
  }
}

export function observeRead(
  generation: number,
  deviceId: string,
  result?: ConfigurationRead,
) {
  if (!result?.requestId || result.status === "reading") return;
  for (const read of active)
    if (
      read.generation === generation &&
      read.deviceId === deviceId &&
      read.requestId === result.requestId &&
      !read.stopping
    )
      finish(read);
}

export async function trackDeviceRead<T>(
  generation: number,
  deviceId: string,
  start: (readId?: string) => Promise<T>,
): Promise<T> {
  if (generation !== supported) return start();
  const read = track(generation, deviceId);
  try {
    const result = await afterCancellations(generation, deviceId, () => {
      check(read);
      read.requestId = crypto.randomUUID();
      return start(read.requestId);
    });
    check(read);
    return result;
  } finally {
    if (!read.stopping) finish(read);
  }
}
