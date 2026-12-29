import { clearWorkspace } from "./support/workspace";
import { auditLayout } from "./support/visual-audit";
import { test, expect, type Page } from "@playwright/test";

async function install(
  page: Page,
  options: {
    partial?: boolean;
    supported?: boolean;
    transaction?: boolean;
    readable?: boolean;
  } = {},
) {
  await page.addInitScript(
    ({
      partial = false,
      supported = true,
      readable = false,
      transaction = true,
    }) => {
      const w = window as any;
      const saved = sessionStorage.getItem("settings-fixture");
      const roles = ["voice", "approve", "reject", "submit"];
      const state = saved
        ? JSON.parse(saved)
        : {
            requests: [],
            operations: [],
            document: {
              deviceId: "x1",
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
                        action: { type: "disabled" },
                      })),
                    })),
                  },
              ...(partial
                ? { readback: { device: { brightnessPercent: 75 }, modes: [] } }
                : {}),
            },
          };
      if (!state.document.readback && !state.document.read)
        state.document.readback = {
          device: { brightnessPercent: 75 },
          modes: [],
        };
      const view: any = {
        status: "connected",
        generation: 1,
        error: null,
        configurationEpochs: {},
        inspection: {
          instanceId: "a",
          runtimeVersion: "0.1.0",
          protocol: { major: 1, minor: 0 },
          methods: [
            "configuration.get",
            ...(readable ? ["configuration.read"] : []),
            "keymap.apply",
            "operation.get",
            "operation.pause",
            "operation.resume",
            ...(supported ? ["configuration.patch", "brightness.edit"] : []),
          ],
          snapshot: {
            instanceId: "a",
            sequence: "0",
            devices: [
              {
                deviceId: "x1",
                name: "AhaKey X1",
                connectionState: "ready",
                workMode: 0,
                batteryPercent: 80,
                lever: null,
              },
            ],
            operations: state.operations,
          },
        },
      };
      const listeners = new Map<string, any>();
      function publish() {
        sessionStorage.setItem("settings-fixture", JSON.stringify(state));
        for (const channel of listeners.values())
          channel.onmessage(structuredClone(view));
      }
      let callback = 0;
      w.isTauri = true;
      w.fieldsTest = {
        state,
        publish,
        retryRead() {
          state.document.read.attempt = 2;
          view.inspection.snapshot.devices[0].connectionState = "disconnected";
          view.configurationEpochs.x1 = String(
            Number(view.configurationEpochs.x1 ?? 0) + 1,
          );
          publish();
        },
        finishRead(failed = false) {
          view.inspection.snapshot.devices[0].connectionState = "ready";
          state.document.read = {
            status: failed ? "failed" : "completed",
            attempt: failed ? 3 : 1,
            maxAttempts: 3,
            errorCode: failed ? "CONFIGURATION_CHANGED" : null,
          };
          if (!failed)
            state.document.readback = {
              device: { brightnessPercent: 62 },
              modes: [],
            };
          view.configurationEpochs.x1 = String(
            Number(view.configurationEpochs.x1 ?? 0) + 1,
          );
          publish();
        },
        external(value: number) {
          state.document.readback = {
            device: { brightnessPercent: value },
            modes: [],
          };
          view.configurationEpochs.x1 = String(
            Number(view.configurationEpochs.x1 ?? 0) + 1,
          );
          publish();
        },
        backendConflict(value: number) {
          state.nextConflict = value;
        },
        legacy() {
          delete state.document.readback;
          state.document.read = {
            status: "failed",
            attempt: 1,
            maxAttempts: 1,
            errorCode: "UNSUPPORTED_CONFIGURATION",
          };
          view.configurationEpochs.x1 = "legacy";
          publish();
        },
        complete(verified = true) {
          const request = state.requests.at(-1);
          const op = state.operations.find(
            (op: any) => op.operationId === request.operationId,
          );
          Object.assign(op, {
            status: "completed",
            progress: 1,
            effect: "complete",
          });
          if (op.configurationProgress)
            Object.assign(op.configurationProgress, {
              fieldsAcknowledged: 1,
              fieldsVerified: verified ? 1 : 0,
              phase: "complete",
              saveAcknowledged: true,
            });
          if (verified)
            state.document.readback = {
              device: { brightnessPercent: request.brightnessPercent },
              modes: [],
            };
          state.document.baseToken = "base-b";
          view.configurationEpochs.x1 = "1";
          publish();
        },
        disconnect() {
          view.status = "reconnecting";
          publish();
        },
      };
      w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
      w.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => ++callback,
        unregisterCallback: () => {},
        invoke: async (command: string, args: any) => {
          if (command === "island_control")
            return { enabled: args.enabled ?? true, route: null };
          if (command.startsWith("plugin:event|")) return 0;
          if (command === "runtime_service_status")
            return {
              phase: "external",
              restarts: 0,
              childPid: null,
              updatedAtMs: 0,
              message: "独立 Runtime",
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
          if (command === "runtime_read_configuration") {
            state.readRequests = (state.readRequests ?? 0) + 1;
            state.document = {
              deviceId: "x1",
              baseToken: "read-base",
              configuration: null,
              read: {
                status: "reading",
                attempt: 1,
                maxAttempts: 3,
                errorCode: null,
              },
            };
            view.configurationEpochs.x1 = String(
              Number(view.configurationEpochs.x1 ?? 0) + 1,
            );
            publish();
            return structuredClone(state.document.read);
          }
          if (command === "runtime_configuration")
            return structuredClone(state.document);
          if (command === "runtime_operation")
            return structuredClone(
              state.operations.find(
                (op: any) => op.operationId === args.operationId,
              ),
            );
          if (command === "runtime_control_operation") {
            (state.controls ??= []).push({
              id: args.operationId,
              resume: args.resume,
            });
            const op = state.operations.find(
              (op: any) => op.operationId === args.operationId,
            );
            op.status = args.resume ? "accepted" : "paused";
            op.errorCode = args.resume ? null : "CONFIGURATION_PAUSED";
            op.configurationProgress.phase = args.resume
              ? "verifying"
              : "paused";
            publish();
            return structuredClone(op);
          }
          if (command === "runtime_edit_brightness") {
            state.requests.push(structuredClone(args.request));
            if (state.nextConflict !== undefined) {
              state.operations.push({
                operationId: args.request.operationId,
                deviceId: "x1",
                status: "failed",
                effect: "none",
                progress: 0,
                errorCode: "CONFIGURATION_CONFLICT",
                brightnessConflict: { current: state.nextConflict },
              });
              delete state.nextConflict;
              publish();
              return {
                operationId: args.request.operationId,
                status: "failed",
              };
            }
            state.operations.push({
              operationId: args.request.operationId,
              deviceId: "x1",
              status: "running",
              progress: 0.5,
              effect: "unknown",
              errorCode: null,
              ...(transaction
                ? {
                    configurationProgress: {
                      fieldsTotal: 1,
                      fieldsAcknowledged: 0,
                      fieldsVerified: 0,
                      phase: "writing",
                      saveAcknowledged: false,
                    },
                  }
                : {}),
            });
            publish();
            return {
              operationId: args.request.operationId,
              status: "accepted",
            };
          }
          throw new Error(command);
        },
      };
    },
    options,
  );
}
async function editor(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "灯条与亮度", exact: true }).click();
  await page.getByRole("button", { name: "修改", exact: true }).click();
}
const brightness = (page: Page) =>
  page.getByRole("spinbutton", { name: "全局亮度", exact: true });
