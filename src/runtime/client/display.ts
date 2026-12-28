import type { OledDocument, PreparedResource } from "../types";
import { trackDeviceRead } from "../reads";
import { call } from "./desktop";

export function prepareResource(bytes: Uint8Array): Promise<PreparedResource> {
  return call("runtime_prepare_resource", { bytes: Array.from(bytes) });
}

export function readOled(
  generation: number,
  deviceId: string,
): Promise<OledDocument> {
  return trackDeviceRead(generation, deviceId, (readId) =>
    call<OledDocument>("runtime_oled", { generation, deviceId, readId }),
  );
}

export function limitResource(
  generation: number,
  resourceId: string,
  maxFrames: number,
): Promise<PreparedResource> {
  return call("runtime_limit_resource", {
    generation,
    resourceId,
    maxFrames,
  });
}

export function previewResource(
  generation: number,
  resourceId: string,
): Promise<{ resourceId: string; rgb565: string }> {
  return call("runtime_preview_resource", { generation, resourceId });
}
