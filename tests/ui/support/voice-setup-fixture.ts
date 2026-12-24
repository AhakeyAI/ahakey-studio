import { expect, type Page } from "@playwright/test";
import type {
  ClientView,
  InputState,
  VoiceSetupPreview,
  VoiceView,
} from "../../../src/runtime/types";
import { installRuntime, type Harness } from "./runtime-fixture";

export type SetupHarness = {
  requests: { method: string; params: any }[];
  settings: string[];
  updateVoice(patch: Partial<VoiceView>): void;
  reconnect(id: string): void;
  permission(value: string): void;
  listener(status: string): void;
  incomplete(mode: number): void;
  fail(method: string, code: string, outcomeUnknown?: boolean): void;
  holdApply(): void;
  releaseApply(): void;
};
export async function installVoiceSetup(page: Page, systemOnly = false) {
  await installRuntime(page, false, 0, false, true);
  await page.addInitScript(
    ({ systemOnly }) => {
      const w = window as unknown as {
        __TAURI_INTERNALS__: {
          invoke: (name: string, args: any) => Promise<any>;
        };
        studioTest: Harness;
        voiceSetup: SetupHarness;
      };
      let voice: VoiceView = {
        available: true,
        status: "idle",
        preferences: {
          enabled: false,
          inputDeviceId: null,
          deviceId: null,
          trigger: "hold",
          locale: "zh-CN",
          autoInsert: false,
          onDeviceOnly: false,
          longPressThresholdMs: 500,
        },
        supportedTriggers: ["combined", "hold", "toggle"],
        routeReady: false,
        sessionId: null,
        text: "",
        error: null,
        microphone: "granted",
        speech: "granted",
        accessibility: true,
        output: null,
        routes: {},
      };
      const input: InputState = {
        status: "listening",
        permission: "granted",
        devices: [
          { inputDeviceId: "hid-a", name: "AhaKey", stableId: "physical-a" },
          { inputDeviceId: "hid-b", name: "AhaKey", stableId: "physical-b" },
        ],
      };
      let connection = "setup-connection-a",
        missing = -1;
      let failure: {
        method: string;
        code: string;
        outcomeUnknown: boolean;
      } | null = null;
      let held = false,
        release: (() => void) | null = null;
      const channels = new Map<
        string,
        { view: ClientView; emit: (value: ClientView) => void }
      >();
      const enrich = (base: ClientView) => {
        const next = structuredClone(base);
        next.inspection!.methods.push(
          "voice.setup",
          "voice.configure",
          "voice.control",
        );
        next.inspection!.snapshot.voice = structuredClone(voice);
        next.inspection!.snapshot.input = structuredClone(input);
        next.inspection!.snapshot.devices[0].information = {
          connectionId: connection,
          firmware: {
            status: "reported",
            catalogKey: "fixture",
            version: "1",
            hardwareRevision: "hw2",
            protocolProfile: "p1",
          },
          capabilities: {
            configurationReadback: "supported",
            k1Routes: "supported",
            consumerRoutes: "supported",
            oledResources: "unknown",
          },
          signal: null,
        };
        return next;
      };
      const publish = () => {
        for (const { view, emit } of channels.values()) emit(enrich(view));
      };
      w.voiceSetup = {
        requests: [],
        settings: [],
        updateVoice(patch) {
          voice = { ...voice, ...patch };
          publish();
        },
        reconnect(id) {
          connection = id;
          publish();
        },
        listener(status) {
          input.status = status;
          input.devices =
            status === "listening"
              ? [{ name: "AhaKey X1", inputDeviceId: "hid-unique" }]
              : [];
          publish();
        },
        permission(value) {
          input.permission = value;
          publish();
        },
        incomplete(mode) {
          missing = mode;
        },
        fail(method, code, outcomeUnknown = false) {
          failure = { method, code, outcomeUnknown };
        },
        holdApply() {
          held = true;
        },
        releaseApply() {
          release?.();
          held = false;
          release = null;
        },
      };
      const invoke = w.__TAURI_INTERNALS__.invoke;
      const plan = async (args: any): Promise<VoiceSetupPreview> => {
        const doc = await invoke("runtime_configuration", {
          generation: args.generation,
          deviceId: "mock-x1",
        });
        return {
          deviceId: "mock-x1",
          connectionId: connection,
          baseToken: doc.baseToken,
          modes: [0, 1, 2, 3].map((mode) => {
            const preset = systemOnly
              ? "systemDictation"
              : (
                  [
                    "appTranscription",
                    "fnGlobe",
                    "custom",
                    "systemDictation",
                  ] as const
                )[mode];
            const route = {
              settings: {
                preset,
                policy: {
                  shortPressAhaType: false,
                  longPressAhaType: false,
                  longPressThresholdMs: 500,
                },
              },
              action:
                preset === "systemDictation"
                  ? { type: "consumer" as const, usage: 207 }
                  : {
                      type: "shortcut" as const,
                      modifiers: [],
                      keyCode: mode === 1 ? 110 : 109,
                    },
            };
            return {
              mode,
              route: mode === missing ? null : route,
              saved:
                voice.routes?.["mock-x1"]?.[mode] ??
                (mode === 2 && !systemOnly ? route : null),
              legacyVoiceState: systemOnly ? 2 : null,
            };
          }),
        };
      };
      w.__TAURI_INTERNALS__.invoke = async (name, args) => {
        if (name === "runtime_watch") {
          const emit = args.channel.onmessage.bind(args.channel);
          return invoke(name, {
            ...args,
            channel: {
              onmessage(view: ClientView) {
                channels.set(args.listenerId, { view, emit });
                emit(enrich(view));
              },
            },
          });
        }
        if (name === "runtime_unwatch") channels.delete(args.listenerId);
        if (name === "runtime_input_settings")
          return {
            enabled: input.status !== "disabled",
            active: input.status !== "disabled",
            editable: true,
            mock: false,
            available: true,
          };
        if (name === "system_open_settings") {
          w.voiceSetup.settings.push(args.pane);
          return;
        }
        if (name === "runtime_voice") {
          let lostReply: {
            code: string;
            message: string;
            outcomeUnknown: boolean;
          } | null = null;
          w.voiceSetup.requests.push(
            structuredClone({ method: args.method, params: args.params }),
          );
          if (
            failure &&
            [args.method, `${args.method}.${args.params.action}`].includes(
              failure.method,
            )
          ) {
            const { code, outcomeUnknown } = failure;
            failure = null;
            const error = { code, message: code, outcomeUnknown };
            if (outcomeUnknown) lostReply = error;
            else throw error;
          }
          if (args.method === "voice.setup") {
            if (args.params.action === "prepare") return plan(args);
            const current = await plan(args);
            const expected = structuredClone(
              args.params.baseline,
            ) as VoiceSetupPreview;
            if (args.params.action === "activate") {
              for (const mode of expected.modes) mode.saved = mode.route;
            }
            if (JSON.stringify(current) !== JSON.stringify(expected))
              throw {
                code: "VOICE_SETUP_CHANGED",
                message: "VOICE_SETUP_CHANGED",
                outcomeUnknown: false,
              };
            if (args.params.action === "activate") {
              voice.preferences = {
                ...voice.preferences,
                enabled: true,
                deviceId: current.deviceId,
                inputDeviceId: args.params.inputDeviceId,
                autoInsert: args.params.autoInsert,
                trigger: "combined",
              };
              voice.routeReady = true;
              publish();
            } else {
              voice.routes = {
                "mock-x1": Object.fromEntries(
                  current.modes.map((m) => [m.mode, m.route!]),
                ),
              };
              publish();
              if (held)
                await new Promise<void>((resolve) => {
                  release = resolve;
                });
            }
          }
          if (args.method === "voice.configure") {
            voice.preferences = structuredClone(args.params);
            voice.routeReady = true;
            publish();
          }
          if (lostReply) throw lostReply;
          return structuredClone(voice);
        }
        return invoke(name, args);
      };
    },
    { systemOnly },
  );
  await openVoiceSetup(page);
}
export async function openVoiceSetup(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /^语音输入/ }).click();
  await expect(
    page.getByRole("region", { name: "首次配置语音键" }),
  ).toBeVisible();
}
export async function readVoicePlan(page: Page) {
  const setup = page.getByRole("region", { name: "首次配置语音键" });
  await setup.getByRole("button", { name: "读取四模式语音方案" }).click();
  await expect(setup.getByRole("table")).toBeVisible();
  await setup.getByLabel("首次配置输入设备").selectOption("hid-b");
  return setup;
}