const write = (page: Page) =>
  page.getByRole("button", { name: "写入键盘", exact: true });

test(
  "Brightness writes require fresh reads and preserve drafts during retry",
  { tag: "@smoke" },
  async ({ page }) => {
    await test.step("brightness has native view/edit, mode exit, persistent drafts and scoped confirmed writes", async () => {
      await install(page, { readable: true });
      await editor(page);
      await expect(brightness(page)).toHaveValue("75");
      await brightness(page).fill("57");
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await expect(brightness(page)).toHaveCount(0);
      await page.keyboard.press("Meta+e");
      await expect(brightness(page)).toHaveValue("57");
      await auditLayout(page, "brightness-edit");
      await page.getByRole("tab", { name: "Codex", exact: true }).click();
      await expect(brightness(page)).toHaveCount(0);
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await write(page).click();
      await expect(brightness(page)).toBeDisabled();
      const requests = await page.evaluate(
        () => (window as any).fieldsTest.state.requests,
      );
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        brightnessPercent: 57,
        brightnessBaseline: { kind: "observed", value: 75 },
      });
      expect(requests[0].descriptions).toBeUndefined();
      await page.evaluate(() => (window as any).fieldsTest.complete());
      await expect(
        page.getByRole("dialog", { name: "亮度已写入并读回确认", exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "完成编辑", exact: true }).click();
      await expect(
        page.getByText("设备当前亮度：57%", { exact: true }),
      ).toBeVisible();
      await auditLayout(page, "brightness-inspector");
      await page.reload();
      await page
        .getByRole("button", { name: "灯条与亮度", exact: true })
        .click();
      expect(
        await page.evaluate(
          () =>
            JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!)
              .settingsDrafts.x1.fields.brightness.dirty,
        ),
      ).toBe(false);
    });

    await test.step("hardware read keeps drafts and disables writes until it finishes; failed reads can retry", async () => {
      await clearWorkspace(page);

      await editor(page);
      await brightness(page).fill("49");
      await page
        .getByRole("button", { name: "从设备完整读取", exact: true })
        .click();
      await expect(page.getByText("正在从设备读取，第 1 / 3 次")).toBeVisible();
      await expect(write(page)).toBeDisabled();
      await page.reload();
      await page
        .getByRole("button", { name: "灯条与亮度", exact: true })
        .click();
      await page.evaluate(() => (window as any).fieldsTest.finishRead(true));
      await page
        .getByRole("button", { name: "重试设备读取", exact: true })
        .click();
      expect(
        await page.evaluate(
          () => (window as any).fieldsTest.state.readRequests,
        ),
      ).toBe(2);
      await page.evaluate(() => (window as any).fieldsTest.finishRead());
      await page.getByRole("button", { name: "修改", exact: true }).click();
      await expect(brightness(page)).toHaveValue("49");
      await write(page).click();
      await expect(
        page.getByRole("dialog", { name: "键盘亮度已变化" }),
      ).toContainText("62%");
    });
  },
);

