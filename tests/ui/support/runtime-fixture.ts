import { type Page } from "@playwright/test";
import type {
  ClientView,
  AhaTypeView,
  AhaTypeRequest,
  VoiceView,
  AppliedVoiceRoute,
  Device,
  LeverEdit,
  LeverPosition,
  ConfigurationDocument,
  ConfigurationRead,
  KeymapRequest,
  Operation,
  ReadTarget,
} from "../../../src/runtime/types";

export type Harness = {
  publishCapabilities(
    methods: string[],
    patch: Partial<NonNullable<ClientView["inspection"]>["snapshot"]>,
  ): void;
  updateAhaType(patch: Partial<AhaTypeView>): void;
  accountRequests: AhaTypeRequest[];
  copiedPaymentLinks: string[];
  completePayment(): void;
  failAccount(code: string): void;
  updateVoice(patch: Partial<VoiceView>): void;
  rejectVoice(current: AppliedVoiceRoute | null): void;
  componentReads: { deviceId: string; target: ReadTarget }[];
  holdComponentRead(): void;
  finishComponentRead(errorCode?: string): void;
  interruptComponentRead(outcome: "cancelled" | "replaced"): void;
  requests: KeymapRequest[];
  leverEdits: LeverEdit[];
  completeLever(verified?: boolean): void;
  conflictLever(current: LeverPosition[]): void;
  leverReadCount: number;
  delayLeverRead(): void;
  releaseLeverRead(): void;
  leverReadback: Partial<Device> | null;
  complete(verified?: boolean): void;
  externalKey(mode: number, index: number, description: string): void;
  rejectWithConflict(description: string): void;
  disconnect(): void;
  finishRead(): void;
  updateDevice(patch: Partial<Device>): void;
};
export async function installRuntime(
  page: Page,
  partial = false,
  initialMode = 0,
  legacy = false,
  scoped = false,
) {
  await page.addInitScript(
    ({ partial, initialMode, legacy, scoped }) => {
      const w = window as unknown as {
        isTauri: boolean;
        __TAURI_INTERNALS__: unknown;
        __TAURI_EVENT_PLUGIN_INTERNALS__: unknown;
        studioTest: Harness;
      };
      const saved = sessionStorage.getItem("runtime-fixture");
      const roles = ["voice", "approve", "reject", "submit"];
      const initial: ConfigurationDocument = {
        deviceId: "mock-x1",
        baseToken: "base-a",
        configuration: partial
          ? null
          : {
              device: { brightnessPercent: 75 },
              modes: [0, 1, 2, 3].map((mode) => ({
                mode,
                lights: [],
                keys: roles.map((role) => ({
                  role,
                  description: role,
                  action: { type: "shortcut", modifiers: [], keyCode: 4 },
                })),
              })),
            },
        ...(partial
          ? {
              readback: {
                modes: [0, 1, 2, 3].map((mode) => ({
                  mode,
                  keys: roles.map((role, index) => ({
                    role,
                    description: null,
                    action:
                      mode === 0 && index === 0
                        ? {
                            type: "shortcut" as const,
                            modifiers: [],
                            keyCode: 4,
                          }
                        : null,
                  })),
                })),
              },
            }
          : {}),
      };
      if (!partial && !legacy)
        initial.readback = {
          modes: structuredClone(initial.configuration!.modes),
        };
      const state: {
        document: ConfigurationDocument;
        requests: KeymapRequest[];
        leverEdits: LeverEdit[];
        completeLever(verified?: boolean): void;
        conflictLever(current: LeverPosition[]): void;
        leverReadCount: number;
        delayLeverRead(): void;
        releaseLeverRead(): void;
        leverReadback: Partial<Device> | null;
        operations: Operation[];
      } = saved
        ? JSON.parse(saved)
        : { document: initial, requests: [], operations: [] };
      const view: ClientView = {
        status: "connected",
        generation: 1,
        error: null,
        configurationEpochs: {},
        inspection: {
          instanceId: "test-runtime",
          runtimeVersion: "0.1.0",
          protocol: { major: 1, minor: 0 },
          methods: [
            ...(scoped
              ? [
                  "configuration.readComponent",
                  "configuration.cancelRead",
                  "brightness.edit",
                ]
              : []),
            "configuration.get",
            "lever.get",
            "lever.edit",
            "configuration.read",
            "keymap.apply",
            "keymap.edit",
            "operation.get",
          ],
          snapshot: {
            instanceId: "test-runtime",
            sequence: "0",
            devices: [
              {
                deviceId: "mock-x1",
                name: "AhaKey X1 (UI fixture)",
                connectionState: "ready",
                batteryPercent: 80,
                workMode: initialMode,
                lever: null,
                leverPosition: 0,
              },
            ],
            operations: state.operations,
          },
        },
      };
      const listeners = new Map<
        string,
        { onmessage: (view: ClientView) => void }
      >();
      function publish() {
        sessionStorage.setItem("runtime-fixture", JSON.stringify(state));
        for (const channel of listeners.values())
          channel.onmessage(structuredClone(view));
      }
      if (scoped && state.document.readback)
        state.document.readback.device = { brightnessPercent: 75 };
      let componentBefore: ConfigurationDocument | null = null;
      let holdComponent = false;
      let delayLever = false;
      let releaseLever: (() => void) | null = null;
      let accountFailure: string | null = null;
      let callback = 0;
      w.isTauri = true;
      w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
      w.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callback,
        unregisterCallback: () => {},
        invoke: async (command: string, args: any) => {
          if (command === "island_control")
            return { enabled: args.enabled ?? true, route: null };
          if (command.startsWith("plugin:event|")) return 0;
          if (command === "plugin:clipboard-manager|write_text") {
            w.studioTest.copiedPaymentLinks.push(args.text);
            return;
          }
          if (command === "runtime_voice") {
            if (args.method.startsWith("ahatype.")) {
              const account = view.inspection!.snapshot.ahatype!;
              if (args.method === "ahatype.get")
                return structuredClone(account);
              const request = args.params as AhaTypeRequest;
              w.studioTest.accountRequests.push(structuredClone(request));
              if (accountFailure) {
                const code = accountFailure;
                accountFailure = null;
                account.error = code;
                if (code === "AHATYPE_LOGIN_REQUIRED") {
                  account.loggedIn = false;
                  account.profile = null;
                }
                account.revision++;
                publish();
                throw { code, message: code, outcomeUnknown: false };
              }
              if (request.action === "setEnabled")
                account.enabled = request.enabled;
              account.notice = null;
              if (
                request.action === "logout" ||
                request.action === "switchAccount"
              ) {
                account.order = null;
                account.notice =
                  request.action === "switchAccount" ? "switchAccount" : null;
                account.loggedIn = false;
                account.profile = null;
              }
              if (request.action === "login" || request.action === "register") {
                account.loginPhone = request.phone;
                account.loggedIn = true;
                account.membership = "valid";
                account.profile = {
                  phone: request.phone,
                  validUntil: "2099-01-01",
                  usedDaily: 3,
                  limitDaily: 100,
                  usedWeekly: 5,
                  limitWeekly: 1000,
                  usedMonthly: 10,
                  limitMonthly: 10000,
                };
              }
              if (request.action === "redeemCoupon" && account.profile) {
                account.profile.limitDaily = 500;
                account.notice = "couponRedeemed";
              }
              if (request.action === "createOrder") {
                account.order = {
                  plan: request.plan,
                  amountFen:
                    account.profile?.rechargePricesFen?.[request.plan] ?? 270,
                  outTradeNo: "test-order-123",
                  paymentUrl: "weixin://wxpay/bizpayurl?pr=test-only",
                  qrSvg:
                    '<svg xmlns="http://www.w3.org/2000/svg" width="264" height="264" viewBox="0 0 33 33"><rect width="33" height="33" fill="white"/><path d="M4 4h7v7H4zM22 4h7v7h-7zM4 22h7v7H4zM14 4h3v14h-3zM20 14h9v3h-9zM14 20h3v9h-3zM20 20h4v4h-4zM26 24h3v5h-3z" fill="black"/></svg>',
                  status: "pending",
                  polling: true,
                };
                account.notice = "orderCreated";
              }
              if (request.action === "closeOrder") {
                account.order = null;
                account.notice = "orderClosed";
              }
              if (request.action === "refreshOrder")
                account.notice = "paymentPending";
              account.error = null;
              account.revision++;
              publish();
              return structuredClone(account);
            }
            return structuredClone(view.inspection!.snapshot.voice);
          }
          if (command === "runtime_input_settings")
            return {
              enabled: false,
              active: false,
              available: true,
              editable: false,
              mock: true,
            };
          if (command === "tool_integration" && args.action === "status")
            return {
              installed: true,
              detected: true,
              needsRepair: false,
              installedAtMs: 1,
              configPath: "/fixture/.codex/hooks.json",
            };
          if (command === "runtime_service_status")
            return {
              phase: "external",
              restarts: 0,
              childPid: null,
              updatedAtMs: 0,
              message: "已连接独立 Runtime。",
            };
          if (command === "runtime_watch") {
            listeners.set(args.listenerId, args.channel);
            publish();
            return;
          }
          if (command === "runtime_unwatch") {
            listeners.delete(args.listenerId);
            return;
          }
          if (command === "runtime_lever") {
            w.studioTest.leverReadCount++;
            const device = view.inspection!.snapshot.devices[0];
            Object.assign(device, w.studioTest.leverReadback ?? {});
            publish();
            const result = structuredClone(device);
            if (delayLever) {
              delayLever = false;
              await new Promise<void>((resolve) => {
                releaseLever = resolve;
              });
            }
            return result;
          }
          if (command === "runtime_cancel_read") {
            const read = state.document.read;
            if (
              args.generation !== view.generation ||
              args.deviceId !== state.document.deviceId ||
              read?.status !== "reading" ||
              args.requestId !== read.requestId
            )
              return { cancelled: false };
            state.document.read = { ...read, status: "cancelled" };
            view.configurationEpochs["mock-x1"] = crypto.randomUUID();
            publish();
            return { cancelled: true };
          }
          if (command === "runtime_read_component") {
            if (state.document.read?.status === "reading")
              throw { code: "BUSY", message: "上次读取未结束" };
            const target: ReadTarget = args.target;
            w.studioTest.componentReads.push({
              deviceId: args.deviceId,
              target: structuredClone(target),
            });
            componentBefore = structuredClone(state.document);
            state.document.configuration = null;
            if (target.type === "key") {
              const key = state.document.readback?.modes
                .find((m) => m.mode === target.mode)
                ?.keys.find((k) => k.role === roles[target.index]);
              if (key) {
                key.action = null;
                key.description = null;
              }
            } else if (
              target.type === "brightness" &&
              state.document.readback?.device
            )
              state.document.readback.device.brightnessPercent = null;
            const read: ConfigurationRead = {
              requestId: crypto.randomUUID(),
              target: structuredClone(target),
              status: "reading",
              attempt: 1,
              maxAttempts: 1,
              errorCode: null,
            };
            state.document.read = read;
            state.document.baseToken = crypto.randomUUID();
            view.configurationEpochs["mock-x1"] = crypto.randomUUID();
            publish();
            if (!holdComponent)
              queueMicrotask(() => w.studioTest.finishComponentRead());
            holdComponent = false;
            return structuredClone(read);
          }
          if (command === "runtime_read_configuration") {
            state.document = {
              deviceId: "mock-x1",
              baseToken: "reading",
              configuration: null,
              read: {
                status: "reading",
                attempt: 1,
                maxAttempts: 3,
                errorCode: null,
              },
            };
            view.configurationEpochs["mock-x1"] = "reading";
            publish();
            return state.document.read;
          }
          if (command === "runtime_configuration")
            return structuredClone(state.document);
          if (command === "runtime_operation") {
            const operation = state.operations.find(
              (op) => op.operationId === args.operationId,
            );
            if (!operation)
              throw {
                code: "NOT_FOUND",
                message: "任务不存在",
                outcomeUnknown: false,
              };
            return structuredClone(operation);
          }
          if (command === "runtime_edit_lever") {
            w.studioTest.leverEdits.push(structuredClone(args.request));
            state.operations.push({
              operationId: args.request.operationId,
              deviceId: args.request.deviceId,
              status: "running",
              progress: 0.5,
              effect: "unknown",
              errorCode: null,
            });
            publish();
            return {
              operationId: args.request.operationId,
              status: "accepted",
            };
          }
          if (command === "runtime_keymap") {
            state.requests.push(structuredClone(args.request));
            state.operations.push({
              operationId: args.request.operationId,
              deviceId: "mock-x1",
              status: "running",
              progress: 0.5,
              effect: "unknown",
              errorCode: null,
            });
            publish();
            return {
              operationId: args.request.operationId,
              status: "accepted",
            };
          }
          throw new Error(`Unexpected command ${command}`);
        },
      };
      w.studioTest = {
        publishCapabilities(methods, patch) {
          view.inspection!.methods.push(...methods);
          Object.assign(view.inspection!.snapshot, patch);
          publish();
        },
        accountRequests: [],
        copiedPaymentLinks: [],
        completePayment() {
          const account = view.inspection!.snapshot.ahatype!;
          account.order = null;
          account.notice = "paymentPaid";
          if (account.profile) account.profile.limitMonthly = 50000;
          account.revision++;
          publish();
        },
        failAccount(code) {
          accountFailure = code;
        },
        updateAhaType(patch) {
          if (!view.inspection!.methods.includes("ahatype.control"))
            view.inspection!.methods.push(
              "ahatype.get",
              "ahatype.control",
              "voice.control",
            );
          view.inspection!.snapshot.ahatype = {
            revision: 0,
            enabled: false,
            loggedIn: false,
            busy: false,
            profile: null,
            membership: "unknown",
            error: null,
            ...view.inspection!.snapshot.ahatype,
            ...patch,
          };
          publish();
        },
        componentReads: [],
        holdComponentRead() {
          holdComponent = true;
        },
        finishComponentRead(errorCode) {
          const read = state.document.read!;
          if (!errorCode && componentBefore) state.document = componentBefore;
          state.document.read = {
            ...read,
            status: errorCode ? "failed" : "completed",
            errorCode: errorCode ?? null,
          };
          state.document.baseToken = crypto.randomUUID();
          view.configurationEpochs["mock-x1"] = crypto.randomUUID();
          componentBefore = null;
          publish();
        },
        interruptComponentRead(outcome) {
          const read = state.document.read;
          if (read?.status !== "reading")
            throw new Error("No pending component read");
          state.document.read =
            outcome === "cancelled"
              ? { ...read, status: "cancelled" }
              : {
                  ...read,
                  requestId: "someone-elses-read",
                  status: "completed",
                };
          view.configurationEpochs["mock-x1"] = crypto.randomUUID();
          publish();
        },

        leverEdits: [],
        completeLever(verified = true) {
          const request = w.studioTest.leverEdits.at(-1)!;
          const device = view.inspection!.snapshot.devices[0];
          if (verified && device.information?.lever)
            device.information.lever.positions = structuredClone(
              request.positions,
            );
          Object.assign(
            state.operations.find(
              (op) => op.operationId === request.operationId,
            )!,
            {
              status: verified ? "completed" : "failed",
              progress: 1,
              effect: verified ? "complete" : "unknown",
              errorCode: verified ? null : "LEVER_READBACK_MISMATCH",
              ...(verified
                ? {
                    leverReceipt: {
                      connectionId: request.connectionId,
                      positions: structuredClone(request.positions),
                      wrote: true,
                    },
                  }
                : {}),
            },
          );
          publish();
        },
        conflictLever(current) {
          const request = w.studioTest.leverEdits.at(-1)!;
          const device = view.inspection!.snapshot.devices[0];
          if (device.information?.lever)
            device.information.lever.positions = structuredClone(current);
          Object.assign(
            state.operations.find(
              (op) => op.operationId === request.operationId,
            )!,
            {
              status: "failed",
              effect: "none",
              errorCode: "LEVER_CONFLICT",
              leverConflict: { connectionId: request.connectionId, current },
            },
          );
          publish();
        },
        delayLeverRead() {
          delayLever = true;
        },
        releaseLeverRead() {
          releaseLever?.();
          releaseLever = null;
        },
        leverReadCount: 0,
        leverReadback: null,
        rejectVoice(current) {
          const request = state.requests.at(-1)!;
          Object.assign(
            state.operations.find(
              (op) => op.operationId === request.operationId,
            )!,
            {
              status: "failed",
              effect: "none",
              errorCode: "VOICE_ROUTE_CONFLICT",
              voiceConflict: { mode: request.mode, current },
            },
          );
          publish();
        },
        updateVoice(patch) {
          if (!view.inspection!.methods.includes("voice.routes"))
            view.inspection!.methods.push("voice.routes");
          view.inspection!.snapshot.voice = {
            available: true,
            status: "idle",
            preferences: {
              enabled: true,
              inputDeviceId: "hid-1",
              deviceId: "mock-x1",
              trigger: "combined",
              locale: "zh-CN",
              autoInsert: true,
              onDeviceOnly: false,
            },
            sessionId: null,
            text: "",
            error: null,
            microphone: "granted",
            speech: "granted",
            accessibility: true,
            output: null,
            fnMapping: {
              requestId: "test",
              inputDeviceId: null,
              status: "disabled",
            },
            ...view.inspection!.snapshot.voice,
            ...patch,
          };
          publish();
        },
        requests: state.requests,
        complete(verified = true) {
          const request = state.requests.at(-1)!;
          for (const key of request.keys) {
            const mode = state.document.configuration?.modes.find(
              (mode) => mode.mode === request.mode,
            );
            if (mode) {
              mode.keys[key.index].action = structuredClone(key.action);
              mode.keys[key.index].description =
                key.description ?? mode.keys[key.index].description;
            }
            const readMode = state.document.readback?.modes.find(
              (mode) => mode.mode === request.mode,
            );
            if (readMode && verified) {
              readMode.keys[key.index].action = structuredClone(key.action);
              readMode.keys[key.index].description =
                key.description ?? readMode.keys[key.index].description;
            }
          }
          Object.assign(
            state.operations.find(
              (op) => op.operationId === request.operationId,
            )!,
            {
              status: "completed",
              progress: 1,
              effect: "complete",
              configurationProgress: {
                fieldsTotal: 2,
                fieldsAcknowledged: 2,
                fieldsVerified: verified ? 2 : 0,
                saveAcknowledged: true,
                phase: "complete",
              },
            },
          );
          if (verified && request.voice && view.inspection!.snapshot.voice) {
            const voice = view.inspection!.snapshot.voice;
            voice.routes ??= {};
            voice.routes["mock-x1"] ??= {};
            voice.routes["mock-x1"][request.mode] = {
              settings: structuredClone(request.voice.settings),
              action: structuredClone(request.keys[0].action),
            };
          }
          state.document.baseToken = "base-b";
          view.configurationEpochs["mock-x1"] = "1";
          publish();
        },
        externalKey(mode, index, description) {
          state.document.readback!.modes.find((m) => m.mode === mode)!.keys[
            index
          ].description = description;
          state.document.baseToken = "external-" + description;
          view.configurationEpochs["mock-x1"] = state.document.baseToken;
          publish();
        },
        rejectWithConflict(description) {
          const request = state.requests.at(-1)!;
          const index = request.keys[0].index;
          const key = state.document.readback!.modes.find(
            (m) => m.mode === request.mode,
          )!.keys[index];
          key.description = description;
          Object.assign(state.operations.at(-1)!, {
            status: "failed",
            effect: "none",
            errorCode: "CONFIGURATION_CONFLICT",
            keymapConflict: {
              mode: request.mode,
              index,
              current: { action: key.action, description },
            },
          });
          state.document.baseToken = "conflict-" + description;
          view.configurationEpochs["mock-x1"] = state.document.baseToken;
          publish();
        },
        finishRead() {
          state.document = {
            ...initial,
            read: {
              status: "completed",
              attempt: 1,
              maxAttempts: 3,
              errorCode: null,
            },
            readback: {
              modes: [0, 1, 2, 3].map((mode) => ({
                mode,
                keys: roles.map((role) => ({
                  role,
                  description: role,
                  action: { type: "shortcut", modifiers: [], keyCode: 7 },
                })),
              })),
            },
          };
          view.configurationEpochs["mock-x1"] = "read-completed";
          publish();
        },
        updateDevice(patch) {
          Object.assign(view.inspection!.snapshot.devices[0], patch);
          publish();
        },
        disconnect() {
          view.status = "reconnecting";
          publish();
        },
      };
    },
    { partial, initialMode, legacy, scoped },
  );
}
