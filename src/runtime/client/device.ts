import type {
  ConfigurationDocument,
  ConfigurationRead,
  Device,
  DeviceScan,
  ReadTarget,
} from "../types";
import {
  afterCancellations,
  beginConfigurationRead,
  observeRead,
  trackDeviceRead,
} from "../reads";
import { call } from "./desktop";

export function scanDevices(generation: number): Promise<DeviceScan> {
  return call("runtime_scan_devices", { generation });
}

export function setDeviceConnection(
  generation: number,
  deviceId: string,
  connected: boolean,
): Promise<void> {
  return call("runtime_device_connection", {
    generation,
    deviceId,
    connected,
  });
}

export type RestoreStatus = {
  state:
    | "never"
    | "inProgress"
    | "incomplete"
    | "complete"
    | "storageUnavailable"
    | "unsupported";
  attempt: number;
  handled: boolean;
};

export type DeviceControl =
  | { action: "presentation"; multi: boolean }
  | { action: "readRestore" | "reconnect" }
  | { action: "verifyRestore"; baseline: RestoreStatus }
  | {
      action: "restore";
      baseline: RestoreStatus;
      confirmed: true;
      usbPowerConfirmed: true;
    }
  | { action: "readStandby" | "stopPreview" }
  | { action: "mode"; baseline: number; mode: number }
  | { action: "standby"; baseline: number; minutes: number }
  | { action: "rename"; name: string }
  | { action: "readLights"; mode: number }
  | {
      action: "light";
      mode: number;
      state: number;
      baseline: number;
      effect: number;
    }
  | { action: "preview"; effect: number; brightness: number };

export function deviceControl(
  generation: number,
  deviceId: string,
  connectionId: string,
  control: DeviceControl,
) {
  const send = (readId?: string) =>
    call<{
      restore?: RestoreStatus;
      defaultsMatch?: boolean;
      minutes?: number;
      mode?: number;
      effect?: number;
      effects?: number[];
      acknowledged?: boolean;
      preview?: boolean;
    }>("runtime_device_control", {
      generation,
      request: {
        deviceId,
        connectionId,
        control,
        ...(readId ? { readId } : {}),
      },
    });
  return ["readLights", "readStandby", "readRestore"].includes(control.action)
    ? trackDeviceRead(generation, deviceId, send)
    : afterCancellations(generation, deviceId, send);
}

export function readConfiguration(
  generation: number,
  deviceId: string,
): Promise<ConfigurationDocument> {
  return call<ConfigurationDocument>("runtime_configuration", {
    generation,
    deviceId,
  }).then((document) => {
    observeRead(generation, deviceId, document.read);
    return document;
  });
}

export function readLever(
  generation: number,
  deviceId: string,
): Promise<Device> {
  return trackDeviceRead(generation, deviceId, (readId) =>
    call<Device>("runtime_lever", { generation, deviceId, readId }),
  );
}

export function startComponentRead(
  generation: number,
  deviceId: string,
  target: ReadTarget,
): Promise<ConfigurationRead> {
  return beginConfigurationRead(generation, deviceId, () =>
    call("runtime_read_component", { generation, deviceId, target }),
  );
}

export function startConfigurationRead(
  generation: number,
  deviceId: string,
): Promise<ConfigurationRead> {
  return beginConfigurationRead(generation, deviceId, () =>
    call("runtime_read_configuration", { generation, deviceId }),
  );
}
