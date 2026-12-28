import type {
  ConfigurationPatch,
  KeymapRequest,
  LeverEdit,
  OledEditRequest,
  OledRequest,
  Operation,
} from "../types";
import { afterCancellations } from "../reads";
import { call } from "./desktop";

interface EditRequests {
  runtime_edit_lever: LeverEdit;
  runtime_keymap: KeymapRequest;
  runtime_edit_oled: OledEditRequest;
  runtime_upload_oled: OledRequest;
  runtime_edit_brightness: ConfigurationPatch;
  runtime_patch_configuration: ConfigurationPatch;
}

// All accepted edits return a receipt. A prior read on this device must release its slot first.
function editor<K extends keyof EditRequests>(command: K) {
  return (
    generation: number,
    request: EditRequests[K],
  ): Promise<{ operationId: string; status: string }> =>
    afterCancellations(generation, request.deviceId, () =>
      call(command, { generation, request }),
    );
}

export const editLever = editor("runtime_edit_lever");

export const applyKeymap = editor("runtime_keymap");

export const editScreen = editor("runtime_edit_oled");

export const uploadOled = editor("runtime_upload_oled");

export const editBrightness = editor("runtime_edit_brightness");

export const patchConfiguration = editor("runtime_patch_configuration");

export function readOperation(
  generation: number,
  operationId: string,
): Promise<Operation> {
  return call("runtime_operation", { generation, operationId });
}

export function controlOperation(
  generation: number,
  operationId: string,
  resume: boolean,
): Promise<Operation> {
  return call("runtime_control_operation", {
    generation,
    operationId,
    resume,
  });
}