test("Brightness conflicts, legacy values and pause recovery preserve unverified drafts", async ({
  page,
}) => {
  await test.step("fresh read conflicts retain the frozen draft and adopting archives it without a write", async () => {
    await install(page);
    await editor(page);
    await brightness(page).fill("57");
    await page.evaluate(() => (window as any).fieldsTest.external(42));
    await write(page).click();
    await expect(
      page.getByRole("dialog", { name: "键盘亮度已变化" }),
    ).toContainText("42%");
    await auditLayout(page, "brightness-conflict");
    expect(
      await page.evaluate(() => (window as any).fieldsTest.state.requests),
    ).toEqual([]);
    await page
      .getByRole("button", { name: "采用这次读回值", exact: true })
      .click();
    await expect(brightness(page)).toHaveValue("42");
    await page
      .getByRole("button", { name: "恢复上次同步前的设置草稿", exact: true })
      .click();
    await expect(brightness(page)).toHaveValue("57");
    await write(page).click();
    await page
      .getByRole("button", { name: "确认覆盖这次读回值", exact: true })
      .click();
    const requests = await page.evaluate(
      () => (window as any).fieldsTest.state.requests,
    );
    expect(requests).toHaveLength(1);
    expect(requests[0].brightnessBaseline).toEqual({
      kind: "observed",
      value: 42,
    });
  });

  await test.step("backend conflicts and changes after review are shown before another write", async () => {
    await editBrightness(page);
    await page.evaluate(() => (window as any).fieldsTest.backendConflict(42));
    await write(page).click();
    await expect(
      page.getByRole("dialog", { name: "键盘亮度已变化" }),
    ).toContainText("42%");
    await page.evaluate(() => (window as any).fieldsTest.external(43));
    await page
      .getByRole("button", { name: "确认覆盖这次读回值", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "键盘亮度已变化" }),
    ).toContainText("43%");
    expect(
      await page.evaluate(() => (window as any).fieldsTest.state.requests),
    ).toHaveLength(1);
  });

  await test.step("ACK-only completion leaves a durable draft and displays the lower confirmation level", async () => {
    await editBrightness(page);
    await write(page).click();
    await page.evaluate(() => (window as any).fieldsTest.complete(false));
    await expect(
      page.getByRole("dialog", {
        name: "键盘已应答，亮度尚未读回确认",
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "完成编辑", exact: true }).click();
    await page.reload();
    await page.getByRole("button", { name: "灯条与亮度", exact: true }).click();
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await expect(brightness(page)).toHaveValue("57");
    expect(
      await page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!)
            .settingsDrafts.x1.fields.brightness.dirty,
      ),
    ).toBe(true);
  });

  await test.step("unknown baseline only permits explicit legacy override when readback is unsupported", async () => {
    await clearWorkspace(page);

    await page.goto("/");
    await page.evaluate(() => (window as any).fieldsTest.legacy());
    await page.getByRole("button", { name: "灯条与亮度", exact: true }).click();
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await brightness(page).fill("57");
    await write(page).click();
    await expect(
      page.getByRole("dialog", { name: "旧固件无法读回亮度" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => (window as any).fieldsTest.state.requests),
    ).toEqual([]);
    await page
      .getByRole("button", { name: "确认覆盖亮度", exact: true })
      .click();
    expect(
      (await page.evaluate(() => (window as any).fieldsTest.state.requests))[0]
        .brightnessBaseline,
    ).toEqual({ kind: "unverified" });
  });

  await test.step("paused brightness task resumes by original id and preserves a newer local revision", async () => {
    await editBrightness(page);
    await write(page).click();
    await page.getByRole("button", { name: /^任务记录/ }).click();
    // A replacement Runtime can return the same ID for a different keyboard.
    // Show both records independently, never attach the foreign receipt to this draft.
    await page.evaluate(() => {
      const fixture = (window as any).fieldsTest;
      fixture.state.operations[0].deviceId = "other-keyboard";
      fixture.publish();
    });
    const rows = page.locator(".operation-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "other-keyboard" })).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "暂停配置写入" }),
    ).toHaveCount(0);
    await page.evaluate(() => {
      const fixture = (window as any).fieldsTest;
      fixture.state.operations[0].deviceId = "x1";
      fixture.publish();
    });
    await expect(rows).toHaveCount(1);
    // Delay the pause reply until the subscription has delivered the new state.
    await page.evaluate(() => {
      const w = window as any;
      const api = w.__TAURI_INTERNALS__;
      const invoke = api.invoke;
      api.invoke = async (command: string, args: any) => {
        const result = await invoke(command, args);
        if (command !== "runtime_control_operation") return result;
        return new Promise((_, reject) => {
          w.loseReply = () =>
            reject({ message: "暂停回执超时", outcomeUnknown: true });
        });
      };
    });
    await page
      .getByRole("button", { name: "暂停配置写入", exact: true })
      .click();
    const paused = () =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!)
            .settingsTasks[0].status,
      );
    await expect.poll(paused).toBe("paused");
    await page.evaluate(() => (window as any).loseReply());
    await expect(
      page.getByRole("button", { name: "核验并继续配置", exact: true }),
    ).toBeEnabled();
    expect(await paused()).toBe("paused");
    await page.reload();
    await page.getByRole("button", { name: /^任务记录/ }).click();
    const sheet = page.getByRole("dialog", { name: "任务记录", exact: true });
    await expect(
      sheet.getByRole("button", { name: "核验并继续配置", exact: true }),
    ).toBeEnabled();
    await sheet.getByRole("button", { name: "完成", exact: true }).click();
    await page.getByRole("button", { name: "灯条与亮度", exact: true }).click();
    await page.getByRole("button", { name: "修改", exact: true }).click();
    await brightness(page).fill("61");
    await page.getByRole("button", { name: /^任务记录/ }).click();
    await page
      .getByRole("button", { name: "核验并继续配置", exact: true })
      .click();
    await page.getByRole("button", { name: "核验并继续", exact: true }).click();
    await page.evaluate(() => (window as any).fieldsTest.complete());
    await sheet.getByRole("button", { name: "完成", exact: true }).click();
    await expect(brightness(page)).toHaveValue("61");
    const state = await page.evaluate(() => (window as any).fieldsTest.state);
    expect(state.requests).toHaveLength(1);
    expect(state.controls).toEqual([
      { id: state.requests[0].operationId, resume: false },
      { id: state.requests[0].operationId, resume: true },
    ]);
    expect(
      await page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("ahakey.studio.keymap.v1")!)
            .settingsDrafts.x1.fields.brightness.dirty,
      ),
    ).toBe(true);
  });

  await test.step("old drafts require review and never send unrelated description changes", async () => {
    await clearWorkspace(page);

    await page.addInitScript(() =>
      localStorage.setItem(
        "ahakey.studio.keymap.v1",
        JSON.stringify({
          version: 1,
          devices: {},
          tasks: [],
          settingsTasks: [],
          settingsDrafts: {
            x1: {
              counter: 2,
              history: [],
              fields: {
                brightness: { value: 57, revision: 1, dirty: true },
                "description:0:1": {
                  value: "Approve",
                  revision: 2,
                  dirty: true,
                },
              },
            },
          },
        }),
      ),
    );
    await editor(page);
    await write(page).click();
    await expect(
      page.getByRole("dialog", { name: "键盘亮度已变化" }),
    ).toContainText("75%");
    await page
      .getByRole("button", { name: "确认覆盖这次读回值", exact: true })
      .click();
    const requests = await page.evaluate(
      () => (window as any).fieldsTest.state.requests,
    );
    expect(requests[0].descriptions).toBeUndefined();
  });
});

test("unsupported Runtime retains data and disables the new editor", async ({
  page,
}) => {
  await install(page, { supported: false });
  await page.goto("/");
  await page.getByRole("button", { name: "灯条与亮度", exact: true }).click();
  await expect(
    page.getByText("请更新配套 Runtime 后编辑亮度。", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "修改", exact: true }),
  ).toBeDisabled();
});

async function editBrightness(page: Page) {
  await clearWorkspace(page);
  await editor(page);
  await brightness(page).fill("57");
}
