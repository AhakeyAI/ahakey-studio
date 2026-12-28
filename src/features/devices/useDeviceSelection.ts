import { useEffect, useState } from "react";
import type { ClientView, Operation } from "../../runtime/types";

const selectedDeviceKey = "ahakey.studio.selected-device.v1";
function savedDevice() {
  try {
    return localStorage.getItem(selectedDeviceKey) ?? "";
  } catch {
    return "";
  }
}

function isActiveOperation(operation: Operation) {
  return operation.status === "accepted" || operation.status === "running";
}

export function useDeviceSelection(
  runtime: ClientView,
  onError: (message: string) => void,
) {
  const [savedId, setSavedId] = useState(savedDevice);
  const devices = runtime.inspection?.snapshot.devices ?? [];
  // A missing remembered keyboard must never redirect edits to another device.
  const device = savedId
    ? devices.find((item) => item.deviceId === savedId)
    : devices[0];
  const selectedId = savedId || device?.deviceId || "";
  const online = runtime.status === "connected";
  const ready = online && device?.connectionState === "ready";
  const active =
    runtime.inspection?.snapshot.operations.filter(isActiveOperation) ?? [];
  const busy = active.some((op) => op.deviceId === selectedId);

  function selectDevice(id: string) {
    setSavedId(id);
    try {
      localStorage.setItem(selectedDeviceKey, id);
    } catch {
      onError("已切换键盘，但无法记住这次选择，请检查本地存储空间。");
    }
  }
  useEffect(() => {
    if (!savedId && selectedId) selectDevice(selectedId);
  }, [savedId, selectedId]);

  return {
    devices,
    device,
    selectedId,
    selectDevice,
    online,
    ready,
    busy,
    pending: active.length,
  };
}

export type DeviceSelection = ReturnType<typeof useDeviceSelection>;
