import { call } from "./client/desktop";
import type { ConfigurationRead } from "./types";

// Only the window that started a read owns cancellation. Writes never enter this set.
interface Read {
  generation: number;
  deviceId: string;
  requestId?: string;
  admission?: Promise<ConfigurationRead>;
  stopping?: Promise<void>;
}
const active = new Set<Read>();
const listeners = new Set<() => void>();
let supported: number | undefined;
export function setReadSupport(generation: number, enabled: boolean) {
  supported = enabled ? generation : undefined;
  for (const read of active) if (read.generation !== supported) finish(read);
}
export function subscribeReads(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const canCancelRead = () => active.size > 0;
function track(read: Read) {
  active.add(read);
  listeners.forEach((listener) => listener());
}
function finish(read: Read, cancelled = false) {
  if (read.stopping && !cancelled) return;
  if (active.delete(read)) listeners.forEach((listener) => listener());
}
function check(read: Read) {
  if (read.stopping || !active.has(read))
    throw {
      code: "READ_CANCELLED",
      message: "已取消读取。",
      outcomeUnknown: false,
    };
}
function cancel(read: Read) {
  return (read.stopping ??= (async () => {
    try {
      const requestId = read.requestId ?? (await read.admission)?.requestId;
      if (requestId && read.generation === supported)
        await call("runtime_cancel_read", {
          generation: read.generation,
          deviceId: read.deviceId,
          requestId,
        });
    } finally {
      finish(read, true);
    }
  })());
}
// A new inspector can mount while the last command is still draining its ACK.
export function afterCancellations<T>(
  generation: number,
  deviceId: string,
  run: () => Promise<T>,
): Promise<T> {
  const pending = [...active]
    .filter(
      (r) =>
        r.generation === generation && r.deviceId === deviceId && r.stopping,
    )
    .map((r) => r.stopping);
  if (!pending.length) return run();
  return Promise.all(pending).then(() => {
    // A reconnect may have replaced the Runtime while cancellation was in flight.
    if (generation !== supported)
      throw {
        code: "STALE_CONNECTION",
        message: "Runtime 已重新连接，请核对后重试。",
        outcomeUnknown: false,
      };
    return run();
  });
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
  const read: Read = { generation, deviceId };
  const admission = afterCancellations(generation, deviceId, () => {
    if (read.stopping) throw new Error("已取消读取。");
    return start();
  });
  read.admission = admission;
  track(read);
  try {
    const accepted = await admission;
    check(read);
    read.requestId = accepted.requestId;
    if (!read.requestId || accepted.status !== "reading") finish(read);
    return accepted;
  } catch (error) {
    finish(read);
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
      read.requestId === result.requestId
    )
      finish(read);
}
export async function trackDeviceRead<T>(
  generation: number,
  deviceId: string,
  start: (readId?: string) => Promise<T>,
): Promise<T> {
  if (generation !== supported) return start();
  const read: Read = { generation, deviceId, requestId: crypto.randomUUID() };
  track(read);
  try {
    const result = await afterCancellations(generation, deviceId, () => {
      check(read);
      return start(read.requestId);
    });
    check(read);
    return result;
  } finally {
    finish(read);
  }
}
