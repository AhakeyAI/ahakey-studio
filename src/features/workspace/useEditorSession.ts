import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { describeError } from "../../runtime/client";
import type { ClientView, Device } from "../../runtime/types";

// A keyboard can reconnect without replacing the Runtime. Older firmware can
// even report ready → offline → ready without a connection ID.
export function useEditorSession(
  runtime: ClientView,
  device: Device,
  setError: (error: string | null) => void,
) {
  const { generation } = runtime;
  const { deviceId } = device;
  const connection = device.information?.connectionId;
  const ready =
    runtime.status === "connected" && device.connectionState === "ready";
  const session = useMemo(
    () => ({ generation, deviceId, connection, ready }),
    [generation, deviceId, connection, ready],
  );
  const active = useRef<typeof session | null>(null);
  useLayoutEffect(() => {
    active.current = session;
    return () => {
      active.current = null;
    };
  }, [session]);
  const isCurrent = useCallback(
    () => active.current === session && session.ready,
    [session],
  );

  const running =
    runtime.inspection?.snapshot.operations.some(
      (op) =>
        op.deviceId === deviceId && ["accepted", "running"].includes(op.status),
    ) ?? false;
  const epoch = runtime.configurationEpochs[deviceId] ?? "0";
  const currentEpoch = useRef(epoch);
  const request = useRef(0);
  const [loading, setLoading] = useState(false);
  useLayoutEffect(() => {
    currentEpoch.current = epoch;
    setLoading(false);
    return () => {
      request.current++;
    };
  }, [session, epoch, running]);

  // Only the latest background/manual refresh owns its result and busy state.
  // Write receipts are reconciled by operation ID even after the view changes.
  const runRead = useCallback(
    async <T>(
      load: (generation: number, deviceId: string) => Promise<T>,
      accept: (value: T) => void,
    ) => {
      if (!isCurrent() || running) return;
      const id = ++request.current;
      setLoading(true);
      setError(null);
      try {
        const value = await load(generation, deviceId);
        if (id === request.current) accept(value);
      } catch (error) {
        if (id === request.current) setError(describeError(error));
      } finally {
        if (id === request.current) setLoading(false);
      }
    },
    [isCurrent, running, generation, deviceId, setError],
  );
  return {
    ...session,
    isCurrent,
    epoch,
    currentEpoch,
    running,
    runRead,
    loading,
  };
}
