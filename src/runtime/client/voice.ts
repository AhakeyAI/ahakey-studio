import type {
  AhaTypeRequest,
  AhaTypeView,
  HandoffSnapshot,
  Operation,
  VoiceInitializationEdit,
  VoiceInitializationPreview,
  VoiceInitializationRequest,
  VoiceSetupPreview,
  VoiceSetupRequest,
  VoiceView,
} from "../types";
import { call } from "./desktop";

export function voiceRequest(
  generation: number,
  method: "voice.get" | "voice.configure" | "voice.control",
  params: unknown,
): Promise<VoiceView> {
  return call("runtime_voice", { generation, method, params });
}

export function transcriptRequest<T = { copied: boolean }>(
  generation: number,
  params:
    | { action: "read"; id: string }
    | { action: "edit"; id: string; revision: number; text: string }
    | {
        action: "copy";
        id: string;
        revision: number;
        confirmedReview: boolean;
      },
): Promise<T> {
  return call("runtime_voice", {
    generation,
    method: "voice.transcript",
    params,
  });
}

export function ahaTypeRequest(
  generation: number,
  params: AhaTypeRequest,
): Promise<AhaTypeView> {
  return call("runtime_voice", {
    generation,
    method: "ahatype.control",
    params,
  });
}

function voiceSetup<T>(
  generation: number,
  ...[method, params]:
    | ["voice.setup", VoiceSetupRequest]
    | ["voice.initialize", VoiceInitializationRequest]
): Promise<T> {
  return call("runtime_voice", { generation, method, params });
}

export function prepareVoiceSetup(
  generation: number,
  deviceId: string,
): Promise<VoiceSetupPreview> {
  return voiceSetup(generation, "voice.setup", { action: "prepare", deviceId });
}

export function applyVoiceSetup(
  generation: number,
  baseline: VoiceSetupPreview,
): Promise<VoiceView> {
  return voiceSetup(generation, "voice.setup", { action: "apply", baseline });
}

export function activateVoiceSetup(
  generation: number,
  baseline: VoiceSetupPreview,
  inputDeviceId: string,
  autoInsert: boolean,
): Promise<VoiceView> {
  return voiceSetup(generation, "voice.setup", {
    action: "activate",
    baseline,
    inputDeviceId,
    autoInsert,
  });
}

export function prepareVoiceInitialization(
  generation: number,
  deviceId: string,
): Promise<VoiceInitializationPreview> {
  return voiceSetup(generation, "voice.initialize", {
    action: "prepare",
    deviceId,
  });
}

export function initializeVoiceRoutes(
  generation: number,
  request: VoiceInitializationEdit,
): Promise<Operation> {
  return voiceSetup(generation, "voice.initialize", {
    action: "initialize",
    request,
  });
}

export function verifyVoiceInitialization(
  generation: number,
  operationId: string,
  connectionId: string,
): Promise<Operation> {
  return voiceSetup(generation, "voice.initialize", {
    action: "verify",
    operationId,
    connectionId,
  });
}

export interface VoiceHandoffPreview {
  deviceId: string;
  connectionId: string;
  baseline: HandoffSnapshot;
}

export type VoiceHandoffRequest =
  | { action: "prepare"; deviceId: string }
  | { action: "verify"; operationId: string; connectionId: string }
  | {
      action: "apply";
      request: VoiceHandoffPreview & {
        choice: "local" | "cloud";
        inputDeviceId: string;
        confirmed: true;
        operationId: string;
      };
    };

export function voiceHandoff(
  generation: number,
  params: VoiceHandoffRequest,
): Promise<VoiceHandoffPreview | Operation> {
  return call("runtime_voice", { generation, method: "voice.handoff", params });
}
