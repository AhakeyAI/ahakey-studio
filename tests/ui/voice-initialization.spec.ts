import { clearWorkspace } from "./support/workspace";
import { capture } from "./support/visual-audit";
import { test, expect, type Page } from "@playwright/test";
import {
  installVoiceSetup,
  type SetupHarness,
} from "./support/voice-setup-fixture";
import type {
  ClientView,
  Operation,
  VoiceInitializationPreview,
} from "../../src/runtime/types";

type InitializationHarness = {
  requests: any[];
  complete(): void;
  fault: string | null;
  hold: boolean;
  release(): void;
};
async function install(page: Page) {
  await installVoiceSetup(page);
  await page.addInitScript(() => {
    const w = window as unknown as {
      __TAURI_INTERNALS__: { invoke(name: string, args: any): Promise<any> };
      initialization: InitializationHarness;
    };
    let operation: Operation | undefined =
      JSON.parse(
        sessionStorage.getItem("initialization-operation") ?? "null",
      ) ?? undefined;
    let connection = "setup-connection-a";
    let release: (() => void) | undefined;
    const channels = new Map<
      string,
      { view: ClientView; emit(view: ClientView): void }
    >();
    const enrich = (view: ClientView) => {
      const next = structuredClone(view);
      connection =
        next.inspection!.snapshot.devices[0].information!.connectionId;
      next.inspection!.methods.push("voice.initialize");
      if (operation)
        next.inspection!.snapshot.operations.push(structuredClone(operation));
      return next;
    };
    const publish = () => {
      sessionStorage.setItem(
        "initialization-operation",
        JSON.stringify(operation ?? null),
      );
      for (const { view, emit } of channels.values()) emit(enrich(view));
    };
    w.initialization = {
      requests: [],
      fault: null,
      hold: false,
      release() {
        release?.();
        w.initialization.hold = false;
      },
      complete() {
        if (operation) {
          operation.status = "completed";
          operation.progress = 1;
          operation.effect = "complete";
          operation.errorCode = null;
          operation.voiceInitialization!.verifiedConnectionId = connection;
          publish();
        }
      },
    };
    const invoke = w.__TAURI_INTERNALS__.invoke;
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
      if (
        name === "runtime_operation" &&
        args.operationId === operation?.operationId
      )
        return structuredClone(operation);
      if (name === "runtime_voice" && args.method === "voice.initialize") {
        const { params } = args;
        w.initialization.requests.push(structuredClone(params));
        if (params.action === "prepare") {
          if (w.initialization.fault?.startsWith("VOICE_"))
            throw { code: w.initialization.fault };
          const value: VoiceInitializationPreview = {
            deviceId: "mock-x1",
            connectionId: connection,
            baseline: {
              restore: {
                handled: false,
                state: "storageUnavailable",
                attempt: 0,
              },
              voiceState: 3,
              modes: [0, 1, 2, 3].map((mode) => ({
                mode,
                action: {
                  type: "shortcut",
                  modifiers: [],
                  keyCode: 109 + mode,
                },
                record: [0, 3, 0x73, 1, 109 + mode, ...Array(97).fill(0)],
              })),
            },
          };
          if (w.initialization.hold)
            await new Promise<void>((resolve) => {
              release = resolve;
            });
          return value;
        }
        if (params.action === "initialize") {
          sessionStorage.setItem(
            "initialization-writes",
            String(
              Number(sessionStorage.getItem("initialization-writes") ?? "0") +
                1,
            ),
          );
          operation = {
            operationId: params.request.operationId,
            deviceId: "mock-x1",
            status: "running",
            progress: 0.3,
            effect: "unknown",
            errorCode: null,
            voiceInitialization: {
              modes: params.request.baseline.modes,
              verifiedConnectionId: null,
              recovered: false,
            },
          };
          if (w.initialization.fault === "lost") {
            operation.status = "failed";
            operation.errorCode = "VOICE_INITIALIZATION_UNCONFIRMED";
          }
          publish();
          if (w.initialization.fault === "lost")
            throw { code: "IPC_DISCONNECTED", outcomeUnknown: true };
          return structuredClone(operation);
        }
        if (params.action === "verify") {
          if (!operation || params.connectionId !== connection)
            throw { code: "CONNECTION_CHANGED" };
          operation.voiceInitialization!.recovered = true;
          w.initialization.complete();
          return structuredClone(operation);
        }
      }
      return invoke(name, args);
    };
  });
  return openInitialization(page);
}
async function openInitialization(page: Page) {
  await page.reload();
  await page.getByRole("button", { name: /^语音输入/ }).click();
  await page.getByLabel("配置语音的键盘").selectOption("mock-x1");
  const panel = page.locator(".voice-initialization");
  await panel.locator("summary").click();
  return panel;
}
async function proposal(panel: import("@playwright/test").Locator) {
  await panel
    .getByRole("button", { name: "读取初始化方案", exact: true })
    .click();
  await expect(panel.getByRole("row")).toHaveCount(5);
  return panel;
}

