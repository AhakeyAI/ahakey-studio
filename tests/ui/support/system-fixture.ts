import type { Page } from "@playwright/test";

// A single service owns the persisted preference and the active input listener.
// Saving the preference only changes the listener on the next explicit start.
export async function installSystem(page: Page, owner: "managed" | "external") {
  await page.clock.install();
  await page.addInitScript((owner) => {
    const w = window as any;
    const managed = owner === "managed";
    const listeners = new Map<string, any>();
    const settings = {
      enabled: false,
      active: (managed ? false : null) as boolean | null,
      available: true,
      editable: managed,
      mock: false,
    };
    let phase = managed ? "running" : "external";
    let callback = 0;
    const view: any = {
      status: "connected",
      generation: 1,
      error: null,
      configurationEpochs: {},
      inspection: {
        instanceId: "a",
        runtimeVersion: "0.1.0",
        protocol: { major: 1, minor: 0 },
        methods: [],
        snapshot: {
          instanceId: "a",
          sequence: "0",
          devices: [],
          operations: [],
          input: managed
            ? { status: "disabled", permission: "unknown", devices: [] }
            : { status: "permissionDenied", permission: "denied", devices: [] },
        },
      },
    };
    const publish = () => {
      for (const channel of listeners.values())
        channel.onmessage(structuredClone(view));
    };
    w.inputCalls = [];
    w.statusReads = 0;
    w.settingsCalls = [];
    w.updateInput = (input: unknown, status = "connected") => {
      view.status = status;
      view.inspection.snapshot.input = input;
      publish();
    };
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
        if (command === "runtime_watch") {
          listeners.set(args.listenerId, args.channel);
          args.channel.onmessage(structuredClone(view));
          return;
        }
        if (command === "runtime_unwatch") {
          listeners.delete(args.listenerId);
          return;
        }
        if (command === "system_open_settings") {
          w.settingsCalls.push(args.pane);
          if (w.failSettings)
            throw {
              code: "SETTINGS_UNAVAILABLE",
              message: "无法打开系统设置，请手动进入隐私与安全性。",
              outcomeUnknown: false,
            };
          return;
        }
        if (command === "runtime_input_settings")
          return structuredClone(settings);
        if (managed && command === "runtime_set_input_monitor") {
          w.inputCalls.push({ command, enabled: args.enabled });
          settings.enabled = args.enabled;
          return structuredClone(settings);
        }
        if (command === "runtime_service_status") w.statusReads++;
        else if (managed && command === "runtime_service_stop") {
          w.inputCalls.push({ command });
          phase = "stopped";
          settings.active = null;
          view.status = "reconnecting";
          publish();
        } else if (managed && command === "runtime_service_start") {
          w.inputCalls.push({ command });
          phase = "running";
          settings.active = settings.enabled;
          view.generation++;
          w.updateInput(
            settings.enabled
              ? {
                  status: "permissionRequired",
                  permission: "notDetermined",
                  devices: [],
                }
              : { status: "disabled", permission: "unknown", devices: [] },
          );
        } else throw new Error(command);
        return {
          phase,
          restarts: managed ? 1 : 0,
          childPid: phase === "running" ? 1 : null,
          updatedAtMs: 0,
          message: managed ? "后台状态" : "独立 Runtime",
        };
      },
    };
  }, owner);
  await page.goto("/");
}
export const serviceCalls = (page: Page) =>
  page.evaluate(() => (window as any).inputCalls);
