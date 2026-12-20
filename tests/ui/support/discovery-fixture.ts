import type { Page } from "@playwright/test";
import type {
  ClientView,
  ConfigurationDocument,
  Device,
  DeviceScan,
  KeymapRequest,
} from "../../../src/runtime/types";

export const keyboardA = "x1-a-11111111";
export const keyboardB = "x1-b-22222222";
export type DiscoveryHarness = {
  calls: { command: string; args: any }[];
  devices(ids: string[]): void;
  scan(error?: string): void;
  patch(id: string, patch: Partial<Device>): void;
  restart(): void;
  delayScan(): void;
  rejectScan(): void;
  legacy(): void;
  snapshot(): ClientView;
};
export async function installDiscoveryRuntime(page: Page) {
  await page.addInitScript(
    ({ a, b }) => {
      const w = window as unknown as {
        isTauri: boolean;
        __TAURI_INTERNALS__: any;
        __TAURI_EVENT_PLUGIN_INTERNALS__: any;
        discoveryTest: DiscoveryHarness;
      };
      const documents: Record<string, ConfigurationDocument> = {};
      const registry: Record<string, Device> = {};
      for (const [index, id] of [a, b].entries()) {
        const hw = index ? "hw2" : "hw1";
        registry[id] = {
          deviceId: id,
          name: "AhaKey X1",
          connectionState: "ready",
          batteryPercent: index ? 41 : 82,
          workMode: 0,
          lever: null,
          information: {
            connectionId: `connection-${id}`,
            firmware: {
              status: "reported",
              catalogKey: `x1-c582-${hw}-p1-1.0.1-r001`,
              version: "1.0.1-r001",
              hardwareRevision: hw.toUpperCase(),
              protocolProfile: "p1",
            },
            capabilities: {
              configurationReadback: "supported",
              k1Routes: "unknown",
              oledResources: "unknown",
            },
            signal: { dbm: index ? -65 : -42, observedAtMs: Date.now() },
          },
        };
        const configuration = {
          device: { brightnessPercent: index ? 30 : 70 },
          modes: [0, 1, 2, 3].map((mode) => ({
            mode,
            lights: [],
            keys: ["voice", "approve", "reject", "submit"].map((role) => ({
              role,
              description: `${role}-${index ? "b" : "a"}`,
              action: {
                type: "shortcut" as const,
                modifiers: [],
                keyCode: index ? 5 : 4,
              },
            })),
          })),
        };
        documents[id] = {
          deviceId: id,
          baseToken: `base-${id}`,
          configuration,
          readback: {
            device: configuration.device,
            modes: structuredClone(configuration.modes),
          },
        };
      }
      const idleScan: DeviceScan = {
        status: "waiting",
        lastScanAtMs: Date.now(),
        errorCode: null,
        selectedDeviceId: null,
      };
      const saved = sessionStorage.getItem("discovery-fixture-devices");
      const ids: string[] = saved ? JSON.parse(saved) : [a];
      const view: ClientView = {
        status: "connected",
        generation: 1,
        error: null,
        configurationEpochs: {},
        inspection: {
          instanceId: "fixture-1",
          runtimeVersion: "0.1.0",
          protocol: { major: 1, minor: 0 },
          methods: [
            "configuration.get",
            "keymap.edit",
            "operation.get",
            "device.scan",
          ],
          snapshot: {
            instanceId: "fixture-1",
            sequence: "0",
            devices: ids.map((id) => registry[id]),
            discovery: idleScan,
            operations: [],
            hooks: {
              revision: 1,
              preferences: {
                enabled: true,
                deviceId: a,
                inputDeviceId: "hid-a",
                allowAutomatic: false,
                approveUsage: 6,
                rejectUsage: 7,
              },
              approvals: [],
              sessions: [],
              selectedRequestId: null,
              learning: null,
            },
            voice: {
              available: true,
              status: "idle",
              preferences: {
                enabled: true,
                inputDeviceId: "hid-a",
                trigger: "hold",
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
            },
          },
        },
      };
      const listeners = new Map<
        string,
        { onmessage: (value: ClientView) => void }
      >();
      function publish() {
        sessionStorage.setItem(
          "discovery-fixture-devices",
          JSON.stringify(
            view.inspection!.snapshot.devices.map((d) => d.deviceId),
          ),
        );
        for (const listener of listeners.values())
          listener.onmessage(structuredClone(view));
      }
      const calls: DiscoveryHarness["calls"] = [];
      let delay = false;
      let rejectScan: ((error: unknown) => void) | undefined;
      let callback = 0;
      w.isTauri = true;
      w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      w.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callback,
        unregisterCallback() {},
        async invoke(command: string, args: any) {
          if (command === "island_control") return { enabled: args.enabled ?? true, route: null };
          if (command.startsWith("plugin:event|")) return 0;
          if (command === "runtime_watch") {
            listeners.set(args.listenerId, args.channel);
            publish();
            return;
          }
          if (command === "runtime_unwatch") {
            listeners.delete(args.listenerId);
            return;
          }
          calls.push({ command, args: structuredClone(args) });
          if (command === "runtime_input_settings")
            return {
              enabled: true,
              active: true,
              available: true,
              editable: false,
              mock: true,
            };
          if (command === "runtime_configuration")
            return structuredClone(documents[args.deviceId]);
          if (command === "runtime_service_status")
            return {
              phase: "external",
              restarts: 0,
              childPid: null,
              updatedAtMs: 0,
              message: "已连接独立 Runtime。",
            };
          if (command === "runtime_scan_devices") {
            if (delay) {
              delay = false;
              return await new Promise((_, reject) => {
                rejectScan = reject;
              });
            }
            view.inspection!.snapshot.discovery = {
              ...idleScan,
              status: "scanning",
            };
            publish();
            return structuredClone(view.inspection!.snapshot.discovery);
          }
          if (command === "runtime_keymap") {
            const request: KeymapRequest = args.request;
            view.inspection!.snapshot.operations.push({
              operationId: request.operationId,
              deviceId: request.deviceId,
              status: "running",
              progress: 0,
              effect: "unknown",
              errorCode: null,
            });
            publish();
            return { operationId: request.operationId, status: "accepted" };
          }
          if (command === "runtime_operation")
            return structuredClone(
              view.inspection!.snapshot.operations.find(
                (o) => o.operationId === args.operationId,
              ),
            );
          throw new Error(`Unexpected command ${command}`);
        },
      };
      w.discoveryTest = {
        calls,
        devices(ids) {
          view.inspection!.snapshot.devices = ids.map((id) => registry[id]);
          publish();
        },
        scan(error) {
          view.inspection!.snapshot.discovery = {
            ...idleScan,
            lastScanAtMs: Date.now(),
            status: error ? "error" : "waiting",
            errorCode: error ?? null,
          };
          publish();
        },
        patch(id, patch) {
          Object.assign(registry[id], patch);
          publish();
        },
        restart() {
          view.generation++;
          view.inspection!.instanceId = `fixture-${view.generation}`;
          view.inspection!.snapshot.instanceId = view.inspection!.instanceId;
          view.inspection!.snapshot.discovery = { ...idleScan };
          publish();
        },
        delayScan() {
          delay = true;
        },
        rejectScan() {
          rejectScan?.({
            code: "CONNECTION_LOST",
            message: "旧搜索连接已中断",
            outcomeUnknown: false,
          });
          rejectScan = undefined;
        },
        legacy() {
          view.inspection!.methods = view.inspection!.methods.filter(
            (m) => m !== "device.scan",
          );
          delete view.inspection!.snapshot.discovery;
          publish();
        },
        snapshot() {
          return structuredClone(view);
        },
      };
    },
    { a: keyboardA, b: keyboardB },
  );
}