test("Initialization confirms original actions and recovers only matching plans", async ({
  page,
}) => {
  await test.step("four original actions require explicit confirmation; publication locks voice controls", async () => {
    const panel = await proposal(await install(page));
    await expect(panel.getByText("F18", { exact: true })).toBeVisible();
    await expect(panel.getByText("F19", { exact: true })).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "写入键盘", exact: true }),
    ).toBeDisabled();
    await panel.getByRole("checkbox").check();
    await capture(page, "design-voice-initialization", true);
    await panel.getByRole("button", { name: "写入键盘", exact: true }).click();
    await expect(panel.getByText(/正在建立并核对/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "读取四模式语音方案", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByLabel("启用 Voice 键录音", { exact: true }),
    ).toBeDisabled();
    await page.evaluate(() =>
      (
        window as unknown as { initialization: InitializationHarness }
      ).initialization.complete(),
    );
    await expect(panel.getByText(/四模式语音记录已读回确认/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "读取四模式语音方案", exact: true }),
    ).toBeEnabled();
    const requests = await page.evaluate(
      () =>
        (window as unknown as { initialization: InitializationHarness })
          .initialization.requests,
    );
    expect(requests.filter((r) => r.action === "initialize")).toHaveLength(1);
    expect(requests.at(-1).request.confirmed).toBe(true);
    expect(
      requests.at(-1).request.baseline.modes.map((m: any) => m.action.keyCode),
    ).toEqual([109, 110, 111, 112]);
  });

  await test.step("lost replies survive reload and reconnect; recovery only reads the four records", async () => {
    await clearWorkspace(page);
    let panel = await proposal(await openInitialization(page));
    await page.evaluate(() => {
      (
        window as unknown as { initialization: InitializationHarness }
      ).initialization.fault = "lost";
    });
    await panel.getByRole("checkbox").check();
    await panel.getByRole("button", { name: "写入键盘", exact: true }).click();
    await expect(panel.getByText(/本次写入不会自动重发/)).toBeVisible();
    await expect(
      panel.getByRole("button", { name: "读取初始化方案", exact: true }),
    ).toBeDisabled();
    await page.reload();
    await page.getByRole("button", { name: /^语音输入/ }).click();
    await page.getByLabel("配置语音的键盘").selectOption("mock-x1");
    panel = page.locator(".voice-initialization");
    await expect(
      panel.getByRole("button", { name: "只读核对四模式" }),
    ).toBeVisible();
    await page.evaluate(() =>
      (window as unknown as { voiceSetup: SetupHarness }).voiceSetup.reconnect(
        "connection-b",
      ),
    );
    await panel.getByRole("button", { name: "只读核对四模式" }).click();
    await expect(panel.getByText(/四模式语音记录已读回确认/)).toBeVisible();
    expect(
      await page.evaluate(() =>
        sessionStorage.getItem("initialization-writes"),
      ),
    ).toBe("1");
    const requests = await page.evaluate(
      () =>
        (window as unknown as { initialization: InitializationHarness })
          .initialization.requests,
    );
    expect(requests).toEqual([
      expect.objectContaining({
        action: "verify",
        connectionId: "connection-b",
      }),
    ]);
  });

  await test.step("a late plan from a replaced connection cannot enable initialization", async () => {
    await clearWorkspace(page);
    const panel = await openInitialization(page);
    await page.evaluate(() => {
      (
        window as unknown as { initialization: InitializationHarness }
      ).initialization.hold = true;
    });
    await panel
      .getByRole("button", { name: "读取初始化方案", exact: true })
      .click();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { initialization: InitializationHarness })
              .initialization.requests.length,
        ),
      )
      .toBe(1);
    await page.evaluate(() => {
      (window as unknown as { voiceSetup: SetupHarness }).voiceSetup.reconnect(
        "connection-new",
      );
      (
        window as unknown as { initialization: InitializationHarness }
      ).initialization.release();
    });
    await expect(
      panel.getByRole("button", { name: "读取初始化方案", exact: true }),
    ).toBeEnabled();
    await expect(panel.getByRole("checkbox")).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        sessionStorage.getItem("initialization-writes"),
      ),
    ).toBeNull();
  });

  await clearWorkspace(page);
  const panel = await openInitialization(page);
  for (const [code, text] of [
    ["VOICE_INITIALIZATION_NOT_NEEDED", "键盘已有分模式语音记录"],
    ["VOICE_RESTORE_UNFINISHED", "键盘有尚未完成的恢复"],
    ["VOICE_SOURCE_UNAVAILABLE", "部分模式的原有动作尚未完整读到"],
  ]) {
    await test.step(code, async () => {
      await page.evaluate((code) => {
        (
          window as unknown as { initialization: InitializationHarness }
        ).initialization.fault = code;
      }, code);
      await panel
        .getByRole("button", { name: "读取初始化方案", exact: true })
        .click();
      await expect(panel.getByRole("alert")).toContainText(text);
      await expect(panel.getByRole("checkbox")).toHaveCount(0);
      expect(
        await page.evaluate(() =>
          sessionStorage.getItem("initialization-writes"),
        ),
      ).toBeNull();
    });
  }
});
